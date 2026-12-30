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
  for (const [a, f] of [['Driver One', 'Driver'], ['Leader One', 'Team leader'], ['Elec One', 'Electrician'], ['Control One', 'Supervisor'], ['Entry One', 'Other'], ['Waste Boss', 'Other']]) await add('people', { 'Arabic name': a, 'French name': a, Function: f });
  await add('people', { 'Arabic name': 'Collection A', Activity: 'Cleanliness' }, ['Driver One', 'Leader One'], { Leader: 'Leader One' }, /^Teams/);
  await add('people', { 'Arabic name': 'Lighting A', Activity: 'Public lighting' }, ['Elec One'], { Leader: 'Elec One' }, /^Teams/);
  await add('fleet', { Registration: 'TEST-0001-40', Type: 'Compactor', Capacity: '10', Driver: 'Driver One' });
});
await step('accounts linked to employees', async () => { await account('driver1', 'Driver One', /^Driver/); await account('control1', 'Control One', /supervisor/i); await account('elec1', 'Elec One', 'Field worker'); await account('entry1', 'Entry One', 'Data entry officer'); await account('boss1', 'Waste Boss', 'Waste management manager'); });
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

p = await open(phone);
await step('driver starts on the phone and records a stop with photos and GPS', async () => { await login('driver1', 'Temp-pass-2026', 'Driver-route-2026'); await p.locator('main a[href*="/tours/"]').first().click(); await press(/^Start/); await has('In progress'); await p.locator('main').getByRole('button', { name: /Record a collection/ }).last().click(); await evidence(10); await send(); await has(/Recorded on the central server/); await closed(); });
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
await step('every screen in Arabic, French and English, desktop and phone', async () => {
  const pages = ['', 'map', 'alerts', 'field', 'tours', `tours/${tour}`, 'waste', 'points', 'containers', 'lighting', 'green', 'orders', 'evidence', 'sectors', 'assignments', 'communes', 'people', 'fleet', 'equipment', 'fuel', 'performance', 'reports', 'users', 'journal'];
  for (const size of [[1440, 900], [390, 844]]) for (const l of ['ar', 'fr', 'en']) {
    await p.setViewportSize({ width: size[0], height: size[1] }); await lang(p, l);
    for (const x of pages) { await go(x); const s = await p.evaluate(() => ({ dir: document.documentElement.dir, over: document.documentElement.scrollWidth - innerWidth, h1: !!document.querySelector('main h1')?.innerText, raw: document.body.innerText.match(/\b(?:oe|of|oerr|c|n|d|r|t|o|e|s|a|v|f|k|m|g|u|j|rep|conn|notice)\.[a-zA-Z_]+/)?.[0] })); if (s.dir !== (l === 'ar' ? 'rtl' : 'ltr') || s.over > 0 || !s.h1 || s.raw) throw new Error(`${l} ${size[0]} /${x} ${JSON.stringify(s)}`); }
  }
});
p = await open();
await step('the demonstration never calls the institutional API and leads back', async () => {
  await p.goto(U); await p.getByRole('button', { name: /demonstration|تجريبي/ }).click(); await p.waitForTimeout(800); await p.waitForSelector('form'); let calls = 0; p.on('request', (r) => { if (r.url().includes('/api/')) calls += 1; });
  await p.fill('input[autocomplete=username]', 'admin'); await p.fill('input[type=password]', 'admin'); await p.click('button[type=submit]'); await p.waitForSelector('main h1'); await p.waitForTimeout(1500); if (calls) throw new Error(`${calls} API calls`); await p.locator('header button', { hasText: /Institutional|المؤسسة/ }).click(); await p.waitForSelector('form');
});
console.log(`${n} steps passed; refusals seen: ${refusals.join(', ')} (expected: 422 tour without unloading, 409 repeated quantity, 403 field worker)`);
await browser.close();
