import type { Activity, CollectionTour, Intervention, Sector, State, Team, WasteRecord, WorkOrder } from './types';
import { ACTIVITIES, CONTAINER_STATUSES, GPS_STATUSES, SPOT_TYPES } from './types';
import { isOpenOrder, localDay, responsibleAssignment } from './rules';

/** Every figure shown by the platform is computed here from stored records. Nothing is estimated or defaulted. */
export interface Period { from: string; to: string }
export const inPeriod = (iso: string | null, p?: Period): boolean => {
  if (!iso) return false;
  if (!p) return true;
  const day = iso.length === 10 ? iso : localDay(new Date(iso));
  return day >= p.from && day <= p.to;
};
/** An archived record stays readable but is no longer counted. */
export const inUse = (x: object): boolean => !(x as { archivedAt?: string | null }).archivedAt;
const count = <T>(list: readonly T[], f: (x: T) => boolean): number => list.reduce((n, x) => n + (f(x) ? 1 : 0), 0);

/** Weight in tonnes, or null for a past volume, which has none. */
export const tonnesOf = (w: WasteRecord): number | null => (typeof w.quantityKg === 'number' ? w.quantityKg / 1000 : w.unit === 't' ? w.quantity : w.unit === 'kg' ? w.quantity / 1000 : null);
/** Records that count in totals: not cancelled, with a weight. Among past records of one tour, only the most reliable kind counts, as before. */
export function countedWaste(waste: readonly WasteRecord[]): WasteRecord[] {
  const live = waste.filter((w) => w.status !== 'VOID' && tonnesOf(w) !== null); const best = new Map<string, WasteRecord['kind']>();
  for (const kind of ['ESTIMATED', 'MEASURED', 'WEIGHBRIDGE'] as const) for (const w of live) if (w.kind === kind && w.tourId) best.set(w.tourId, kind);
  return live.filter((w) => w.kind === 'MANUAL' || !w.tourId || best.get(w.tourId) === w.kind);
}
export const sumTonnes = (list: readonly WasteRecord[]): number => round(list.reduce((n, w) => n + (tonnesOf(w) ?? 0), 0));
/** Tonnes recorded for a tour, or null when nothing is recorded: missing is not zero. */
export function tourTonnage(waste: readonly WasteRecord[], tourId: string): number | null {
  const mine = countedWaste(waste.filter((w) => w.tourId === tourId));
  return mine.length ? sumTonnes(mine) : null;
}
const round = (n: number): number => Math.round(n * 1000) / 1000;
const tourDone = (t: CollectionTour): boolean => t.status === 'COMPLETED' || t.status === 'VERIFIED' || t.status === 'CLOSED';

