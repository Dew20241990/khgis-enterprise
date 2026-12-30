import { chromium } from 'playwright-core';
import { execSync } from 'node:child_process';

const { URL: U, START, PID, SHOTS } = process.env;
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server'] });
let p; let n = 0; const refusals = [];
const open = async (o = {}) => {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', ...o }); const q = await c.newPage();
  q.errors = []; q.on('pageerror', (e) => q.errors.push(e.message)); q.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400 && r.status() !== 401) refusals.push(r.status()); });
  return q;
};
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, geolocation: { latitude: 35.4359, longitude: 7.1434, accuracy: 8 }, permissions: ['geolocation'] };
const step = async (name, f) => {
  try { await f(); await p.waitForTimeout(300); if (p.errors.length) throw new Error(`page error: ${p.errors[0]}`); n += 1; console.log(`ok ${n} ${name}`); } catch (e) {
    await p.screenshot({ path: `${SHOTS}/failure.png` }).catch(() => {}); console.log(`FAIL ${name}\n${String(e.message).slice(0, 600)}\n${(await p.locator('[role=dialog],[role=alert]').allInnerTexts()).join(' | ').slice(0, 600)}`); await browser.close(); process.exit(1);
  }
};
const lang = (q, l) => q.locator(`button[title="${{ ar: 'العربية', fr: 'Français', en: 'English' }[l]}"]:visible`).first().click();
const login = async (user, password, next) => {
  await p.goto(U); await p.waitForSelector('form'); await lang(p, 'en'); await p.fill('input[autocomplete=username]', user); await p.fill('input[type=password]', password); await p.click('button[type=submit]');
  if (next) { await p.getByLabel('Repeat the new password').waitFor(); await p.getByLabel('Current password').fill(password); await p.getByLabel('New password', { exact: true }).fill(next); await p.getByLabel('Repeat the new password').fill(next); await p.click('button[type=submit]'); }
  await p.waitForSelector('main h1', { timeout: 15000 });
};
const go = async (path) => { await p.evaluate((x) => { history.pushState({}, '', x); dispatchEvent(new PopStateEvent('popstate')); }, `/${path}`); await p.waitForTimeout(600); };
const dlg = () => p.locator('[role=dialog]').last();
const closed = () => p.waitForFunction(() => !document.querySelector('[role=dialog]'), null, { timeout: 10000 });
const has = (t) => p.getByText(t).first().waitFor({ timeout: 15000 });
const press = (name) => p.locator('main').getByRole('button', { name }).or(p.locator('main').getByRole('tab', { name })).first().click();
const act = async (name) => { await dlg().getByRole('button', { name }).last().click(); await p.waitForTimeout(700); };
const row = (t) => p.locator('main table tbody tr', { hasText: t }).first().click();
const fill = async (o) => {
  for (const [k, v] of Object.entries(o)) {
    const f = dlg().getByLabel(new RegExp(`^${k}`)).first();
    if (await f.evaluate((e) => e.tagName) !== 'SELECT') { await f.fill(String(v)); continue; }
    const value = await f.locator('option').evaluateAll((os, x) => os.find((e) => e.textContent.includes(x))?.value, v);
    if (!value) throw new Error(`"${k}" has no choice "${v}"`); await f.selectOption(value);
  }
};
const tick = async (...names) => { for (const x of names) await dlg().locator('label', { hasText: x }).locator('input[type=checkbox]').first().check(); };
const save = async () => { await dlg().locator('button[type=submit]').click(); };
const add = async (path, values, ticks = [], more = {}, tab) => { await go(path); if (tab) await press(tab); await press(/^Add/); await fill(values); await tick(...ticks); await fill(more); await save(); await closed(); };
const picture = (hue) => p.evaluate((h) => new Promise((res) => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const x = c.getContext('2d'); for (let i = 0; i < 300; i += 1) { x.fillStyle = `hsl(${h + i % 40} 60% ${30 + (i * 7) % 50}%)`; x.fillRect((i * 97) % 1600, (i * 61) % 1200, 120, 90); } c.toBlob(async (b) => res([...new Uint8Array(await b.arrayBuffer())]), 'image/jpeg', 0.9); }), hue).then((a) => ({ name: `${hue}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(a) }));
const evidence = async (seed) => { const f = dlg().locator('input[type=file]'); await f.nth(0).setInputFiles(await picture(seed)); await f.nth(1).setInputFiles(await picture(seed + 90)); await dlg().getByRole('button', { name: /My position/ }).click(); await dlg().getByText('35.43590').waitFor(); };
const send = () => dlg().getByRole('button', { name: 'Submit', exact: true }).click();
const account = async (user, person, role) => { await go('users'); await press(/New account/); await fill({ User: user, 'Display name': person, 'Temporary password': 'Temp-pass-2026', 'Linked employee': person }); await tick(role); await save(); await closed(); };

p = await open(); const office = p;
await step('administrator must replace the temporary password', () => login('admin', 'First-pass-2026', 'Operations-2026!'));
await step('people, teams, truck', async () => {
  for (const [a, f] of [['Driver One', 'Driver'], ['Leader One', 'Team leader'], ['Elec One', 'Electrician'], ['Control One', 'Supervisor'], ['Entry One', 'Other'], ['Waste Boss', 'Other'], ['Gis One', 'Other'], ['Reader One', 'Other']]) await add('people', { 'Arabic name': a, 'French name': a, Function: f });
  await add('people', { 'Arabic name': 'Collection A', Activity: 'Cleanliness' }, ['Driver One', 'Leader One'], { Leader: 'Leader One' }, /^Teams/);
  await add('people', { 'Arabic name': 'Lighting A', Activity: 'Public lighting' }, ['Elec One'], { Leader: 'Elec One' }, /^Teams/);
  await add('fleet', { Registration: 'TEST-0001-40', Type: 'Compactor', Capacity: '10', Driver: 'Driver One' });
});
await step('accounts linked to employees', async () => { await account('driver1', 'Driver One', /^Driver/); await account('control1', 'Control One', /supervisor/i); await account('elec1', 'Elec One', 'Field worker'); await account('entry1', 'Entry One', 'Data entry officer'); await account('boss1', 'Waste Boss', 'Waste management manager'); await account('gis1', 'Gis One', 'GIS administrator'); await account('reader1', 'Reader One', 'Field worker'); });
await step('unloading centre configured', async () => { await go('waste'); await press(/^Unloading centres/); await press(/New centre/); await fill({ 'Arabic name': 'CET test', Commune: 'Khenchela' }); await save(); await closed(); await has('CTR-001'); });
await step('sector drawn on the map', async () => {
  await go('sectors'); await press(/Draw a sector/); await p.waitForTimeout(400); const m = await p.locator('.leaflet-container').boundingBox();
  for (const [x, y] of [[0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7]]) { await p.mouse.click(m.x + m.width * x, m.y + m.height * y); await p.waitForTimeout(350); }
  await press(/Continue/); await fill({ 'Arabic name': 'Centre', Commune: 'Khenchela' }); await save(); await closed();
});
await step('team assigned to the sector', async () => { await go('assignments'); await press(/Assign a team/); await fill({ Sector: 'Centre' }); await fill({ Team: 'Collection A', Vehicle: 'TEST-0001' }); await save(); await closed(); });
await step('collection point and tour, crew proposed from the sector', async () => {
  await go('points'); await press(/^Add/); await fill({ 'Arabic name': 'Point test', Type: 'Public collection', Commune: 'Khenchela', Latitude: '35.4358', Longitude: '7.1433' }); await save(); await closed();
  await go('tours'); await press(/Plan a tour/); await fill({ Sector: 'Centre', Unloading: 'CET test' }); await tick('Point test'); await save(); await p.waitForURL(/tours\/.+/); await press(/Assign truck/); await save(); await closed(); await has('Driver One');
});
const tour = p.url().split('/tours/')[1];

// The main map as an editor: everything is drawn with the mouse, then checked in the central database through the API.
const call = (method, path, body) => p.evaluate(async ([m, x, b]) => { const r = await (await fetch('/api/v1/auth/refresh', { method: 'POST', headers: { 'X-Requested-With': 'oures' } })).json(); const a = await fetch(`/api/v1${x}`, { method: m, headers: { Authorization: `Bearer ${r.accessToken}`, 'Content-Type': 'application/json' }, body: b && JSON.stringify(b) }); const j = await a.json().catch(() => null); return { status: a.status, body: j?.items ?? j }; }, [method, path, body]);
const rec = async (res, name) => { const r = (await call('GET', `/resources/${res}`)).body.find((x) => x.nameAr === name || x.code === name); if (!r) throw new Error(`${name} is not in the database`); return r; };
const expect = (ok, why) => { if (!ok) throw new Error(why); };
const spot = async (x, y) => { const m = await p.locator('.leaflet-container').boundingBox(); return [m.x + m.width * x, m.y + m.height * y]; };
const clicks = async (...at) => { for (const [x, y] of at) { await p.mouse.click(...(await spot(x, y))); await p.waitForTimeout(350); } };
const pull = async (loc, dx, dy) => { const b = await loc.boundingBox(); const x = b.x + b.width / 2; const y = b.y + b.height / 2; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await p.mouse.move(x + dx, y + dy, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(300); };
const SHAPE = { points: 'point', spots: 'point', containers: 'point', lighting: 'point', assets: 'point', centers: 'point', streets: 'line', routes: 'line' };
const tool = async (layer) => { await p.locator(`[data-menu=${SHAPE[layer] ?? 'area'}]`).click(); await p.locator(`[data-add=${layer}]`).click(); };
const drawn = async (layer, at, values, title) => { await tool(layer); await p.waitForTimeout(400); await clicks(...at); await press(/^Continue/); await fill(values); await save(); await closed(); await p.locator('main aside h2', { hasText: title }).waitFor(); };
const panel = () => p.locator('main aside');
const find = async (text, title = text) => { await p.getByLabel('Search a code or name').fill(text); await p.locator('main li button', { hasText: title }).first().click(); await panel().locator('h2', { hasText: title }).waitFor(); await p.waitForTimeout(500); };
const reason = async (why) => { await fill({ Reason: why }); await save(); await closed(); };
p = await open(); const gis = p;
await step('map: a polygon is drawn and saved', async () => {
  await login('gis1', 'Temp-pass-2026', 'Gis-editor-2026!'); await go('map'); await press(/^Edit map/); await drawn('neighborhoods', [[0.35, 0.35], [0.5, 0.35], [0.5, 0.5], [0.35, 0.5]], { 'Arabic name': 'Hay Test', Type: 'Neighbourhood' }, 'Hay Test');
  const r = await rec('neighborhoods', 'Hay Test'); expect(r.areaM2 > 0 && r.sectorId && r.communeId, `not saved with its place ${JSON.stringify(r).slice(0, 200)}`);
});
await step('map: a street and a collection route are drawn and saved', async () => {
  await drawn('streets', [[0.36, 0.55], [0.45, 0.56], [0.55, 0.62]], { 'Arabic name': 'Street Test' }, 'Street Test'); await drawn('routes', [[0.4, 0.6], [0.5, 0.65], [0.6, 0.55]], { 'Arabic name': 'Route Test' }, 'Route Test');
  expect((await rec('streets', 'Street Test')).lengthM > 0 && (await rec('routes', 'Route Test')).lengthM > 0, 'no length');
});
await step('map: lighting pole added, then moved; its earlier position is kept', async () => {
  await drawn('lighting', [[0.42, 0.4]], { 'Pole reference': 'P-77', 'Pole type': 'Steel', 'Lamp technology': 'LED' }, 'P-77'); const all = async () => (await call('GET', '/resources/lighting')).body.find((x) => x.poleRef === 'P-77'); const before = await all();
  await panel().getByRole('button', { name: 'Move' }).click(); await p.waitForTimeout(400); await pull(p.locator('.leaflet-marker-icon:has(.sketch-pin)'), 60, 40); await press(/^Continue/); await reason('checked in the street'); await p.waitForTimeout(500);
  const after = await all(); expect(after.lat < before.lat && after.lng > before.lng, 'not moved'); await panel().getByText('Earlier positions').waitFor(); await panel().getByText('checked in the street').waitFor();
});
await step('map: garden, black spot, collection point, asset and commune boundary', async () => {
  await drawn('green', [[0.55, 0.35], [0.62, 0.35], [0.62, 0.42]], { 'Arabic name': 'Garden Test', Type: 'Garden' }, 'Garden Test'); await drawn('spots', [[0.58, 0.48]], { 'Arabic name': 'Spot Test' }, 'Spot Test'); await drawn('points', [[0.6, 0.5]], { 'Arabic name': 'Stop Test' }, 'Stop Test'); await drawn('assets', [[0.65, 0.4]], { 'Arabic name': 'Depot Test', Type: 'Depot' }, 'Depot Test');
  await drawn('boundaries', [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]], { Commune: 'Khenchela', Source: 'test drawing' }, 'Khenchela'); expect((await rec('green', 'Garden Test')).areaM2 > 0 && (await rec('points', 'Spot Test')).spotState && (await call('GET', '/resources/communeBoundaries')).body.length === 1, 'missing');
});
await step('map: an existing shape is changed corner by corner, with undo, and its details edited', async () => {
  await find('Hay Test'); await p.screenshot({ path: `${SHOTS}/map-select.png` }); const before = await rec('neighborhoods', 'Hay Test'); await panel().getByRole('button', { name: 'Edit shape' }).click(); await p.waitForTimeout(500); const corner = p.locator('.leaflet-marker-icon:has(.sketch-vertex)'); expect(await corner.count() === 4, `${await corner.count()} corners`);
  await pull(corner.nth(2), 40, 30); await p.locator('.leaflet-marker-icon:has(.sketch-middle)').first().click(); await p.waitForTimeout(300); expect(await corner.count() === 5, 'corner not added'); await p.screenshot({ path: `${SHOTS}/map-edit.png` }); await press('Undo'); expect(await corner.count() === 4, 'undo failed'); await press(/^Continue/); await reason('surveyed limit'); await p.waitForTimeout(400);
  const after = await rec('neighborhoods', 'Hay Test'); expect(Math.abs(after.areaM2 - before.areaM2) > 1, 'shape unchanged'); await panel().getByRole('button', { name: 'Edit details' }).click(); await fill({ 'French name': 'Cite Test' }); await save(); await closed(); expect((await rec('neighborhoods', 'Hay Test')).nameFr === 'Cite Test', 'details not saved');
});
await step('map: a record is archived, shown on request, restored; a mistaken one is deleted', async () => {
  await find('Street Test'); await panel().getByRole('button', { name: 'Archive' }).click(); await reason('closed street'); await p.waitForTimeout(500); expect((await rec('streets', 'Street Test')).archivedAt, 'not archived'); await p.getByLabel('Search a code or name').fill('Street Test'); await p.waitForTimeout(400); expect(await p.locator('main li button', { hasText: 'Street Test' }).count() === 0, 'still on the map'); await p.getByLabel('Search a code or name').fill('');
  await p.getByLabel('Show archived').check(); await find('Street Test'); await panel().getByRole('button', { name: 'Restore' }).click(); await p.waitForTimeout(900); expect(!(await rec('streets', 'Street Test')).archivedAt, 'not restored'); await p.getByLabel('Show archived').uncheck();
  await find('Depot Test'); await panel().getByRole('button', { name: 'Delete' }).click(); await reason('entered twice'); await p.waitForTimeout(500); expect(!(await call('GET', '/resources/assets')).body.some((x) => x.nameAr === 'Depot Test'), 'not deleted');
});
await step('map: everything is still there after a reload', async () => { await p.reload(); await p.waitForSelector('main h1'); await go('map'); await find('Hay Test', 'Cite Test'); for (const x of ['Street Test', 'Route Test', 'P-77', 'Garden Test', 'Spot Test']) await find(x); });
await step('map: a second authorised account sees the work and changes it; the first sees the change without reloading', async () => {
  p = office; await go('map'); await find('Hay Test', 'Cite Test'); await press(/^Edit map/); await panel().getByRole('button', { name: 'Edit details' }).click(); await fill({ 'Arabic name': 'Hay Second' }); await save(); await closed(); await press(/^Finish editing/); p = gis; await panel().locator('h2').waitFor(); await p.waitForTimeout(18000); await find('Hay Second', 'Cite Test');
});
await step('map: GeoJSON is exported, checked and imported; wrong shapes are refused', async () => {
  const d = p.waitForEvent('download'); await p.getByLabel(/^Export GeoJSON: Streets/).click(); const f = await (await d).path(); const { readFileSync } = await import('node:fs'); const g = JSON.parse(readFileSync(f, 'utf8')); expect(g.type === 'FeatureCollection' && g.features.length === 1 && /LineString$/.test(g.features[0].geometry.type), 'bad export');
  const line = (name, c) => ({ type: 'Feature', properties: { nameAr: name, type: 'road' }, geometry: { type: 'LineString', coordinates: c } }); const file = (features) => ({ name: 'streets.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(JSON.stringify({ type: 'FeatureCollection', features })) });
  await press(/^Edit map/); await press(/^Import file/); await dlg().locator('input[type=file]').setInputFiles(file([line('Import A', [[7.141, 35.434], [7.142, 35.435]]), line('Import B', [[7.143, 35.434], [7.143, 35.434]]), line('Import C', [[200, 95], [201, 96]])])); await fill({ Layer: 'Streets', Commune: 'Khenchela' }); await act(/Check file/); await dlg().getByText('Valid: 1 of 3').waitFor(); await p.screenshot({ path: `${SHOTS}/map-import.png` });
  expect(!(await call('GET', '/resources/streets')).body.some((x) => x.nameAr === 'Import A'), 'saved by the trial'); await act(/Import valid ones only/); await closed(); await rec('streets', 'Import A'); await find('Import A'); expect((await call('GET', '/resources/streets')).body.length === 2, 'invalid shapes saved');
});
await step('map: an account without the right cannot edit, in the screen or through the API', async () => {
  const hay = await rec('neighborhoods', 'Hay Second'); p = await open(); await login('reader1', 'Temp-pass-2026', 'Reader-2026-map'); await go('map'); await find('Hay Second', 'Cite Test'); expect(!(await p.getByRole('button', { name: /Edit map|Edit shape|Archive|Export/ }).count()), 'editing offered');
  const pt = { type: 'Point', coordinates: [7.14, 35.43] };
  for (const [m, x, b] of [['POST', '/features/assets', { nameAr: 'x', nameFr: '', type: 'depot', communeId: hay.communeId, sectorId: null, geometry: pt, source: 'x', notes: '', code: '' }], ['PUT', `/features/neighborhoods/${hay.id}/geometry`, { geometry: hay.geometry, version: hay.version, reason: 'x' }], ['POST', `/features/neighborhoods/${hay.id}/archive`, { reason: 'x' }], ['POST', `/features/neighborhoods/${hay.id}/delete`, { reason: 'x' }], ['POST', '/map/import/streets', { source: 'x', communeId: null, features: [], dryRun: false, skipInvalid: false }], ['GET', '/map/export/streets']]) { const r = await call(m, x, b); expect(r.status === 403, `${m} ${x} answered ${r.status}`); }
  await p.context().close(); p = gis; expect((await rec('neighborhoods', 'Hay Second')).version === hay.version, 'changed');
});
await step('map: layer rights are applied by the server; a new background can be configured', async () => {
  await go('map-settings'); await p.locator('main li', { hasText: 'Streets and roads' }).getByRole('button').click(); await tick('Driver'); await save(); await closed(); await p.screenshot({ path: `${SHOTS}/map-settings.png` }); expect((await call('GET', '/resources/streets')).status === 403, 'layer still readable'); await go('map'); expect(!(await p.getByLabel(/Streets and roads/).count()), 'layer still offered');
  await go('map-settings'); await p.locator('main li', { hasText: 'Streets and roads' }).getByRole('button').click(); await dlg().locator('label', { hasText: 'Driver' }).locator('input').uncheck(); await save(); await closed(); expect((await call('GET', '/resources/streets')).status === 200, 'layer not reopened');
  await press(/^Base map/); await press(/New provider/); await fill({ Name: 'Test tiles', Type: 'Satellite', 'Tile address': 'https://tiles.example.org/{z}/{x}/{y}.png', 'Attribution': 'Example' }); await save(); await closed(); await has('Test tiles');
});
await step('map: reliability is set with its reference; a road and boundary file is previewed, checked and imported', async () => {
  await go('map'); await find('Import A'); await panel().getByText('Unverified').waitFor(); await panel().getByRole('button', { name: 'Set reliability' }).click(); await fill({ Reliability: 'Verified official' }); await save(); await p.waitForTimeout(300); expect(await dlg().isVisible(), 'official without a reference'); await fill({ 'Official reference': 'Test decree 12/2026', 'Accuracy': '2' }); await save(); await closed(); await panel().getByText('Verified official').waitFor(); await panel().getByText('Test decree 12/2026').waitFor();
  const bring = async (file, layer) => { await press(/^Import file/); await dlg().locator('input[type=file]').setInputFiles(`gis/data/${file}`); await fill({ Layer: layer }); await act(/Check file/); };
  if (!(await p.locator('main').getByRole('button', { name: /^Import file/ }).count())) await press(/^Edit map/); await bring('roads-preliminary.geojson', 'Streets'); await dlg().getByText('Valid: 18 of 18').waitFor(); await p.waitForTimeout(500); await p.screenshot({ path: `${SHOTS}/map-roads.png` }); await act(/^Import 18/); await closed();
  await bring('commune-boundaries-osm.geojson', 'Commune boundaries'); await dlg().getByText('Valid: 20 of 21').waitFor(); await dlg().getByText(/already has a boundary/).waitFor(); await act(/Import valid ones only/); await closed(); await p.waitForTimeout(800);
  const b = (await call('GET', '/resources/communeBoundaries')).body; const q = (await call('GET', '/resources/featureQuality')).body; expect(b.length === 21 && b.every((x) => !x.verified) && q.filter((x) => x.layer === 'streets' && x.status === 'PRELIMINARY').length === 18, 'wrong state'); await press(/^Finish editing/); await p.getByText('Boundaries shown are not official').waitFor();
});
await step('map: names in Arabic, French or both; a reference map with its error; filter by reliability', async () => {
  await find('RN 32'); await p.waitForTimeout(600); const names = p.getByLabel('Names on the map'); const langs = () => p.locator('.map-label span').evaluateAll((e) => [...new Set(e.map((x) => `${x.lang}-${x.dir}`))].sort().join()); await names.selectOption('both'); await p.waitForTimeout(300); expect(await langs() === 'ar-rtl,fr-ltr', `both: ${await langs()}`); await names.selectOption('fr'); await p.waitForTimeout(300); expect(!(await langs()).includes('ar') || (await p.locator('.map-label span[lang=fr]').count()) > 0, 'french'); await names.selectOption('none'); await p.waitForTimeout(300); expect(await p.locator('.map-label').count() === 0, 'still named'); await names.selectOption('both'); await p.waitForTimeout(300);
  const boxes = await p.locator('.map-label').evaluateAll((e) => e.map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })); expect(boxes.length > 3 && !boxes.some((a, i) => boxes.some((c, j) => j > i && a[0] < c[2] && a[2] > c[0] && a[1] < c[3] && a[3] > c[1])), `${boxes.length} names, some overlap`);
  await go('map-settings'); await press(/^Reference maps/); await press(/Add reference map/); const dir = process.env.REFMAP; const about = { name: 'Old road map', bounds: [6.35, 33.88, 7.72, 35.82], source: 'photograph', licenceNote: '', mapDate: '', status: 'UNVERIFIED', method: 'Thin plate spline', sourceCrs: 'EPSG:32632', controlPoints: [1, 2, 3].map((n) => ({ label: `P${n}`, lng: 7, lat: 35, errorM: n })), rmseM: 3911, maxErrorM: 11286, notes: '' };
  const f = dlg().locator('input[type=file]'); await f.nth(0).setInputFiles(dir ? `${dir}/wilaya-road-map.png` : await picture(40)); await f.nth(1).setInputFiles(dir ? `${dir}/wilaya-road-map.json` : { name: 'about.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(about)) }); await dlg().getByText('Control points', { exact: true }).waitFor(); await act('Save'); await closed(); await p.waitForTimeout(500);
  await go('map'); await p.locator('main fieldset', { hasText: 'Reference maps' }).locator('input[type=checkbox]').check(); await p.waitForFunction(() => document.querySelector('.leaflet-reference-pane img')?.naturalWidth > 0); await p.getByText(/Mean error 3,911 m/).waitFor(); await find('RN 32'); await p.waitForTimeout(700); await p.screenshot({ path: `${SHOTS}/map-reference.png` });
  await press(/^Filters/); await p.getByLabel(/^Reliability/).selectOption('VERIFIED_OFFICIAL'); await p.getByLabel('Search a code or name').fill('RN 32'); await p.waitForTimeout(300); expect(await p.locator('main li button', { hasText: 'RN 32' }).count() === 0, 'filter ignored'); await p.getByLabel('Search a code or name').fill(''); await p.getByLabel(/^Reliability/).selectOption('');
});
await step('map: printed on A4 and A3, both ways, at the announced scale, with the warning on unofficial limits', async () => {
  await press(/^Print map/); const sheet = p.locator('.map-sheet'); await sheet.waitFor(); const field = (n) => p.locator('.map-paper-tools').getByLabel(n); await field('Map title').fill('Khenchela \u2014 \u0627\u0644\u0637\u0631\u0642'); await field('Notes').fill('Test sheet'); const { readFileSync } = await import('node:fs');
  for (const [paper, way, scale, mm] of [['A4', 'landscape', '250000', [297, 210]], ['A4', 'portrait', '500000', [210, 297]], ['A3', 'landscape', '200000', [420, 297]], ['A3', 'portrait', '250000', [297, 420]]]) {
    await field(/^Paper/).selectOption(paper); await field(/^Orientation/).selectOption(way); await field(/^Scale/).selectOption(scale); await p.waitForTimeout(900); const size = await sheet.evaluate((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height].map((x) => Math.round((x * 25.4) / 96)); }); expect(size.join() === mm.join(), `sheet ${size}`);
    const text = await sheet.innerText(); for (const x of ['Legend', 'Scale', '1:', 'EPSG', 'Test sheet', 'unofficial and unverified', 'approximate', 'Date']) expect(text.includes(x), `${paper} ${way}: no "${x}"`); expect(await sheet.getByRole('img', { name: 'North' }).count() === 1 && await sheet.getByRole('img', { name: 'Scale bar' }).count() === 1, 'no north or scale bar');
    const cut = await sheet.evaluate((e) => [...e.querySelectorAll('.map-about, .map-legend, header, footer, aside, footer > div')].filter((x) => x.scrollHeight > x.clientHeight + 2 || x.scrollWidth > x.clientWidth + 2).map((x) => `${x.className || x.tagName} ${x.scrollHeight}/${x.clientHeight}`)); expect(!cut.length, `${paper} ${way} cut: ${cut}`);
    const pdf = await p.pdf({ path: `${SHOTS}/print-${paper}-${way}.pdf`, preferCSSPageSize: true, printBackground: true }); const raw = readFileSync(`${SHOTS}/print-${paper}-${way}.pdf`, 'latin1'); const media = [...raw.matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/g)].map((m) => [m[1], m[2]].map((x) => Math.round((x / 72) * 25.4)).join('x')); expect(pdf.length > 0 && media.length === 1 && Math.abs(media[0].split('x')[0] - mm[0]) < 2 && Math.abs(media[0].split('x')[1] - mm[1]) < 2, `paper ${media}`);
  }
  await p.keyboard.press('Escape'); await sheet.waitFor({ state: 'detached' }); await lang(p, 'ar'); await p.locator('main button', { hasText: '\u0637\u0628\u0627\u0639\u0629 \u0627\u0644\u062e\u0631\u064a\u0637\u0629' }).click(); await sheet.waitFor(); await p.waitForTimeout(900); await p.screenshot({ path: `${SHOTS}/print-ar.png` }); await p.pdf({ path: `${SHOTS}/print-ar.pdf`, preferCSSPageSize: true, printBackground: true }); await p.keyboard.press('Escape'); await sheet.waitFor({ state: 'detached' }); await lang(p, 'en');
});
p = office;

p = await open(phone);
await step('driver starts on the phone and records a stop with photos and GPS', async () => { await login('driver1', 'Temp-pass-2026', 'Driver-route-2026'); await p.locator('main a[href*="/tours/"]').first().click(); await press(/^Start/); await has('In progress'); await p.locator('main').getByRole('button', { name: /Record a collection/ }).last().click(); await evidence(10); await send(); await has(/Recorded on the central server/); await closed(); });
// The phone's part is played through the same API calls as the Android application; its screens are tested on a device, not here.
const driver = p; const track = { id: crypto.randomUUID() };
await step('tracking: the phone starts a session and sends its positions; the office sees the vehicle, its driver and the last update', async () => {
  const o = (await call('GET', '/tracking/options')).body; const v = o.vehicles[0]; const t0 = Date.now() - 14 * 60000; const at = (sec) => new Date(t0 + sec * 1000).toISOString();
  const s = await call('POST', '/tracking/sessions', { id: track.id, vehicleId: v.id, tourId: v.tours[0].id, startedAt: at(0), noticeAcceptedAt: at(0), device: 'Browser test', appVersion: 'test' }); expect(s.status === 200, JSON.stringify(s.body)); track.ref = s.body.ref;
  const pts = []; const put = (sec, lat, lng) => pts.push({ seq: pts.length + 1, lat, lng, accuracyM: 6, speedMs: 5, headingDeg: 45, recordedAt: at(sec) });
  for (let i = 0; i < 12; i += 1) put(5 + i * 10, 35.4330 + i * 0.00023, 7.1400 + i * 0.0003); for (let i = 0; i < 14; i += 1) put(130 + i * 18, 35.4358, 7.1433 + (i % 2) * 0.00004); for (let i = 0; i < 6; i += 1) put(380 + i * 10, 35.4362 + i * 0.0004, 7.1436); for (let i = 0; i < 12; i += 1) put(720 + i * 9, 35.4420 + i * 0.0002, 7.1450 + i * 0.0004);
  const r = await call('POST', `/tracking/sessions/${track.id}/points`, { points: pts, pending: 3 }); expect(r.body.accepted === pts.length, JSON.stringify(r.body)); const again = await call('POST', `/tracking/sessions/${track.id}/points`, { points: pts.slice(0, 5), pending: 3 }); expect(again.body.duplicates === 5 && again.body.accepted === 0, 'duplicates stored');
  p = office; await go('tracking'); await has('Mobile GPS'); await p.locator('main li button', { hasText: 'TEST-0001-40' }).click(); await p.locator('main section', { hasText: 'Driver One' }).getByText('Last contact').waitFor(); await has('3 positions still on the phone'); await has(/Interruptions: 1/); await has(/PC-0001/); await p.waitForTimeout(500); await p.screenshot({ path: `${SHOTS}/tracking.png` });
  const [d] = await Promise.all([p.waitForEvent('download'), press(/^Export GeoJSON/)]); const g = JSON.parse((await import('node:fs')).readFileSync(await d.path(), 'utf8')); expect(g.features.length === pts.length + 1 && g.features[0].geometry.coordinates.length === 2, 'route export');
  await go('map'); await find('VH-001', 'TEST-0001-40'); await panel().getByText('Phone GPS').waitFor();
});
await step('tracking: ended on the phone, then found in the history by date, vehicle and state; consultations are listed', async () => {
  p = driver; const e = await call('POST', `/tracking/sessions/${track.id}/end`, { endedAt: new Date().toISOString(), expected: 44 }); expect(e.body.state === 'COMPLETED', JSON.stringify(e.body));
  p = office; await go('tracking'); await press(/^History/); await p.locator('main').getByLabel('Status').selectOption('OFFLINE'); await has('Nothing found.'); await p.locator('main').getByLabel('Status').selectOption('COMPLETED'); await p.locator('main').getByLabel('Vehicle').selectOption({ index: 1 }); await p.locator('main li button', { hasText: 'Completed' }).click(); await has('Measured distance'); await press(/^Who consulted/); await p.locator('main tbody tr', { hasText: track.ref }).first().waitFor(); p = driver;
});
await step('tracking: refused to a driver for the others, and to a reader', async () => { expect((await call('GET', '/tracking/live')).status === 403 && (await call('GET', '/tracking/sessions')).status === 403, 'driver allowed'); expect((await call('GET', '/tracking/mine')).body.length === 1, 'own session'); await go('tracking'); expect(!(await p.locator('main h1', { hasText: 'Tour tracking' }).count()), 'shown to the driver'); await go(`tours/${tour}`); });
await step('without connection the work is kept and not called recorded', async () => { await p.locator('main').getByRole('button', { name: /Record a collection/ }).first().click(); await evidence(40); await p.context().setOffline(true); await send(); await has(/Kept on the phone only/); await has(/Disconnected/); await closed(); });
await step('it is sent once when the connection returns', async () => { await p.context().setOffline(false); await p.waitForFunction(() => /Recorded operations\s*2/i.test(document.body.innerText), null, { timeout: 45000 }); await press(/Complete tour/); await p.waitForTimeout(900); });

p = await open();
await step('supervisor cannot verify before the unloading is recorded', async () => { await login('control1', 'Temp-pass-2026', 'Control-2026-zone'); await go(`tours/${tour}`); await press('Verify'); await has(/No unloading is recorded/); });
await step('typed quantity in kilograms, no ticket; verification', async () => {
  await press(/Record unloading/); if (/weighbridge/i.test(await dlg().innerText())) throw new Error('weighbridge offered'); await fill({ Quantity: '5350', Unit: 'kg', 'Waste category': 'Household' }); await save(); await closed(); await has(/5,350/); await press('Verify'); await p.waitForTimeout(900);
});
p = office;
await step('manager closes the tour', async () => { await go(`tours/${tour}`); await p.locator('main').getByRole('button', { name: /^Close/ }).waitFor({ timeout: 25000 }); await press(/^Close/); await p.waitForTimeout(900); await go('tours'); await has('Closed'); });
p = await open();
await step('data entry officer records quantities without a tour; a repeated entry is questioned', async () => {
  await login('entry1', 'Temp-pass-2026', 'Entry-office-2026'); await go('waste'); const one = async () => { await press(/Record a quantity/); await fill({ Time: '00:05', Quantity: '3.25', Unit: 't', 'Waste category': 'Bulky', Vehicle: 'TEST', Commune: 'Khenchela', 'Unloading centre': 'CET test' }); await save(); };
  await one(); await closed(); await has(/3\.25 t/); await one(); await has(/Is this another unloading/); await act(/No, cancel/); await p.keyboard.press('Escape'); await closed(); if (await p.locator('main table tbody tr').count() !== 2) throw new Error('duplicate recorded');
  if (await p.locator('main').getByRole('button', { name: /Approve/ }).count()) throw new Error('entry officer may approve');
});
const entry = p; p = await open();
await step('manager approves; the record is then locked', async () => { await login('boss1', 'Temp-pass-2026', 'Waste-boss-2026!'); await go('waste'); await row('3.25'); await act(/^Approve/); await dlg().getByText('changes only through').waitFor(); await p.keyboard.press('Escape'); await closed(); });
const boss = p; p = entry;
await step('correction requested, record unchanged until the manager accepts', async () => {
  await p.waitForTimeout(16000); await row('3.25'); await act(/Request a correction/); await fill({ Quantity: '3.75', Reason: 'typing mistake' }); await save(); await has(/has not changed yet/); await p.waitForTimeout(500); await p.keyboard.press('Escape'); await closed(); await has(/3\.25 t/);
  p = boss; await p.waitForTimeout(16000); await press(/^Correction requests/); await has('typing mistake'); await p.screenshot({ path: `${SHOTS}/correction.png` }); await press(/Approve and apply/); await p.waitForTimeout(900); await press(/^Records/); await has(/3\.75 t/); await p.screenshot({ path: `${SHOTS}/waste.png` });
});
await step('categories are editable', async () => { await press(/^Waste categories/); await press(/New category/); await fill({ 'Arabic name': 'test', 'French name': 'Test', 'English name': 'Test category' }); await save(); await closed(); await has('CAT-001'); });
p = office;
await step('containers: batch, QR, labels, distribution, installation, service', async () => {
  await go('containers'); await press(/Register containers/); await fill({ Number: '3', Capacity: '770', Commune: 'Khenchela' }); await save(); await closed(); await press(/QR codes and labels/); await press(/Generate codes/); await has('OU-NAD-KH-000003');
  await p.evaluate(() => { window.print = () => { window.printed = true; }; }); await press(/Select all/); await press(/Preview and print/); await p.waitForFunction(() => window.printed); await p.evaluate(() => dispatchEvent(new Event('afterprint'))); await act(/Yes, printed/); await closed();
  await press(/^Registry/); await press(/Ready to distribute/); await p.waitForTimeout(800); await row('000001'); await act(/Record distribution/); await fill({ 'Handed to': 'Test' }); await save(); await closed(); await row('000001'); await act(/Confirm installation/); await fill({ Latitude: '35.437', Longitude: '7.145' }); await save(); await p.waitForTimeout(900); await act(/Put in service/); await p.keyboard.press('Escape'); await closed();
});
await step('lamp fault reported, validated, ordered, assigned', async () => {
  await go('lighting'); await press(/^Add/); await fill({ Commune: 'Khenchela', 'Pole type': 'Steel', 'Lamp technology': 'LED', Latitude: '35.436', Longitude: '7.144' }); await save(); await closed(); await row('OU-NAD-EP-'); await act(/Report a fault/); await fill({ Operation: 'Repair', Title: 'Lamp off' }); await save(); await p.waitForTimeout(900); await p.keyboard.press('Escape'); await closed();
  await go('orders'); await press(/^Awaiting/); await row('Lamp off'); await act(/Validate/); await act(/Issue order/); await save(); await p.waitForTimeout(800); await act(/Assign team/); await fill({ Team: 'Lighting A' }); await save(); await p.waitForTimeout(900); await p.keyboard.press('Escape'); await closed();
});
p = await open({ ...phone, serviceWorkers: 'allow' });
await step('application opens with no network and shows the order from the phone copy', async () => { await login('elec1', 'Temp-pass-2026', 'Lamp-repair-2026'); await has('Lamp off'); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 25000 }); await p.waitForTimeout(1500); await p.context().setOffline(true); await p.reload(); await has(/Disconnected/); await has('Lamp off'); });
await step('repair submitted after the connection returns', async () => { await p.context().setOffline(false); await p.waitForTimeout(3000); await p.locator('main button', { hasText: 'Lamp off' }).click(); await act(/Start work/); await act(/Submit work/); await evidence(200); await send(); await has(/Recorded on the central server/); });
await step('field worker is refused administration, in the screen and by the API', async () => {
  await p.keyboard.press('Escape'); await go('users'); if (p.url().endsWith('/users')) throw new Error('screen opened');
  const s = await p.evaluate(async () => { const r = await (await fetch('/api/v1/auth/refresh', { method: 'POST', headers: { 'X-Requested-With': 'oures' } })).json(); return (await fetch('/api/v1/resources/users', { headers: { Authorization: `Bearer ${r.accessToken}` } })).status; }); if (s !== 403) throw new Error(`API answered ${s}`);
});
p = office;
await step('manager verifies and closes the repair', async () => { await go('orders'); await press(/^Awaiting/); await p.locator('main table tbody tr', { hasText: 'Lamp off' }).waitFor({ timeout: 25000 }); await row('Lamp off'); await act(/^Verify/); await dlg().locator('button.btn-primary').click(); await dlg().getByText('Closed').first().waitFor(); await p.keyboard.press('Escape'); await closed(); });
await step('server stopped: the save is not called successful; repeated later, it is recorded once', async () => {
  await go('fuel'); execSync(`kill $(cat ${PID})`); await press(/^Add/); await fill({ Vehicle: 'TEST', Litres: '40' }); await save(); await has(/not confirmed/); await has(/Disconnected/); execSync(`bash ${START}`, { stdio: 'ignore' }); await save(); await closed();
  const rows = await p.locator('main table tbody tr').count(); if (rows !== 1) throw new Error(`${rows} records`);
});
await step('map: a container already in the street is recorded, then moved', async () => {
  p = gis; await go('map'); await p.waitForTimeout(500); await press(/^Edit map/); await find('Hay Second', 'Cite Test'); await p.waitForTimeout(400); await drawn('containers', [[0.45, 0.45]], { Type: 'Wheeled', Capacity: '1100', Material: 'HDPE' }, 'OU-NAD-KH-'); const code = await panel().locator('h2').innerText(); const get = () => rec('containers', code); const before = await get(); expect(before.status === 'ACTIVE' && !before.installedOn && before.surveyedOn, 'state');
  await panel().getByRole('button', { name: 'Move' }).click(); await p.waitForTimeout(400); await pull(p.locator('.leaflet-marker-icon:has(.sketch-pin)'), 50, -30); await press(/^Continue/); await reason('moved with the bin'); await p.waitForTimeout(400); const after = await get(); expect(after.lat > before.lat && after.lng > before.lng, 'not moved'); await p.screenshot({ path: `${SHOTS}/map-final.png` }); p = office;
});
await step('Arabic fonts come from this server, in four weights, with joined letters', async () => {
  await lang(p, 'ar'); await go('map'); const hosts = new Set(); p.on('request', (r) => { if (r.resourceType() === 'font' || r.resourceType() === 'stylesheet') hosts.add(new URL(r.url()).host); });
  const r = await p.evaluate(async () => {
    const out = {}; for (const w of [400, 500, 600, 700]) out[w] = (await document.fonts.load(`${w} 16px "IBM Plex Sans Arabic"`, '\u0646\u0638\u0627\u0641\u0629')).length + (await document.fonts.load(`${w} 16px Inter`, 'Propret\u00e9 12')).length;
    const wide = (t, font) => { const c = document.createElement('canvas').getContext('2d'); c.font = `400 40px ${font}`; return c.measureText(t).width; }; const w = '\u0646\u0638\u0627\u0641\u0629'; const f = '"IBM Plex Sans Arabic"';
    return { out, joined: wide(w, f) < wide([...w].join('\u200c'), f) - 5, plex: Math.abs(wide(w, f) - wide(w, 'monospace')) > 1, spacing: getComputedStyle(document.querySelector('main h1')).letterSpacing, family: getComputedStyle(document.body).fontFamily };
  });
  expect(Object.values(r.out).every((x) => x >= 2) && r.joined && r.plex && ['normal', '0px'].includes(r.spacing) && r.family.includes('IBM Plex Sans Arabic'), JSON.stringify(r)); const own = new URL(U).host; expect([...hosts].every((h) => h === own), `fonts from ${[...hosts]}`);
});
await step('long and mixed Arabic, French and Latin values are recorded for the layout check', async () => {
  await lang(p, 'en'); await add('points', { 'Arabic name': '\u0646\u0642\u0637\u0629 \u062c\u0645\u0639 \u062d\u064a 1200 \u0645\u0633\u0643\u0646 (Cit\u00e9 ADL) \u2013 \u0637\u0631\u064a\u0642 \u0628\u0627\u062a\u0646\u0629 RN 88', 'French name': 'Point de collecte Cit\u00e9 1200 logements, route de Batna', Type: 'Public collection', Commune: 'Khenchela', Latitude: '35.4361', Longitude: '7.1461' });
});
await step('language is changed without losing the page or the session', async () => { await go('waste'); for (const l of ['ar', 'fr', 'en']) { await lang(p, l); expect(p.url().endsWith('/waste'), 'page lost'); } await p.reload(); await p.waitForSelector('main h1'); expect(!(await p.locator('form input[type=password]').count()), 'session lost'); });
await step('dialogs and menus work with the keyboard alone', async () => {
  await go('points'); const opener = p.locator('main').getByRole('button', { name: /^Add/ }).first(); await opener.focus(); await p.keyboard.press('Enter'); await dlg().waitFor(); for (let i = 0; i < 40; i += 1) { await p.keyboard.press('Tab'); if (!(await p.evaluate(() => !!document.activeElement.closest('[role=dialog]')))) throw new Error('focus left the dialog'); }
  await p.keyboard.press('Escape'); await closed(); expect(await opener.evaluate((e) => e === document.activeElement), 'focus not returned'); await p.getByRole('button', { name: 'Collapse menu' }).click(); expect((await p.locator('aside').first().boundingBox()).width < 90, 'menu not collapsed'); await p.getByRole('button', { name: 'Expand menu' }).click();
});
await step('every screen in Arabic, French and English, on desktop, tablet and phone: nothing cut, nothing outside the page', async () => {
  const pages = ['', 'map', 'tracking', 'alerts', 'field', 'tours', `tours/${tour}`, 'waste', 'points', 'containers', 'lighting', 'green', 'orders', 'evidence', 'sectors', 'assignments', 'communes', 'people', 'fleet', 'equipment', 'fuel', 'performance', 'reports', 'users', 'map-settings', 'journal'].slice(0, Number(process.env.PAGES ?? 99)); const bad = []; const axe = process.env.AXE && (await import('node:fs')).readFileSync(process.env.AXE, 'utf8');
  for (const size of [[1440, 900], [820, 1180], [390, 844]]) for (const l of ['ar', 'fr', 'en']) {
    await p.setViewportSize({ width: size[0], height: size[1] }); await lang(p, l);
    for (const x of pages) {
      await go(x); const s = await p.evaluate(() => {
        const cut = [...document.querySelectorAll('body *')].filter((e) => { if (e.closest('.leaflet-container, svg, .sr-only, select') || e.clientWidth <= 1 || !e.innerText?.trim()) return false; const c = getComputedStyle(e); if (c.textOverflow === 'ellipsis') return false; const button = e.matches('button, a, label, th, h1, h2, p, dd, dt, .chip'); return ((button || c.overflowX === 'hidden') && e.scrollWidth > e.clientWidth + 2) || (c.overflowY === 'hidden' && e.scrollHeight > e.clientHeight + 3); }).map((e) => `${e.tagName} ${e.innerText.slice(0, 40)}`);
        return { dir: document.documentElement.dir, over: document.documentElement.scrollWidth - innerWidth, h1: !!document.querySelector('main h1')?.innerText, raw: document.body.innerText.match(/\b(?:oe|of|oerr|c|n|d|r|t|o|e|s|a|v|f|k|m|g|u|j|i|ms|rep|conn|notice)\.[a-zA-Z_]{2,}/)?.[0], cut: cut.slice(0, 3) };
      });
      if (s.dir !== (l === 'ar' ? 'rtl' : 'ltr') || s.over > 0 || !s.h1 || s.raw || s.cut.length) bad.push(`${l} ${size[0]} /${x} ${JSON.stringify(s)}`);
      if (process.env.SWEEP && (l === 'ar' || (l === 'fr' && size[0] === 1440))) await p.screenshot({ fullPage: x === '', path: `${SHOTS}/s-${l}-${size[0]}-${x.split('/')[0] || 'home'}${x.includes('/') ? '-one' : ''}.png` });
      if (axe && l === 'ar' && size[0] !== 820) { await p.evaluate(axe); const v = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })).violations.map((y) => `${y.id} x${y.nodes.length}: ${y.nodes[0].html.slice(0, 160)} ${(y.nodes[0].any[0]?.message ?? '').slice(0, 120)}`)); if (v.length) bad.push(`axe ${size[0]} /${x}\n   ${v.join('\n   ')}`); }
    }
  }
  if (bad.length) console.log(bad.join('\n'));
  if (process.env.SWEEP) {
    await p.setViewportSize({ width: 1440, height: 900 }); await lang(p, 'ar'); const shot = (x) => p.waitForTimeout(500).then(() => p.screenshot({ path: `${SHOTS}/x-${x}.png` })); await go('map'); await p.locator('main button', { hasText: '\u062a\u062d\u0631\u064a\u0631 \u0627\u0644\u062e\u0631\u064a\u0637\u0629' }).click(); await p.locator('main input').first().fill('Hay'); await p.locator('main li button').first().click(); await shot('edit'); await p.setViewportSize({ width: 390, height: 844 }); await shot('edit-phone');
    await p.locator('header button').first().click(); await shot('drawer'); await p.keyboard.press('Escape'); await p.setViewportSize({ width: 1440, height: 900 }); await go('points'); await p.locator('main button.btn-primary').first().click(); await dlg().locator('button[type=submit]').click(); await shot('form'); await p.keyboard.press('Escape'); await closed();
    await go('waste'); await p.locator('html').evaluate((e) => e.classList.add('dark')); await shot('dark'); await p.locator('html').evaluate((e) => e.classList.remove('dark')); await p.getByRole('button', { name: '\u0637\u064a \u0627\u0644\u0642\u0627\u0626\u0645\u0629' }).click(); await shot('narrow'); const q = await open(); await q.goto(U); await q.waitForSelector('form'); await lang(q, 'ar'); await q.waitForTimeout(500); await q.screenshot({ path: `${SHOTS}/x-login.png` }); await q.setViewportSize({ width: 390, height: 844 }); await q.screenshot({ path: `${SHOTS}/x-login-phone.png` }); await q.context().close(); await p.locator('aside button').last().click();
  }
  if (bad.length) throw new Error(`${bad.length} screens to correct`);
});
p = await open();
await step('the demonstration never calls the institutional API and leads back', async () => {
  await p.goto(U); await p.getByRole('button', { name: /demonstration|تجريبي/ }).click(); await p.waitForTimeout(800); await p.waitForSelector('form'); let calls = 0; p.on('request', (r) => { if (r.url().includes('/api/')) calls += 1; });
  await p.fill('input[autocomplete=username]', 'admin'); await p.fill('input[type=password]', 'admin'); await p.click('button[type=submit]'); await p.waitForSelector('main h1'); await p.waitForTimeout(1500); if (calls) throw new Error(`${calls} API calls`); await p.locator('header button', { hasText: /Institutional|المؤسسة/ }).click(); await p.waitForSelector('form');
});
console.log(`${n} steps passed; refusals seen: ${refusals.join(', ')} (expected: 422 tour without unloading, 409 repeated quantity, 403 accounts without the right)`);
await browser.close();
