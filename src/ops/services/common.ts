import { fail } from '../core/errors';
import { localDay, type Tx } from '../core/db';
import type { Activity, CollectionName, Intervention, Sector, SectorAssignment } from '../domain/types';
import { sectorAt } from '../geo/sectorGeometry';

export const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
export const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export const addDays = (day: string, n: number): string => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return localDay(d); };
export const requireText = (v: string | null | undefined, code: 'REASON_REQUIRED' | 'REQUIRED' = 'REASON_REQUIRED'): string => {
  const s = (v ?? '').trim();
  return s || fail(code);
};

/** Next free number for a code prefix. Numbers of retired or replaced records are never handed out again. */
export function nextCode(tx: Tx, coll: CollectionName, field: 'code' | 'ref', prefix: string, pad: number): string {
  const head = `${prefix}-`;
  let max = 0;
  for (const r of tx.all(coll) as readonly object[]) {
    const v = String((r as Record<string, unknown>)[field] ?? '');
    if (v.startsWith(head) && /^\d+$/.test(v.slice(head.length))) max = Math.max(max, Number(v.slice(head.length)));
  }
  return head + String(max + 1).padStart(pad, '0');
}

export function validLocation(lat: unknown, lng: unknown): boolean {
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/** Snapshot of the sector identity stored with an operation, so later boundary changes do not rewrite history. */
export function sectorStamp(sector: Sector | undefined): Pick<Intervention, 'sectorId' | 'sectorCode' | 'sectorVersion'> {
  return { sectorId: sector?.id ?? null, sectorCode: sector?.code ?? '', sectorVersion: sector?.geometryVersion ?? null };
}
export function sectorFor(tx: Tx, sectorId: string | null, lat: number | null, lng: number | null): Sector | undefined {
  return tx.find('sectors', sectorId) ?? sectorAt(lat, lng, tx.all('sectors'));
}

export const covers = (a: SectorAssignment, day: string): boolean => a.status !== 'CANCELLED' && a.startDate <= day && (a.endDate === null || a.endDate >= day);

/** Team responsible for a sector and activity on a given day; a temporary replacement takes precedence. */
export function responsibleAssignment(assignments: readonly SectorAssignment[], sectorId: string, activity: Activity, day: string): SectorAssignment | undefined {
  const now = assignments.filter((a) => a.sectorId === sectorId && a.activity === activity && covers(a, day));
  return now.find((a) => a.kind === 'TEMPORARY') ?? now[0];
}
/** Employee record linked to the signed-in account, if any. */
export const employeeOfActor = (tx: Tx, username = tx.actor.username) => tx.all('employees').find((e) => e.username !== '' && e.username === username);