export function cleanlinessMetrics(s: State, p?: Period) {
  const tours = s.tours.filter((t) => inPeriod(t.date, p));
  const waste = countedWaste(s.waste).filter((w) => inPeriod(w.at, p));
  // A container counts at every stage it has passed, judged by evidence recorded for that stage.
  const qr = new Set(s.qrCodes.filter((q) => q.targetType === 'container').map((q) => q.targetId));
  return {
    points: count(s.points, (x) => x.status === 'ACTIVE'),
    containers: s.containers.length,
    qrGenerated: count(s.containers, (c) => qr.has(c.id)),
    distributed: count(s.containers, (c) => c.distributedOn !== null),
    installed: count(s.containers, (c) => (c.installedOn !== null || !!(c as { surveyedOn?: string | null }).surveyedOn) && c.status !== 'RETIRED' && c.status !== 'REPLACED'),
    active: count(s.containers, (c) => c.status === 'ACTIVE'),
    byStatus: Object.fromEntries(CONTAINER_STATUSES.map((st) => [st, count(s.containers, (c) => c.status === st)])) as Record<(typeof CONTAINER_STATUSES)[number], number>,
    tours: count(tours, (t) => t.status !== 'CANCELLED'),
    completedTours: count(tours, tourDone),
    activeTours: count(s.tours, (t) => t.status === 'IN_PROGRESS'),
    interventions: count(s.interventions, (x) => x.activity === 'cleanliness' && x.status !== 'REJECTED' && inPeriod(x.performedAt, p)),
    openSpots: count(s.points, (x) => SPOT_TYPES.includes(x.type) && x.spotState === 'OPEN' && x.status === 'ACTIVE'),
    unverified: count(s.interventions, (x) => x.activity === 'cleanliness' && x.status === 'SUBMITTED'),
    waste: { tonnes: sumTonnes(waste), records: waste.length, approved: count(waste, (w) => w.status === 'APPROVED') },
  };
}
const ordersOf = (s: State, a: WorkOrder['activity']): WorkOrder[] => s.workOrders.filter((o) => o.activity === a);
const REPAIRS = ['repair', 'lamp_replacement', 'pole_replacement'];
export function lightingMetrics(s: State, p?: Period) {
  return {
    assets: count(s.lighting, inUse),
    operational: count(s.lighting, (l) => inUse(l) && l.condition === 'OPERATIONAL'),
    faulty: count(s.lighting, (l) => inUse(l) && l.condition === 'FAULTY'),
    unverified: count(s.lighting, (l) => inUse(l) && l.condition === 'UNVERIFIED'),
    openRequests: count(ordersOf(s, 'lighting'), isOpenOrder),
    completedRepairs: count(ordersOf(s, 'lighting'), (o) => REPAIRS.includes(o.opType) && (o.status === 'VERIFIED' || o.status === 'CLOSED') && inPeriod(o.verifiedAt, p)),
    interventions: count(s.interventions, (x) => x.activity === 'lighting' && x.status !== 'REJECTED' && inPeriod(x.performedAt, p)),
  };
}
export function greenMetrics(s: State, p?: Period) {
  const done = s.interventions.filter((x) => x.activity === 'green' && x.status === 'VERIFIED' && inPeriod(x.performedAt, p));
  return {
    areas: count(s.green, inUse),
    verifiedAreaM2: s.green.reduce((n, g) => n + (inUse(g) && g.geometry && g.areaM2 ? g.areaM2 : 0), 0),
    maintenance: count(done, (x) => x.opType !== 'irrigation' && x.opType !== 'inspection'),
    irrigation: count(done, (x) => x.opType === 'irrigation'),
    pending: count(ordersOf(s, 'green'), isOpenOrder) + count(s.interventions, (x) => x.activity === 'green' && x.status === 'SUBMITTED' && !x.workOrderId),
  };
}
export function fleetMetrics(s: State, p?: Period) {
  const fuel = s.fuel.filter((f) => inPeriod(f.date, p));
  return {
    vehicles: s.vehicles.length,
    operational: count(s.vehicles, (v) => v.status === 'OPERATIONAL'),
    maintenance: count(s.vehicles, (v) => v.status === 'MAINTENANCE'),
    onTour: count(s.tours, (t) => t.status === 'IN_PROGRESS'),
    fuelLiters: round(fuel.reduce((n, f) => n + f.liters, 0)),
    gps: Object.fromEntries(GPS_STATUSES.map((g) => [g, count(s.vehicles, (v) => v.gpsStatus === g)])) as Record<(typeof GPS_STATUSES)[number], number>,
  };
}
export const isOverdue = (o: WorkOrder, today: string): boolean => isOpenOrder(o) && o.dueDate !== null && o.dueDate < today;
export function sectorMetrics(s: State, today: string) {
  const active = s.sectors.filter((x) => x.status === 'ACTIVE');
  const assigned = active.filter((x) => ACTIVITIES.some((a) => responsibleAssignment(s.assignments, x.id, a, today)));
  return {
    active: active.length, assigned: assigned.length, unassigned: active.length - assigned.length,
    teams: Object.fromEntries(ACTIVITIES.map((a) => [a, count(s.teams, (t) => t.activity === a && t.status === 'ACTIVE')])) as Record<Activity, number>,
    openOrders: count(s.workOrders, isOpenOrder),
    completed: count(s.interventions, (x) => x.status === 'VERIFIED'),
    overdue: count(s.workOrders, (o) => isOverdue(o, today)),
  };
}

