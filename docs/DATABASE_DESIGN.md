# Database design

PostgreSQL 16 + PostGIS 3.4. 46 tables in four schemas, plus `public.schema_migrations`.

| Schema | Tables |
|---|---|
| `auth` | users, roles, permissions, role_permissions, user_roles, refresh_tokens |
| `geo` | dairas, communes, commune_boundaries |
| `ops` | employees, teams, team_members, sectors, sector_parents, sector_versions, sector_assignments, assignment_employees, assignment_equipment, vehicles, gps_devices, vehicle_positions, fuel_records, equipment, collection_points, containers, lighting_assets, green_spaces, qr_codes, collection_tours, tour_members, tour_points, tour_exceptions, weighbridge_records, waste_records, work_orders, maintenance_records, maintenance_plans, interventions, intervention_evidence, files, notifications, idempotency_keys, three `*_transitions` tables |
| `audit` | log |

**Coordinates:** WGS 84 (EPSG:4326), longitude first. Areas are computed on the ellipsoid.

## Rules enforced by the database

- **Sectors:** valid geometry only; overlaps above 5 m² refused unless accepted; every boundary change needs a reason and archives the previous boundary.
- **Assignments:** one permanent and one temporary team per sector and activity on any day; a team only takes its own activity.
- **Tours:** fixed order of statuses; one running tour per truck and per driver; no completion without an operation, no verification without unloading, no second closure.
- **Quantities:** estimated, measured and weighbridge are separate; a confirmed weight exists only as gross − tare of a unique ticket.
- **Containers:** never `INSTALLED` or `ACTIVE` without distribution date, installation date and position; numbers are never reused.
- **GPS:** never `CONNECTED` without a device whose telemetry was verified; manual, phone and device positions are separate sources.
- **Evidence:** before and after images must differ; nobody approves their own submission.
- **History:** operational records cannot be deleted; the audit journal cannot be changed.

## Not verified data

Commune-to-daïra membership is stored as `PENDING`: it follows published lists, not a reading of Décret exécutif 91-306. No commune boundary is supplied; `geo.commune_boundaries` receives them by import, with source and importer.

## Limits

- Overlapping working hours of employees and vehicles between assignments are not checked by the database; the API must do it (rule and tests exist in `src/ops/services/assignments.ts`).
- The target of a `maintenance_plans` row is not a foreign key; the API must check it.

## Commands

```bash
export PGHOST=… PGUSER=… PGDATABASE=…      # password through ~/.pgpass or PGPASSWORD
backend/database/migrate.sh                # apply pending migrations
backend/database/tests/run.sh              # full test on a throwaway database
```
