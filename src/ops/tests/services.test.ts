// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { IndexedDbAdapter } from '../core/storage';
import { OpsDb } from '../core/db';
import { COMMUNES, DAIRAS } from '../domain/admin';
import { cleanlinessMetrics, fleetMetrics, greenMetrics, lightingMetrics, tourTonnage } from '../domain/metrics';
import { areaOf, uncoveredArea } from '../geo/sectorGeometry';
import { assignTeam, endAssignment, hoursOverlap, reassignTeam } from '../services/assignments';
import { activateContainer, distributeContainers, generateQrCodes, installContainer, markReady, parseCode, recordPrint, registerContainers, replaceContainer, reportContainer, resolveScan } from '../services/containers';
import { installDevice, recordFuel, recordManualLocation, registerDevice, setGpsStatus, setGreenBoundary } from '../services/fleet';
import { submitIntervention, verifyIntervention } from '../services/interventions';
import { assignOrder, cancelOrder, closeOrder, createPlan, issueDuePlans, issueOrder, reportOrder, startOrder, submitOrder, validateOrder, verifyOrder } from '../services/orders';
import { createRecord, updateRecord } from '../services/registry';
import { responsibleAssignment } from '../services/common';
import { changeBoundary, createSector, importCommuneBoundary, mergeSectors, splitSector } from '../services/sectors';
import { addTourException, assignTour, cancelTour, closeTour, completeTour, planTour, recordStop, recordWaste, returnTour, startTour, verifyTour } from '../services/tours';
import { Bench, box, DAY, refused, seed, today } from './helpers';

type Seed = Awaited<ReturnType<typeof seed>>;
let b: Bench; let s: Seed;
let n = 0;
const key = () => `k${++n}`;
beforeEach(async () => { b = new Bench(); s = await seed(b); });

const crew = (x: Seed) => ({ vehicleId: x.truck.id, driverId: x.driver.id, teamId: x.clean.id, leaderId: x.collector.id, memberIds: [x.collector.id, x.driver.id] });
const plan = (sectorId: string, extra = {}) => ({ date: today(), sectorId, plannedDeparture: '06:00', ...extra });
async function runningTour(extra = {}) {
  const t = await planTour(b.db, plan(s.sector.id, extra));
  await assignTour(b.db, t.id, crew(s));
  return startTour(b.db, t.id);
}

