# API

Base path `/api/v1`, JSON, camelCase. Times are ISO 8601 UTC; dates `YYYY-MM-DD`; geometry is GeoJSON in WGS 84. Unknown members of a request are refused.

**Headers:** `Authorization: Bearer <access token>` everywhere except sign-in. `Idempotency-Key: <uuid>` on every POST that creates or changes a record: the same key and body return the first answer; the same key with another body returns `IDEMPOTENCY_MISMATCH`.

**Errors:** `{ "code": "…", "params": { … } }`, never a translated sentence; the interface translates `code` (`oerr.*`). 401 not signed in · 403 no permission · 404 unknown · 409 changed by someone else · 422 rule refused · 429 too many attempts · 503 database unavailable.

| Subject | Endpoints |
|---|---|
| Session | `POST /auth/login`, `/auth/refresh` (cookie and `X-Requested-With: oures`), `/auth/logout`, `/auth/password`; `GET /auth/me` |
| Accounts | `POST /users`, `PUT /users/{id}`, `POST /users/{id}/reset-password`, `PUT /roles/{code}/permissions` |
| Reading | `GET /resources/{name}?page&pageSize&from`, `/resources/{name}/{id}`, `/changes?since=`, `/map/{layer}?bbox=`, `/scan/{code}`, `/notifications` |
| People | `POST`, `PUT` `/employees`, `/teams`; `POST /assignments`, `/assignments/{id}/reassign`, `/assignments/{id}/end` |
| Territory | `POST /sectors`, `/sectors/{id}/split`, `/sectors/merge`; `PUT /sectors/{id}`, `/sectors/{id}/boundary`, `/communes/{id}/boundary`; `POST /communes/{id}/confirm`; `GET /communes/{id}/uncovered` |
| Registers | `POST`, `PUT` `/points`, `/vehicles`, `/equipment`, `/lighting`, `/green`; `PUT /green/{id}/boundary` |
| Main map | `POST /features/{layer}`, `PUT /features/{layer}/{id}` for `neighborhoods`, `streets`, `routes`, `assets`. `PUT /features/{layer}/{id}/geometry` (also `points`, `lighting`, `containers`, `green`): GeoJSON, version, reason. `POST /features/{layer}/{id}/` `archive`, `restore`, `delete`. `GET /features/{id}/history`. `POST /communes/{id}/boundary/archive`, `/containers/survey` |
| Map files and settings | `POST /map/import/{layer}` (`dryRun`, `skipInvalid`), `GET /map/export/{layer}?archived=`, `PUT /map/layers/{id}`, `GET /map/roles`, `POST`, `PUT` `/map/providers` |
| Reliability and reference maps | `PUT /map/quality/{layer}/{id}` (official state needs `gis.verify` and a reference); `POST`, `PUT` `/map/references` (at least three control points and measured errors) |
| Phone tracking | `GET /tracking/options`, `/mine`, `/live`, `/sessions?from&to&vehicleId&employeeId&tourId&state`, `/sessions/{id}`, `/sessions/{id}/export`, `/access`; `POST /tracking/sessions`, `/sessions/{id}/points` (500 at most; answers accepted, duplicates, refused), `/sessions/{id}/end`, `/sessions/{id}/close` |
| Tours | `POST /tours`, `PUT /tours/{id}`; `POST /tours/{id}/` `assign`, `start`, `stops`, `incidents`, `waste`, `complete`, `verify`, `return`, `close`, `cancel` |
| Waste | `POST /waste` (tour optional), `PUT /waste/{id}`, `POST /waste/{id}/` `approve`, `void`, `corrections`, `corrections/void`; `POST /waste-corrections/{id}/decide`; `POST`, `PUT` `/waste-categories`, `/centers`. `POST /tours/{id}/waste` takes the same body. Any weighbridge member is refused with `WEIGHBRIDGE_DISABLED` |
| Containers | `POST /containers` (batch), `/containers/ready`, `/containers/distribute`; `POST /containers/{id}/` `install`, `activate`, `status`, `replace`; `POST /qr-codes`, `/qr-codes/printed` |
| Evidence | `POST /files?category=` (raw image), `GET /files/{id}`, `POST /interventions`, `/interventions/{id}/verify` |
| Work orders | `POST /orders`; `POST /orders/{id}/` `validate`, `issue`, `assign`, `start`, `submit`, `verify`, `close`, `cancel`; `POST /plans`, `/plans/{id}/status`, `/plans/issue-due` |
| Fleet | `POST /fuel`, `/positions` (manual), `/gps-devices`, `/gps-devices/{id}/install`, `/vehicles/{id}/gps-status` |
| Health | `GET /health/live`, `/health/ready` (outside `/api/v1`) |

The exact members of each request are the records at the end of each file in `backend/src/Oures.Api/Modules`; examples are in `backend/tests/api.test.mjs`.

There is **no endpoint for devices fixed in vehicles** yet: none has been chosen. Phone positions are a separate source, `MOBILE_GPS`.
