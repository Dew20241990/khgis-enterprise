import type { OpsDb, Tx } from '../core/db';
import { fail } from '../core/errors';
import {
  ACTIVITIES, OPERATION_TYPES, TARGET_COLLECTION, type Activity, type GeoLocation, type Intervention, type OperationType, type OrderActivity, type Outcome,
  type PhotoRecord, type TargetType,
} from '../domain/types';
import { employeeOfActor, nextCode, requireText, responsibleAssignment, sectorFor, sectorStamp, validLocation } from './common';

/** Same target, operation and person within this delay is treated as an accidental second submission. */
export const DUPLICATE_WINDOW_MIN = 10;
/** Operations whose result must be shown by a photograph before and after the work. */
export const PHOTO_REQUIRED: readonly OperationType[] = ['cleanup', 'lamp_replacement', 'pole_replacement', 'repair', 'installation', 'pruning', 'planting', 'maintenance', 'container_repair'];

export interface Evidence { beforePhotoId?: string | null; afterPhotoId?: string | null }
export interface FieldInput extends Evidence {
  clientKey: string;
  activity: OrderActivity;
  opType: OperationType;
  outcome?: Outcome;
  targetType: TargetType | null;
  targetId: string | null;
  sectorId?: string | null;
  performedAt?: string;
  location?: GeoLocation;
  notes?: string;
}
export interface FieldContext { tourId?: string; workOrderId?: string; teamId?: string | null; employeeId?: string | null; vehicleId?: string | null }

export interface PhotoPair { before: PhotoRecord | null; after: PhotoRecord | null }
export async function loadPhotos(db: OpsDb, e: Evidence): Promise<PhotoPair> {
  const get = async (id?: string | null) => (id ? (await db.storage.getPhoto(id)) ?? fail('PHOTO_MISSING') : null);
  return { before: await get(e.beforePhotoId), after: await get(e.afterPhotoId) };
}
function checkEvidence(photos: PhotoPair, opType: OperationType, outcome: Outcome): void {
  if ((outcome === 'DONE' || outcome === 'PARTIAL') && PHOTO_REQUIRED.includes(opType) && (!photos.before || !photos.after)) fail('PHOTO_REQUIRED');
  if (photos.before && photos.after && (photos.before.id === photos.after.id || photos.before.sha256 === photos.after.sha256)) fail('PHOTO_SAME');
}
const NO_LOCATION: GeoLocation = { lat: null, lng: null, source: 'UNKNOWN', accuracyM: null };
export function cleanLocation(l: GeoLocation | undefined): GeoLocation {
  if (!l || (l.lat === null && l.lng === null)) return NO_LOCATION;
  if (!validLocation(l.lat, l.lng) || l.source === 'UNKNOWN') fail('LOCATION_INVALID');
  return { ...l, accuracyM: l.accuracyM !== null && Number.isFinite(l.accuracyM) ? Math.round(l.accuracyM) : null };
}