describe('A. geographic sectors', () => {
  it('knows 8 daïras and 21 communes, each in one daïra', () => {
    expect(DAIRAS).toHaveLength(8);
    expect(new Set(COMMUNES.map((c) => c.id)).size).toBe(21);
    expect(COMMUNES.every((c) => DAIRAS.some((d) => d.id === c.dairaId))).toBe(true);
  });
  it('creates a sector with an automatic unique code and a calculated area', () => {
    expect(s.sector.code).toBe('SEC-001');
    expect(s.sector.areaM2).toBe(areaOf(s.sector.geometry));
    expect(s.sector.areaM2).toBeGreaterThan(900_000);
  });
  it('refuses invalid and self-crossing polygons', async () => {
    const make = (geometry: unknown) => createSector(b.db, { nameAr: 'x', communeId: 'khenchela', geometry: geometry as never, source: 't' });
    await refused(make({ type: 'Polygon', coordinates: [[[7, 35], [7.1, 35], [7, 35]]] }), 'GEOM_INVALID');
    await refused(make({ type: 'Polygon', coordinates: [[[7, 35], [7.1, 35.1], [7.1, 35], [7, 35.1], [7, 35]]] }), 'GEOM_SELF_INTERSECT');
    await refused(make({ type: 'Point', coordinates: [7, 35] }), 'GEOM_INVALID');
  });
  it('detects overlaps, and accepts one only when it is explicitly confirmed', async () => {
    const i = { nameAr: 'ب', communeId: 'khenchela', geometry: box(7.145, 35.42), source: 't' };
    await refused(createSector(b.db, i), 'GEOM_OVERLAP');
    await expect(createSector(b.db, { ...i, acceptOverlap: true })).resolves.toMatchObject({ code: 'SEC-002' });
  });
  it('does not call a shared border an overlap', async () => {
    await expect(createSector(b.db, { nameAr: 'ب', communeId: 'khenchela', geometry: box(7.15, 35.42), source: 't' })).resolves.toBeTruthy();
  });
  it('keeps the previous boundary and never rewrites finished operations', async () => {
    const t = await runningTour();
    await refused(changeBoundary(b.db, s.sector.id, box(7.14, 35.42, 0.02), ''), 'REASON_REQUIRED');
    const next = await changeBoundary(b.db, s.sector.id, box(7.14, 35.42, 0.02), 'extension');
    expect(next.geometryVersion).toBe(2);
    expect(b.s.sectorVersions[0]).toMatchObject({ version: 1, reason: 'extension', areaM2: s.sector.areaM2 });
    expect(b.s.tours.find((x) => x.id === t.id)).toMatchObject({ sectorVersion: 1, sectorCode: 'SEC-001' });
  });
  it('splits a sector into two parts without losing area, ends its assignments and moves its points', async () => {
    const p = await createRecord(b.db, 'points', { type: 'public_point', nameAr: 'نقطة', communeId: 'khenchela', lat: 35.428, lng: 7.145, locationSource: 'MANUAL', status: 'ACTIVE' });
    expect(p.sectorId).toBe(s.sector.id);
    const a = await assignTeam(b.db, { sectorId: s.sector.id, teamId: s.clean.id, startDate: today(-5), schedule: DAY });
    const [south, north] = await splitSector(b.db, s.sector.id, [[7.13, 35.425], [7.145, 35.426], [7.16, 35.425]], [{ nameAr: 'ج' }, { nameAr: 'ش' }]);
    expect(Math.abs(south.areaM2 + north.areaM2 - s.sector.areaM2)).toBeLessThan(5);
    expect(uncoveredArea(s.sector.geometry, b.s.sectors)).toBeNull();
    expect(b.s.sectors.find((x) => x.id === s.sector.id)?.status).toBe('SUPERSEDED');
    expect(b.s.assignments.find((x) => x.id === a.id)).toMatchObject({ status: 'ENDED', endDate: today(-1), sectorId: s.sector.id });
    const moved = b.s.points[0].sectorId;
    expect([south.id, north.id]).toContain(moved);
    await refused(splitSector(b.db, south.id, [[7.2, 35.2], [7.3, 35.3]], [{ nameAr: 'x' }, { nameAr: 'y' }]), 'SPLIT_LINE');
  });
  it('merges adjacent sectors only', async () => {
    const east = await createSector(b.db, { nameAr: 'ش', communeId: 'khenchela', geometry: box(7.15, 35.42), source: 't' });
    const far = await createSector(b.db, { nameAr: 'بعيد', communeId: 'khenchela', geometry: box(7.3, 35.42), source: 't' });
    await refused(mergeSectors(b.db, [s.sector.id, far.id], { nameAr: 'm' }), 'MERGE_NOT_ADJACENT');
    await refused(mergeSectors(b.db, [s.sector.id], { nameAr: 'm' }), 'MERGE_COUNT');
    const m = await mergeSectors(b.db, [s.sector.id, east.id], { nameAr: 'مدمج' });
    expect(m.parentIds).toEqual([s.sector.id, east.id]);
    expect(Math.abs(m.areaM2 - s.sector.areaM2 - east.areaM2)).toBeLessThan(5);
  });
  it('measures the uncovered part of an imported commune boundary', async () => {
    const boundary = await importCommuneBoundary(b.db, { communeId: 'khenchela', geometry: box(7.14, 35.42, 0.02, 0.01), source: 'arrêté', fileName: 'k.geojson', verified: true });
    const rest = uncoveredArea(boundary.geometry, b.s.sectors)!;
    expect(Math.abs(rest.areaM2 - (boundary.areaM2 - s.sector.areaM2))).toBeLessThan(5);
    await refused(importCommuneBoundary(b.db, { communeId: 'khenchela', geometry: box(7, 35), source: ' ', fileName: 'x', verified: false }), 'REQUIRED');
  });
});

