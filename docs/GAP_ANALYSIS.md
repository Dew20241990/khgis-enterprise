# Phase 1: audit and implementation plan

2026-12-30, commit `55a0050`. Compared with the implementation brief of the same day. No application code or database was changed in this phase.

## Starting point

React 18 / TypeScript / Leaflet interface; ASP.NET Core 10 API; PostgreSQL 16 with PostGIS 3.4 (already part of the schema and of the installation); sessions, roles and audit in the API; offline queue in the browser. No institutional installation exists yet, so there are no real records to migrate. Migrations will still preserve existing rows.

## Progress

| Phase | State |
|---|---|
| 4. Manual waste | **Done** on 2026-12-30: migration `0004`, API, screens, tests |
| 2. GIS and interface | **Done** on 2026-12-30: migration `0005`, map editor, Arabic typography, tests. Details below |
| 3. Mobile GPS | Server, screens and Android code done on 2026-12-30: migration `0006`. **Test on phones still to be done** |
| Maps of Khenchela | **Done** on 2026-12-30: migration `0007`, [CARTOGRAPHY](CARTOGRAPHY.md). Town plan not georeferenced |
| 5. Reports | Letterhead planned; contents wait for the official templates |

## Phase 2 as built

**Backup.** There is no institutional database yet, so none was changed. `backend/database/tests/upgrade.sh` builds a database with older records, makes and verifies the backup, applies the new migrations, restores the backup elsewhere and compares every row. The installation does the same before each migration (service `migrate` in `deploy/compose.yaml`).

| Brief | Built | Still missing |
|---|---|---|
| Base maps | Streets, satellite and hybrid entries kept in the database; the institution adds, hides or replaces them and records its licence | Licences are not confirmed. No provider was seen from the build environment |
| Layers | 16 layers in four groups, with symbol, count, legend by status, search, filters, and a list of roles per layer applied by the server | |
| Editing on the main map | Draw, reshape, move, edit details, archive, restore, delete (separate right). Commune boundaries, sectors, neighbourhoods and districts, streets, routes, collection points, black spots, containers, lighting poles, green spaces, other assets, unloading centres | Daïra and wilaya outlines are not drawn: they are the union of commune boundaries, shown when all of them exist |
| Import and export | Trial check, then import of all or only the valid shapes; GeoJSON export of 13 kinds of record | Containers are not imported (each needs its number and state); sectors and communes keep their own import screens |
| Traceability | Author, time and reason; earlier shapes kept and reusable; journal | |

Deliberate choices: no drawing plug-in was added, the editor uses Leaflet's own markers; a record used elsewhere cannot be deleted, only archived; archiving a sector makes it inactive, archiving a container retires it.

**Interface.** Fonts were requested from Google's servers, so Arabic fell back to a system font on a closed network. They are now files of the application. See [DESIGN_SYSTEM](DESIGN_SYSTEM.md).

## Phase 3 and cartography as built

| Brief | Built | Still missing |
|---|---|---|
| Phone sessions | Start, positions in batches, end, closing by the office; no duplicate, nothing discarded silently | Test with real phones |
| Dashboard | Live state, driver, vehicle, tour, history with stops and gaps, filters, consultations recorded | Retention period |
| Georeferencing | Wilaya sheet with 20 points and measured errors | Town plan: scan, points, permission |
| Reliability | Four states per record, promotion reserved to a right | Official sources |
| Labels, legend, print | Arabic, French or both; pictograms; A4 and A3 | Test on a printer |

## Gap analysis before these phases

