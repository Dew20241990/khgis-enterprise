# Backend architecture

Status: **database built and tested; API not started** (see [PROJECT_STATUS](PROJECT_STATUS.md)).

```
Browser / PWA (React, existing)  ──HTTPS──►  Reverse proxy  ──►  ASP.NET Core 10 API  ──►  PostgreSQL 16 + PostGIS
                                                                       └──►  file storage (photographs, documents)
```

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Stack | ASP.NET Core 10, EF Core 10, Npgsql + NetTopologySuite | Requested; chosen by the owner on 2026-12-29 |
| Schema ownership | SQL files in `backend/database/migrations` are the source. The first EF Core migration executes them; EF entities map to them, and a test will compare the model with the real tables | Exclusion constraints, spatial generated columns, immutable audit and workflow triggers cannot be expressed in EF Core's model alone |
| Where rules live | The API validates and returns clear errors. The database independently refuses the same critical violations | A bug or a direct SQL connection still cannot close a tour twice or invent a weighbridge weight |
| Authentication | Short access token (JWT) held in memory; refresh token in a `HttpOnly`, `Secure`, `SameSite=Strict` cookie, rotated at each use. Only its SHA-256 is stored; reuse of an old token revokes the whole family | No token in `localStorage` |
| Authorization | Permissions per role in `auth.role_permissions`, checked by the API on every endpoint; missing row = refused | Deny by default, editable without redeploying |
| Concurrency | Row version (`xmin`) on edits, unique partial indexes for "one truck, one running tour" | Two dispatchers may act at the same second |
| Retries | `client_key` on interventions, `Idempotency-Key` on other critical submissions | A phone that resends after a network cut creates one record |
| Photographs | Bytes on disk under a random name, metadata and SHA-256 in `ops.files`; type decided from the content, not the name | No base64 in the database |
| Demo data | Stays in the frontend only. The database ships with no operational record | Demo and institutional data can never mix |

## Projects (planned)

`backend/src/Oures.Domain` (rules, no dependency) · `Oures.Infrastructure` (EF Core, files) · `Oures.Api` (endpoints, DTOs, auth) · `backend/tests` (against a real PostGIS database).

## Frontend

`src/ops` already separates rules, permissions, validation and storage (`StorageAdapter`). For institutional data the API becomes the only authority: screens will call an API client, and a failed call shows an error and never falls back to demo data. The existing rule tests in `src/ops/tests` serve as the functional specification of the C# services.