describe('B. team assignments', () => {
  const base = () => ({ sectorId: s.sector.id, startDate: today(), schedule: DAY });
  it('gives one sector a different team per activity', async () => {
    for (const t of [s.clean, s.light, s.green]) await assignTeam(b.db, { ...base(), teamId: t.id });
    expect(b.s.assignments.map((a) => a.activity).sort()).toEqual(['cleanliness', 'green', 'lighting']);
    await refused(assignTeam(b.db, { ...base(), teamId: s.clean2.id }), 'ASSIGNMENT_CONFLICT');
  });
  it('refuses a vehicle or an employee used elsewhere at the same time', async () => {
    const other = await createSector(b.db, { nameAr: 'ب', communeId: 'khenchela', geometry: box(7.2, 35.42), source: 't' });
    await assignTeam(b.db, { ...base(), teamId: s.clean.id, vehicleId: s.truck.id });
    await refused(assignTeam(b.db, { ...base(), sectorId: other.id, teamId: s.clean2.id, vehicleId: s.truck.id }), 'VEHICLE_CONFLICT');
    await refused(assignTeam(b.db, { ...base(), sectorId: other.id, teamId: s.clean2.id, employeeIds: [s.collector2.id, s.driver.id] }), 'EMPLOYEE_CONFLICT');
    await assignTeam(b.db, { ...base(), sectorId: other.id, teamId: s.clean2.id, vehicleId: s.truck.id, schedule: { ...DAY, start: '13:00', end: '18:00' } });
  });
  it('compares night shifts with the following morning', () => {
    const night = { days: [1], start: '22:00', end: '05:00' };
    expect(hoursOverlap(night, { days: [2], start: '04:00', end: '08:00' })).toBe(true);
    expect(hoursOverlap(night, { days: [2], start: '05:00', end: '08:00' })).toBe(false);
  });
  it('checks dates, schedule and the end of a temporary replacement', async () => {
    await refused(assignTeam(b.db, { ...base(), teamId: s.clean.id, endDate: today(-1) }), 'DATE_ORDER');
    await refused(assignTeam(b.db, { ...base(), teamId: s.clean.id, schedule: { ...DAY, days: [] } }), 'SCHEDULE_INVALID');
    await refused(assignTeam(b.db, { ...base(), teamId: s.clean.id, kind: 'TEMPORARY' }), 'TEMPORARY_END');
  });
  it('reassigns while preserving history and past work orders', async () => {
    const p = await createRecord(b.db, 'points', { type: 'black_spot', nameAr: 'نقطة', communeId: 'khenchela', lat: 35.425, lng: 7.145, status: 'ACTIVE' });
    const o = await reportOrder(b.db, { activity: 'cleanliness', opType: 'cleanup', targetType: 'point', targetId: p.id, title: 'رفع', priority: 'high' });
    await validateOrder(b.db, o.id, true); await issueOrder(b.db, o.id, { priority: 'high', dueDate: today() }); await assignOrder(b.db, o.id, { teamId: s.clean.id });
    const first = await assignTeam(b.db, { ...base(), startDate: today(-10), teamId: s.clean.id });
    const next = await reassignTeam(b.db, first.id, { teamId: s.clean2.id, startDate: today(), schedule: DAY }, 'rotation');
    expect(b.s.assignments.find((a) => a.id === first.id)).toMatchObject({ status: 'ENDED', endDate: today(-1), teamId: s.clean.id });
    expect(responsibleAssignment(b.s.assignments, s.sector.id, 'cleanliness', today(-3))?.teamId).toBe(s.clean.id);
    expect(responsibleAssignment(b.s.assignments, s.sector.id, 'cleanliness', today())?.id).toBe(next.id);
    expect(b.s.workOrders[0].teamId).toBe(s.clean.id);
  });
  it('lets a temporary team take over for its dates only', async () => {
    const perm = await assignTeam(b.db, { ...base(), teamId: s.clean.id });
    await assignTeam(b.db, { ...base(), teamId: s.clean2.id, kind: 'TEMPORARY', endDate: today(2), replacesId: perm.id });
    expect(responsibleAssignment(b.s.assignments, s.sector.id, 'cleanliness', today(1))?.teamId).toBe(s.clean2.id);
    expect(responsibleAssignment(b.s.assignments, s.sector.id, 'cleanliness', today(3))?.teamId).toBe(s.clean.id);
  });
  it('ends an assignment on a later day without cutting it short', async () => {
    const a = await assignTeam(b.db, { ...base(), teamId: s.clean.id });
    await endAssignment(b.db, a.id, today(5), 'fin');
    expect(responsibleAssignment(b.s.assignments, s.sector.id, 'cleanliness', today(5))?.id).toBe(a.id);
    expect(responsibleAssignment(b.s.assignments, s.sector.id, 'cleanliness', today(6))).toBeUndefined();
  });
});

