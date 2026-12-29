import type { OpsDb, Tx } from '../core/db';
import { fail } from '../core/errors';
import { OPERATION_TYPES, TARGET_COLLECTION, type GeoLocation, type MaintenancePlan, type OperationType, type OrderActivity, type OrderStatus, type Outcome, type Priority, type TargetType, type WorkOrder } from '../domain/types';
import { addDays, employeeOfActor, isDay, nextCode, requireText, sectorStamp } from './common';
import { moveContainer } from './containers';
import { applyVerifiedEffects, loadPhotos, recordIntervention, refuseSelfApproval } from './interventions';

/** REPORT/INSPECTION → VALIDATION → WORK ORDER → ASSIGNMENT → EXECUTION → EVIDENCE → VERIFICATION → CLOSURE. */
const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  REPORTED: ['VALIDATED', 'REJECTED'],
  VALIDATED: ['ORDERED', 'CANCELLED'],
  ORDERED: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['ASSIGNED', 'IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['VERIFIED', 'IN_PROGRESS'],
  VERIFIED: ['CLOSED'],
  CLOSED: [], REJECTED: [], CANCELLED: [],
};
export const FINISHED: readonly OrderStatus[] = ['CLOSED', 'REJECTED', 'CANCELLED'];
export const isOpenOrder = (o: WorkOrder): boolean => !FINISHED.includes(o.status) && o.status !== 'VERIFIED';
const move = (o: WorkOrder, to: OrderStatus): void => {
  if (o.status === 'CLOSED') fail('ALREADY_CLOSED', { ref: o.ref });
  if (!TRANSITIONS[o.status].includes(to)) fail('INVALID_TRANSITION', { from: o.status, to });
};

export interface OrderInput {
  activity: OrderActivity; opType: OperationType; targetType: TargetType; targetId: string; title: string; description?: string; priority: Priority;
  dueDate?: string | null; origin?: 'report' | 'inspection';
}
function insertOrder(tx: Tx, i: OrderInput & { origin?: WorkOrder['origin'] }, status: OrderStatus, planId: string | null = null): WorkOrder {
  if (!(OPERATION_TYPES[i.activity] as readonly string[] | undefined)?.includes(i.opType)) fail('OPERATION_TYPE');
  const target = tx.must(TARGET_COLLECTION[i.targetType], i.targetId);
  if (i.dueDate && !isDay(i.dueDate)) fail('INVALID_VALUE', { field: 'dueDate' });
  const twin = tx.all('workOrders').find((o) => o.targetId === i.targetId && o.opType === i.opType && isOpenOrder(o));
  if (twin) fail('DUPLICATE_OPEN_ORDER', { ref: twin.ref });
  const sector = i.targetType === 'sector' ? tx.must('sectors', target.id) : 'sectorId' in target ? tx.find('sectors', target.sectorId as string | null) : undefined;
  return tx.insert('workOrders', {
    ref: nextCode(tx, 'workOrders', 'ref', `OT-${tx.today.slice(0, 4)}`, 5), activity: i.activity, origin: i.origin ?? 'report', opType: i.opType, title: requireText(i.title, 'REQUIRED'),
    description: i.description?.trim() ?? '', targetType: i.targetType, targetId: i.targetId, ...sectorStamp(sector), priority: i.priority, status, dueDate: i.dueDate || null,
    teamId: null, employeeId: null, startedAt: null, submittedAt: null, submittedBy: null, verifiedAt: null, verifiedBy: null, closedAt: null, closedBy: null, interventionId: null,
    partsUsed: '', costDa: null, reason: '', planId,
  }, planId ? 'plan' : 'report');
}
export const reportOrder = (db: OpsDb, i: OrderInput): Promise<WorkOrder> => db.run('order.report', (tx) => insertOrder(tx, i, 'REPORTED'));

