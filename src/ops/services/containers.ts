import type { OpsDb, Tx } from '../core/db';
import { fail } from '../core/errors';
import { communeById } from '../domain/admin';
import type { Container, ContainerStatus, LocationSource, QRCodeRecord, State } from '../domain/types';
import { isDay, nextCode, requireText, sectorFor, validLocation } from './common';

export const CONTAINER_PREFIX = 'OU-NAD-KH';
/** Permanent identifier formats printed on labels: containers, lighting assets and green spaces. */
export const QR_CODE_FORMAT = /^OU-NAD-(KH|EP|EV)-\d{3,}$/;
export const MAX_BATCH = 500;

const TRANSITIONS: Record<ContainerStatus, readonly ContainerStatus[]> = {
  REGISTERED: ['QR_GENERATED', 'RETIRED'],
  QR_GENERATED: ['READY_FOR_DISTRIBUTION', 'RETIRED'],
  READY_FOR_DISTRIBUTION: ['DISTRIBUTED', 'RETIRED'],
  DISTRIBUTED: ['INSTALLED', 'READY_FOR_DISTRIBUTION', 'MISSING', 'DAMAGED'],
  INSTALLED: ['ACTIVE', 'MAINTENANCE', 'DAMAGED', 'MISSING', 'RETIRED'],
  ACTIVE: ['MAINTENANCE', 'DAMAGED', 'MISSING', 'RETIRED'],
  MAINTENANCE: ['ACTIVE', 'DAMAGED', 'RETIRED'],
  DAMAGED: ['MAINTENANCE', 'REPLACED', 'RETIRED'],
  MISSING: ['ACTIVE', 'REPLACED', 'RETIRED'],
  REPLACED: [],
  RETIRED: [],
};
export const nextContainerStatuses = (s: ContainerStatus): readonly ContainerStatus[] => TRANSITIONS[s];
export function moveContainer(tx: Tx, id: string, to: ContainerStatus, patch: Partial<Container> = {}, action = 'status'): Container {
  const c = tx.must('containers', id);
  if (!TRANSITIONS[c.status].includes(to)) fail('INVALID_TRANSITION', { from: c.status, to, code: c.code });
  // Nothing may be in service without a confirmed place and date.
  if (to === 'ACTIVE' && ((patch.lat ?? c.lat) === null || !(patch.installedOn ?? c.installedOn))) fail('LOCATION_REQUIRED');
  return tx.update('containers', id, { ...patch, status: to }, action);
}

export interface ContainerTemplate { type: Container['type']; capacityL: number; material: Container['material']; communeId: string; notes?: string }
export const registerContainers = (db: OpsDb, count: number, i: ContainerTemplate): Promise<Container[]> => db.run('container.manage', (tx) => {
  if (!Number.isInteger(count) || count < 1 || count > MAX_BATCH) fail('BATCH_SIZE', { max: MAX_BATCH });
  if (!communeById(i.communeId)) fail('INVALID_REFERENCE', { entity: 'communes' });
  if (!Number.isFinite(i.capacityL) || i.capacityL <= 0 || i.capacityL > 40000) fail('INVALID_VALUE', { field: 'capacityL' });
  return Array.from({ length: count }, () => tx.insert('containers', {
    code: nextCode(tx, 'containers', 'code', CONTAINER_PREFIX, 6), type: i.type, capacityL: i.capacityL, material: i.material, communeId: i.communeId, neighborhood: '',
    sectorId: null, lat: null, lng: null, locationSource: 'UNKNOWN', installedOn: null, distributedOn: null, distributedTo: '', teamId: null, collectionDays: [],
    status: 'REGISTERED', replacedById: null, notes: i.notes?.trim() ?? '',
  }));
});

type QrTarget = QRCodeRecord['targetType'];
const QR_COLL = { container: 'containers', lighting: 'lighting', green: 'green' } as const;
export const generateQrCodes = (db: OpsDb, targetType: QrTarget, ids: string[]): Promise<QRCodeRecord[]> =>
  db.run(targetType === 'container' ? 'container.manage' : 'asset.manage', (tx) => ids.map((id) => {
    const target = tx.must(QR_COLL[targetType], id);
    if (tx.all('qrCodes').some((q) => q.targetId === id || q.code === target.code)) fail('QR_EXISTS', { code: target.code });
    if (!QR_CODE_FORMAT.test(target.code)) fail('INVALID_VALUE', { field: 'code' });
    if (targetType === 'container') moveContainer(tx, id, 'QR_GENERATED', {}, 'qr');
    return tx.insert('qrCodes', { code: target.code, targetType, targetId: id, printCount: 0, lastPrintedAt: null }, 'qr');
  }));