describe('C. waste collection without QR codes', () => {
  it('runs a tour from planning to closure and refuses a second closure', async () => {
    const pts = [];
    for (const lng of [7.142, 7.146]) pts.push(await createRecord(b.db, 'points', { type: 'public_point', nameAr: 'ن', communeId: 'khenchela', lat: 35.425, lng, status: 'ACTIVE' }));
    const t = await runningTour({ pointIds: pts.map((p) => p.id), destination: 'CET' });
    b.as('agent');
    for (const p of pts) await recordStop(b.db, t.id, { clientKey: key(), opType: 'collection', targetType: 'point', targetId: p.id });
    // A stop that matches no registered point is still recorded, at the position given.
    await recordStop(b.db, t.id, { clientKey: key(), opType: 'collection', targetType: null, targetId: null, location: { lat: 35.4255, lng: 7.1444, source: 'MOBILE_GPS', accuracyM: 12.4 } });
    await refused(recordStop(b.db, t.id, { clientKey: key(), opType: 'collection', targetType: 'point', targetId: pts[0].id }), 'POINT_ALREADY_RECORDED');
    await completeTour(b.db, t.id);
    b.as('supervisor');
    await refused(verifyTour(b.db, t.id), 'TOUR_NO_UNLOADING');
    await recordWaste(b.db, t.id, { quantity: 5, destination: 'CET' });
    await recordWaste(b.db, t.id, { quantity: 420, unit: 'kg', destination: 'CET' });
    await verifyTour(b.db, t.id);
    b.as('dispatcher');
    await closeTour(b.db, t.id);
    await refused(closeTour(b.db, t.id), 'ALREADY_CLOSED');
    expect(b.s.interventions.every((x) => x.status === 'VERIFIED')).toBe(true);
    expect(tourTonnage(b.s.waste, t.id)).toBe(5.42);
    expect(cleanlinessMetrics(b.s)).toMatchObject({ tours: 1, completedTours: 1, interventions: 3, waste: { tonnes: 5.42, records: 2 } });
  });
  it('follows the declared order of statuses', async () => {
    const t = await planTour(b.db, plan(s.sector.id));
    await refused(startTour(b.db, t.id), 'INVALID_TRANSITION');
    await refused(closeTour(b.db, t.id), 'INVALID_TRANSITION');
    await refused(recordStop(b.db, t.id, { clientKey: key(), opType: 'collection', targetType: null, targetId: null }), 'TOUR_NOT_STARTED');
    await assignTour(b.db, t.id, crew(s)); await startTour(b.db, t.id);
    await refused(completeTour(b.db, t.id), 'TOUR_NO_OPERATION');
  });
  it('never sends one truck or driver on two tours at once', async () => {
    await runningTour();
    const t2 = await planTour(b.db, plan(s.sector.id, { plannedDeparture: '14:00' }));
    await refused(assignTour(b.db, t2.id, crew(s)), 'VEHICLE_BUSY');
    await refused(assignTour(b.db, t2.id, { ...crew(s), vehicleId: s.truck2.id }), 'DRIVER_BUSY');
    await refused(assignTour(b.db, t2.id, { ...crew(s), vehicleId: s.truck2.id, driverId: s.collector.id }), 'DRIVER_FUNCTION');
  });
  it('accepts typed quantities only', async () => {
    const t = await runningTour();
    await refused(recordWaste(b.db, t.id, { kind: 'WEIGHBRIDGE', quantity: 5, destination: 'CET' }), 'WEIGHBRIDGE_DISABLED');
    await refused(recordWaste(b.db, t.id, { quantity: 0, destination: 'CET' }), 'QUANTITY_INVALID');
    await refused(recordWaste(b.db, t.id, { quantity: 101, destination: 'CET' }), 'QUANTITY_INVALID');
    expect(tourTonnage(b.s.waste, t.id)).toBeNull();
  });
  it('keeps past records readable and never counts one tour twice', () => {
    const w = (x: object) => ({ id: '1', tourId: 'a', kind: 'MANUAL', quantity: 1, unit: 't', at: '2026-01-01', ...x }) as never;
    expect(tourTonnage([w({ kind: 'ESTIMATED', quantity: 6 }), w({ kind: 'WEIGHBRIDGE', quantity: 5.42 })], 'a')).toBe(5.42);
    expect(tourTonnage([w({ kind: 'WEIGHBRIDGE', quantity: 5 }), w({ quantity: 2000, unit: 'kg', quantityKg: 2000 }), w({ status: 'VOID', quantity: 9 })], 'a')).toBe(7);
    expect(tourTonnage([w({ kind: 'MEASURED', unit: 'm3', quantity: 8 })], 'a')).toBeNull();
  });
  it('handles breakdowns, returned tours and cancellations', async () => {
    const t = await runningTour();
    const e = await addTourException(b.db, t.id, { type: 'breakdown', note: 'عطب', replacementVehicleId: s.truck2.id });
    expect(e).toMatchObject({ vehicleId: s.truck2.id, exceptions: [{ fromVehicleId: s.truck.id, toVehicleId: s.truck2.id }] });
    await recordStop(b.db, t.id, { clientKey: key(), opType: 'collection', targetType: null, targetId: null });
    await refused(cancelTour(b.db, t.id, 'x'), 'TOUR_HAS_OPERATIONS');
    await completeTour(b.db, t.id);
    b.as('supervisor');
    await refused(returnTour(b.db, t.id, ''), 'REASON_REQUIRED');
    expect((await returnTour(b.db, t.id, 'نقص')).status).toBe('IN_PROGRESS');
    b.as('admin');
    const c = await planTour(b.db, plan(s.sector.id));
    expect((await cancelTour(b.db, c.id, 'طقس')).status).toBe('CANCELLED');
  });
  it('refuses approval by the person who did the work', async () => {
    const t = await runningTour();
    b.as('supervisor');
    await recordStop(b.db, t.id, { clientKey: key(), opType: 'collection', targetType: null, targetId: null });
    await recordWaste(b.db, t.id, { quantity: 3, destination: 'CET' });
    await completeTour(b.db, t.id);
    await refused(verifyTour(b.db, t.id), 'SELF_APPROVAL');
  });
});