export const validateOrder = (db: OpsDb, id: string, accept: boolean, reason = ''): Promise<WorkOrder> => db.run('order.verify', (tx) => {
  const o = tx.must('workOrders', id);
  move(o, accept ? 'VALIDATED' : 'REJECTED');
  if (!accept) return tx.update('workOrders', id, { status: 'REJECTED', reason: requireText(reason) }, 'reject');
  if (o.targetType === 'lighting' && o.opType !== 'inspection' && o.opType !== 'installation') tx.update('lighting', o.targetId, { condition: 'FAULTY', conditionVerifiedAt: tx.now }, 'fault');
  return tx.update('workOrders', id, { status: 'VALIDATED' }, 'validate');
});
export const issueOrder = (db: OpsDb, id: string, i: { priority: Priority; dueDate: string }): Promise<WorkOrder> => db.run('order.manage', (tx) => {
  move(tx.must('workOrders', id), 'ORDERED');
  if (!isDay(i.dueDate)) fail('REQUIRED', { field: 'dueDate' });
  return tx.update('workOrders', id, { status: 'ORDERED', priority: i.priority, dueDate: i.dueDate }, 'issue');
});
export const assignOrder = (db: OpsDb, id: string, i: { teamId: string; employeeId?: string | null }): Promise<WorkOrder> => db.run('order.manage', (tx) => {
  const o = tx.must('workOrders', id);
  move(o, 'ASSIGNED');
  const team = tx.must('teams', i.teamId);
  if (team.status !== 'ACTIVE') fail('TEAM_NOT_ACTIVE', { code: team.code });
  if (o.activity !== 'fleet' && team.activity !== o.activity) fail('TEAM_ACTIVITY');
  const employeeId = i.employeeId || team.leaderId;
  if (!team.memberIds.includes(employeeId)) fail('LEADER_NOT_MEMBER');
  return tx.update('workOrders', id, { status: 'ASSIGNED', teamId: team.id, employeeId }, 'assign');
});

/** A field agent only executes the orders of a team they belong to. */
function requireMembership(tx: Tx, o: WorkOrder): void {
  if (tx.actor.role !== 'agent') return;
  const me = employeeOfActor(tx);
  if (!me || !tx.find('teams', o.teamId)?.memberIds.includes(me.id)) fail('NOT_ASSIGNED_TEAM');
}
/** Puts a vehicle, container or tool out of service while it is repaired. */
function setUnderRepair(tx: Tx, o: WorkOrder, repairing: boolean): void {
  if (o.opType === 'inspection') return;
  if (o.targetType === 'vehicle') tx.update('vehicles', o.targetId, { status: repairing ? 'MAINTENANCE' : 'OPERATIONAL' }, 'maintenance');
  if (o.targetType === 'equipment') tx.update('equipment', o.targetId, { status: repairing ? 'MAINTENANCE' : 'AVAILABLE' }, 'maintenance');
  if (o.targetType === 'container' && o.opType === 'container_repair') {
    const c = tx.must('containers', o.targetId);
    if (repairing && c.status !== 'MAINTENANCE') moveContainer(tx, c.id, 'MAINTENANCE', {}, 'maintenance');
    if (!repairing && c.status === 'MAINTENANCE') moveContainer(tx, c.id, 'ACTIVE', {}, 'maintenance');
  }
}
export const startOrder = (db: OpsDb, id: string): Promise<WorkOrder> => db.run('order.execute', (tx) => {
  const o = tx.must('workOrders', id);
  move(o, 'IN_PROGRESS');
  if (o.status !== 'ASSIGNED') fail('INVALID_TRANSITION', { from: o.status, to: 'IN_PROGRESS' });
  requireMembership(tx, o);
  setUnderRepair(tx, o, true);
  return tx.update('workOrders', id, { status: 'IN_PROGRESS', startedAt: tx.now }, 'start');
});

