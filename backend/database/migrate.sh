#!/usr/bin/env bash
# Applies pending migrations in order, each in one transaction, and refuses a file changed after it was applied.
# Connection: the standard libpq variables (PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD or ~/.pgpass).
set -euo pipefail
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/migrations"
q() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }
q -c "SET client_min_messages=warning; CREATE TABLE IF NOT EXISTS public.schema_migrations (version text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())"
for f in "$dir"/*.sql; do
  v="$(basename "$f" .sql)"; sum="$(sha256sum "$f" | cut -d' ' -f1)"
  known="$(q -Atc "SELECT sha256 FROM public.schema_migrations WHERE version = '$v'")"
  if [[ -n "$known" ]]; then
    [[ "$known" == "$sum" ]] || { echo "ERROR: $v was modified after it was applied" >&2; exit 1; }
    echo "ok       $v"; continue
  fi
  { echo "SELECT pg_advisory_xact_lock(4040);"; cat "$f"; echo "INSERT INTO public.schema_migrations (version, sha256) VALUES ('$v', '$sum');"; } | q -1 -o /dev/null -f -
  echo "applied  $v"
done