describe('D. containers and QR codes', () => {
  const tpl = { type: 'wheeled_bin' as const, capacityL: 1100, material: 'hdpe' as const, communeId: 'khenchela' };
  async function deployed() {
    const [c] = await registerContainers(b.db, 1, tpl);
    const [q] = await generateQrCodes(b.db, 'container', [c.id]);
    await recordPrint(b.db, [q.id]); await markReady(b.db, [c.id]);
    await distributeContainers(b.db, [c.id], { date: today(), to: 'حي' });
    await installContainer(b.db, c.id, { lat: 35.425, lng: 7.145, source: 'MOBILE_GPS', date: today() });
    return activateContainer(b.db, c.id);
  }
  it('numbers a batch permanently and generates each QR once', async () => {
    const list = await registerContainers(b.db, 3, tpl);
    expect(list.map((c) => c.code)).toEqual(['OU-NAD-KH-000001', 'OU-NAD-KH-000002', 'OU-NAD-KH-000003']);
    await generateQrCodes(b.db, 'container', list.map((c) => c.id));
    await refused(generateQrCodes(b.db, 'container', [list[0].id]), 'QR_EXISTS');
    await reportContainer(b.db, list[2].id, 'RETIRED', 'x');
    expect((await registerContainers(b.db, 1, tpl))[0].code).toBe('OU-NAD-KH-000004');
    await refused(registerContainers(b.db, 501, tpl), 'BATCH_SIZE');
  });
  it('never counts a container as distributed, installed or active before confirmation', async () => {
    const [c] = await registerContainers(b.db, 1, tpl);
    expect(cleanlinessMetrics(b.s)).toMatchObject({ containers: 1, qrGenerated: 0, distributed: 0, installed: 0, active: 0 });
    await refused(activateContainer(b.db, c.id), 'INVALID_TRANSITION');
    await refused(distributeContainers(b.db, [c.id], { date: today(), to: 'x' }), 'INVALID_TRANSITION');
    await generateQrCodes(b.db, 'container', [c.id]);
    await refused(markReady(b.db, [c.id]), 'LABEL_NOT_PRINTED');
  });
  it('installs only with a real position and links the sector around it', async () => {
    const c = await deployed();
    expect(c).toMatchObject({ status: 'ACTIVE', sectorId: s.sector.id, locationSource: 'MOBILE_GPS' });
    expect(cleanlinessMetrics(b.s)).toMatchObject({ qrGenerated: 1, distributed: 1, installed: 1, active: 1 });
    const [d] = await registerContainers(b.db, 1, tpl);
    await refused(installContainer(b.db, d.id, { lat: 35.4, lng: 7.1, source: 'UNKNOWN', date: today() }), 'LOCATION_REQUIRED');
  });
  it('reads bare codes and addresses, and separates invalid from unknown', async () => {
    const c = await deployed();
    expect(parseCode(' ou-nad-kh-000001 ')).toBe('OU-NAD-KH-000001');
    expect(parseCode('https://x.dz/app/s/OU-NAD-KH-000001?a=1')).toBe('OU-NAD-KH-000001');
    expect(resolveScan(b.s, c.code)).toMatchObject({ kind: 'found', targetId: c.id, targetType: 'container' });
    expect(resolveScan(b.s, 'https://example.com')).toEqual({ kind: 'invalid' });
    expect(resolveScan(b.s, 'OU-NAD-KH-999999')).toEqual({ kind: 'unknown', code: 'OU-NAD-KH-999999' });
  });
  it('requires two different photographs and refuses a repeated submission', async () => {
    const c = await deployed();
    b.as('agent');
    const [p1, p2, same] = [await b.photo('a'), await b.photo('b'), await b.photo('a')];
    const base = { activity: 'cleanliness' as const, targetType: 'container' as const, targetId: c.id };
    await refused(submitIntervention(b.db, { ...base, clientKey: key(), opType: 'container_repair', beforePhotoId: p1.id }), 'PHOTO_REQUIRED');
    await refused(submitIntervention(b.db, { ...base, clientKey: key(), opType: 'collection', beforePhotoId: p1.id, afterPhotoId: same.id }), 'PHOTO_SAME');
    const k = key();
    const x = await submitIntervention(b.db, { ...base, clientKey: k, opType: 'collection', beforePhotoId: p1.id, afterPhotoId: p2.id });
    expect(x).toMatchObject({ status: 'SUBMITTED', sectorId: s.sector.id, employeeId: s.collector.id, teamId: s.clean.id });
    await refused(submitIntervention(b.db, { ...base, clientKey: k, opType: 'collection' }), 'DUPLICATE_SUBMISSION');
    await refused(submitIntervention(b.db, { ...base, clientKey: key(), opType: 'collection' }), 'DUPLICATE_SUBMISSION');
    await refused(verifyIntervention(b.db, x.id, true), 'FORBIDDEN');
    b.as('supervisor');
    expect((await verifyIntervention(b.db, x.id, true)).verifiedBy).toBe('supervisor');
    await refused(verifyIntervention(b.db, x.id, true), 'INVALID_TRANSITION');
  });
  it('refuses operations on a container that is not in service, and replaces a damaged one', async () => {
    const [c] = await registerContainers(b.db, 1, tpl);
    await refused(submitIntervention(b.db, { clientKey: key(), activity: 'cleanliness', opType: 'collection', targetType: 'container', targetId: c.id }), 'CONTAINER_NOT_IN_SERVICE');
    const old = await deployed();
    await reportContainer(b.db, old.id, 'DAMAGED', 'حريق');
    await refused(replaceContainer(b.db, old.id, c.id, 'x'), 'INVALID_REFERENCE');
    const [q] = await generateQrCodes(b.db, 'container', [c.id]); await recordPrint(b.db, [q.id]); await markReady(b.db, [c.id]);
    expect(await replaceContainer(b.db, old.id, c.id, 'x')).toMatchObject({ status: 'REPLACED', replacedById: c.id });
  });
  it('flags work done by a team other than the one in charge of the sector', async () => {
    const c = await deployed();
    await assignTeam(b.db, { sectorId: s.sector.id, teamId: s.clean2.id, startDate: today(), schedule: DAY });
    b.as('agent');
    expect((await submitIntervention(b.db, { clientKey: key(), activity: 'cleanliness', opType: 'collection', targetType: 'container', targetId: c.id })).outsideAssignment).toBe(true);
  });
});