export interface WorkEvidence { clientKey: string; outcome?: Outcome; beforePhotoId?: string | null; afterPhotoId?: string | null; location?: GeoLocation; notes?: string; partsUsed?: string; costDa?: number | null }
export async function submitOrder(db: OpsDb, id: string, i: WorkEvidence): Promise<WorkOrder> {
  const photos = await loadPhotos(db, i);
  return db.run('order.execute', (tx) => {
    const o = tx.must('workOrders', id);
    move(o, 'SUBMITTED');
    requireMembership(tx, o);
    if (i.costDa !== undefined && i.costDa !== null && (!Number.isFinite(i.costDa) || i.costDa < 0)) fail('INVALID_VALUE', { field: 'costDa' });
    const x = recordIntervention(tx, { clientKey: i.clientKey, activity: o.activity, opType: o.opType, outcome: i.outcome, targetType: o.targetType, targetId: o.targetId, location: i.location, notes: i.notes }, photos,
      { workOrderId: id, teamId: o.teamId, employeeId: o.employeeId });
    return tx.update('workOrders', id, { status: 'SUBMITTED', submittedAt: tx.now, submittedBy: tx.actor.username, interventionId: x.id, partsUsed: i.partsUsed?.trim() ?? '', costDa: i.costDa ?? null, reason: '' }, 'submit');
  });
}
export const verifyOrder = (db: OpsDb, id: string, accept: boolean, reason = ''): Promise<WorkOrder> => db.run('order.verify', (tx) => {
  const o = tx.must('workOrders', id);
  move(o, accept ? 'VERIFIED' : 'IN_PROGRESS');
  refuseSelfApproval(tx, [o.submittedBy], [o.employeeId]);
  const x = tx.must('interventions', o.interventionId);
  if (!accept) {
    const why = requireText(reason);
    tx.update('interventions', x.id, { status: 'REJECTED', verifiedBy: tx.actor.username, verifiedAt: tx.now, rejectReason: why }, 'reject');
    return tx.update('workOrders', id, { status: 'IN_PROGRESS', reason: why, interventionId: null }, 'return');
  }
  const done = tx.update('interventions', x.id, { status: 'VERIFIED', verifiedBy: tx.actor.username, verifiedAt: tx.now }, 'verify');
  applyVerifiedEffects(tx, done);
  if (done.outcome === 'DONE') {
    setUnderRepair(tx, o, false);
    if (o.targetType === 'lighting') tx.update('lighting', o.targetId, { condition: 'OPERATIONAL', conditionVerifiedAt: tx.now }, 'verify');
    if (o.targetType === 'green' && o.opType !== 'irrigation') tx.update('green', o.targetId, { condition: 'GOOD' }, 'verify');
  }
  return tx.update('workOrders', id, { status: 'VERIFIED', verifiedAt: tx.now, verifiedBy: tx.actor.username }, 'verify');
});
export const closeOrder = (db: OpsDb, id: string): Promise<WorkOrder> => db.run('order.verify', (tx) => {
  move(tx.must('workOrders', id), 'CLOSED');
  return tx.update('workOrders', id, { status: 'CLOSED', closedAt: tx.now, closedBy: tx.actor.username }, 'close');
});
export const cancelOrder = (db: OpsDb, id: string, reason: string): Promise<WorkOrder> => db.run('order.manage', (tx) => {
  const o = tx.must('workOrders', id);
  move(o, 'CANCELLED');
  if (o.status === 'IN_PROGRESS') setUnderRepair(tx, o, false);
  return tx.update('workOrders', id, { status: 'CANCELLED', reason: requireText(reason) }, 'cancel');
});

export interface PlanInput { activity: OrderActivity; opType: OperationType; targetType: TargetType; targetId: string; everyDays: number; nextDate: string; priority: Priority }
export const createPlan = (db: OpsDb, i: PlanInput): Promise<MaintenancePlan> => db.run('order.manage', (tx) => {
  if (!(OPERATION_TYPES[i.activity] as readonly string[] | undefined)?.includes(i.opType)) fail('OPERATION_TYPE');
  tx.must(TARGET_COLLECTION[i.targetType], i.targetId);
  if (!Number.isInteger(i.everyDays) || i.everyDays < 1 || i.everyDays > 730) fail('INVALID_VALUE', { field: 'everyDays' });
  if (!isDay(i.nextDate)) fail('INVALID_VALUE', { field: 'nextDate' });
  return tx.insert('plans', { ...i, code: nextCode(tx, 'plans', 'code', 'PLN', 4), status: 'ACTIVE' });
});
export const setPlanStatus = (db: OpsDb, id: string, status: MaintenancePlan['status']): Promise<MaintenancePlan> => db.run('order.manage', (tx) => tx.update('plans', id, { status }));
/** Issues the work orders of every plan that has come due. A plan whose previous order is still open waits for it. */
export const issueDuePlans = (db: OpsDb, titleOf: (p: MaintenancePlan) => string): Promise<number> => db.run('order.manage', (tx) => {
  let count = 0;
  for (const p of tx.all('plans')) {
    if (p.status !== 'ACTIVE' || p.nextDate > tx.today || tx.all('workOrders').some((o) => o.targetId === p.targetId && o.opType === p.opType && isOpenOrder(o))) continue;
    insertOrder(tx, { ...p, title: titleOf(p), dueDate: p.nextDate, origin: 'plan' as never }, 'ORDERED', p.id);
    let next = p.nextDate;
    while (next <= tx.today) next = addDays(next, p.everyDays);
    tx.update('plans', p.id, { nextDate: next }, 'issue');
    count += 1;
  }
  return count;
});
