#!/usr/bin/env bash
# Tests the phone's queue, API client and synchronisation on a computer: a real SQLite file, the real API, a real PostGIS
# database, and a connection that is cut on purpose. It does not test Android itself (service, permissions, locked screen).
# Needs what backend/tests/run.sh needs, plus a JDK and junit4, sqlite-jdbc and org.json jars (Ubuntu: junit4 libxerial-sqlite-jdbc-java libandroid-json-org-java).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; root="$here/.."; db="oures_phone_$$"; role="${db}_login"; tmp="$(mktemp -d)"; port="${PORT:-5090}"; jars="${JARS:-/usr/share/java}"
stop() { [[ -n "${pid:-}" ]] && kill "$pid" 2>/dev/null && wait "$pid" 2>/dev/null; dropdb --if-exists --force "$db" 2>/dev/null; psql -wXqd postgres -c "DROP ROLE IF EXISTS $role" 2>/dev/null; rm -rf "$tmp"; }
trap stop EXIT
dotnet build "$root/backend/src/Oures.Api" -c Release -o "$tmp/app" -v q --nologo > "$tmp/build" || { cat "$tmp/build"; exit 1; }
createdb "$db"; export PGDATABASE="$db"; "$root/backend/database/migrate.sh" > /dev/null; psql -wXqc "CREATE ROLE $role LOGIN PASSWORD 'ci-only' IN ROLE oures_api"
export OURES_DB="host=${PGHOST:-/var/run/postgresql} port=${PGPORT:-5432} dbname=$db user=$role password=ci-only" OURES_JWT_KEY="$(head -c 48 /dev/urandom | base64 -w0)" OURES_FILES="$tmp/files" ASPNETCORE_URLS="http://127.0.0.1:$port" Logging__LogLevel__Default=Warning
echo 'First-pass-2026' | dotnet "$tmp/app/Oures.Api.dll" create-admin admin > /dev/null
(cd "$tmp/app"; exec dotnet Oures.Api.dll > "$tmp/log" 2>&1) & pid=$!
for _ in $(seq 60); do curl -fs --noproxy 127.0.0.1 "http://127.0.0.1:$port/health/ready" > /dev/null && break; sleep 0.5; done
export OURES_TEST_PORT="$port" OURES_TEST_USER=wheel OURES_TEST_PASSWORD='Str0ng-test-pass!'
API="http://127.0.0.1:$port" node "$here/tests/seed.mjs"
cp="$jars/junit4.jar:$jars/hamcrest-core.jar:$jars/xerial-sqlite-jdbc.jar:$jars/slf4j-api.jar:$jars/json-android.jar"
mkdir "$tmp/classes"; javac -nowarn --release 11 -encoding UTF-8 -cp "$cp" -d "$tmp/classes" "$here"/app/src/main/java/dz/oures/tracking/core/*.java "$here"/app/src/test/java/dz/oures/tracking/core/*.java
java -Dsun.net.http.retryPost=false -cp "$tmp/classes:$cp" org.junit.runner.JUnitCore dz.oures.tracking.core.QueueTest dz.oures.tracking.core.LiveServerTest
