# Project status — 2026-12-29, branch `feature/oures-geomanager`

## Implemented and verified

| Item | Evidence |
|---|---|
| Central database: schema, reference data, migration runner | `backend/database/tests/run.sh`: 52 checks passed on PostgreSQL 16 / PostGIS 3.4.2, including concurrent access and backup/restore |
| Rules of sectors, assignments, tours, containers/QR, evidence, lighting, green spaces, fleet, GPS (TypeScript, `src/ops`) | 47 automated tests. **Not connected to any screen yet** |
| Official branding, demo-data banner and badge | 4 language/size combinations × 6 pages in Chrome: correct direction, no overflow, no page error |

`npm run verify`: typecheck, lint, 289 tests, production build — all pass.

## Not started

ASP.NET Core API, authentication server, file storage, frontend connection to the API, screens of the new modules (sector editor, tours, QR labels, field application, reports), offline field mode, Docker Compose, HTTPS and backup scripts.

**Blocker:** the build environment cannot reach `api.nuget.org`, which supplies Entity Framework Core and the PostgreSQL driver.

## Known limits

- The application still shows only sample data. No real record can be entered yet, and nothing is shared between users.
- Demo sign-in is client-side and is not security.
- Requires hardware: GPS devices, printed labels, containers. Requires official data: commune boundaries, confirmation of daïra membership.

## Next

1. Domain, EF Core mapping and authentication. 2. Geography, sectors, people, vehicles. 3. Tours, points, containers, QR. 4. Lighting, green spaces, work orders. 5. Evidence and field application. 6. LAN deployment, backup and end-to-end tests.