describe('E. public lighting', () => {
  it('goes from asset registration to a verified repair', async () => {
    const l = await createRecord(b.db, 'lighting', { poleType: 'steel', lampTech: 'led', powerW: 80, communeId: 'khenchela', lat: 35.425, lng: 7.145 });
    expect(l).toMatchObject({ code: 'OU-NAD-EP-000001', condition: 'UNVERIFIED', sectorId: s.sector.id });
    expect(lightingMetrics(b.s)).toMatchObject({ assets: 1, operational: 0, unverified: 1 });
    await generateQrCodes(b.db, 'lighting', [l.id]);
    expect(resolveScan(b.s, l.code)).toMatchObject({ targetType: 'lighting', targetId: l.id });
    const rep = { activity: 'lighting' as const, opType: 'lamp_replacement' as const, targetType: 'lighting' as const, targetId: l.id, title: 'مصباح', priority: 'high' as const };
    const o = await reportOrder(b.db, rep);
    await refused(reportOrder(b.db, rep), 'DUPLICATE_OPEN_ORDER');
    await validateOrder(b.db, o.id, true);
    expect(b.s.lighting[0].condition).toBe('FAULTY');
    await issueOrder(b.db, o.id, { priority: 'high', dueDate: today(1) });
    await refused(assignOrder(b.db, o.id, { teamId: s.clean.id }), 'TEAM_ACTIVITY');
    await assignOrder(b.db, o.id, { teamId: s.light.id });
    await refused(startOrder(b.as('agent').db, o.id), 'NOT_ASSIGNED_TEAM');
    b.as('agent', 'elec');
    await startOrder(b.db, o.id);
    const [p1, p2] = [await b.photo('l1'), await b.photo('l2')];
    await refused(submitOrder(b.db, o.id, { clientKey: key(), beforePhotoId: p1.id }), 'PHOTO_REQUIRED');
    await submitOrder(b.db, o.id, { clientKey: key(), beforePhotoId: p1.id, afterPhotoId: p2.id, partsUsed: 'LED 80W', costDa: 4500 });
    b.as('supervisor', 'elec');
    await refused(verifyOrder(b.db, o.id, true), 'SELF_APPROVAL');
    b.as('supervisor');
    await verifyOrder(b.db, o.id, true); await closeOrder(b.db, o.id);
    await refused(closeOrder(b.db, o.id), 'ALREADY_CLOSED');
    expect(lightingMetrics(b.s)).toMatchObject({ operational: 1, faulty: 0, openRequests: 0, completedRepairs: 1, interventions: 1 });
  });
});

