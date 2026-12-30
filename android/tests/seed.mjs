// One driver with one assigned tour, created through the API.
const U = process.env.API; let token;
const call = async (m, p, b) => { const r = await fetch(`${U}/api/v1${p}`, { method: m, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: JSON.stringify(b ?? {}) }); const j = await r.json(); if (!r.ok) throw new Error(`${p} ${JSON.stringify(j)}`); return j; };
const enter = async (u, old, next) => { token = null; token = (await call('POST', '/auth/login', { username: u, password: old })).accessToken; token = (await call('POST', '/auth/password', { currentPassword: old, newPassword: next })).accessToken; };
const pw = process.env.OURES_TEST_PASSWORD; const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers' }).format(new Date());
await enter('admin', 'First-pass-2026', pw); const admin = token;
await call('POST', '/users', { username: 'wheel', displayName: 'سائق', password: 'Temp-pass-2026', roles: ['DRIVER'] }); const d = await call('POST', '/employees', { nameAr: 'سائق', function: 'driver', username: 'wheel' });
const team = await call('POST', '/teams', { nameAr: 'فرقة', activity: 'cleanliness', memberIds: [d.id], leaderId: d.id }); const v = await call('POST', '/vehicles', { registration: '00001-100-40', type: 'compactor' });
const s = await call('POST', '/sectors', { nameAr: 'قطاع', communeId: 'khenchela', source: 'fictitious test shape', geometry: { type: 'Polygon', coordinates: [[[7.14, 35.42], [7.15, 35.42], [7.15, 35.43], [7.14, 35.43], [7.14, 35.42]]] } });
const t = await call('POST', '/tours', { date: day, sectorId: s.id, plannedDeparture: '06:00' }); await call('POST', `/tours/${t.id}/assign`, { vehicleId: v.id, driverId: d.id, teamId: team.id, leaderId: d.id, memberIds: [d.id] });
await enter('wheel', 'Temp-pass-2026', pw); void admin;
