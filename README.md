# OUReS GeoManager

Operations platform of OUReS NADHAF, Khenchela (Algeria): collection tours, sectors and teams, containers and QR labels, public lighting, green spaces, work orders and evidence. Arabic, French, English.

- `src/institution` — the institutional application. Every record comes from the central API.
- `backend` — ASP.NET Core 10 API, PostgreSQL 16 / PostGIS.
- `src` (rest) — the earlier screens, kept as a **demonstration with invented data**. It never calls the API.

State of each function: [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md). Installation: [docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md).

## Development
Needs Node 22, the .NET 10 SDK, `libpq5` and a PostgreSQL 16 server with PostGIS.
```bash
npm ci
createdb oures && PGDATABASE=oures backend/database/migrate.sh
export OURES_DB="host=127.0.0.1 dbname=oures user=… password=…" OURES_JWT_KEY="$(head -c 48 /dev/urandom | base64 -w0)" OURES_FILES=/tmp/oures-files ASPNETCORE_URLS=http://127.0.0.1:5080
read -rs P; echo "$P" | dotnet run --project backend/src/Oures.Api -- create-admin admin
dotnet run --project backend/src/Oures.Api &
npm run dev                       # /api is forwarded to port 5080 (OURES_API to change it)
```

## Checks
| Command | Covers |
|---|---|
| `npm run verify` | types, lint, unit tests, production build |
| `backend/database/tests/run.sh` | rules enforced by the database |
| `backend/tests/run.sh` | the API on a real database |
| `npm run e2e` | Chrome, API and database together, with several accounts, a phone and connection cuts |

## The demonstration only
The points below describe the sample screens, not the institutional application.

- **Login is a demo gate** (client-side; the demo passwords are in the bundle). Do not use it for real access control. Roles decide which pages open; edit actions are permission-checked only on the work-orders page so far.
- **Data is demo data in memory.** CRUD edits are lost on reload (no persistence layer yet). Only a few UI settings are remembered, in this browser's `localStorage` (language, theme, sidebar state, the demo session's username, and autosaved form drafts that never include password fields); that storage is neither secure nor shared between users.
- **The "AI assistant" is not an AI.** It recognises a question by keywords (Arabic, French, English) and runs one of four fixed analyses on the demo data inside the browser: critical open black spots, containers above 90 % full, municipality performance, black-spot concentration. No model, no network call, no free-form chat, no image analysis, no attachments. Results can be exported to CSV.
- **Settings is a status page, not a control panel.** Only the language and the theme are applied. Profile and organisation are read-only. Notification preferences and four integrations (ArcGIS/QGIS, payment gateway, citizen app, SMS) are labelled "not implemented". There is no password or two-factor form, because nothing here could process it. Supabase and vehicle telemetry read "configured (not verified)" only when their environment variables are set.
- **Inspection locations are typed, not measured.** The inspector may enter latitude/longitude (validated). When left empty the municipality centre is used and the record is flagged as an approximate position. The app does not capture GPS.
- Vehicle tracking is labelled DEMO unless `VITE_TELEMETRY_URL` returns data; staleness is shown.
- **Translation is partial.** Typed Arabic/French/English dictionaries cover the shell, the shared components and some pages, but **35 of 41 routes still show some Arabic text when the language is French** (measured in the browser), and the source still has 1,004 hard-coded Arabic lines in 43 files, 356 language-ternary lines and 81 hard-coded Latin lines. A ratchet test stops these numbers from growing. See `docs/I18N.md`.
- Municipality boundaries, areas and container counts are unverified demo values; the map shows an "unverified" notice.
- Maps use Leaflet (not MapLibre). Google tiles are not used. Basemap imagery needs internet access.

See `docs/PROJECT_AUDIT.md`, `docs/ARCHITECTURE.md`, `docs/IMPLEMENTATION_STATUS.md`, `docs/I18N.md`.
