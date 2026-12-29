import type { LineString } from 'geojson';
import { validateGeometry } from '@/lib/geometry';
import type { OpsDb, Tx } from '../core/db';
import { fail } from '../core/errors';
import type { CollectionTour, Intervention, QuantityKind, TourException, TourStatus, WasteRecord } from '../domain/types';
import { isDay, isTime, nextCode, requireText } from './common';
import { loadPhotos, recordIntervention, refuseSelfApproval, type FieldInput } from './interventions';

export interface TourPlan {
  date: string; sectorId: string; plannedDeparture: string; pointIds?: string[]; route?: LineString | null; destination?: string;
  wasteType?: CollectionTour['wasteType']; notes?: string;
}
export interface TourCrew { vehicleId: string; driverId: string; teamId: string; leaderId: string; memberIds: string[] }

function checkPlan(tx: Tx, i: TourPlan) {
  if (!isDay(i.date)) fail('INVALID_VALUE', { field: 'date' });
  if (!isTime(i.plannedDeparture)) fail('INVALID_VALUE', { field: 'plannedDeparture' });
  const sector = tx.must('sectors', i.sectorId);
  if (sector.status !== 'ACTIVE') fail('SECTOR_NOT_ACTIVE', { code: sector.code });
  const pointIds = [...new Set(i.pointIds ?? [])];
  pointIds.forEach((p) => tx.ref('points', p));
  if (i.route && (i.route.type !== 'LineString' || validateGeometry(i.route))) fail('GEOM_INVALID');
  return {
    date: i.date, sectorId: sector.id, sectorCode: sector.code, sectorVersion: sector.geometryVersion, plannedDeparture: i.plannedDeparture, pointIds,
    route: i.route ?? null, destination: i.destination?.trim() ?? '', wasteType: i.wasteType ?? ('household' as const), notes: i.notes?.trim() ?? '',
  };
}
const move = (t: CollectionTour, from: TourStatus[], to: TourStatus): void => {
  if (t.status === 'CLOSED') fail('ALREADY_CLOSED', { ref: t.ref });
  if (!from.includes(t.status)) fail('INVALID_TRANSITION', { from: t.status, to });
};

export const planTour = (db: OpsDb, i: TourPlan): Promise<CollectionTour> => db.run('tour.manage', (tx) => {
  const plan = checkPlan(tx, i);
  return tx.insert('tours', {
    ...plan, ref: nextCode(tx, 'tours', 'ref', `TRN-${plan.date.slice(0, 4)}`, 5), vehicleId: null, driverId: null, teamId: null, leaderId: null, memberIds: [],
    actualDeparture: null, actualReturn: null, status: 'PLANNED', exceptions: [], completedBy: null, verifiedBy: null, verifiedAt: null, closedBy: null, closedAt: null,
    cancelReason: '', returnReason: '',
  });
});
export const replanTour = (db: OpsDb, id: string, i: TourPlan): Promise<CollectionTour> => db.run('tour.manage', (tx) => {
  move(tx.must('tours', id), ['PLANNED', 'ASSIGNED'], 'PLANNED');
  return tx.update('tours', id, checkPlan(tx, i));
});

function checkVehicle(tx: Tx, vehicleId: string, t: CollectionTour): void {
  const v = tx.must('vehicles', vehicleId);
  if (v.status !== 'OPERATIONAL') fail('VEHICLE_UNAVAILABLE', { code: v.code });
  const busy = tx.all('tours').find((o) => o.id !== t.id && o.vehicleId === vehicleId && (o.status === 'IN_PROGRESS' || (o.status === 'ASSIGNED' && o.date === t.date && o.plannedDeparture === t.plannedDeparture)));
  if (busy) fail('VEHICLE_BUSY', { code: v.code, ref: busy.ref });
}
function checkDriver(tx: Tx, driverId: string, t: CollectionTour): void {
  const d = tx.must('employees', driverId);
  if (d.function !== 'driver' || d.status !== 'ACTIVE') fail('DRIVER_FUNCTION');
  const busy = tx.all('tours').find((o) => o.id !== t.id && o.driverId === driverId && (o.status === 'IN_PROGRESS' || (o.status === 'ASSIGNED' && o.date === t.date && o.plannedDeparture === t.plannedDeparture)));
  if (busy) fail('DRIVER_BUSY', { code: d.code, ref: busy.ref });
}

