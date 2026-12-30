// Integration tests: a real API process on a real PostGIS database, using the restricted database role.
// Run with backend/tests/run.sh.
import assert from 'node:assert/strict';
import { test, before, describe } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const URL_ = process.env.API; const PW = 'Str0ng-test-pass!';
const sql = (q) => execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
class Client {
  token = null; cookie = null;
  async raw(method, path, body, headers = {}) {
    const isBytes = body instanceof Uint8Array;
    const r = await fetch(URL_ + path, { method, headers: { ...(this.token ? { authorization: `Bearer ${this.token}` } : {}), ...(this.cookie ? { cookie: this.cookie } : {}), ...(body && !isBytes ? { 'content-type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : isBytes ? body : JSON.stringify(body) });
    const set = r.headers.get('set-cookie'); if (set?.startsWith('oures_refresh=')) { this.cookie = set.split(';')[0]; this.setCookie = set; }
    return r;
  }
  async call(method, path, body, headers) { const r = await this.raw(method, path, body, headers); const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null }; }
  async ok(method, path, body, headers) { const r = await this.call(method, path, body, headers); assert.ok(r.status < 300, `${method} ${path} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; }
  post = (p, b, h) => this.ok('POST', '/api/v1' + p, b ?? {}, h); put = (p, b) => this.ok('PUT', '/api/v1' + p, b); get = (p) => this.ok('GET', '/api/v1' + p);
  async refused(code, method, path, body, headers) { const r = await this.call(method, '/api/v1' + path, body, headers); assert.equal(r.body?.code, code, `${method} ${path} -> ${r.status} ${JSON.stringify(r.body)}`); return r; }
  async login(u, p = PW) { const s = await this.ok('POST', '/api/v1/auth/login', { username: u, password: p }); this.token = s.accessToken; return s; }
}
const box = (x, y, w = 0.01, h = 0.01) => ({ type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]] });
const day = (n = 0) => { const d = new Date(Date.now() + n * 864e5); return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers' }).format(d); };
const jpg = (seed) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(seed)]);
const ALL = { days: [0, 1, 2, 3, 4, 5, 6], start: '06:00', end: '12:00' };
const admin = new Client(); const C = {}; const F = {};
const clock = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Algiers', hour: '2-digit', minute: '2-digit' }).format(new Date());
const waste = (x = {}) => ({ date: day(), time: clock(), quantity: 4.2, unit: 't', categoryId: F.category.id, centerId: F.center.id, ...x });
const photo = (c, seed, cat = 'BEFORE') => c.ok('POST', `/api/v1/files?category=${cat}`, jpg(seed)).then((f) => f.id);
const list = (c, name) => c.get(`/resources/${name}?pageSize=1000`).then((r) => r.items);

before(async () => {
  const s = await admin.login('admin', 'First-pass-2026');
  assert.equal(s.user.mustChangePassword, true);
  await admin.refused('PASSWORD_CHANGE_REQUIRED', 'GET', '/resources/sectors');
  await admin.refused('PASSWORD_WEAK', 'POST', '/auth/password', { currentPassword: 'First-pass-2026', newPassword: 'short' });
  admin.token = (await admin.post('/auth/password', { currentPassword: 'First-pass-2026', newPassword: PW })).accessToken;
  const roles = { planner: 'DEPARTMENT_MANAGER', supervisor: 'OPERATIONS_SUPERVISOR', supervisor2: 'OPERATIONS_SUPERVISOR', leader: 'TEAM_LEADER', worker: 'FIELD_WORKER', elec: 'FIELD_WORKER', auditor: 'AUDITOR', entry: 'DATA_ENTRY', entry2: 'DATA_ENTRY', manager: 'WASTE_MANAGER', gis: 'GIS_ADMIN', mech: 'MAINTENANCE_OFFICER' };
  for (const [u, r] of Object.entries(roles)) {
    await admin.post('/users', { username: u, displayName: u, password: 'Temp-' + PW, roles: [r] });
    C[u] = new Client(); await C[u].login(u, 'Temp-' + PW);
    C[u].token = (await C[u].post('/auth/password', { currentPassword: 'Temp-' + PW, newPassword: PW })).accessToken;
  }
  const emp = (nameAr, fn, username = '') => admin.post('/employees', { nameAr, function: fn, username });
  F.driver = await emp('سائق', 'driver'); F.driver2 = await emp('سائق ٢', 'driver'); F.leader = await emp('رئيس', 'leader', 'leader'); F.worker = await emp('عون', 'collector', 'worker'); F.elec = await emp('كهربائي', 'electrician', 'elec'); F.leader2 = await emp('رئيس ٢', 'leader');
  const team = (nameAr, activity, ids) => C.planner.post('/teams', { nameAr, activity, memberIds: ids.map((e) => e.id), leaderId: ids[0].id });
  F.clean = await team('نظافة', 'cleanliness', [F.leader, F.driver, F.worker]); F.clean2 = await team('نظافة ٢', 'cleanliness', [F.leader2, F.driver2]); F.light = await team('إنارة', 'lighting', [F.elec]);
  F.truck = await C.planner.post('/vehicles', { registration: '00001-100-40', type: 'compactor' }); F.truck2 = await C.planner.post('/vehicles', { registration: '00002-100-40', type: 'tipper' });
  F.sector = await C.gis.post('/sectors', { nameAr: 'قطاع', communeId: 'khenchela', geometry: box(7.14, 35.42), source: 'fictitious test shape' });
  F.category = (await list(admin, 'wasteCategories')).find((c) => c.code === 'household'); F.center = await C.manager.post('/centers', { nameAr: 'مركز تجريبي' });
});

describe('startup and authentication', () => {
  test('health checks report the migrated database', async () => { const r = await admin.ok('GET', '/health/ready'); assert.equal(r.status, 'ready'); assert.match(r.schema, /^\d{4}_/); });
  test('every endpoint refuses anonymous and forged tokens', async () => {
    const anon = new Client();
    for (const [m, p] of [['GET', '/resources/sectors'], ['GET', '/changes'], ['GET', '/map/points?west=7&south=35&east=8&north=36'], ['POST', '/tours'], ['POST', '/files?category=BEFORE'], ['GET', `/files/${randomUUID()}`], ['POST', '/users'], ['PUT', '/roles/AUDITOR/permissions'], ['GET', '/auth/me'], ['GET', '/notifications'], ['GET', '/scan/OU-NAD-KH-000001']])
      await anon.refused('UNAUTHENTICATED', m, p, m === 'GET' ? undefined : {});
    const [h, , s] = admin.token.split('.'); const claims = Buffer.from(JSON.stringify({ iss: 'oures', sub: randomUUID(), stamp: randomUUID(), exp: 4e9 })).toString('base64url');
    anon.token = `${h}.${claims}.${s}`; await anon.refused('UNAUTHENTICATED', 'GET', '/auth/me');
    anon.token = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${claims}.`; await anon.refused('UNAUTHENTICATED', 'GET', '/auth/me');
  });
  test('passwords and tokens are never stored readable', () => {
    assert.equal(sql(`SELECT count(*) FROM auth.users WHERE password_hash LIKE '%${PW}%' OR length(password_hash) < 60`), '0');
    assert.equal(sql(`SELECT count(*) FROM audit.log WHERE changes::text ILIKE '%password_hash%'`), '0');
  });
  test('refresh rotates the token, and replaying an old one ends the session', async () => {
    const c = new Client(); await c.login('auditor'); const h = { 'x-requested-with': 'oures' };
    assert.match(c.setCookie, /httponly/i); assert.match(c.setCookie, /secure/i); assert.match(c.setCookie, /samesite=strict/i);
    const first = c.cookie; await c.refused('UNAUTHENTICATED', 'POST', '/auth/refresh', undefined);
    c.cookie = first; await c.ok('POST', '/api/v1/auth/refresh', undefined, h); const second = c.cookie; assert.notEqual(first, second);
    sql(`UPDATE auth.refresh_tokens SET rotated_at = now() - interval '1 minute' WHERE rotated_at IS NOT NULL`);
    c.cookie = first; await c.refused('UNAUTHENTICATED', 'POST', '/auth/refresh', undefined, h);
    c.cookie = second; await c.refused('UNAUTHENTICATED', 'POST', '/auth/refresh', undefined, h);
  });
  test('logout ends the session', async () => { const c = new Client(); await c.login('auditor'); const k = c.cookie; await c.raw('POST', '/api/v1/auth/logout'); c.cookie = k; await c.refused('UNAUTHENTICATED', 'POST', '/auth/refresh', undefined, { 'x-requested-with': 'oures' }); });
  test('five wrong passwords lock the account', async () => {
    await admin.post('/users', { username: 'locky', displayName: 'x', password: 'Temp-' + PW, roles: ['AUDITOR'] }); const c = new Client();
    for (let i = 0; i < 5; i++) await c.refused('INVALID_CREDENTIALS', 'POST', '/auth/login', { username: 'locky', password: 'wrong' });
    await c.refused('ACCOUNT_LOCKED', 'POST', '/auth/login', { username: 'locky', password: 'Temp-' + PW });
    await c.refused('INVALID_CREDENTIALS', 'POST', '/auth/login', { username: 'nobody', password: 'x' });
  });
  test('deactivation takes effect immediately', async () => {
    const u = await admin.post('/users', { username: 'leaver', displayName: 'x', password: 'Temp-' + PW, roles: ['AUDITOR'] }); const c = new Client(); await c.login('leaver', 'Temp-' + PW); await c.get('/auth/me');
    await admin.put(`/users/${u.id}`, { isActive: false }); await c.refused('UNAUTHENTICATED', 'GET', '/auth/me'); await c.refused('INVALID_CREDENTIALS', 'POST', '/auth/login', { username: 'leaver', password: 'Temp-' + PW });
    await admin.refused('SELF_LOCKOUT', 'PUT', `/users/${(await admin.get('/auth/me')).id}`, { isActive: false });
  });
});

describe('authorization on the server', () => {
  test('each role is limited to its permissions', async () => {
    await C.auditor.refused('FORBIDDEN', 'POST', '/employees', { nameAr: 'x', function: 'other' }); await C.worker.refused('FORBIDDEN', 'POST', '/tours', { date: day(), sectorId: F.sector.id, plannedDeparture: '06:00' });
    await C.worker.refused('FORBIDDEN', 'GET', '/resources/audit'); await C.planner.refused('FORBIDDEN', 'GET', '/resources/users'); await C.planner.refused('FORBIDDEN', 'POST', '/sectors', {});
    await C.planner.refused('FORBIDDEN', 'PUT', `/employees/${F.leader2.id}`, { nameAr: 'x', function: 'leader', username: 'planner' });
  });
  test('telephone numbers are hidden from field workers', async () => {
    const e = await C.planner.post('/employees', { nameAr: 'هاتف', function: 'other', phone: '0550' });
    assert.equal((await list(C.planner, 'employees')).find((x) => x.id === e.id).phone, '0550'); assert.equal((await list(C.worker, 'employees')).find((x) => x.id === e.id).phone, '');
  });
  test('a change of role permissions applies at once', async () => {
    const perms = (await list(admin, 'roles')).find((r) => r.code === 'AUDITOR').permissions;
    await admin.put('/roles/AUDITOR/permissions', { permissions: ['ops.view'] }); await C.auditor.refused('FORBIDDEN', 'GET', '/resources/audit'); await admin.put('/roles/AUDITOR/permissions', { permissions: perms }); await C.auditor.get('/resources/audit');
  });
  test('the API database role cannot rewrite history', () => {
    const r = (q) => { try { execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', `SET ROLE oures_api; ${q}`], { stdio: 'pipe' }); return 'accepted'; } catch (e) { return String(e.stderr); } };
    for (const q of ['UPDATE audit.log SET username = $$x$$', 'INSERT INTO audit.log (username, action, entity, entity_id) VALUES ($$x$$,$$x$$,$$x$$,$$x$$)', 'DELETE FROM ops.interventions', 'ALTER TABLE ops.collection_tours DISABLE TRIGGER ALL', 'INSERT INTO ops.tour_transitions VALUES ($$PLANNED$$,$$CLOSED$$)']) assert.match(r(q), /permission denied|must be owner/, q);
  });
});

describe('registers', () => {
  test('validates values, unknown fields and duplicates', async () => {
    const v = { registration: '9', type: 'tipper' };
    await C.planner.refused('INVALID_VALUE', 'POST', '/vehicles', { ...v, gpsStatus: 'CONNECTED' }); await C.planner.refused('INVALID_VALUE', 'POST', '/vehicles', { ...v, type: 'spaceship' });
    await C.planner.refused('DUPLICATE_CODE', 'POST', '/vehicles', { registration: '00001 -100-40', type: 'tipper' }); await C.planner.refused('INVALID_REFERENCE', 'POST', '/vehicles', { ...v, teamId: randomUUID() });
    await C.planner.refused('DRIVER_FUNCTION', 'POST', '/vehicles', { ...v, driverId: F.leader.id }); await C.planner.refused('LEADER_NOT_MEMBER', 'POST', '/teams', { nameAr: 'x', activity: 'green', memberIds: [F.elec.id], leaderId: F.leader.id });
    await C.planner.refused('LOCATION_INVALID', 'POST', '/points', { type: 'public_point', nameAr: 'x', communeId: 'khenchela', lat: 135, lng: 7 });
    const evil = await C.planner.post('/points', { type: 'public_point', nameAr: "'); DROP TABLE ops.sectors; --", communeId: 'khenchela' }); assert.match(evil.nameAr, /DROP TABLE/); assert.ok((await list(admin, 'sectors')).length);
  });
  test('refuses to overwrite a record changed by someone else', async () => {
    const v = await C.planner.post('/vehicles', { registration: '777', type: 'pickup' }); const body = { registration: '777', type: 'pickup' };
    const n = await C.planner.put(`/vehicles/${v.id}`, { ...body, notes: 'a', version: v.version }); assert.notEqual(n.version, v.version); await C.planner.refused('STALE_RECORD', 'PUT', `/vehicles/${v.id}`, { ...body, notes: 'b', version: v.version });
  });
  test('paginates and reports the total', async () => { const r = await admin.get('/resources/communes?pageSize=10&page=3'); assert.equal(r.total, 21); assert.equal(r.items.length, 1); });
  test('records every change in the journal with its author', async () => {
    const a = (await admin.get('/resources/audit?pageSize=1000')).items.find((x) => x.entity === 'vehicles' && x.changes?.notes); assert.equal(a.actor, 'planner'); assert.deepEqual(a.changes.notes, { from: '', to: 'a' });
  });
  test('the change feed names what to reload', async () => { const { cursor } = await admin.get('/changes'); await C.planner.post('/equipment', { nameAr: 'مكنسة', category: 'tool', quantity: 5 }); const n = await admin.get(`/changes?since=${cursor}`); assert.ok(n.cursor > cursor); assert.deepEqual(n.tables, ['equipment']); });
});

describe('geography (PostGIS)', () => {
  const S = (x, extra = {}) => ({ nameAr: 'ق', communeId: 'babar', geometry: box(x, 35.1), source: 'fictitious', ...extra });
  test('refuses invalid shapes, overlaps and projected coordinates', async () => {
    const g = C.gis; await g.refused('GEOM_SELF_INTERSECT', 'POST', '/sectors', S(7, { geometry: { type: 'Polygon', coordinates: [[[7, 35], [7.1, 35.1], [7.1, 35], [7, 35.1], [7, 35]]] } }));
    await g.refused('GEOM_INVALID', 'POST', '/sectors', S(7, { geometry: { type: 'Point', coordinates: [7, 35] } })); await g.refused('IMPORT_CRS', 'POST', '/sectors', S(7, { geometry: box(780000, 3900000, 10, 10) }));
    await g.post('/sectors', S(7.0)); await g.refused('GEOM_OVERLAP', 'POST', '/sectors', S(7.005)); await g.post('/sectors', S(7.01));
  });
  test('splits, merges, and moves assets with the boundary', async () => {
    const g = C.gis; const s = await g.post('/sectors', S(7.1)); const p = await g.post('/points', { type: 'public_point', nameAr: 'ن', communeId: 'babar', lat: 35.108, lng: 7.105 }); assert.equal(p.sectorId, s.id);
    await C.planner.post('/assignments', { sectorId: s.id, teamId: F.clean.id, startDate: day(-3), schedule: { ...ALL, start: '20:00', end: '22:00' } });
    await g.refused('SPLIT_LINE', 'POST', `/sectors/${s.id}/split`, { line: [[8, 35], [8.1, 35]], parts: [{ nameAr: 'a' }, { nameAr: 'b' }] });
    const parts = await g.post(`/sectors/${s.id}/split`, { line: [[7.09, 35.105], [7.12, 35.105]], parts: [{ nameAr: 'أ' }, { nameAr: 'ب' }] });
    assert.ok(Math.abs(parts[0].areaM2 + parts[1].areaM2 - s.areaM2) < 5); assert.equal((await list(g, 'sectors')).find((x) => x.id === s.id).status, 'SUPERSEDED');
    assert.ok(parts.some((x) => x.id === sql(`SELECT sector_id FROM ops.collection_points WHERE id='${p.id}'`))); assert.equal((await list(g, 'assignments')).find((a) => a.sectorId === s.id).status, 'ENDED');
    const m = await g.post('/sectors/merge', { sectorIds: parts.map((x) => x.id), part: { nameAr: 'مدمج' } }); assert.ok(Math.abs(m.areaM2 - s.areaM2) < 5); assert.equal(sql(`SELECT sector_id FROM ops.collection_points WHERE id='${p.id}'`), m.id);
    const far = await g.post('/sectors', S(7.3)); await g.refused('MERGE_NOT_ADJACENT', 'POST', '/sectors/merge', { sectorIds: [m.id, far.id], part: { nameAr: 'x' } });
  });
  test('keeps the previous boundary and refuses a stale edit', async () => {
    const g = C.gis; const s = await g.post('/sectors', S(7.4)); const b = { geometry: box(7.4, 35.1, 0.02), geometryVersion: 1 };
    await g.refused('REASON_REQUIRED', 'PUT', `/sectors/${s.id}/boundary`, b); assert.equal((await g.put(`/sectors/${s.id}/boundary`, { ...b, reason: 'توسيع' })).geometryVersion, 2); await g.refused('STALE_GEOMETRY', 'PUT', `/sectors/${s.id}/boundary`, { ...b, geometry: box(7.4, 35.1, 0.03), reason: 'x' });
    assert.equal((await list(g, 'sectorVersions')).filter((v) => v.sectorId === s.id).length, 1);
  });
  test('imports a commune boundary with its source and measures what is uncovered', async () => {
    assert.equal((await C.gis.get('/communes/tamza/uncovered')).hasBoundary, false); await C.gis.refused('REQUIRED', 'PUT', '/communes/tamza/boundary', { geometry: box(6.9, 35.3) });
    await C.gis.put('/communes/tamza/boundary', { geometry: box(6.9, 35.3, 0.02), source: 'fictitious', fileName: 't.geojson' }); await C.gis.post('/sectors', { nameAr: 'ت', communeId: 'tamza', geometry: box(6.9, 35.3), source: 'x' });
    const u = await C.gis.get('/communes/tamza/uncovered'); assert.ok(u.areaM2 > 990000 && u.areaM2 < 1020000);
  });
  test('searches the map by bounding box', async () => { const r = await C.gis.get('/map/points?west=7.1&south=35.1&east=7.11&north=35.11'); assert.equal(r.items.length, 1); await C.gis.refused('LOCATION_INVALID', 'GET', '/map/points?west=8&south=35&east=7&north=36'); });
});

describe('interactive map', () => {
  const line = (x, y = 35.43) => ({ type: 'LineString', coordinates: [[x, y], [x + 0.004, y + 0.001], [x + 0.008, y]] }); const pt = (x, y = 35.425) => ({ type: 'Point', coordinates: [x, y] }); const base = { communeId: 'khenchela', source: 'fictitious' }; const L = {};
  test('areas, lines and points are saved, found again by others, and refused to the rest', async () => {
    const g = C.gis; L.n = await g.post('/features/neighborhoods', { ...base, nameAr: 'حي', geometry: box(7.142, 35.422, 0.004, 0.004) }); L.s = await g.post('/features/streets', { ...base, nameAr: 'شارع', type: 'avenue', geometry: line(7.141) }); L.r = await g.post('/features/routes', { ...base, nameAr: 'مسار', sectorId: F.sector.id, geometry: line(7.142) }); L.a = await g.post('/features/assets', { ...base, nameAr: 'مستودع', type: 'depot', geometry: pt(7.145) });
    assert.deepEqual([L.n.sectorId, L.a.sectorId, L.s.sectorId], [F.sector.id, F.sector.id, null]); assert.ok(L.s.lengthM > 700 && L.s.lengthM < 800); assert.match(L.n.code, /^QRT-\d{4}$/);
    for (const [layer, x] of [['neighborhoods', L.n], ['streets', L.s], ['routes', L.r], ['assets', L.a]]) { assert.ok((await list(C.worker, layer)).some((y) => y.id === x.id), layer); await C.worker.refused('FORBIDDEN', 'POST', `/features/${layer}`, { ...base, nameAr: 'x', geometry: pt(7) }); await C.planner.refused('FORBIDDEN', 'PUT', `/features/${layer}/${x.id}/geometry`, { geometry: x.geometry ?? pt(7) }); }
    assert.equal((await g.get('/map/streets?west=7.14&south=35.42&east=7.15&north=35.44')).items.length, 1);
  });
  test('the server checks every shape itself', async () => {
    const g = C.gis; const no = (code, layer, geometry, x = {}) => g.refused(code, 'POST', `/features/${layer}`, { ...base, nameAr: 'x', geometry, ...x });
    await no('GEOM_INVALID', 'streets', pt(7)); await no('GEOM_INVALID', 'assets', line(7)); await no('GEOM_INVALID', 'neighborhoods', line(7)); await no('GEOM_INVALID', 'streets', { type: 'LineString', coordinates: [[7, 35], [7, 35]] }); await no('IMPORT_CRS', 'assets', pt(780000, 3900000));
    await no('GEOM_SELF_INTERSECT', 'neighborhoods', { type: 'Polygon', coordinates: [[[7, 35], [7.1, 35.1], [7.1, 35], [7, 35.1], [7, 35]]] }); await no('INVALID_VALUE', 'assets', pt(7.145), { communeId: 'babar', sectorId: F.sector.id }); await no('REQUIRED', 'streets', line(7), { source: '' });
  });
  test('moving keeps the earlier position, updates the sector and refuses a stale edit', async () => {
    const g = C.gis; const p = await g.post('/points', { type: 'public_point', nameAr: 'ن', communeId: 'khenchela', lat: 35.425, lng: 7.1455 }); assert.equal(p.sectorId, F.sector.id);
    const m = await g.put(`/features/points/${p.id}/geometry`, { geometry: pt(7.3), version: p.version, reason: 'خطأ' }); assert.deepEqual([m.lng, m.sectorId, m.locationSource], [7.3, null, 'MANUAL']); await g.refused('STALE_RECORD', 'PUT', `/features/points/${p.id}/geometry`, { geometry: pt(7.31), version: p.version });
    const [h] = await g.get(`/features/${p.id}/history`); assert.deepEqual([h.geometry.coordinates[0], h.reason, h.changedBy], [7.1455, 'خطأ', 'gis']); const s = await g.put(`/features/streets/${L.s.id}/geometry`, { geometry: line(7.1415), version: L.s.version }); assert.equal(s.geometry.coordinates[0][0][0], 7.1415);
    const e = await g.put(`/features/streets/${L.s.id}`, { ...base, nameAr: 'شارع ٢', type: 'road', version: s.version }); assert.deepEqual([e.nameAr, e.type], ['شارع ٢', 'road']);
  });
  test('archive hides without losing; deletion needs a permission and an unused record', async () => {
    const g = C.gis; await g.refused('REASON_REQUIRED', 'POST', `/features/assets/${L.a.id}/archive`, {}); assert.ok((await g.post(`/features/assets/${L.a.id}/archive`, { reason: 'x' })).archivedAt); await g.refused('RECORD_ARCHIVED', 'PUT', `/features/assets/${L.a.id}/geometry`, { geometry: pt(7) }); assert.equal((await g.post(`/features/assets/${L.a.id}/restore`)).archivedAt, null);
    const p = await C.planner.post('/points', { type: 'public_point', nameAr: 'مستعمل', communeId: 'khenchela', lat: 35.426, lng: 7.1465 }); const t = await C.planner.post('/tours', { date: day(1), sectorId: F.sector.id, plannedDeparture: '04:00', pointIds: [p.id], routeId: L.r.id }); assert.equal(t.route.type, 'LineString');
    await C.planner.refused('FORBIDDEN', 'POST', `/features/points/${p.id}/delete`, { reason: 'x' }); await g.refused('ASSET_IN_USE', 'POST', `/features/points/${p.id}/archive`, { reason: 'x' }); await C.planner.post(`/tours/${t.id}/cancel`, { reason: 'x' }); await g.refused('ASSET_IN_USE', 'POST', `/features/points/${p.id}/delete`, { reason: 'x' });
    await g.post(`/features/points/${p.id}/archive`, { reason: 'x' }); await C.worker.refused('RECORD_ARCHIVED', 'POST', '/orders', { activity: 'cleanliness', opType: 'cleanup', targetType: 'point', targetId: p.id, title: 'x', priority: 'low' });
    const gone = await g.post('/features/assets', { ...base, nameAr: 'خطأ', geometry: pt(7.146) }); await g.post(`/features/assets/${gone.id}/delete`, { reason: 'رسم خاطئ' }); assert.ok(!(await list(g, 'assets')).some((x) => x.id === gone.id)); const j = (await admin.get('/resources/audit?pageSize=1000')).items.find((x) => x.entityId === gone.id && x.action === 'delete'); assert.deepEqual([j.actor, j.changes.record.from.name_ar, j.changes.reason.to], ['gis', 'خطأ', 'رسم خاطئ']);
  });
  test('GeoJSON import: trial run, all or nothing, or valid shapes only', async () => {
    const g = C.gis; const f = (geometry, properties) => ({ geometry, properties }); const features = [f(line(7.15), { name: 'Rue A', commune: 'Khenchela' }), f(line(7.16), { name_ar: 'ب', name_fr: 'Rue B', type: 'road' }), f(pt(7.16), { name: 'Pas une rue' }), f(line(7.17), { name: 'C', commune: 'Atlantis' })]; const n = (await list(g, 'streets')).length; const body = { source: 'test.geojson', communeId: 'khenchela', features };
    const dry = await g.post('/map/import/streets', { ...body, dryRun: true }); assert.deepEqual([dry.total, dry.valid, dry.saved, dry.errors.map((e) => [e.index, e.code])], [4, 2, 0, [[2, 'GEOM_INVALID'], [3, 'INVALID_VALUE']]]); assert.equal((await g.post('/map/import/streets', body)).saved, 0); assert.equal((await list(g, 'streets')).length, n);
    assert.equal((await g.post('/map/import/streets', { ...body, skipInvalid: true })).saved, 2); const twice = await g.post('/map/import/streets', { ...body, features: features.slice(0, 1) }); assert.deepEqual([twice.saved, twice.errors[0].code], [0, 'GEOM_DUPLICATE']);
    const lamps = await g.post('/map/import/lighting', { source: 'x', communeId: 'khenchela', features: [f(pt(7.1444), { ref: 'P-12', lampTech: 'led' })] }); const lamp = (await list(g, 'lighting')).find((x) => x.id === lamps.ids[0]); assert.deepEqual([lamp.poleRef, lamp.lampTech, lamp.sectorId, lamp.locationSource], ['P-12', 'led', F.sector.id, 'MANUAL']); const green = await g.post('/map/import/green', { source: 'x', communeId: 'khenchela', features: [f(box(7.1421, 35.4221, 0.001, 0.001), { name: 'Jardin', type: 'garden' })] }); assert.ok((await list(g, 'green')).find((x) => x.id === green.ids[0]).areaM2 > 9000); await C.worker.refused('FORBIDDEN', 'POST', '/map/import/streets', body);
  });
  test('GeoJSON export returns what was saved and is written in the journal', async () => {
    const x = await C.gis.get('/map/export/streets'); assert.equal(x.type, 'FeatureCollection'); const s = x.features.find((f) => f.id === L.s.id); assert.deepEqual([s.geometry.type, s.properties.nameAr], ['MultiLineString', 'شارع ٢']); assert.equal((await C.gis.get('/map/export/points')).features[0].geometry.type, 'Point'); await C.worker.refused('FORBIDDEN', 'GET', '/map/export/streets');
    assert.ok((await admin.get('/resources/audit?pageSize=1000')).items.some((a) => a.action === 'export' && a.entity === 'streets' && a.actor === 'gis'));
  });
  test('a layer closed to a role is refused by the server', async () => {
    const g = C.gis; await C.planner.refused('FORBIDDEN', 'PUT', '/map/layers/streets', { roles: null, shown: true }); await g.put('/map/layers/streets', { roles: ['GIS_ADMIN'], shown: true }); await C.worker.refused('FORBIDDEN', 'GET', '/resources/streets'); await C.worker.refused('FORBIDDEN', 'GET', `/resources/streets/${L.s.id}`); await C.worker.refused('FORBIDDEN', 'GET', '/map/streets?west=7&south=35&east=8&north=36'); await g.get('/resources/streets'); await admin.get('/resources/streets');
    await g.post('/points', { type: 'black_spot', nameAr: 'سوداء', communeId: 'khenchela', lat: 35.425, lng: 7.147 }); await g.put('/map/layers/spots', { roles: ['GIS_ADMIN'], shown: true }); assert.ok((await list(C.worker, 'points')).every((p) => p.type !== 'black_spot')); assert.ok((await list(g, 'points')).some((p) => p.type === 'black_spot')); await g.refused('LAYER_REQUIRED', 'PUT', '/map/layers/sectors', { roles: ['GIS_ADMIN'], shown: true });
    for (const k of ['streets', 'spots']) await g.put(`/map/layers/${k}`, { roles: null, shown: true });
  });
  test('a commune boundary is drawn, redrawn and withdrawn with its versions kept', async () => {
    const g = C.gis; const put = (w) => g.put('/communes/baghai/boundary', { geometry: box(7.05, 35.5, w), source: 'dessin fictif', fileName: '', verified: false }); await put(0.02); const b = await put(0.03); assert.equal((await list(g, 'communeBoundaries')).filter((x) => x.communeId === 'baghai').length, 1);
    await C.planner.refused('FORBIDDEN', 'PUT', '/communes/baghai/boundary', { geometry: b.geometry, source: 'x' }); await g.refused('REASON_REQUIRED', 'POST', '/communes/baghai/boundary/archive', {}); await g.post('/communes/baghai/boundary/archive', { reason: 'x' }); assert.equal((await list(g, 'communeBoundaries')).filter((x) => x.communeId === 'baghai').length, 0); assert.equal(sql(`SELECT count(*) FROM geo.commune_boundaries WHERE commune_id='baghai'`), '2');
  });
  test('map providers are configurable within their terms', async () => {
    const g = C.gis; const p = { name: 'Fond local', kind: 'streets', url: 'https://tiles.example.dz/{z}/{x}/{y}.png', attribution: '© Test' }; const x = await g.post('/map/providers', p); assert.equal(x.licenceConfirmed, false); await g.refused('MAP_URL', 'POST', '/map/providers', { ...p, url: 'http://a/{z}/{x}/{y}' }); await g.refused('MAP_TERMS', 'POST', '/map/providers', { ...p, url: 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}' }); await g.refused('REQUIRED', 'POST', '/map/providers', { ...p, licenceConfirmed: true });
    assert.equal((await g.put(`/map/providers/${x.id}`, { ...p, enabled: false, licenceConfirmed: true, licenceNote: 'contrat 1', version: x.version })).licenceConfirmed, true); await C.planner.refused('FORBIDDEN', 'POST', '/map/providers', p);
  });
  test('a container already in the street is recorded where it was seen, and can receive a label', async () => {
    const k = await C.planner.post('/containers/survey', { type: 'metal_skip', capacityL: 3200, material: 'steel', communeId: 'khenchela', lat: 35.4251, lng: 7.1452, surveyedOn: day() }); assert.deepEqual([k.status, k.installedOn, k.distributedOn, k.surveyedOn, k.sectorId], ['ACTIVE', null, null, day(), F.sector.id]);
    await C.planner.post('/qr-codes', { targetType: 'container', targetIds: [k.id] }); assert.equal((await list(C.planner, 'containers')).find((x) => x.id === k.id).status, 'ACTIVE'); const m = await C.planner.put(`/features/containers/${k.id}/geometry`, { geometry: pt(7.1453, 35.4252), version: undefined }); assert.equal(m.lng, 7.1453); await C.planner.refused('NOT_FOUND', 'POST', `/features/containers/${k.id}/archive`, { reason: 'x' });
  });
});

describe('assignments', () => {
  test('prevents conflicts, reassigns and keeps history', async () => {
    const p = C.planner; const other = await C.gis.post('/sectors', { nameAr: 'آخر', communeId: 'khenchela', geometry: box(7.2, 35.42), source: 'x' }); const b = { sectorId: F.sector.id, startDate: day(-10), schedule: ALL };
    const a = await p.post('/assignments', { ...b, teamId: F.clean.id, vehicleId: F.truck.id }); await p.post('/assignments', { ...b, teamId: F.light.id });
    await p.refused('ASSIGNMENT_CONFLICT', 'POST', '/assignments', { ...b, teamId: F.clean2.id }); await p.refused('VEHICLE_CONFLICT', 'POST', '/assignments', { ...b, sectorId: other.id, teamId: F.clean2.id, vehicleId: F.truck.id });
    await p.refused('EMPLOYEE_CONFLICT', 'POST', '/assignments', { ...b, sectorId: other.id, teamId: F.clean2.id, employeeIds: [F.leader2.id, F.driver.id] }); await p.refused('TEMPORARY_END', 'POST', '/assignments', { ...b, teamId: F.clean2.id, kind: 'TEMPORARY' });
    const n = await p.post(`/assignments/${a.id}/reassign`, { teamId: F.clean2.id, startDate: day(), schedule: ALL, reason: 'تدوير' }); const all = await list(p, 'assignments');
    assert.deepEqual([all.find((x) => x.id === a.id).status, all.find((x) => x.id === a.id).endDate, n.status], ['ENDED', day(-1), 'ACTIVE']); await p.post(`/assignments/${n.id}/reassign`, { teamId: F.clean.id, startDate: day(), schedule: ALL, reason: 'رجوع' });
  });
  test('night shifts are compared with the next morning, across the week boundary', () => assert.equal(sql(`SELECT ops.shifts_clash('{6}','22:00','05:00','{0}','04:00','08:00'), ops.shifts_clash('{6}','22:00','05:00','{0}','05:00','08:00')`), 't|f'));
});

describe('collection tours without QR codes', () => {
  let t; const crew = () => ({ vehicleId: F.truck.id, driverId: F.driver.id, teamId: F.clean.id, leaderId: F.leader.id, memberIds: [F.leader.id, F.driver.id, F.worker.id] });
  const plan = (x = {}) => ({ date: day(), sectorId: F.sector.id, plannedDeparture: '06:00', ...x });
  test('complete life cycle', async () => {
    const pts = []; for (const lng of [7.142, 7.146]) pts.push(await C.planner.post('/points', { type: 'public_point', nameAr: 'ن', communeId: 'khenchela', lat: 35.425, lng }));
    t = await C.planner.post('/tours', plan({ pointIds: pts.map((p) => p.id), destination: 'CET' })); assert.match(t.ref, /^TRN-\d{4}-\d{5}$/); await C.leader.refused('INVALID_TRANSITION', 'POST', `/tours/${t.id}/start`);
    await C.planner.post(`/tours/${t.id}/assign`, crew()); assert.ok((await C.leader.get('/notifications')).some((n) => n.kind === 'tour_assigned')); await C.leader.post(`/tours/${t.id}/start`);
    const stop = (extra) => ({ clientKey: randomUUID(), opType: 'collection', ...extra });
    for (const p of pts) await C.leader.post(`/tours/${t.id}/stops`, stop({ targetType: 'point', targetId: p.id })); await C.leader.refused('POINT_ALREADY_RECORDED', 'POST', `/tours/${t.id}/stops`, stop({ targetType: 'point', targetId: pts[0].id, performedAt: new Date(Date.now() - 3600e3).toISOString() }));
    const free = await C.leader.post(`/tours/${t.id}/stops`, stop({ location: { lat: 35.4255, lng: 7.1444, source: 'MOBILE_GPS', accuracyM: 12 } })); assert.equal(free.location.source, 'MOBILE_GPS'); assert.equal(free.sectorId, F.sector.id);
    await C.leader.post(`/tours/${t.id}/complete`); await C.leader.refused('FORBIDDEN', 'POST', `/tours/${t.id}/verify`); await C.supervisor.refused('TOUR_NO_UNLOADING', 'POST', `/tours/${t.id}/verify`);
    const typed = waste({ quantity: 5420, unit: 'kg' }); for (const old of [{ kind: 'WEIGHBRIDGE' }, { grossT: 14, tareT: 9 }, { weighbridgeRef: 'BP-1' }]) await C.leader.refused('WEIGHBRIDGE_DISABLED', 'POST', `/tours/${t.id}/waste`, { ...typed, ...old });
    const w = await C.leader.post(`/tours/${t.id}/waste`, typed); assert.deepEqual([w.quantityKg, w.kind, w.vehicleId, w.driverId, w.sectorId, w.communeId], [5420, 'MANUAL', F.truck.id, F.driver.id, F.sector.id, 'khenchela']);
    await C.supervisor.post(`/tours/${t.id}/verify`); await C.planner.post(`/tours/${t.id}/close`);
    const r = await C.planner.refused('ALREADY_CLOSED', 'POST', `/tours/${t.id}/close`); assert.equal(r.status, 409); assert.equal(r.body.params.ref, t.ref); assert.ok((await list(admin, 'interventions')).filter((i) => i.tourId === t.id).every((i) => i.status === 'VERIFIED'));
  });
  test('no approval by the person who did the work', async () => {
    const x = await C.planner.post('/tours', plan()); await C.planner.post(`/tours/${x.id}/assign`, crew()); await C.supervisor.post(`/tours/${x.id}/start`); await C.supervisor.post(`/tours/${x.id}/stops`, { clientKey: randomUUID(), opType: 'collection' });
    await C.supervisor.post(`/tours/${x.id}/waste`, waste({ quantity: 3 })); await C.supervisor.post(`/tours/${x.id}/complete`); await C.supervisor.refused('SELF_APPROVAL', 'POST', `/tours/${x.id}/verify`); await C.supervisor2.post(`/tours/${x.id}/return`, { reason: 'نقص' }); await C.leader.post(`/tours/${x.id}/complete`); await C.supervisor2.post(`/tours/${x.id}/verify`);
  });
  test('two simultaneous starts with one truck: one succeeds', async () => {
    const ids = []; for (const d of ['07:00', '08:00']) { const x = await C.planner.post('/tours', plan({ plannedDeparture: d })); await C.planner.post(`/tours/${x.id}/assign`, crew()); ids.push(x.id); }
    const r = await Promise.all(ids.map((i) => C.leader.call('POST', `/api/v1/tours/${i}/start`, {}))); assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]); const i = ids[r.findIndex((x) => x.status === 200)];
    const e = await C.leader.post(`/tours/${i}/incidents`, { type: 'breakdown', note: 'عطب', replacementVehicleId: F.truck2.id }); assert.equal(e.vehicleId, F.truck2.id); assert.equal(e.exceptions[0].fromVehicleId, F.truck.id); await C.planner.post(`/tours/${i}/cancel`, { reason: 'x' });
  });
  test('a retried request with the same key runs once, even in parallel', async () => {
    const key = randomUUID(); const h = { 'idempotency-key': key }; const n = (await list(admin, 'tours')).length; const r = await Promise.all([1, 2, 3, 4].map(() => C.planner.post('/tours', plan(), h)));
    assert.equal(new Set(r.map((x) => x.id)).size, 1); assert.equal((await list(admin, 'tours')).length, n + 1); await C.planner.refused('IDEMPOTENCY_MISMATCH', 'POST', '/tours', plan({ plannedDeparture: '09:00' }), h);
  });
});

describe('manual waste quantities', () => {
  let r;
  test('recorded without a tour, in kilograms or tonnes, with one normalised weight', async () => {
    const e = C.entry; const at = { date: day(-2), time: '09:15', vehicleId: F.truck.id };
    r = await e.post('/waste', waste({ ...at, quantity: 4250.5, unit: 'kg', communeId: 'khenchela', driverId: F.driver.id, notes: 'n' })); assert.match(r.ref, /^DCH-\d{4}-\d{5}$/); assert.deepEqual([r.tourId, r.quantityKg, r.status, r.createdBy], [null, 4250.5, 'RECORDED', 'entry']); assert.equal(r.at, `${day(-2)}T09:15:00+01:00`);
    const t = await e.post('/waste', waste({ ...at, time: '13:40', quantity: 4.2505 * 0 + 4.25, unit: 't' })); assert.equal(t.quantityKg, 4250); assert.equal((await list(e, 'waste')).filter((x) => x.vehicleId === F.truck.id && x.at.startsWith(day(-2))).length, 2);
    assert.equal(sql(`SELECT count(*) FROM ops.weighbridge_records`), '0');
  });
  test('refuses missing, impossible and future values', async () => {
    const e = C.entry; const b = waste({ vehicleId: F.truck.id, date: day(-3) }); const no = (code, x) => e.refused(code, 'POST', '/waste', { ...b, ...x });
    for (const q of [0, -1, 101, 1.23456]) await no('QUANTITY_INVALID', { quantity: q }); await no('QUANTITY_INVALID', { quantity: 100001, unit: 'kg' });
    for (const k of ['date', 'time', 'quantity', 'unit', 'categoryId', 'centerId', 'vehicleId']) assert.equal((await no('REQUIRED', { [k]: null })).body.params.field, k);
    await no('INVALID_VALUE', { unit: 'm3' }); await no('DATE_FUTURE', { date: day(2) }); await no('DRIVER_FUNCTION', { driverId: F.leader.id }); await no('INVALID_VALUE', { sectorId: F.sector.id, communeId: 'babar' }); await no('WEIGHBRIDGE_DISABLED', { kind: 'WEIGHBRIDGE' });
  });
  test('stops accidental duplicates, even sent together, and lets a person confirm a real one', async () => {
    const e = C.entry; const b = waste({ vehicleId: F.truck2.id, date: day(-4), time: '10:00' }); const all = await Promise.all([1, 2, 3, 4].map(() => e.call('POST', '/api/v1/waste', b)));
    assert.deepEqual(all.map((x) => x.status).sort(), [200, 409, 409, 409]); assert.equal(all.find((x) => x.status === 409).body.code, 'WASTE_DUPLICATE'); await e.post('/waste', { ...b, confirmed: true });
    const h = { 'idempotency-key': randomUUID() }; const c = { ...b, time: '11:00' }; assert.equal((await e.post('/waste', c, h)).id, (await e.post('/waste', c, h)).id);
  });
  test('only authorised accounts record, approve and configure', async () => {
    await C.auditor.refused('FORBIDDEN', 'POST', '/waste', waste({ vehicleId: F.truck.id })); await C.worker.refused('FORBIDDEN', 'POST', '/waste', waste({ vehicleId: F.truck.id })); await C.entry.refused('FORBIDDEN', 'POST', `/waste/${r.id}/approve`); await C.entry.refused('FORBIDDEN', 'POST', '/waste-categories', { nameAr: 'x', nameFr: 'x', nameEn: 'x' });
    await C.entry2.refused('FORBIDDEN', 'PUT', `/waste/${r.id}`, waste({ vehicleId: F.truck.id, date: day(-2) }));
    const own = await C.manager.post('/waste', waste({ vehicleId: F.truck.id, date: day(-5) })); await C.manager.refused('SELF_APPROVAL', 'POST', `/waste/${own.id}/approve`);
  });
  test('the author fixes a mistake before approval; the change is in the journal', async () => {
    const b = { date: day(-2), time: '09:15', unit: 'kg', categoryId: F.category.id, centerId: F.center.id, vehicleId: F.truck.id, communeId: 'khenchela' };
    await C.entry.refused('STALE_RECORD', 'PUT', `/waste/${r.id}`, { ...b, quantity: 1, version: '1' }); const n = await C.entry.put(`/waste/${r.id}`, { ...b, quantity: 4300, version: r.version }); assert.equal(n.quantityKg, 4300);
    const j = (await admin.get('/resources/audit?pageSize=1000')).items.find((x) => x.entity === 'waste_records' && x.entityId === r.id && x.changes.quantity); assert.deepEqual([j.actor, j.changes.quantity], ['entry', { from: 4250.5, to: 4300 }]); r = n;
  });
  test('an approved record changes only through a correction approved by someone else', async () => {
    assert.equal((await C.manager.post(`/waste/${r.id}/approve`)).approvedBy, 'manager'); const b = { date: day(-2), time: '09:15', unit: 't', quantity: 3.9, categoryId: F.category.id, centerId: F.center.id, vehicleId: F.truck.id, communeId: 'khenchela' };
    await C.entry.refused('CORRECTION_REQUIRED', 'PUT', `/waste/${r.id}`, b); await C.manager.refused('CORRECTION_REQUIRED', 'PUT', `/waste/${r.id}`, b); await C.entry.refused('CORRECTION_REQUIRED', 'POST', `/waste/${r.id}/void`, { reason: 'x' });
    await C.entry.refused('REASON_REQUIRED', 'POST', `/waste/${r.id}/corrections`, b); const k = await C.entry.post(`/waste/${r.id}/corrections`, { ...b, reason: 'خطأ' }); assert.deepEqual([k.status, k.before.quantityKg, k.after.quantity], ['PENDING', 4300, 3.9]);
    const now = async () => (await list(admin, 'waste')).find((x) => x.id === r.id); assert.equal((await now()).quantityKg, 4300); await C.entry2.refused('CORRECTION_PENDING', 'POST', `/waste/${r.id}/corrections`, { ...b, reason: 'y' }); await C.entry.refused('FORBIDDEN', 'POST', `/waste-corrections/${k.id}/decide`, { accept: true });
    await C.manager.post(`/waste-corrections/${k.id}/decide`, { accept: true }); assert.deepEqual([(await now()).quantityKg, (await now()).status], [3900, 'APPROVED']); await C.manager.refused('CORRECTION_DECIDED', 'POST', `/waste-corrections/${k.id}/decide`, { accept: true });
    const mine = await C.manager.post(`/waste/${r.id}/corrections`, { ...b, quantity: 9, reason: 'z' }); await C.manager.refused('SELF_APPROVAL', 'POST', `/waste-corrections/${mine.id}/decide`, { accept: true }); await C.planner.refused('REASON_REQUIRED', 'POST', `/waste-corrections/${mine.id}/decide`, { accept: false }); await C.planner.post(`/waste-corrections/${mine.id}/decide`, { accept: false, reason: 'لا' }); assert.equal((await now()).quantityKg, 3900);
    const v = await C.entry.post(`/waste/${r.id}/corrections/void`, { reason: 'مكرر' }); await C.manager.post(`/waste-corrections/${v.id}/decide`, { accept: true }); assert.equal((await now()).status, 'VOID'); await C.manager.refused('WASTE_LOCKED', 'POST', `/waste/${r.id}/corrections`, { ...b, reason: 'q' });
    assert.equal((await list(admin, 'wasteCorrections')).filter((x) => x.wasteId === r.id).length, 3);
  });
  test('categories are configurable; an inactive one is refused for new records and kept on old ones', async () => {
    const m = C.manager; const c = await m.post('/waste-categories', { nameAr: 'صنف', nameFr: 'Catégorie', nameEn: 'Category' }); assert.match(c.code, /^CAT-/); await m.refused('REQUIRED', 'POST', '/waste-categories', { nameAr: 'x', nameFr: 'x' });
    const w = await C.entry.post('/waste', waste({ vehicleId: F.truck.id, date: day(-6), categoryId: c.id })); const off = await m.put(`/waste-categories/${c.id}`, { nameAr: 'صنف ٢', nameFr: 'C', nameEn: 'C', status: 'INACTIVE', version: c.version }); assert.equal(off.status, 'INACTIVE');
    await C.entry.refused('INVALID_VALUE', 'POST', '/waste', waste({ vehicleId: F.truck.id, date: day(-7), categoryId: c.id })); await C.entry.put(`/waste/${w.id}`, waste({ vehicleId: F.truck.id, date: day(-6), categoryId: c.id, quantity: 2 }));
    const t = await C.planner.post('/tours', { date: day(1), sectorId: F.sector.id, plannedDeparture: '05:00', wasteType: 'bulky' }); assert.equal(t.wasteType, 'bulky'); await C.planner.refused('INVALID_VALUE', 'POST', '/tours', { date: day(1), sectorId: F.sector.id, plannedDeparture: '05:00', wasteType: c.code });
  });
});

describe('containers, QR codes and evidence', () => {
  const tpl = { type: 'wheeled_bin', capacityL: 1100, material: 'hdpe', communeId: 'khenchela' }; let k;
  test('deployment steps cannot be skipped', async () => {
    const p = C.planner; [k] = await p.post('/containers', { count: 1, ...tpl }); assert.equal(k.status, 'REGISTERED'); await p.refused('INVALID_TRANSITION', 'POST', '/containers/distribute', { targetIds: [k.id], date: day(), to: 'x' });
    const [q] = await p.post('/qr-codes', { targetType: 'container', targetIds: [k.id] }); assert.equal(q.code, k.code); await p.refused('QR_EXISTS', 'POST', '/qr-codes', { targetType: 'container', targetIds: [k.id] }); await p.refused('LABEL_NOT_PRINTED', 'POST', '/containers/ready', { targetIds: [k.id] });
    await p.post('/qr-codes/printed', { codes: [q.code] }); await p.post('/containers/ready', { targetIds: [k.id] }); await p.post('/containers/distribute', { targetIds: [k.id], date: day(), to: 'حي' }); await p.refused('LOCATION_REQUIRED', 'POST', `/containers/${k.id}/install`, { date: day() });
    const i = await p.post(`/containers/${k.id}/install`, { lat: 35.425, lng: 7.145, locationSource: 'MOBILE_GPS', date: day() }); assert.equal(i.sectorId, F.sector.id); assert.equal((await p.post(`/containers/${k.id}/activate`)).status, 'ACTIVE');
  });
  test('scanned codes are checked against the central database', async () => { assert.equal((await C.worker.get(`/scan/${k.code.toLowerCase()}`)).target.id, k.id); await C.worker.refused('CODE_INVALID', 'GET', '/scan/hello'); await C.worker.refused('CODE_UNKNOWN', 'GET', '/scan/OU-NAD-KH-999999'); });
  test('uploads are identified by content, and files are protected', async () => {
    const w = C.worker; await w.refused('PHOTO_INVALID', 'POST', '/files?category=BEFORE', Buffer.from('<script>alert(1)</script>'), { 'content-type': 'image/jpeg' }); await w.refused('PHOTO_INVALID', 'POST', '/files?category=BEFORE', Buffer.from('%PDF-1.4')); await C.auditor.refused('FORBIDDEN', 'POST', '/files?category=BEFORE', jpg('x'));
    await w.refused('PHOTO_INVALID', 'POST', '/files?category=BEFORE', Buffer.concat([jpg(''), Buffer.alloc(21 * 1024 * 1024)])); const id = await photo(w, 'abc'); const r = await w.raw('GET', `/api/v1/files/${id}`); assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex'), createHash('sha256').update(jpg('abc')).digest('hex')); assert.equal((await new Client().raw('GET', `/api/v1/files/${id}`)).status, 401);
  });
  test('evidence rules and safe retry of a submission', async () => {
    const w = C.worker; const b = { activity: 'cleanliness', targetType: 'container', targetId: k.id, qrScanned: true }; const [p1, p2, copy] = [await photo(w, '1'), await photo(w, '2', 'AFTER'), await photo(w, '1', 'AFTER')];
    await w.refused('PHOTO_REQUIRED', 'POST', '/interventions', { ...b, clientKey: randomUUID(), opType: 'container_repair' }); await w.refused('PHOTO_SAME', 'POST', '/interventions', { ...b, clientKey: randomUUID(), opType: 'collection', beforePhotoId: p1, afterPhotoId: copy });
    await C.leader.refused('PHOTO_MISSING', 'POST', '/interventions', { ...b, clientKey: randomUUID(), opType: 'collection', beforePhotoId: p1, afterPhotoId: p2 }); const body = { ...b, clientKey: randomUUID(), opType: 'collection', beforePhotoId: p1, afterPhotoId: p2 }; const h = { 'idempotency-key': body.clientKey };
    const x = await w.post('/interventions', body, h); assert.equal((await w.post('/interventions', body, h)).id, x.id); await w.refused('DUPLICATE_SUBMISSION', 'POST', '/interventions', body); await w.refused('DUPLICATE_SUBMISSION', 'POST', '/interventions', { ...b, clientKey: randomUUID(), opType: 'collection' });
    assert.deepEqual([x.employeeId, x.teamId, x.beforePhotoId, x.status, x.qrScanned], [F.worker.id, F.clean.id, p1, 'SUBMITTED', true]); await C.supervisor.refused('REASON_REQUIRED', 'POST', `/interventions/${x.id}/verify`, { accept: false }); assert.equal((await C.supervisor.post(`/interventions/${x.id}/verify`, { accept: true })).verifiedBy, 'supervisor');
  });
});

describe('work orders, lighting, green spaces and fleet', () => {
  const flow = async (o, team, due = day(1)) => { await C.supervisor.post(`/orders/${o.id}/validate`, { accept: true }); await C.planner.post(`/orders/${o.id}/issue`, { priority: 'high', dueDate: due }); return C.planner.post(`/orders/${o.id}/assign`, { teamId: team.id }); };
  test('lighting fault from report to verified repair', async () => {
    const l = await C.planner.post('/lighting', { poleType: 'steel', lampTech: 'led', powerW: 80, communeId: 'khenchela', lat: 35.425, lng: 7.145 }); assert.deepEqual([l.condition, l.sectorId], ['UNVERIFIED', F.sector.id]); const rep = { activity: 'lighting', opType: 'lamp_replacement', targetType: 'lighting', targetId: l.id, title: 'مصباح', priority: 'high' };
    const o = await C.worker.post('/orders', rep); const d = await C.worker.refused('DUPLICATE_OPEN_ORDER', 'POST', '/orders', rep); assert.equal(d.body.params.ref, o.ref); await flow(o, F.light); assert.equal((await list(admin, 'lighting')).find((x) => x.id === l.id).condition, 'FAULTY');
    await C.worker.refused('NOT_ASSIGNED_TEAM', 'POST', `/orders/${o.id}/start`); const e = C.elec; await e.post(`/orders/${o.id}/start`); const [p1, p2] = [await photo(e, 'l1'), await photo(e, 'l2')]; await e.refused('PHOTO_REQUIRED', 'POST', `/orders/${o.id}/submit`, { clientKey: randomUUID() });
    await e.post(`/orders/${o.id}/submit`, { clientKey: randomUUID(), beforePhotoId: p1, afterPhotoId: p2, partsUsed: 'LED', costDa: 4500 }); await C.supervisor.post(`/orders/${o.id}/verify`, { accept: false, reason: 'صورة غير واضحة' }); const [p3, p4] = [await photo(e, 'l3'), await photo(e, 'l4')]; await e.post(`/orders/${o.id}/submit`, { clientKey: randomUUID(), beforePhotoId: p3, afterPhotoId: p4, costDa: 5000 });
    const v = await C.supervisor.post(`/orders/${o.id}/verify`, { accept: true }); assert.deepEqual([v.status, v.costDa], ['VERIFIED', 5000]); assert.equal((await list(admin, 'lighting')).find((x) => x.id === l.id).condition, 'OPERATIONAL'); await C.supervisor.post(`/orders/${o.id}/close`); await C.supervisor.refused('ALREADY_CLOSED', 'POST', `/orders/${o.id}/close`);
  });
  test('green space with boundary and an irrigation plan issued once', async () => {
    const g = await C.planner.post('/green', { nameAr: 'حديقة', type: 'park', communeId: 'khenchela', sectorId: F.sector.id }); assert.ok((await C.planner.put(`/green/${g.id}/boundary`, { geometry: box(7.142, 35.422, 0.001, 0.001) })).areaM2 > 9000);
    const p = await C.planner.post('/plans', { activity: 'green', opType: 'irrigation', targetType: 'green', targetId: g.id, everyDays: 3, nextDate: day(-4), priority: 'medium' }); assert.equal((await C.planner.post('/plans/issue-due')).issued, 1); assert.equal((await C.planner.post('/plans/issue-due')).issued, 0); assert.equal((await list(admin, 'plans')).find((x) => x.id === p.id).nextDate, day(2));
  });
  test('a vehicle under repair cannot be sent out', async () => {
    const v = await C.planner.post('/vehicles', { registration: '555', type: 'tipper' }); const o = await C.mech.post('/orders', { activity: 'fleet', opType: 'servicing', targetType: 'vehicle', targetId: v.id, title: 'زيت', priority: 'medium' }); await flow(o, F.clean2); await C.mech.post(`/orders/${o.id}/start`); const t = await C.planner.post('/tours', { date: day(), sectorId: F.sector.id, plannedDeparture: '15:00' });
    await C.planner.refused('VEHICLE_UNAVAILABLE', 'POST', `/tours/${t.id}/assign`, { vehicleId: v.id, driverId: F.driver2.id, teamId: F.clean2.id, leaderId: F.leader2.id, memberIds: [F.leader2.id] }); await C.mech.post(`/orders/${o.id}/submit`, { clientKey: randomUUID() }); await C.supervisor.post(`/orders/${o.id}/verify`, { accept: true }); assert.equal((await list(admin, 'vehicles')).find((x) => x.id === v.id).status, 'OPERATIONAL');
  });
  test('GPS never becomes connected without telemetry; typed positions are MANUAL', async () => {
    const m = C.mech; await m.refused('GPS_DEVICE_REQUIRED', 'POST', `/vehicles/${F.truck2.id}/gps-status`, { status: 'CONNECTED' }); const d = await m.post('/gps-devices', { serial: 'SN-1' }); await m.post(`/gps-devices/${d.id}/install`, { vehicleId: F.truck2.id, date: day() }); await m.post(`/vehicles/${F.truck2.id}/gps-status`, { status: 'PENDING_CONNECTION' }); await m.refused('GPS_NO_TELEMETRY', 'POST', `/vehicles/${F.truck2.id}/gps-status`, { status: 'CONNECTED' });
    assert.equal((await C.leader.post('/positions', { vehicleId: F.truck2.id, lat: 35.4, lng: 7.1 })).source, 'MANUAL');
  });
  test('fuel with a coherent odometer', async () => { const f = { vehicleId: F.truck.id, liters: 80 }; await C.mech.post('/fuel', { ...f, date: day(-2), odometerKm: 1000 }); await C.mech.refused('ODOMETER_ORDER', 'POST', '/fuel', { ...f, date: day(), odometerKm: 900 }); await C.mech.refused('INVALID_VALUE', 'POST', '/fuel', { ...f, liters: -1, date: day() }); });
});

describe('phone tracking', () => {
  const T = {}; const iso = (s) => new Date(Date.now() + s * 1000).toISOString();
  const fix = (seq, s, lat, lng, x = {}) => ({ seq, lat, lng, accuracyM: 8, speedMs: 4, headingDeg: 90, recordedAt: iso(s), ...x });
  const start = (x = {}) => ({ id: randomUUID(), vehicleId: T.truck.id, tourId: T.tour.id, startedAt: iso(-600), noticeAcceptedAt: iso(-600), device: 'test phone', appVersion: '1.0', ...x });
  const post = (id, points, pending = 0) => C.wheel.post(`/tracking/sessions/${id}/points`, { points, pending });
  test('a driver sees only their own tours and vehicle', async () => {
    for (const [u, r] of [['wheel', 'DRIVER'], ['wheel2', 'DRIVER'], ['fleet', 'FLEET_MANAGER']]) { await admin.post('/users', { username: u, displayName: u, password: 'Temp-' + PW, roles: [r] }); C[u] = new Client(); await C[u].login(u, 'Temp-' + PW); C[u].token = (await C[u].post('/auth/password', { currentPassword: 'Temp-' + PW, newPassword: PW })).accessToken; }
    T.driver = await admin.post('/employees', { nameAr: 'سائق التتبع', function: 'driver', username: 'wheel' }); T.driver2 = await admin.post('/employees', { nameAr: 'سائق آخر', function: 'driver', username: 'wheel2' });
    T.team = await C.planner.post('/teams', { nameAr: 'فرقة التتبع', activity: 'cleanliness', memberIds: [T.driver.id], leaderId: T.driver.id }); T.truck = await C.planner.post('/vehicles', { registration: '00077-120-40', type: 'compactor' });
    T.tour = await C.planner.post('/tours', { date: day(), sectorId: F.sector.id, plannedDeparture: '05:10' }); await C.wheel.refused('TRACK_VEHICLE_MISMATCH', 'POST', '/tracking/sessions', start()).catch(async () => C.wheel.refused('TRACK_TOUR_NOT_OPEN', 'POST', '/tracking/sessions', start()));
    await C.planner.post(`/tours/${T.tour.id}/assign`, { vehicleId: T.truck.id, driverId: T.driver.id, teamId: T.team.id, leaderId: T.driver.id, memberIds: [T.driver.id] });
    const o = await C.wheel.get('/tracking/options'); assert.deepEqual([o.active, o.vehicles.length, o.vehicles[0].id, o.vehicles[0].tours[0].id], [null, 1, T.truck.id, T.tour.id]); assert.equal((await C.wheel2.get('/tracking/options')).vehicles.length, 0);
  });
  test('a session starts only with notice, own tour and its vehicle; a repeated start is the same session', async () => {
    await C.wheel.refused('TRACK_NOTICE_REQUIRED', 'POST', '/tracking/sessions', start({ noticeAcceptedAt: null })); await C.wheel.refused('TRACK_VEHICLE_MISMATCH', 'POST', '/tracking/sessions', start({ vehicleId: F.truck2.id })); await C.wheel.refused('TRACK_CLOCK', 'POST', '/tracking/sessions', start({ startedAt: iso(-7200) }));
    await C.wheel2.refused('TRACK_NOT_IN_TOUR', 'POST', '/tracking/sessions', start()); await C.fleet.refused('FORBIDDEN', 'POST', '/tracking/sessions', start());
    const b = start(); T.s = await C.wheel.post('/tracking/sessions', b); assert.deepEqual([T.s.state, T.s.source, T.s.vehicleId, T.s.tourId, T.s.employeeId], ['ACTIVE', 'MOBILE_GPS', T.truck.id, T.tour.id, T.driver.id]); assert.equal((await C.wheel.post('/tracking/sessions', b)).ref, T.s.ref);
    await C.wheel.refused('TRACK_ALREADY_ACTIVE', 'POST', '/tracking/sessions', start()); assert.equal((await C.wheel.get('/tracking/options')).active.id, T.s.id);
  });
  test('points keep the time of the phone; repeated ones change nothing; refused ones are named', async () => {
    const a = [fix(1, -590, 35.42, 7.14), fix(2, -580, 35.4205, 7.14), fix(3, -570, 35.421, 7.14)]; assert.deepEqual(await post(T.s.id, a, 4), { accepted: 3, duplicates: 0, refused: [], status: 'ACTIVE', endedAt: null });
    const r = await post(T.s.id, [...a, { ...a[0], lat: 1 }, fix(4, -560, 35.4215, 7.14), fix(5, 3600, 35.42, 7.14), fix(6, -5000, 35.42, 7.14), fix(7, -555, 0, 0), fix(8, -555, 95, 7)]); assert.deepEqual([r.accepted, r.duplicates, r.refused.map((x) => `${x.seq}:${x.code}`)], [1, 3, ['5:TRACK_TIME_FUTURE', '6:TRACK_OUTSIDE_SESSION', '7:LOCATION_INVALID', '8:LOCATION_INVALID']]);
    assert.equal(sql(`SELECT count(*) || ':' || (to_char(min(recorded_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') = '${a[0].recordedAt}') || ':' || min(ST_Y(geom)) || ':' || min(source) FROM ops.tracking_points WHERE session_id = '${T.s.id}'`), '4:true:35.42:MOBILE_GPS');
    await C.wheel2.refused('NOT_FOUND', 'POST', `/tracking/sessions/${T.s.id}/points`, { points: [], pending: 0 }); await C.wheel.refused('BATCH_SIZE', 'POST', `/tracking/sessions/${T.s.id}/points`, { points: Array.from({ length: 501 }, (_, i) => fix(i + 1, -500, 35, 7)), pending: 0 });
  });
  test('late points of an offline period do not replace a newer position', async () => {
    await post(T.s.id, [fix(20, -100, 35.43, 7.15)], 2); await post(T.s.id, [fix(19, -110, 35.429, 7.149)], 1); const s = (await C.fleet.get('/tracking/live')).find((x) => x.id === T.s.id); assert.deepEqual([s.last.lat, s.last.lng, s.received, s.pending, s.state, s.registration], [35.43, 7.15, 6, 1, 'ACTIVE', '00077-120-40']);
    sql(`UPDATE ops.tracking_sessions SET last_contact_at = now() - interval '10 minutes' WHERE id = '${T.s.id}'`); assert.equal((await C.fleet.get('/tracking/live')).find((x) => x.id === T.s.id).state, 'OFFLINE');
  });
  test('the end is accepted before the last points, which then complete the session', async () => {
    let s = await C.wheel.post(`/tracking/sessions/${T.s.id}/end`, { endedAt: iso(-20), expected: 8 }); assert.deepEqual([s.state, s.pending, s.endReason], ['SYNC_PENDING', 2, 'USER']);
    const r = await post(T.s.id, [fix(21, -60, 35.4305, 7.1505), fix(22, -30, 35.431, 7.151), fix(23, -5, 35.44, 7.16)]); assert.deepEqual([r.accepted, r.status, r.refused[0].code], [2, 'ENDED', 'TRACK_OUTSIDE_SESSION']); s = await C.wheel.post(`/tracking/sessions/${T.s.id}/end`, { expected: 8 }); assert.deepEqual([s.state, s.pending], ['COMPLETED', 0]);
  });
  test('the route, its interruptions, stops and distance are read by those allowed, and each reading is recorded', async () => {
    const r = await C.fleet.get(`/tracking/sessions/${T.s.id}`); assert.equal(r.track.points.length, 8); assert.equal(r.track.gaps.length, 1); assert.ok(r.track.distanceM > 300 && r.track.distanceM < 520, `${r.track.distanceM}`); assert.deepEqual(r.track.points.map((p) => p.seq), [1, 2, 3, 4, 19, 20, 21, 22]);
    assert.equal((await C.wheel.get(`/tracking/sessions/${T.s.id}`)).session.ref, T.s.ref); assert.equal((await C.wheel.get('/tracking/mine')).length, 1); await C.wheel2.refused('FORBIDDEN', 'GET', `/tracking/sessions/${T.s.id}`); await C.supervisor.refused('FORBIDDEN', 'GET', `/tracking/sessions/${T.s.id}`); await C.worker.refused('FORBIDDEN', 'GET', '/tracking/live'); await C.gis.refused('FORBIDDEN', 'GET', '/tracking/sessions'); await C.wheel.refused('FORBIDDEN', 'GET', '/tracking/sessions');
    for (const [q, n] of [[`from=${day()}&to=${day()}`, 1], [`from=${day(1)}`, 0], [`vehicleId=${T.truck.id}&state=COMPLETED`, 1], [`vehicleId=${F.truck2.id}`, 0], [`employeeId=${T.driver.id}&tourId=${T.tour.id}`, 1], ['state=OFFLINE', 0]]) assert.equal((await C.fleet.get(`/tracking/sessions?${q}`)).length, n, q); await C.fleet.refused('INVALID_VALUE', 'GET', '/tracking/sessions?state=x');
    await C.fleet.get(`/tracking/sessions/${T.s.id}/export`); const log = (await admin.get('/tracking/access')).filter((x) => x.user === 'fleet'); assert.equal(log.filter((x) => x.kind === 'LIVE').length, 1); assert.deepEqual(log.slice(0, 1).map((x) => [x.kind, x.ref]), [['EXPORT', T.s.ref]]); assert.ok(log.some((x) => x.kind === 'TRACK' && x.ref === T.s.ref)); await C.fleet.refused('FORBIDDEN', 'GET', '/tracking/access');
  });
  test('stops are found, named after the collection point beside them', async () => {
    const p = await C.planner.post('/points', { nameAr: 'نقطة التوقف', type: 'public_point', communeId: 'khenchela', lat: 35.4301, lng: 7.1501, locationSource: 'MANUAL' }); const s = await C.wheel.post('/tracking/sessions', start({ startedAt: iso(-800) }));
    await post(s.id, [fix(1, -790, 35.425, 7.145), ...Array.from({ length: 13 }, (_, i) => fix(i + 2, -760 + i * 20, 35.43 + (i % 3) * 5e-5, 7.15 + (i % 2) * 5e-5)), fix(15, -480, 35.434, 7.154)]); const t = (await C.fleet.get(`/tracking/sessions/${s.id}`)).track; assert.equal(t.stops.length, 1); assert.deepEqual([t.stops[0].seconds, t.stops[0].point.code, t.gaps.length], [240, p.code, 0]); T.s2 = s;
  });
  test('the office can close a forgotten session with a reason; the phone learns it and cannot add later points', async () => {
    await C.supervisor.refused('FORBIDDEN', 'POST', `/tracking/sessions/${T.s2.id}/close`, { reason: 'x' }); await C.fleet.refused('REASON_REQUIRED', 'POST', `/tracking/sessions/${T.s2.id}/close`, { reason: ' ' }); const s = await C.fleet.post(`/tracking/sessions/${T.s2.id}/close`, { reason: 'phone lost' }); assert.deepEqual([s.status, s.endReason, s.closeNote], ['ENDED', 'OFFICE', 'phone lost']);
    const r = await post(T.s2.id, [fix(16, -470, 35.434, 7.155), fix(17, 60, 35.434, 7.155)]); assert.deepEqual([r.status, r.accepted, r.refused[0].code], ['ENDED', 1, 'TRACK_OUTSIDE_SESSION']); assert.equal((await C.wheel.post(`/tracking/sessions/${T.s2.id}/end`, { expected: 16 })).state, 'COMPLETED');
  });
  test('tracking never makes a vehicle device "connected" and never enters the typed positions', async () => { assert.equal((await list(admin, 'vehicles')).find((v) => v.id === T.truck.id).gpsStatus, 'NOT_INSTALLED'); assert.ok(!(await list(admin, 'vehicleLocations')).some((x) => x.vehicleId === T.truck.id)); });
});

describe('cartography: reliability, reference maps, roads and boundaries from files', () => {
  const line = (dx = 0) => ({ type: 'LineString', coordinates: [[7.10 + dx, 35.40], [7.12 + dx, 35.41]] }); const one = async (n, name) => (await list(admin, n)).find((x) => x.nameAr === name); const quality = async (layer, id) => (await list(admin, 'featureQuality')).find((x) => x.id === `${layer}:${id}`);
  const X = {}; const put = (c, layer, id, b) => c.put(`/map/quality/${layer}/${id}`, b);
  test('a file states how reliable each shape is, but never that it is official', async () => {
    const f = (nameAr, dx, x = {}) => ({ geometry: line(dx), properties: { nameAr, type: 'national_road', commune: 'khenchela', ...x } });
    const r = await C.gis.post('/map/import/streets', { source: 'handwritten map', dryRun: false, skipInvalid: true, features: [f('RN test', 0, { verification: 'PRELIMINARY', accuracyM: 3911, digitizedOn: day(-1), sourceCrs: 'EPSG:32632' }), f('RN plain', 0.1), f('RN official', 0.2, { verification: 'VERIFIED_OFFICIAL' }), f('RN bad', 0.3, { verification: 'SURE' }), f('RN crs', 0.4, { sourceCrs: 'Lambert' })] });
    assert.deepEqual([r.saved, r.errors.map((e) => `${e.index}:${e.code}`)], [2, ['2:QUALITY_NOT_IMPORTABLE', '3:INVALID_VALUE', '4:INVALID_VALUE']]); X.road = await one('streets', 'RN test'); const q = await quality('streets', X.road.id); assert.deepEqual([X.road.type, q.status, q.accuracyM, q.digitizedOn, q.sourceCrs, q.source, q.setBy], ['national_road', 'PRELIMINARY', 3911, day(-1), 'EPSG:32632', 'handwritten map', 'gis']);
    assert.equal((await quality('streets', (await one('streets', 'RN plain')).id)).status, 'UNVERIFIED');
  });
  test('only an authorised account makes a record official, with a reference; changing the shape removes that state', async () => {
    await C.leader.refused('FORBIDDEN', 'PUT', `/map/quality/streets/${X.road.id}`, { status: 'UNVERIFIED' }); const point = await C.planner.post('/points', { nameAr: 'نقطة الجودة', type: 'public_point', communeId: 'khenchela', lat: 35.44, lng: 7.13 });
    await put(C.planner, 'points', point.id, { status: 'REFERENCE_DIGITIZED' }); await C.planner.refused('FORBIDDEN', 'PUT', `/map/quality/points/${point.id}`, { status: 'VERIFIED_OFFICIAL', reference: 'x' }); await C.gis.refused('REQUIRED', 'PUT', `/map/quality/streets/${X.road.id}`, { status: 'VERIFIED_OFFICIAL' });
    assert.equal((await put(C.gis, 'streets', X.road.id, { status: 'VERIFIED_OFFICIAL', reference: 'DTP Khenchela, 12/2026', source: 'DTP' })).status, 'VERIFIED_OFFICIAL'); await C.gis.put(`/features/streets/${X.road.id}/geometry`, { geometry: line(0.001), version: X.road.version, reason: 'moved' }); assert.equal((await quality('streets', X.road.id)).status, 'PRELIMINARY');
    await C.gis.refused('NOT_FOUND', 'PUT', `/map/quality/streets/${randomUUID()}`, { status: 'PRELIMINARY' }); assert.ok((await admin.get('/resources/audit?pageSize=200')).items.some((a) => a.action === 'quality'));
  });
  test('commune boundaries from a file are never official and never replace an existing one', async () => {
    const g = (x) => box(x, 35.0, 0.05, 0.05); const before = (await list(admin, 'communeBoundaries')).map((b) => b.communeId); const free = ['yabous', 'remila', 'djellal'].filter((c) => !before.includes(c)); const taken = before[0];
    const features = [{ geometry: g(6.5), properties: { communeId: free[0], verification: 'UNVERIFIED' } }, ...(taken ? [{ geometry: g(6.7), properties: { communeId: taken } }] : []), { geometry: g(6.8), properties: { communeId: 'nowhere' } }];
    await C.planner.refused('FORBIDDEN', 'POST', '/map/import/communeBoundaries', { source: 'open data', features }); const r = await C.gis.post('/map/import/communeBoundaries', { source: 'open data', features, skipInvalid: true }); assert.equal(r.saved, 1); if (taken) assert.equal(r.errors[0].code, 'BOUNDARY_EXISTS');
    const b = (await list(admin, 'communeBoundaries')).find((x) => x.communeId === free[0]); assert.equal(b.verified, false); await put(C.gis, 'communeBoundaries', b.id, { status: 'VERIFIED_OFFICIAL', reference: 'Decree test' }); assert.equal((await list(admin, 'communeBoundaries')).find((x) => x.id === b.id).verified, true);
    const again = await C.gis.post('/map/import/communeBoundaries', { source: 'open data', features: [features[0]], dryRun: true }); assert.equal(again.errors[0].code, 'BOUNDARY_EXISTS'); await C.gis.post(`/communes/${free[0]}/boundary/archive`, { reason: 'test' });
  });
  test('the reliability of a layer closed to a role is closed too', async () => {
    const seen = async () => (await list(C.planner, 'featureQuality')).some((x) => x.layer === 'streets'); assert.equal(await seen(), true); await C.gis.put('/map/layers/streets', { shown: true, roles: ['DRIVER'] }); assert.equal(await seen(), false); await C.gis.put('/map/layers/streets', { shown: true, roles: [] }); assert.equal(await seen(), true);
  });
  test('an export carries the reliability of every shape', async () => { const g = await C.gis.get('/map/export/streets'); const f = g.features.find((x) => x.id === X.road.id); assert.deepEqual([f.properties.verification, f.properties.reference], ['PRELIMINARY', 'DTP Khenchela, 12/2026']); assert.ok(g.features.every((x) => x.properties.verification)); });
  test('a reference map needs control points and measured errors', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('map')]); const file = await C.gis.ok('POST', '/api/v1/files?category=DOCUMENT', png); const cp = [1, 2, 3].map((n) => ({ label: `P${n}`, lng: 7 + n / 10, lat: 35, errorM: n * 100 }));
    const b = { name: 'Road map', fileId: file.id, bounds: [6.4, 34.3, 7.6, 35.8], source: 'photograph', method: 'spline', sourceCrs: 'EPSG:32632', controlPoints: cp, rmseM: 3911, maxErrorM: 11286 };
    await C.planner.refused('FORBIDDEN', 'POST', '/map/references', b); await C.gis.refused('REFERENCE_CONTROL', 'POST', '/map/references', { ...b, controlPoints: cp.slice(0, 2) }); await C.gis.refused('REFERENCE_CONTROL', 'POST', '/map/references', { ...b, rmseM: null }); await C.gis.refused('INVALID_VALUE', 'POST', '/map/references', { ...b, bounds: [7, 35, 6, 36] }); await C.gis.refused('INVALID_VALUE', 'POST', '/map/references', { ...b, status: 'VERIFIED_OFFICIAL' });
    const m = await C.gis.post('/map/references', b); assert.deepEqual([m.status, m.bounds, m.controlPoints.length, m.rmseM], ['UNVERIFIED', b.bounds, 3, 3911]); const n = await C.gis.put(`/map/references/${m.id}`, { ...b, enabled: false, version: m.version }); assert.equal(n.enabled, false); await C.gis.refused('STALE_RECORD', 'PUT', `/map/references/${m.id}`, { ...b, version: m.version });
  });
});