export const recordPrint = (db: OpsDb, qrIds: string[], permission: 'container.manage' | 'asset.manage' = 'container.manage'): Promise<number> => db.run(permission, (tx) => {
  for (const id of qrIds) {
    const q = tx.must('qrCodes', id);
    tx.update('qrCodes', id, { printCount: q.printCount + 1, lastPrintedAt: tx.now }, 'print');
  }
  return qrIds.length;
});

export const markReady = (db: OpsDb, ids: string[]): Promise<number> => db.run('container.manage', (tx) => {
  for (const id of ids) {
    const c = tx.must('containers', id);
    // A label that was never printed cannot be on the container.
    if (!tx.all('qrCodes').some((q) => q.targetId === id && q.printCount > 0)) fail('LABEL_NOT_PRINTED', { code: c.code });
    moveContainer(tx, id, 'READY_FOR_DISTRIBUTION');
  }
  return ids.length;
});
export const distributeContainers = (db: OpsDb, ids: string[], i: { date: string; to: string; neighborhood?: string }): Promise<number> => db.run('container.deploy', (tx) => {
  if (!isDay(i.date) || i.date > tx.today) fail('INVALID_VALUE', { field: 'distributedOn' });
  const distributedTo = requireText(i.to, 'REQUIRED');
  for (const id of ids) moveContainer(tx, id, 'DISTRIBUTED', { distributedOn: i.date, distributedTo, neighborhood: i.neighborhood?.trim() ?? '' }, 'distribute');
  return ids.length;
});
export interface InstallInput { lat: number; lng: number; source: LocationSource; date: string; sectorId?: string | null; neighborhood?: string; teamId?: string | null; collectionDays?: number[] }
export const installContainer = (db: OpsDb, id: string, i: InstallInput): Promise<Container> => db.run('container.deploy', (tx) => {
  if (!validLocation(i.lat, i.lng) || i.source === 'UNKNOWN') fail('LOCATION_REQUIRED');
  const c = tx.must('containers', id);
  if (!isDay(i.date) || i.date > tx.today || (c.distributedOn && i.date < c.distributedOn)) fail('INVALID_VALUE', { field: 'installedOn' });
  tx.ref('teams', i.teamId);
  const sector = sectorFor(tx, i.sectorId ?? null, i.lat, i.lng);
  return moveContainer(tx, id, 'INSTALLED', {
    lat: i.lat, lng: i.lng, locationSource: i.source, installedOn: i.date, sectorId: sector?.id ?? null, communeId: sector?.communeId ?? c.communeId,
    neighborhood: i.neighborhood?.trim() || c.neighborhood, teamId: i.teamId ?? null, collectionDays: i.collectionDays ?? [],
  }, 'install');
});
export const activateContainer = (db: OpsDb, id: string): Promise<Container> => db.run('container.deploy', (tx) => moveContainer(tx, id, 'ACTIVE', {}, 'activate'));
export const reportContainer = (db: OpsDb, id: string, to: 'MAINTENANCE' | 'DAMAGED' | 'MISSING' | 'RETIRED', reason: string): Promise<Container> =>
  db.run(to === 'RETIRED' ? 'container.manage' : 'container.deploy', (tx) => moveContainer(tx, id, to, { notes: requireText(reason) }));
export const replaceContainer = (db: OpsDb, oldId: string, newId: string, reason: string): Promise<Container> => db.run('container.manage', (tx) => {
  const next = tx.must('containers', newId);
  if (oldId === newId || !['READY_FOR_DISTRIBUTION', 'DISTRIBUTED'].includes(next.status)) fail('INVALID_REFERENCE', { entity: 'containers' });
  return moveContainer(tx, oldId, 'REPLACED', { replacedById: newId, notes: requireText(reason) }, 'replace');
});

export type ScanResult = { kind: 'invalid' } | { kind: 'unknown'; code: string } | { kind: 'found'; code: string; targetType: QrTarget; targetId: string };
/** Reads a scanned or typed identifier: the bare code, or an address ending with it. */
export function parseCode(raw: string): string | null {
  const last = raw.trim().split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '';
  let text = last;
  try { text = decodeURIComponent(last); } catch { /* keep the raw text */ }
  const value = text.toUpperCase().replace(/\s+/g, '');
  return QR_CODE_FORMAT.test(value) ? value : null;
}
export function resolveScan(state: Pick<State, 'containers' | 'lighting' | 'green'>, raw: string): ScanResult {
  const code = parseCode(raw);
  if (!code) return { kind: 'invalid' };
  for (const [targetType, coll] of Object.entries(QR_COLL) as [QrTarget, 'containers' | 'lighting' | 'green'][]) {
    const hit = (state[coll] as { id: string; code: string }[]).find((r) => r.code === code);
    if (hit) return { kind: 'found', code, targetType, targetId: hit.id };
  }
  return { kind: 'unknown', code };
}