/** Records one field operation. Shared by tours, scanned containers, green spaces and work orders. */
export function recordIntervention(tx: Tx, i: FieldInput, photos: PhotoPair, ctx: FieldContext = {}): Intervention {
  const outcome = i.outcome ?? 'DONE';
  if (!(OPERATION_TYPES[i.activity] as readonly string[] | undefined)?.includes(i.opType)) fail('OPERATION_TYPE');
  if (!i.clientKey) fail('REQUIRED', { field: 'clientKey' });
  if (tx.all('interventions').some((x) => x.clientKey === i.clientKey)) fail('DUPLICATE_SUBMISSION');
  checkEvidence(photos, i.opType, outcome);
  const location = cleanLocation(i.location);

  let targetSector: string | null = null;
  if (i.targetType) {
    const target = tx.must(TARGET_COLLECTION[i.targetType], i.targetId);
    targetSector = i.targetType === 'sector' ? target.id : 'sectorId' in target ? (target.sectorId as string | null) : null;
    if (i.targetType === 'container') {
      const c = tx.must('containers', i.targetId);
      const usable = i.opType === 'collection' || i.opType === 'washing' ? ['INSTALLED', 'ACTIVE'] : ['INSTALLED', 'ACTIVE', 'MAINTENANCE', 'DAMAGED', 'MISSING'];
      if (!usable.includes(c.status)) fail('CONTAINER_NOT_IN_SERVICE', { code: c.code });
    }
  } else if (location.lat === null && !i.sectorId) fail('LOCATION_REQUIRED');

  const performedAt = i.performedAt ?? tx.now;
  if (Number.isNaN(Date.parse(performedAt)) || Date.parse(performedAt) > Date.parse(tx.now) + 60_000) fail('INVALID_VALUE', { field: 'performedAt' });
  const actorEmployee = employeeOfActor(tx);
  const employeeId = ctx.employeeId ?? actorEmployee?.id ?? null;
  const duplicate = i.targetId && tx.all('interventions').some((x) =>
    x.targetId === i.targetId && x.opType === i.opType && x.createdBy === tx.actor.username && x.status !== 'REJECTED'
    && Math.abs(Date.parse(x.performedAt) - Date.parse(performedAt)) < DUPLICATE_WINDOW_MIN * 60_000);
  if (duplicate) fail('DUPLICATE_SUBMISSION');

  const sector = sectorFor(tx, targetSector ?? i.sectorId ?? null, location.lat, location.lng);
  const activity = (ACTIVITIES as readonly string[]).includes(i.activity) ? (i.activity as Activity) : null;
  const responsible = sector && activity ? responsibleAssignment(tx.all('assignments'), sector.id, activity, tx.today) : undefined;
  const ownTeam = tx.all('teams').find((t) => t.status === 'ACTIVE' && employeeId && t.memberIds.includes(employeeId) && (!activity || t.activity === activity));
  const teamId = ctx.teamId ?? ownTeam?.id ?? null;

  return tx.insert('interventions', {
    ref: nextCode(tx, 'interventions', 'ref', `INT-${tx.today.slice(0, 4)}`, 6), clientKey: i.clientKey, activity: i.activity, opType: i.opType, outcome,
    targetType: i.targetType, targetId: i.targetType ? i.targetId : null, tourId: ctx.tourId ?? null, workOrderId: ctx.workOrderId ?? null, ...sectorStamp(sector),
    teamId, employeeId, vehicleId: ctx.vehicleId ?? null, outsideAssignment: !!responsible && responsible.teamId !== teamId, performedAt, submittedAt: tx.now,
    status: 'SUBMITTED', verifiedBy: null, verifiedAt: null, rejectReason: '', beforePhotoId: photos.before?.id ?? null, afterPhotoId: photos.after?.id ?? null,
    location, notes: i.notes?.trim() ?? '',
  }, 'submit');
}

export async function submitIntervention(db: OpsDb, i: FieldInput): Promise<Intervention> {
  const photos = await loadPhotos(db, i);
  return db.run('field.submit', (tx) => recordIntervention(tx, i, photos));
}

/** Nobody approves work they submitted or carried out themselves. */
export function refuseSelfApproval(tx: Tx, authors: (string | null)[], employeeIds: (string | null)[]): void {
  const me = employeeOfActor(tx);
  if (authors.includes(tx.actor.username) || (me && employeeIds.includes(me.id))) fail('SELF_APPROVAL');
}

/** What an approved operation proves about the asset it concerned. */
export function applyVerifiedEffects(tx: Tx, x: Intervention): void {
  if (x.outcome !== 'DONE' || !x.targetId) return;
  if (x.targetType === 'point' && x.opType === 'cleanup') {
    const p = tx.must('points', x.targetId);
    if (p.spotState === 'OPEN') tx.update('points', p.id, { spotState: 'RESOLVED', resolvedAt: x.performedAt }, 'resolve');
  }
}
export const verifyIntervention = (db: OpsDb, id: string, accept: boolean, reason = ''): Promise<Intervention> => db.run('field.verify', (tx) => {
  const x = tx.must('interventions', id);
  if (x.workOrderId) fail('INVALID_TRANSITION', { from: x.status, to: 'VERIFIED' }); // decided together with its work order
  if (x.status !== 'SUBMITTED') fail('INVALID_TRANSITION', { from: x.status, to: accept ? 'VERIFIED' : 'REJECTED' });
  refuseSelfApproval(tx, [x.createdBy], [x.employeeId]);
  const next = tx.update('interventions', id, { status: accept ? 'VERIFIED' : 'REJECTED', verifiedBy: tx.actor.username, verifiedAt: tx.now, rejectReason: accept ? '' : requireText(reason) }, accept ? 'verify' : 'reject');
  if (accept) applyVerifiedEffects(tx, next);
  return next;
});