export const assignTour = (db: OpsDb, id: string, crew: TourCrew): Promise<CollectionTour> => db.run('tour.manage', (tx) => {
  const t = tx.must('tours', id);
  move(t, ['PLANNED', 'ASSIGNED'], 'ASSIGNED');
  checkVehicle(tx, crew.vehicleId, t);
  checkDriver(tx, crew.driverId, t);
  const team = tx.must('teams', crew.teamId);
  if (team.activity !== 'cleanliness') fail('TEAM_ACTIVITY');
  if (team.status !== 'ACTIVE') fail('TEAM_NOT_ACTIVE', { code: team.code });
  const memberIds = [...new Set(crew.memberIds)];
  if (!memberIds.includes(crew.leaderId)) fail('LEADER_NOT_MEMBER');
  memberIds.forEach((m) => tx.ref('employees', m));
  return tx.update('tours', id, { ...crew, memberIds, status: 'ASSIGNED' }, 'assign');
});

export const startTour = (db: OpsDb, id: string): Promise<CollectionTour> => db.run('tour.operate', (tx) => {
  const t = tx.must('tours', id);
  move(t, ['ASSIGNED'], 'IN_PROGRESS');
  if (!t.vehicleId || !t.driverId || !t.leaderId) fail('TOUR_NOT_READY');
  checkVehicle(tx, t.vehicleId, t);
  checkDriver(tx, t.driverId, t);
  return tx.update('tours', id, { status: 'IN_PROGRESS', actualDeparture: tx.now }, 'start');
});

/** Records one stop. Works from a registered point, a container, or simply where the truck is: no QR code is ever needed. */
export async function recordStop(db: OpsDb, tourId: string, i: Omit<FieldInput, 'activity'>): Promise<Intervention> {
  const photos = await loadPhotos(db, i);
  return db.run('tour.operate', (tx) => {
    const t = tx.must('tours', tourId);
    if (t.status !== 'IN_PROGRESS') fail('TOUR_NOT_STARTED');
    if (i.targetId && tx.all('interventions').some((x) => x.tourId === tourId && x.targetId === i.targetId && x.opType === i.opType && x.status !== 'REJECTED')) fail('POINT_ALREADY_RECORDED');
    return recordIntervention(tx, { ...i, activity: 'cleanliness', sectorId: i.sectorId ?? t.sectorId }, photos, { tourId, teamId: t.teamId, vehicleId: t.vehicleId, employeeId: t.leaderId });
  });
}

export const addTourException = (db: OpsDb, id: string, e: { type: TourException['type']; note: string; replacementVehicleId?: string | null }): Promise<CollectionTour> =>
  db.run('tour.operate', (tx) => {
    const t = tx.must('tours', id);
    if (t.status !== 'IN_PROGRESS') fail('TOUR_NOT_STARTED');
    if (e.replacementVehicleId) checkVehicle(tx, e.replacementVehicleId, t);
    const entry: TourException = { at: tx.now, by: tx.actor.username, type: e.type, note: requireText(e.note), fromVehicleId: t.vehicleId, toVehicleId: e.replacementVehicleId ?? null };
    return tx.update('tours', id, { exceptions: [...t.exceptions, entry], vehicleId: e.replacementVehicleId ?? t.vehicleId }, 'exception');
  });

