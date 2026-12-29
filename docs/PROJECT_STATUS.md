# Project status — 2026-12-29, branch `feature/oures-geomanager`

The institutional application, the API and the database work together. `main` was not changed.

| Check | Result |
|---|---|
| `npm run verify` | types, lint, 304 tests, production build: pass |
| `backend/database/tests/run.sh` | 52 of 52 on PostgreSQL 16 / PostGIS 3.4 |
| `backend/tests/run.sh` | 36 of 36 on a real database |
| `npm run e2e` | 21 of 21 in Chrome: four accounts, a phone, connection cuts, server stop, 23 screens in three languages and two sizes |

## Implemented and verified in the browser, down to the database

Sign-in and forced password change · employees, teams, vehicles, accounts, fuel · sector drawing · team assignment · collection points · tour from planning to closure without QR · weighbridge ticket · before and after photographs, phone position · containers from batch registration to service · QR generation and A4 labels (12 of 12 printed codes decoded) · lamp fault from report to closure, which updates the lamp's condition · work kept on the phone without connection and sent once · offline start · dashboard, map, reports with Excel and PDF, audit journal · refusal of administration to a field worker, also by the API.

## Implemented, not fully verified

| Function | What is missing |
|---|---|
| Docker installation with HTTPS | Never run: container images cannot be downloaded in the build environment. Configuration checked, parts tested outside containers |
| Camera scanning | Typed codes tested; a real phone camera was not |
| Phones | Chrome's phone mode only; no physical Android or iPhone |
| Sector split, merge, boundary change, uncovered areas; boundary import; container replacement; temporary team replacement; recurring plans; incidents; green spaces; role editing; password reset | Server side tested; screens open without error but their forms were not driven by the browser test |
| Shapefile import | Not tested. GeoJSON, KML and KMZ reading tested on small samples |
| Map background | Blocked in the build environment; only records were seen on the map |
| Load | 1,000 containers registered in parallel at database level; no test with many simultaneous users |

## Not available

- Live vehicle tracking: no device, no protocol, no receiving service. Positions are entered by hand and labelled so.
- Bulk import of employees, vehicles, lamps and points from Excel.
- Map background without Internet. SMS and e-mail notifications. Two-factor sign-in.

## Needed from the institution

1. Official commune boundaries. None was invented; the map stays without them until import.
2. Confirmation of the daïra of the 21 communes from the official text (shown as "to be confirmed").
3. Real registers, a server, and a first trial team.

## Decision to know

EF Core was requested but could not be installed (`api.nuget.org` blocked). The API reaches PostgreSQL through its own client library instead. See [BACKEND_ARCHITECTURE](BACKEND_ARCHITECTURE.md).
