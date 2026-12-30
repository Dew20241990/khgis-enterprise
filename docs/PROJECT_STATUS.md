# Project status — 2026-12-30, branch `feature/oures-geomanager`

Phases 4 (manual waste), 2 (map editing, Arabic interface) and the map analysis are done. Phase 3 (phone tracking) is complete on the server and in the browser; **its Android application has never run on a phone**. `main` was not changed.

| Check | Result on this version |
|---|---|
| `npm run verify` | types, lint, 323 tests, production build: pass |
| `backend/database/tests/run.sh` | 78 of 78 on PostgreSQL 16 / PostGIS 3.4 |
| `backend/database/tests/upgrade.sh` | 6 of 6: verified backup, migration of a database with older records, restore, comparison |
| `backend/tests/run.sh` | 68 of 68 on a real database |
| `npm run e2e` | 48 of 48 in Chrome |
| `android/tests/run.sh` | 10 of 10: the phone's queue and synchronisation against the real server, on a computer |
| `android/offline/build.sh` | Test APK built, signed, signature verified. Not installed on any phone |
| Accessibility scan (axe-core, WCAG 2.2 A and AA) | No violation on 25 Arabic screens, desktop and phone. An automatic scan finds only part of the problems |

The browser run uses eight accounts, a phone, connection cuts and a server stop, then opens 25 screens in three languages and three sizes and looks for cut text, overflow and untranslated words.

## Implemented and verified in the browser, down to the database

- Everything of the first version: accounts, people, fleet, sectors, assignment, tours to closure, photographs, containers with QR, lighting repairs, work orders, offline work, reports.
- **Manual waste:** kg or tonnes, with or without a tour, repeated entry questioned, approval, correction approved by another person, configurable categories.
- **Main map:** drawing a polygon, a street and a route; adding and moving a lighting pole and a container; changing a shape corner by corner with undo; editing details; archive, restore, delete; persistence after reload; a second authorised account; refusal of an unauthorised account in the screen and in the API; GeoJSON export, trial and import; rights per layer; adding a background.
- **Phone tracking, server side and screens:** session, batches, duplicates, late positions, live state, history with stops and gaps, list of consultations, refusals.
- **Cartography:** reliability of each record, reference map with its measured error, names in Arabic and French, road classes and pictograms, import of 18 roads and 20 boundaries with preview, printed sheets A4 and A3.
- **Visual revision:** grouped menu, dashboard, map workspace, sign-in, type sizes. No change to the database or the API. Compared with the earlier screens at three sizes.
- **Interface:** Arabic fonts in four weights served by the application, language change without losing the page, dialogs with the keyboard alone, narrow menu.

## Implemented, not fully verified

| Function | What is missing |
|---|---|
| Android application: screen, permissions, background, locked screen, restart, makers' battery savers | Needs real phones. Checklist in [MOBILE_TRACKING](MOBILE_TRACKING.md#device-test) |
| Normal Android build with Gradle | Google's servers are blocked in the build environment |
| Printed maps | Checked as PDF; not on a printer |
| Satellite, hybrid and streets backgrounds | Blocked in the build environment: only the records were seen. Licences are not confirmed |
| On the main map: changing a sector's or commune's shape, unloading centre, archiving a container, reuse of an earlier shape | Server side tested; not run in the browser |
| KML, KMZ and Shapefile on the main map | Same reader as the sector screen; only GeoJSON was imported end to end. Shapefile not tested |
| Editing on a touch screen | Layout checked at phone size; dragging was tested with a mouse only |
| Screen readers | Not tested with a real one |
| Docker installation with HTTPS | Never run: images cannot be downloaded in the build environment |
| Phones and camera scanning | Chrome's phone mode only |
| Sector split and merge, container replacement, temporary replacement, recurring plans, role editing | Server side tested; screens open without error but their forms were not run through |
| Load | 1,000 containers registered in parallel at database level; no test with many simultaneous users |

## Not available

- Tracking by a device fixed in the vehicle: no device, no protocol, no receiving service.
- Automatic deletion of old routes: the period must be decided by the institution.
- Georeferenced town plan of Khenchela: see [CARTOGRAPHY](CARTOGRAPHY.md). Official periodic reports (phase 5).
- Bulk import of employees and vehicles from Excel.
- Map background without Internet. SMS and e-mail notifications. Two-factor sign-in.

## Needed from the institution

1. Official commune boundaries. A file from OpenStreetMap is ready to import, marked unverified; it is not an official act.
2. Confirmation of the daïra of the 21 communes from the official text (shown as "to be confirmed").
3. Real registers, a server, and a first trial team.
4. The provider of the map background, with its licence.
5. The official waste categories (five provisional ones are supplied) and the templates of the daily, weekly, monthly and annual reports.
6. Two phones of different makers for the device test, and the period for keeping routes.
7. A flat scan of the INCT town plan, ground points, and the INCT's permission.

## Decision to know

EF Core was requested but could not be installed (`api.nuget.org` blocked). The API reaches PostgreSQL through its own client library instead. See [BACKEND_ARCHITECTURE](BACKEND_ARCHITECTURE.md).
