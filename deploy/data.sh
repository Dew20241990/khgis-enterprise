#!/usr/bin/env bash
# backup            database, then files, into $BACKUP_DIR/<time>/, with checksums; keeps the newest $KEEP
# verify <folder>   checksums, a readable dump, and that every file known to the database is in the archive
# restore <folder>  into an EMPTY database and an EMPTY files folder; refuses otherwise
# before-migration <folder of .sql files>   a verified backup, only when a migration is pending on a database already in use
# Uses the standard PG* variables, $OURES_FILES and $BACKUP_DIR.
set -euo pipefail
: "${OURES_FILES:?}" "${BACKUP_DIR:?}"
q() { psql -X -qAt -v ON_ERROR_STOP=1 "$@"; }
case "${1:-}" in
  backup)
    t="$(date +%Y%m%d-%H%M%S)"; w="$BACKUP_DIR/.$t"; mkdir -p "$w"; trap 'rm -rf "$w"' EXIT
    # Files are never modified once written. Taking the database first guarantees that each file it names is in the archive.
    pg_dump -Fc -f "$w/database.dump"
    q -c "SELECT encode(sha256,'hex') || '  ' || storage_key FROM ops.files ORDER BY storage_key" > "$w/files.list"
    tar -C "$OURES_FILES" --exclude='*.tmp' --exclude=.health -czf "$w/files.tar.gz" .
    q -c "SELECT string_agg(version, ' ' ORDER BY version) FROM public.schema_migrations" > "$w/schema"
    (cd "$w" && sha256sum database.dump files.list files.tar.gz schema > SHA256SUMS)
    bash "$0" verify "$w" > /dev/null
    mv "$w" "$BACKUP_DIR/$t"; trap - EXIT
    find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20*' | sort -r | tail -n +"$(( ${KEEP:-30} + 1 ))" | xargs -r rm -rf
    echo "$BACKUP_DIR/$t" ;;
  before-migration)
    dir="${2:?folder of migrations}"
    [[ "$(q -c "SELECT to_regclass('public.schema_migrations') IS NOT NULL")" == t ]] || { echo "new database: no backup needed"; exit 0; }
    pending=""; for f in "$dir"/*.sql; do v="$(basename "$f" .sql)"; [[ -n "$(q -c "SELECT 1 FROM public.schema_migrations WHERE version = '$v'")" ]] || pending="$pending $v"; done
    [[ -n "$pending" ]] || { echo "no pending migration"; exit 0; }
    mkdir -p "$OURES_FILES"; echo "pending:$pending"; bash "$0" backup ;;
  verify)
    d="${2:?folder}"; (cd "$d" && sha256sum --quiet -c SHA256SUMS); pg_restore -l "$d/database.dump" > /dev/null
    x="$(mktemp -d)"; tar -C "$x" -xzf "$d/files.tar.gz"; r=0
    if [[ -s "$d/files.list" ]]; then (cd "$x" && sha256sum --quiet -c "$(realpath "$d")/files.list") || r=1; fi
    rm -rf "$x"; [[ $r = 0 ]] || { echo "ERROR: a file is missing or damaged" >&2; exit 1; }
    echo "verified $d" ;;
  restore)
    d="${2:?folder}"; bash "$0" verify "$d"
    [[ "$(q -c "SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema','tiger','tiger_data','topology') AND tablename <> 'spatial_ref_sys'")" = 0 ]] || { echo "ERROR: the target database is not empty" >&2; exit 1; }
    mkdir -p "$OURES_FILES"; [[ -z "$(find "$OURES_FILES" -type f ! -name .health -print -quit)" ]] || { echo "ERROR: the target files folder is not empty" >&2; exit 1; }
    q -c "SELECT 'CREATE ROLE oures_api NOLOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='oures_api')" | q -f -
    # Extensions of the stock PostGIS image exist already; those entries are left out.
    l="$(mktemp)"; pg_restore -l "$d/database.dump" | grep -vE ' (EXTENSION|COMMENT - EXTENSION) ' > "$l"
    q -c 'CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS btree_gist' > /dev/null
    pg_restore --exit-on-error --single-transaction --no-owner -L "$l" -d "$PGDATABASE" "$d/database.dump"; rm -f "$l"
    tar -C "$OURES_FILES" -xzf "$d/files.tar.gz"
    echo "restored $d" ;;
  *) sed -n '2,7p' "$0"; exit 2 ;;
esac
