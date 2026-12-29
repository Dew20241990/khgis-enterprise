# Backend architecture

Status: **built, tested and connected to the interface** (see [PROJECT_STATUS](PROJECT_STATUS.md)).

```
Browser / PWA (React, existing)  ──HTTPS──►  Reverse proxy  ──►  ASP.NET Core 10 API  ──►  PostgreSQL 16 + PostGIS
                                                                       └──►  file storage (photographs, documents)
```

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Stack | ASP.NET Core 10 minimal API; PostgreSQL through `libpq`, the client library of PostgreSQL itself, by a small binding (`Data/LibPq.cs`, `Data/Db.cs`) | The build environment could not reach `api.nuget.org`, so EF Core and Npgsql could not be installed. The project therefore has **no NuGet dependency**. Only those two files know the driver, so Npgsql can replace it later |
| Schema ownership | SQL files in `backend/database/migrations`, applied by `migrate.sh` | Exclusion constraints, spatial columns, immutable audit and workflow triggers are SQL features |
| Answers | `api.*` views build the JSON in the database, with the names used by the TypeScript types of `src/ops` | One definition of each record |
| Where rules live | The API validates and returns clear errors. The database independently refuses the same critical violations | A bug or a direct SQL connection still cannot close a tour twice or invent a weighbridge weight |
| Authentication | Short access token (JWT) held in memory; refresh token in a `HttpOnly`, `Secure`, `SameSite=Strict` cookie, rotated at each use. Only its SHA-256 is stored; reuse of an old token revokes the whole family | No token in `localStorage` |
| Authorization | Permissions per role in `auth.role_permissions`, checked by the API on every endpoint; missing row = refused | Deny by default, editable without redeploying |
| Concurrency | Row version (`xmin`) on edits, unique partial indexes for "one truck, one running tour" | Two dispatchers may act at the same second |
| Retries | `client_key` on interventions, `Idempotency-Key` on other critical submissions | A phone that resends after a network cut creates one record |
| Photographs | Bytes on disk under a random name, metadata and SHA-256 in `ops.files`; type decided from the content, not the name | No base64 in the database |
| Demo data | Stays in the frontend only. The database ships with no operational record | Demo and institutional data can never mix |

## Layout

`backend/src/Oures.Api/Data` (driver, transactions) · `Infrastructure` (sign-in, errors, files, idempotency) · `Modules` (one file per subject) · `backend/tests` (against a real PostGIS database).

## Interface

`src/main.tsx` opens one of two applications that share no data: `src/institution` (default, API only) or the demonstration (`src/DemoApp.tsx`, bundled samples, no API call).

- `core/client.ts` — requests, session, connection state `CONNECTED / SYNCHRONIZING / DISCONNECTED / ERROR`. A request whose answer was lost keeps its idempotency key, so repeating it does not create a second record.
- `core/store.ts` — records in memory, refreshed from `/changes` every 15 seconds. A copy per account is kept in IndexedDB; when it is shown without a connection, a notice gives its date.
- `core/outbox.ts` — field work waits on the phone until the server confirms it. Only field operations and repair submissions work offline; every other action needs the server.
- `public/sw.js` — keeps the application files for an offline start (HTTPS or localhost only). It never stores API answers.

`src/ops/services` and its tests remain the functional specification of the rules; the institutional screens do not run them.