describe('F. green spaces', () => {
  it('registers an area with its boundary, plans irrigation and verifies it', async () => {
    const g = await createRecord(b.db, 'green', { nameAr: 'حديقة', type: 'park', communeId: 'khenchela', sectorId: s.sector.id, irrigation: 'drip', teamId: s.green.id });
    expect(greenMetrics(b.s).verifiedAreaM2).toBe(0);
    await setGreenBoundary(b.db, g.id, box(7.142, 35.422, 0.001));
    expect(greenMetrics(b.s).verifiedAreaM2).toBe(b.s.green[0].areaM2);
    await createPlan(b.db, { activity: 'green', opType: 'irrigation', targetType: 'green', targetId: g.id, everyDays: 3, nextDate: today(), priority: 'medium' });
    expect(await issueDuePlans(b.db, () => 'سقي')).toBe(1);
    expect(await issueDuePlans(b.db, () => 'سقي')).toBe(0);
    expect(b.s.plans[0].nextDate).toBe(today(3));
    const o = b.s.workOrders[0];
    await assignOrder(b.db, o.id, { teamId: s.green.id });
    b.as('agent', 'gard'); await startOrder(b.db, o.id); await submitOrder(b.db, o.id, { clientKey: key() });
    b.as('supervisor');
    await refused(verifyIntervention(b.db, b.s.interventions[0].id, true), 'INVALID_TRANSITION');
    await refused(verifyOrder(b.db, o.id, false), 'REASON_REQUIRED');
    await verifyOrder(b.db, o.id, true);
    expect(greenMetrics(b.s)).toMatchObject({ areas: 1, irrigation: 1, maintenance: 0, pending: 0 });
  });
});

describe('G. fleet and GPS', () => {
  it('takes a vehicle out of service during a repair and restores it once', async () => {
    const o = await reportOrder(b.db, { activity: 'fleet', opType: 'repair', targetType: 'vehicle', targetId: s.truck.id, title: 'فرامل', priority: 'critical' });
    await validateOrder(b.db, o.id, true); await issueOrder(b.db, o.id, { priority: 'critical', dueDate: today() }); await assignOrder(b.db, o.id, { teamId: s.clean2.id }); await startOrder(b.db, o.id);
    expect(fleetMetrics(b.s)).toMatchObject({ vehicles: 2, operational: 1, maintenance: 1 });
    const t = await planTour(b.db, plan(s.sector.id));
    await refused(assignTour(b.db, t.id, crew(s)), 'VEHICLE_UNAVAILABLE');
    await cancelOrder(b.db, o.id, 'x');
    expect(b.s.vehicles[0].status).toBe('OPERATIONAL');
  });
  it('records fuel with a consistent odometer', async () => {
    await recordFuel(b.db, { vehicleId: s.truck.id, date: today(-2), liters: 80, odometerKm: 1000 });
    await refused(recordFuel(b.db, { vehicleId: s.truck.id, date: today(), liters: 80, odometerKm: 900 }), 'ODOMETER_ORDER');
    await refused(recordFuel(b.db, { vehicleId: s.truck.id, date: today(), liters: -1 }), 'INVALID_VALUE');
    expect(fleetMetrics(b.s).fuelLiters).toBe(80);
  });
  it('starts without GPS and never becomes connected without a real message', async () => {
    expect(s.truck.gpsStatus).toBe('NOT_INSTALLED');
    await refused(setGpsStatus(b.db, s.truck.id, 'CONNECTED'), 'GPS_DEVICE_REQUIRED');
    await refused(updateRecord(b.db, 'vehicles', s.truck.id, { gpsStatus: 'CONNECTED' }), 'LOCKED_FIELD');
    const d = await registerDevice(b.db, { serial: 'SN1' });
    await installDevice(b.db, d.id, s.truck.id, today());
    await setGpsStatus(b.db, s.truck.id, 'PENDING_CONNECTION');
    await refused(setGpsStatus(b.db, s.truck.id, 'CONNECTED'), 'GPS_NO_TELEMETRY');
    await setGpsStatus(b.db, s.truck.id, 'CONNECTED', () => ({ receivedAt: new Date().toISOString(), source: 'gateway' }));
    expect(b.s.gpsDevices[0]).toMatchObject({ verification: 'VERIFIED', dataSource: 'gateway' });
  });
  it('labels typed vehicle positions as manual', async () => {
    expect((await recordManualLocation(b.db, { vehicleId: s.truck.id, lat: 35.42, lng: 7.14 })).source).toBe('MANUAL');
  });
});

