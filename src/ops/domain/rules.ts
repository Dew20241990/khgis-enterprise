import type { Activity, OrderStatus, SectorAssignment, WorkOrder } from './types';

/** Pure rules shared by the screens and the figures. The server applies its own version before writing anything. */
export const FINISHED: readonly OrderStatus[] = ['CLOSED', 'REJECTED', 'CANCELLED'];
export const isOpenOrder = (o: WorkOrder): boolean => !FINISHED.includes(o.status) && o.status !== 'VERIFIED';

export const covers = (a: SectorAssignment, day: string): boolean => a.status !== 'CANCELLED' && a.startDate <= day && (a.endDate === null || a.endDate >= day);
/** Team responsible for a sector and activity on a given day; a temporary replacement takes precedence. */
export function responsibleAssignment(assignments: readonly SectorAssignment[], sectorId: string, activity: Activity, day: string): SectorAssignment | undefined {
  const now = assignments.filter((a) => a.sectorId === sectorId && a.activity === activity && covers(a, day));
  return now.find((a) => a.kind === 'TEMPORARY') ?? now[0];
}

/** Permanent identifier formats printed on labels: containers, lighting assets and green spaces. */
export const QR_CODE_FORMAT = /^OU-NAD-(KH|EP|EV)-\d{3,}$/;
/** Reads a scanned or typed identifier: the bare code, or an address ending with it. */
export function parseCode(raw: string): string | null {
  const last = raw.trim().split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '';
  let text = last;
  try { text = decodeURIComponent(last); } catch { /* keep the raw text */ }
  const value = text.toUpperCase().replace(/\s+/g, '');
  return QR_CODE_FORMAT.test(value) ? value : null;
}
export function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
