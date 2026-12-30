# Database design

PostgreSQL 16 + PostGIS 3.4. 57 tables in four schemas, plus `public.schema_migrations`.

| Schema | Tables |
|---|---|
| `auth` | users, roles, permissions, role_permissions, user_roles, refresh_tokens |
| `geo` | dairas, communes, commune_boundaries |
| `ops` | employees, teams, team_members, sectors, sector_parents, sector_versions, sector_assignments, assignment_employees, assignment_equipment, vehicles, gps_devices, vehicle_positions, fuel_records, equipment, neighborhoods, streets, routes, map_assets, geometry_history, map_layers, map_providers, collection_points, containers, lighting_assets, green_spaces, qr_codes, collection_tours, tour_members, tour_points, tour_exceptions, weighbridge_records (past records only), waste_records, waste_corrections, waste_categories, unloading_centers, work_orders, maintenance_records, maintenance_plans, interventions, intervention_evidence, files, notifications, idempotency_keys, three `*_transitions` tables |
| `audit` | log |

**Coordinates:** WGS 84 (EPSG:4326), longitude first. Areas are computed on the ellipsoid.

## Rules enforced by the database

- **Sectors:** valid geometry only; overlaps above 5 m² refused unless accepted; every boundary change needs a reason and archives the previous boundary.
- **Assignments:** one permanent and one temporary team per sector and activity on any day; a team only takes its own activity.
- **Tours:** fixed order of statuses; one running tour per truck and per driver; no completion without an operation, no verification without unloading, no second closure.
- **Quantities:** typed by authorised employees, in kg or tonnes, with one generated weight in kg. An approved record changes only through a correction approved by someone else. Weighbridge tickets are refused; past ones stay readable.
- **Containers:** never `INSTALLED` or `ACTIVE` without distribution date, installation date and position; numbers are never reused.
- **GPS:** never `CONNECTED` without a device whose telemetry was verified; manual, phone and device positions are separate sources.
- **Evidence:** before and after images must differ; nobody approves their own submission.
- **Map:** every change of position or shape keeps the earlier one in `geometry_history`. Archived records cannot receive new work. A record in use cannot be deleted.
- **Reliability:** one line per record in `feature_quality`; official needs a reference and an author, and a change of shape removes it. `reference_maps` needs three control points and errors.
- **Phone tracks:** a position is identified by session and number, cannot be changed, and keeps the phone's time and the time of receipt. Consultations are written in `tracking_access`.
- **History:** operational records cannot be deleted; the audit journal cannot be changed.

## Not verified data

Commune-to-daïra membership is stored as `PENDING`: it follows published lists, not a reading of Décret exécutif 91-306. No official commune boundary is available; `geo.commune_boundaries` receives them by import, with source and importer.

## Limits

- Overlapping working hours and the target of a maintenance plan are checked by the API (function `ops.shifts_clash`, module `Order`), not by a table constraint.

## Commands

```bash
export PGHOST=… PGUSER=… PGDATABASE=…      # password through ~/.pgpass or PGPASSWORD
backend/database/migrate.sh                # apply pending migrations
backend/database/tests/run.sh              # full test on a throwaway database
```
