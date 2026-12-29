#!/usr/bin/env bash
# Creates a throwaway database, migrates it, tests the rules, concurrency, spatial indexes and backup/restore, then drops it.
# Needs a PostgreSQL 16 server with PostGIS and a role allowed to create databases (PGHOST, PGUSER, PGPASSWORD).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; db="oures_ci_$$"; copy="${db}_restored"; tmp="$(mktemp -d)"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$copy" 2>/dev/null; rm -rf "$tmp"' EXIT
createdb "$db"; export PGDATABASE="$db"
"$here/../migrate.sh" > /dev/null
[[ "$("$here/../migrate.sh" | grep -c '^ok ')" -ge 2 ]] && echo "PASS migrations are applied once"
psql -X -o /dev/null -f "$here/rules.sql" 2>&1 | tee "$tmp/rules" | sed -n 's/.*NOTICE:  PASS/PASS/p' || true
grep -qE 'FAILED|ERROR' "$tmp/rules" && { grep -E 'FAILED|ERROR' "$tmp/rules"; exit 1; }
q() { psql -X -qAt -v ON_ERROR_STOP=1 "$@"; }

# Two dispatchers start two tours with the same truck at the same moment: exactly one may succeed.
q <<'S'
INSERT INTO ops.employees (id,code,name_ar,function) VALUES ('00000000-0000-0000-0000-000000000001','E1','a','driver');
BEGIN; INSERT INTO ops.teams (id,code,name_ar,activity,leader_id) VALUES ('00000000-0000-0000-0000-000000000002','T1','t','cleanliness','00000000-0000-0000-0000-000000000001');
INSERT INTO ops.team_members (team_id,employee_id) VALUES ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001'); COMMIT;
INSERT INTO ops.sectors (id,code,name_ar,commune_id,geom,source) VALUES ('00000000-0000-0000-0000-000000000003','S1','s','khenchela',ST_Multi(ST_MakeEnvelope(7,35,7.01,35.01,4326)),'t');
INSERT INTO ops.vehicles (id,code,registration,type) VALUES ('00000000-0000-0000-0000-000000000004','V1','1','tipper');
INSERT INTO ops.collection_tours (ref,day,sector_id,sector_code,sector_version,planned_departure,status,vehicle_id,driver_id,team_id,leader_id)
SELECT 'R'||n,'2026-01-01','00000000-0000-0000-0000-000000000003','S1',1,'06:00','ASSIGNED','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001' FROM generate_series(1,2) n;
S
for n in 1 2; do (q -c "BEGIN; UPDATE ops.collection_tours SET status='IN_PROGRESS', actual_departure=now() WHERE ref='R$n'; SELECT pg_sleep(0.4); COMMIT" > "$tmp/c$n" 2>&1 || true) & done; wait
[[ "$(q -c "SELECT count(*) FROM ops.collection_tours WHERE status='IN_PROGRESS'")" == 1 ]] && grep -qh tour_vehicle_busy "$tmp"/c? && echo "PASS concurrent start of one truck: one accepted, one refused"
# Two people draw overlapping sectors at the same moment.
for n in 1 2; do (q -c "BEGIN; INSERT INTO ops.sectors (code,name_ar,commune_id,geom,source) VALUES ('C$n','c','babar',ST_Multi(ST_MakeEnvelope(7.5+0.00$n,35,7.51,35.01,4326)),'t'); SELECT pg_sleep(0.4); COMMIT" > "$tmp/d$n" 2>&1 || true) & done; wait
[[ "$(q -c "SELECT count(*) FROM ops.sectors WHERE commune_id='babar'")" == 1 ]] && grep -qh GEOM_OVERLAP "$tmp"/d? && echo "PASS concurrent overlapping sectors: one accepted, one refused"
# Container numbers stay unique under parallel registration.
for n in 1 2 3 4; do q -c "INSERT INTO ops.containers (type,capacity_l,material,commune_id) SELECT 'other',100,'other','babar' FROM generate_series(1,250)" & done; wait
[[ "$(q -c "SELECT count(DISTINCT code) FROM ops.containers")" == 1000 ]] && echo "PASS 1000 containers registered in parallel, 1000 distinct codes"
# The map's bounding-box search uses the spatial index.
q -c "INSERT INTO ops.collection_points (code,type,name_ar,commune_id,geom,location_source) SELECT 'P'||n,'public_point','p','babar',ST_SetSRID(ST_Point(7+random()*0.5,35+random()*0.5),4326),'MANUAL' FROM generate_series(1,20000) n; ANALYZE ops.collection_points"
q -c "EXPLAIN SELECT id FROM ops.collection_points WHERE geom && ST_MakeEnvelope(7.1,35.1,7.11,35.11,4326)" | grep -q points_geom_ix && echo "PASS bounding-box search uses the spatial index"
# Backup and restore.
pg_dump -Fc "$db" > "$tmp/b.dump"; createdb "$copy"; pg_restore --exit-on-error -d "$copy" "$tmp/b.dump"
sum() { psql -X -qAt -d "$1" -c "SELECT count(*), md5(string_agg(code||status||coalesce(ST_AsEWKT(geom),''), '|' ORDER BY code)) FROM ops.collection_points" -c "SELECT count(*), sum(area_m2) FROM ops.sectors"; }
[[ "$(sum "$db")" == "$(sum "$copy")" ]] && echo "PASS backup restored into a new database with identical content"
