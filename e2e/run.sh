#!/usr/bin/env bash
# Serves the built interface and the API on a throwaway database, then drives Chrome through the real work of several accounts.
# Needs what backend/tests/run.sh needs, a Chrome (CHROME=/path) and a finished `npm run build`.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; db="oures_e2e_$$"; role="${db}_login"; tmp="$(mktemp -d)"; port="${PORT:-5089}"
stop() { [[ -f "$tmp/pid" ]] && kill "$(cat "$tmp/pid")" 2>/dev/null; sleep 0.5; dropdb --if-exists --force "$db" 2>/dev/null; psql -wXqd postgres -c "DROP ROLE IF EXISTS $role" 2>/dev/null; rm -rf "$tmp"; }
trap stop EXIT
dotnet build "$root/backend/src/Oures.Api" -c Release -o "$tmp/app" -v q --nologo > "$tmp/build" || { cat "$tmp/build"; exit 1; }
createdb "$db"; PGDATABASE="$db" "$root/backend/database/migrate.sh" > /dev/null
psql -wXqd "$db" -c "CREATE ROLE $role LOGIN PASSWORD 'ci-only' IN ROLE oures_api"
export OURES_DB="host=${PGHOST:-/var/run/postgresql} port=${PGPORT:-5432} dbname=$db user=$role password=ci-only" OURES_JWT_KEY="$(head -c 48 /dev/urandom | base64 -w0)" OURES_FILES="$tmp/files" OURES_WEB_ROOT="$root/dist" ASPNETCORE_URLS="http://127.0.0.1:$port" Logging__LogLevel__Default=Warning OURES_LOGIN_PER_MINUTE=200
echo 'First-pass-2026' | dotnet "$tmp/app/Oures.Api.dll" create-admin admin > /dev/null
cat > "$tmp/start.sh" <<S
cd "$tmp/app"; nohup dotnet Oures.Api.dll >> "$tmp/log" 2>&1 & echo \$! > "$tmp/pid"
for _ in \$(seq 60); do curl -fs --noproxy 127.0.0.1 http://127.0.0.1:$port/health/ready > /dev/null && exit 0; sleep 0.5; done; exit 1
S
bash "$tmp/start.sh"
URL="http://127.0.0.1:$port/" START="$tmp/start.sh" PID="$tmp/pid" SHOTS="${SHOTS:-$tmp}" node "$root/e2e/flow.mjs"
if grep -q 'fail:' "$tmp/log"; then grep -A12 'fail:' "$tmp/log" | head -40; exit 1; fi