export interface Performance { tours: number; toursDone: number; interventions: number; verified: number; rejected: number; openOrders: number; overdue: number; /** null: nothing recorded, which is not zero. */ tonnes: number | null; spots: number }
function performance(s: State, today: string, p: Period, tour: (t: CollectionTour) => boolean, inter: (x: Intervention) => boolean, order: (o: WorkOrder) => boolean, load: (w: WasteRecord) => boolean, spots: number): Performance {
  const tours = s.tours.filter((t) => tour(t) && t.status !== 'CANCELLED' && inPeriod(t.date, p));
  const list = s.interventions.filter((x) => inter(x) && inPeriod(x.performedAt, p));
  const waste = countedWaste(s.waste).filter((w) => load(w) && inPeriod(w.at, p));
  return {
    tours: tours.length, toursDone: count(tours, tourDone), interventions: list.length, verified: count(list, (x) => x.status === 'VERIFIED'), rejected: count(list, (x) => x.status === 'REJECTED'),
    openOrders: count(s.workOrders, (o) => order(o) && isOpenOrder(o)), overdue: count(s.workOrders, (o) => order(o) && isOverdue(o, today)),
    tonnes: waste.length ? sumTonnes(waste) : null, spots,
  };
}
export const sectorPerformance = (s: State, sec: Sector, today: string, p: Period): Performance =>
  performance(s, today, p, (t) => t.sectorId === sec.id, (x) => x.sectorId === sec.id, (o) => o.sectorId === sec.id, (w) => w.sectorId === sec.id, count(s.points, (x) => x.sectorId === sec.id && x.spotState === 'OPEN'));
export const teamPerformance = (s: State, team: Team, today: string, p: Period): Performance =>
  performance(s, today, p, (t) => t.teamId === team.id, (x) => x.teamId === team.id, (o) => o.teamId === team.id, (w) => s.tours.some((t) => t.id === w.tourId && t.teamId === team.id), 0);

export type AlertKind = 'overdue_order' | 'critical_order' | 'unassigned_sector' | 'long_tour' | 'late_verification' | 'open_spot' | 'missing_container' | 'plan_due';
export interface OpsAlert { id: string; kind: AlertKind; level: 'critical' | 'warning' | 'info'; label: string; to: string; since: string }
export function alerts(s: State, now: Date): OpsAlert[] {
  const today = localDay(now);
  const ageH = (iso: string) => (now.getTime() - Date.parse(iso)) / 3_600_000;
  const out: OpsAlert[] = [];
  for (const o of s.workOrders) {
    if (isOverdue(o, today)) out.push({ id: `od-${o.id}`, kind: 'overdue_order', level: 'critical', label: `${o.ref} · ${o.title}`, to: '/orders', since: o.dueDate! });
    else if (o.priority === 'critical' && isOpenOrder(o)) out.push({ id: `cr-${o.id}`, kind: 'critical_order', level: 'critical', label: `${o.ref} · ${o.title}`, to: '/orders', since: o.createdAt });
  }
  for (const t of s.tours) if (t.status === 'IN_PROGRESS' && t.actualDeparture && ageH(t.actualDeparture) > 12) out.push({ id: `lt-${t.id}`, kind: 'long_tour', level: 'warning', label: t.ref, to: `/tours/${t.id}`, since: t.actualDeparture });
  for (const t of s.tours) if (t.status === 'COMPLETED' && t.actualReturn && ageH(t.actualReturn) > 48) out.push({ id: `lv-${t.id}`, kind: 'late_verification', level: 'warning', label: t.ref, to: `/tours/${t.id}`, since: t.actualReturn });
  for (const x of s.interventions) if (x.status === 'SUBMITTED' && !x.tourId && ageH(x.submittedAt) > 48) out.push({ id: `li-${x.id}`, kind: 'late_verification', level: 'warning', label: x.ref, to: '/evidence', since: x.submittedAt });
  for (const c of s.containers) if (c.status === 'MISSING') out.push({ id: `mc-${c.id}`, kind: 'missing_container', level: 'warning', label: c.code, to: '/containers', since: c.updatedAt });
  for (const x of s.sectors) if (x.status === 'ACTIVE' && !responsibleAssignment(s.assignments, x.id, 'cleanliness', today)) out.push({ id: `us-${x.id}`, kind: 'unassigned_sector', level: 'warning', label: `${x.code} · ${x.nameAr}`, to: '/assignments', since: x.createdAt });
  for (const p of s.plans) if (p.status === 'ACTIVE' && p.nextDate <= today) out.push({ id: `pd-${p.id}`, kind: 'plan_due', level: 'info', label: p.code, to: '/orders', since: p.nextDate });
  for (const x of s.points) if (x.spotState === 'OPEN' && x.status === 'ACTIVE') out.push({ id: `os-${x.id}`, kind: 'open_spot', level: 'info', label: `${x.code} · ${x.nameAr}`, to: '/points', since: x.createdAt });
  const rank = { critical: 0, warning: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || a.since.localeCompare(b.since));
}