describe('H. security and integrity', () => {
  it('denies by default', async () => {
    b.as('agent');
    await refused(planTour(b.db, plan(s.sector.id)), 'FORBIDDEN');
    await refused(createSector(b.db, { nameAr: 'x', communeId: 'khenchela', geometry: box(7.3, 35.3), source: 't' }), 'FORBIDDEN');
    b.as('contractor'); await refused(reportOrder(b.db, {} as never), 'FORBIDDEN');
    b.as('wali'); await refused(createRecord(b.db, 'employees', {}), 'FORBIDDEN');
    b.user = null; await refused(planTour(b.db, plan(s.sector.id)), 'UNAUTHENTICATED');
  });
  it('hides photographs from roles without access', async () => {
    const p = await b.photo('z');
    expect(await b.db.photo(p.id)).not.toBeNull();
    expect(await b.as('contractor').db.photo(p.id)).toBeNull();
  });
  it('checks references, uniqueness and unknown fields', async () => {
    const v = { registration: '9', type: 'tipper', status: 'OPERATIONAL' };
    await refused(createRecord(b.db, 'vehicles', { ...v, teamId: 'ghost' }), 'INVALID_REFERENCE');
    await refused(createRecord(b.db, 'vehicles', { ...v, code: s.truck.code }), 'DUPLICATE_CODE');
    await refused(createRecord(b.db, 'vehicles', { ...v, registration: ' 00001-100-40' }), 'DUPLICATE_CODE');
    await refused(createRecord(b.db, 'vehicles', { ...v, type: 'spaceship' }), 'INVALID_VALUE');
    await refused(createRecord(b.db, 'lighting', { poleType: 'steel', lampTech: 'led', communeId: 'khenchela', condition: 'OPERATIONAL' }), 'LOCKED_FIELD');
    await refused(createRecord(b.db, 'points', { type: 'public_point', nameAr: 'x', communeId: 'khenchela', lat: 135, lng: 7 }), 'LOCATION_INVALID');
    await refused(createRecord(b.db, 'teams', { nameAr: 'x', activity: 'green', memberIds: [s.gard.id], leaderId: s.elec.id, status: 'ACTIVE' }), 'LEADER_NOT_MEMBER');
  });
  it('writes nothing when a rule fails midway, and audits each accepted change', async () => {
    const before = b.s.audit.length;
    const list = await registerContainers(b.db, 2, { type: 'other', capacityL: 100, material: 'other', communeId: 'babar' });
    await generateQrCodes(b.db, 'container', [list[1].id]);
    const mid = b.s.audit.length;
    await refused(generateQrCodes(b.db, 'container', [list[0].id, list[1].id]), 'QR_EXISTS');
    expect(b.s.audit).toHaveLength(mid);
    expect(b.s.containers.find((c) => c.id === list[0].id)?.status).toBe('REGISTERED');
    expect(mid - before).toBe(4);
    const e = b.s.audit.find((a) => a.action === 'qr' && a.entity === 'containers')!;
    expect(e).toMatchObject({ actor: 'admin', role: 'admin', label: list[1].code, changes: { status: { from: 'REGISTERED', to: 'QR_GENERATED' } } });
  });
});

describe('I. persistence', () => {
  it('restores every record after a reload', async () => {
    const t = await runningTour();
    const again = new Bench(b.storage);
    await again.db.reload();
    expect(again.s.tours).toEqual(b.s.tours);
    expect(again.s.audit).toHaveLength(b.s.audit.length);
    expect(again.s.tours[0]).toMatchObject({ id: t.id, status: 'IN_PROGRESS' });
  });
  it('keeps two tabs consistent in IndexedDB: the rules run again on fresh data', async () => {
    const actor = () => ({ username: 'admin', role: 'admin' as const });
    const one = new OpsDb(new IndexedDbAdapter('two-tabs'), actor); const two = new OpsDb(new IndexedDbAdapter('two-tabs'), actor);
    await one.reload(); await two.reload();
    const tpl = { type: 'other' as const, capacityL: 100, material: 'other' as const, communeId: 'babar' };
    const [a] = await registerContainers(one, 1, tpl);
    const [c] = await registerContainers(two, 1, tpl); // `two` has not seen `a`
    expect([a.code, c.code]).toEqual(['OU-NAD-KH-000001', 'OU-NAD-KH-000002']);
    await one.reload();
    expect(one.snapshot().containers).toHaveLength(2);
    const photo = await one.addPhoto({ dataUrl: 'x', sha256: 'y', width: 1, height: 1, bytes: 1, capturedAt: '2026-01-01T00:00:00Z' });
    expect((await two.photo(photo.id))?.sha256).toBe('y');
  });
  it('exports and restores a complete backup', async () => {
    const p = await b.photo('bk');
    const dump = await b.db.exportAll();
    const other = new Bench(); await other.db.restoreAll(dump.records, dump.photos);
    expect(other.s.sectors).toEqual(b.s.sectors);
    expect(await other.db.photo(p.id)).not.toBeNull();
    await refused(b.as('agent').db.exportAll(), 'FORBIDDEN');
  });
});