| Brief | State | What exists | What is missing |
|---|---|---|---|
| 4.1 Base maps | Partial | Streets (OpenStreetMap) and satellite (Esri World Imagery), with attribution | Hybrid; choice of provider by the institution (addresses are written in `src/lib/basemaps.ts`); confirmation of the provider's terms for institutional use |
| 4.2 Layers | Partial | 11 layers with show/hide, search, filters, colours and details | Neighbourhoods, streets, administrative districts, other assets; per-layer legend and counts; per-layer permission |
| 4.3 Editing | **Mostly missing** | Sectors: draw, reshape, split, merge. Green spaces: draw a boundary. Both on separate screens | The main map only displays. No drawing of streets, neighbourhoods or routes; no placing or moving of points on the map; no archive |
| 4.3 Import and export | Partial | Sectors and communes from GeoJSON, KML, KMZ, Shapefile | Import for other layers; any GeoJSON export |
| 4.4 Persistence | Done for existing types | Stored in PostGIS, checked by the server, permissions enforced | The same for the new types |
| 5 Mobile GPS | **Missing** | The table accepts the source `MOBILE_GPS`; field work records one position per operation | Sessions, point collection, sending in batches, duplicate prevention, live display, history, stops, access log |
| 5.4 Android background | **Missing** | Web application only | A web page stops recording when the screen is locked. An Android application is needed |
| 6 Manual waste | **Conflicts with the brief** | Quantities attached to a tour, with a weighbridge ticket form | Removal of the weighbridge from use; entry without a tour; reference, time, vehicle, driver, commune, sector, category, notes; kg; configurable categories; correction with approval |
| 7 Reports | Partial | 12 operational tables, PDF by the browser, Excel | Letterhead, the four periods, approval steps, stored history. **Content not supplied, see below** |
| 8 Fleet | Mostly done | Vehicles, crews, tours, fuel, maintenance orders | Distance from phone GPS, shown only when the track is complete enough |
| 9 Lighting | Mostly done | Poles, faults, repair to closure, photographs | Street; pole condition separate from lamp condition |
| 10 Green spaces | Mostly done | Areas, maintenance, irrigation, black spots, photographs | Trees and planting areas |
| 11 AI cameras | Preparation only | None | A documented interface for later events. No detection |
| 12 Roles | Partial | 10 roles, editable permissions, checked by the server | Fleet manager, waste manager, lighting manager, data entry officer; permissions for editing the map, viewing tracks, correcting waste, approving reports |

## The supplied document

`نموذج.docx` is the institution's **letterhead**. Its body is empty: it has no section, table, field or calculation, and names no period. The daily, weekly, monthly and annual templates are therefore still to be supplied, and none will be invented.

What it does define, and will be reproduced:

| Element | Value |
|---|---|
| Page | A4 portrait, black frame with rounded corners. Margins: top 62 mm, bottom 5 mm, left 15 mm, right 20 mm |
| First line | الجمهوريــة الجزائريــة الديمقراطيــة الشعبيــة |
| Right | ولاية خنشلة / المؤسسة العمومية الولائية / للنظافة و الانارة و المساحات الخضراء |
| Left | Wilaya de Khenchela / Etablissement Public de Wilaya / de la Propreté, De l'Éclairage / et des Éspaces verts |
| Centre | Logo with the words AURÈS PROPRE |
| Reference | المرجع : ......../ م.ع.و.ن.ا.م.خ /2026 |
| Place and date | خنشلة في : ............ |
| Fonts | ae_Kayrawan (Arabic), Gabriola (French). Not embedded in the file; Gabriola is a Microsoft font and cannot be shipped with the platform |

Differences to settle: the letterhead says "Etablissement Public de Wilaya" and "Aurès Propre", the platform's logo says "EPIC Aurès Propre Khenchela", and the brief says "OURES NADHAF". The spelling "Éspaces" is reproduced as supplied unless corrected.

## Decisions taken unless you object

- **Leaflet is kept.** It already works in the project and supports the editing required. Moving to MapLibre would rewrite tested screens without a need of this brief.
- **One table for each new spatial type** (neighbourhoods, streets), with the same checks, versions and audit as sectors.
- **Weighbridge:** removed from forms and refused by the API. The old table stays, unused, so that no migration deletes data.
- **Phone tracking** is a separate source, always labelled "Mobile GPS", never "vehicle connected".

## Plan

| Phase | Work | Finished when |
|---|---|---|
| 2. GIS | Editing mode on the main map (areas, lines, points, moving, archiving); neighbourhoods, streets, routes; hybrid; configurable provider; import and export; legend; permissions | The eight persistence steps of section 4.4 pass in the browser with two accounts |
| 3. Mobile GPS | Sessions, points, offline queue, latest position, history, access log; then the Android application | Browser and API tests pass, then a real drive with a phone |
| 4. Manual waste | New form, categories, kg and tonnes, corrections with approval, dashboard | Tests of section 14 pass; tours close without a weighbridge |
| 5. Reports | Letterhead and approval steps first; each report after its template is supplied | Every figure is compared with the database |
| 6. Integration | All earlier tests plus the new ones | All suites pass |
| 7. Pilot | Documentation, trial installation | Run on the institution's server |

Phase 4 can come before phase 3: it depends on nothing and corrects a rule that is now wrong.

## Limits known in advance

- The Android SDK is not present in the build environment. The Android project can be written here; building and testing it needs the SDK and a real phone.
- iPhone background tracking is not in the brief and is not planned.
- Map imagery cannot be seen in the build environment, so satellite and hybrid must be checked on an Internet connection.

## Test baseline

On this commit, run on 2026-12-30: 304 interface tests, 52 database checks, 36 API tests and 21 browser steps, all passing.