export interface WasteInput { kind: QuantityKind; quantity?: number; unit?: 't' | 'm3'; grossT?: number | null; tareT?: number | null; weighbridgeRef?: string; destination: string; at?: string; photoId?: string | null }
export const recordWaste = (db: OpsDb, tourId: string, i: WasteInput): Promise<WasteRecord> => db.run('waste.record', (tx) => {
  const t = tx.must('tours', tourId);
  if (t.status !== 'IN_PROGRESS' && t.status !== 'COMPLETED') fail('INVALID_TRANSITION', { from: t.status, to: 'IN_PROGRESS' });
  const destination = requireText(i.destination, 'REQUIRED');
  let { quantity } = i;
  const ref = i.weighbridgeRef?.trim() ?? '';
  const gross = i.grossT ?? null; const tare = i.tareT ?? null;
  if (i.kind === 'WEIGHBRIDGE') {
    // A weighbridge quantity is always the difference between two weighings on a numbered ticket.
    if (!ref || gross === null || tare === null || !(gross > tare) || tare <= 0) fail('WEIGHBRIDGE_DATA');
    if (tx.all('waste').some((w) => w.kind === 'WEIGHBRIDGE' && w.weighbridgeRef.toLowerCase() === ref.toLowerCase() && w.destination === destination)) fail('WEIGHBRIDGE_DUPLICATE', { ref });
    quantity = Math.round((gross - tare) * 1000) / 1000;
  }
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0 || quantity > 100) fail('QUANTITY_INVALID');
  return tx.insert('waste', {
    tourId, kind: i.kind, quantity, unit: i.kind === 'WEIGHBRIDGE' ? 't' : (i.unit ?? 't'), grossT: i.kind === 'WEIGHBRIDGE' ? gross : null, tareT: i.kind === 'WEIGHBRIDGE' ? tare : null,
    weighbridgeRef: i.kind === 'WEIGHBRIDGE' ? ref : '', destination, at: i.at ?? tx.now, photoId: i.photoId ?? null,
  }, 'unload');
});

export const completeTour = (db: OpsDb, id: string): Promise<CollectionTour> => db.run('tour.operate', (tx) => {
  const t = tx.must('tours', id);
  move(t, ['IN_PROGRESS'], 'COMPLETED');
  if (!tx.all('interventions').some((x) => x.tourId === id)) fail('TOUR_NO_OPERATION');
  return tx.update('tours', id, { status: 'COMPLETED', actualReturn: t.actualReturn ?? tx.now, completedBy: tx.actor.username, returnReason: '' }, 'complete');
});

/** Supervisor approval: the unloading must be recorded, and the operations of the tour are approved with it. */
export const verifyTour = (db: OpsDb, id: string): Promise<CollectionTour> => db.run('field.verify', (tx) => {
  const t = tx.must('tours', id);
  move(t, ['COMPLETED'], 'VERIFIED');
  const stops = tx.all('interventions').filter((x) => x.tourId === id && x.status === 'SUBMITTED');
  refuseSelfApproval(tx, [t.completedBy, ...stops.map((s) => s.createdBy)], [t.driverId, t.leaderId, ...t.memberIds]);
  if (!tx.all('waste').some((w) => w.tourId === id)) fail('TOUR_NO_UNLOADING');
  for (const s of stops) tx.update('interventions', s.id, { status: 'VERIFIED', verifiedBy: tx.actor.username, verifiedAt: tx.now }, 'verify');
  return tx.update('tours', id, { status: 'VERIFIED', verifiedBy: tx.actor.username, verifiedAt: tx.now }, 'verify');
});
export const returnTour = (db: OpsDb, id: string, reason: string): Promise<CollectionTour> => db.run('field.verify', (tx) => {
  move(tx.must('tours', id), ['COMPLETED'], 'IN_PROGRESS');
  return tx.update('tours', id, { status: 'IN_PROGRESS', returnReason: requireText(reason) }, 'return');
});
export const closeTour = (db: OpsDb, id: string): Promise<CollectionTour> => db.run('tour.manage', (tx) => {
  move(tx.must('tours', id), ['VERIFIED'], 'CLOSED');
  return tx.update('tours', id, { status: 'CLOSED', closedBy: tx.actor.username, closedAt: tx.now }, 'close');
});
export const cancelTour = (db: OpsDb, id: string, reason: string): Promise<CollectionTour> => db.run('tour.manage', (tx) => {
  const t = tx.must('tours', id);
  move(t, ['PLANNED', 'ASSIGNED', 'IN_PROGRESS'], 'CANCELLED');
  if (tx.all('interventions').some((x) => x.tourId === id) || tx.all('waste').some((w) => w.tourId === id)) fail('TOUR_HAS_OPERATIONS');
  return tx.update('tours', id, { status: 'CANCELLED', cancelReason: requireText(reason) }, 'cancel');
});
