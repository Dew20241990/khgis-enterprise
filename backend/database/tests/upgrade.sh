#!/usr/bin/env bash
# Upgrades a database that already holds records (state of migration 0003, with weighbridge tickets): verified backup first,
# then the newer migrations, then a comparison of every earlier row with the backup restored beside it.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; root="$here/../../.."; db="oures_up_$$"; old="${db}_old"; tmp="$(mktemp -d)"
trap 'dropdb --if-exists --force "$db"; dropdb --if-exists --force "$old"; rm -rf "$tmp"' EXIT
export OURES_FILES="$tmp/files" BACKUP_DIR="$tmp/backups"; mkdir -p "$OURES_FILES" "$BACKUP_DIR" "$tmp/db/migrations"
cp "$here/../migrate.sh" "$tmp/db/"; cp "$here"/../migrations/000[123]_*.sql "$tmp/db/migrations/"
createdb "$db"; export PGDATABASE="$db"; q() { psql -wXqAt -v ON_ERROR_STOP=1 "$@"; }
"$tmp/db/migrate.sh" > /dev/null
q -f "$here/legacy.sql" > /dev/null
b="$(bash "$root/deploy/data.sh" before-migration "$here/../migrations" | tail -1)"
[[ -s "$b/database.dump" ]] && echo "PASS verified backup made before the migration"
[[ "$("$here/../migrate.sh" | grep -c '^applied')" == "$(ls "$here"/../migrations/*.sql | tail -n +4 | wc -l)" ]] && echo "PASS pending migrations applied to a database in use"
[[ "$(bash "$root/deploy/data.sh" before-migration "$here/../migrations")" == "no pending migration" ]] && echo "PASS no needless backup afterwards"
createdb "$old"; PGDATABASE="$old" OURES_FILES="$tmp/restored" bash "$root/deploy/data.sh" restore "$b" > /dev/null && echo "PASS the backup restores the state before the migration"
# Every column that existed before must hold the same value in every row.
bad=0; for t in $(q -d "$old" -c "SELECT schemaname||'.'||tablename FROM pg_tables WHERE schemaname IN ('auth','geo','ops') ORDER BY 1"); do
  cols="$(q -d "$old" -c "SELECT string_agg(quote_ident(column_name), ',' ORDER BY column_name) FROM information_schema.columns WHERE table_schema||'.'||table_name = '$t' AND column_name NOT IN ('updated_at')")"
  q -d "$old" -c "SELECT row($cols)::text FROM $t ORDER BY 1" > "$tmp/a"; q -d "$db" -c "SELECT row($cols)::text FROM $t ORDER BY 1" > "$tmp/b"
  # Rows may be added (new roles, counters), never lost or changed. Numbers keep their value whatever their precision.
  norm() { sed -E 's/([0-9]\.[0-9]*[1-9])0+([,)])/\1\2/g; s/([0-9])\.0+([,)])/\1\2/g' "$1" | sort; }
  [[ "$t" == ops.counters ]] && continue
  lost="$(comm -23 <(norm "$tmp/a") <(norm "$tmp/b"))"; [[ -z "$lost" ]] || { echo "FAILED $t: $lost"; bad=1; }
done; [[ $bad == 0 ]] && echo "PASS every earlier row kept its values" || exit 1
[[ "$(q -c "SELECT string_agg(kind||':'||(doc->>'quantityKg')::numeric::float||':'||(doc->>'ref' <> ''), ' ' ORDER BY kind) FROM api.waste JOIN ops.waste_records w ON w.id::text = waste.id")" == "ESTIMATED:3000:true WEIGHBRIDGE:5420:true" ]] && echo "PASS past quantities, with their tickets, are still readable" || exit 1
