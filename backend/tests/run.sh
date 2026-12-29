#!/usr/bin/env bash
# Builds the API, starts it on a throwaway database with the restricted role, runs the integration tests, then cleans up.
# Needs: .NET 10 SDK, Node 22, libpq5, and a PostGIS server where the current role may create databases and roles.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; db="oures_api_ci_$$"; role="${db}_login"; tmp="$(mktemp -d)"; port="${PORT:-5088}"
stop() { [[ -n "${pid:-}" ]] && kill "$pid" 2>/dev/null && wait "$pid" 2>/dev/null; dropdb --if-exists --force "$db" 2>/dev/null; psql -X -q -d postgres -c "DROP ROLE IF EXISTS $role" 2>/dev/null; rm -rf "$tmp"; }
trap stop EXIT
dotnet build "$root/src/Oures.Api" -c Release -o "$tmp/app" -v q --nologo > "$tmp/build" || { cat "$tmp/build"; exit 1; }
createdb "$db"; PGDATABASE="$db" "$root/database/migrate.sh" > /dev/null
psql -X -q -d "$db" -c "CREATE ROLE $role LOGIN PASSWORD 'ci-only' IN ROLE oures_api"
export OURES_DB="host=${PGHOST:-/var/run/postgresql} port=${PGPORT:-5432} dbname=$db user=$role password=ci-only" OURES_JWT_KEY="$(head -c 48 /dev/urandom | base64 -w0)" OURES_FILES="$tmp/files" OURES_LOGIN_PER_MINUTE=500 ASPNETCORE_URLS="http://127.0.0.1:$port" Logging__LogLevel__Default=Warning
echo 'First-pass-2026' | dotnet "$tmp/app/Oures.Api.dll" create-admin admin > /dev/null
(cd "$tmp/app" && exec dotnet Oures.Api.dll) > "$tmp/log" 2>&1 & pid=$!
for _ in $(seq 60); do curl -fs "http://127.0.0.1:$port/health/ready" > /dev/null && break; sleep 0.5; done
status=0; PGDATABASE="$db" API="http://127.0.0.1:$port" node --test --test-reporter=spec "$root/tests/"*.test.mjs || status=$?
if grep -q 'fail:' "$tmp/log"; then echo "--- unexpected server errors"; grep -A12 'fail:' "$tmp/log" | head -60; status=1; fi
exit $status
