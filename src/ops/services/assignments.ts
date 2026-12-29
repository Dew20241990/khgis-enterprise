import type { OpsDb, Tx } from '../core/db';
import { fail } from '../core/errors';
import type { Schedule, SectorAssignment } from '../domain/types';
import { addDays, isDay, isTime, requireText } from './common';

export interface AssignmentInput {
  sectorId: string; teamId: string; leaderId?: string; employeeIds?: string[]; vehicleId?: string | null; equipmentIds?: string[];
  startDate: string; endDate?: string | null; schedule: Schedule; kind?: 'PERMANENT' | 'TEMPORARY'; replacesId?: string | null; notes?: string;
}

const datesOverlap = (a: { startDate: string; endDate: string | null }, b: { startDate: string; endDate: string | null }): boolean =>
  (b.endDate === null || a.startDate <= b.endDate) && (a.endDate === null || b.startDate <= a.endDate);

/** Splits a shift into same-day pieces, so a night shift (22:00–05:00) is compared with the next morning as well. */
function pieces(s: Schedule): [number, string, string][] {
  return s.days.flatMap((d): [number, string, string][] => (s.start < s.end ? [[d, s.start, s.end]] : [[d, s.start, '24:00'], [(d + 1) % 7, '00:00', s.end]]));
}
export const hoursOverlap = (a: Schedule, b: Schedule): boolean => {
  const other = pieces(b);
  return pieces(a).some(([d, s, e]) => other.some(([d2, s2, e2]) => d === d2 && s < e2 && s2 < e));
};

function validate(tx: Tx, i: AssignmentInput, ignoreId?: string) {
  const sector = tx.must('sectors', i.sectorId);
  if (sector.status !== 'ACTIVE') fail('SECTOR_NOT_ACTIVE', { code: sector.code });
  const team = tx.must('teams', i.teamId);
  if (team.status !== 'ACTIVE') fail('TEAM_NOT_ACTIVE', { code: team.code });
  const kind = i.kind ?? 'PERMANENT';
  const endDate = i.endDate || null;
  if (!isDay(i.startDate) || (endDate !== null && !isDay(endDate))) fail('INVALID_VALUE', { field: 'startDate' });
  if (endDate !== null && endDate < i.startDate) fail('DATE_ORDER');
  if (kind === 'TEMPORARY' && endDate === null) fail('TEMPORARY_END');
  const sch = i.schedule;
  if (!sch || sch.days.length === 0 || !isTime(sch.start) || !isTime(sch.end) || sch.start === sch.end) fail('SCHEDULE_INVALID');
  const leaderId = i.leaderId || team.leaderId;
  const employeeIds = [...new Set(i.employeeIds?.length ? i.employeeIds : team.memberIds)];
  if (!employeeIds.includes(leaderId)) fail('LEADER_NOT_MEMBER');
  employeeIds.forEach((e) => tx.ref('employees', e));
  (i.equipmentIds ?? []).forEach((e) => tx.ref('equipment', e));
  const vehicle = i.vehicleId ? tx.must('vehicles', i.vehicleId) : null;
  if (vehicle && vehicle.status !== 'OPERATIONAL') fail('VEHICLE_UNAVAILABLE', { code: vehicle.code });
  if (i.replacesId) {
    const r = tx.must('assignments', i.replacesId);
    if (r.sectorId !== i.sectorId || r.activity !== team.activity) fail('INVALID_REFERENCE', { entity: 'assignments' });
  }

  const range = { startDate: i.startDate, endDate };
  for (const a of tx.all('assignments')) {
    if (a.id === ignoreId || a.status !== 'ACTIVE' || !datesOverlap(range, a)) continue;
    if (a.sectorId === i.sectorId && a.activity === team.activity && a.kind === kind) fail('ASSIGNMENT_CONFLICT', { team: tx.find('teams', a.teamId)?.code ?? '', sector: sector.code });
    if (a.teamId === i.teamId || !hoursOverlap(sch, a.schedule)) continue;
    if (vehicle && a.vehicleId === vehicle.id) fail('VEHICLE_CONFLICT', { code: vehicle.code, team: tx.find('teams', a.teamId)?.code ?? '' });
    const shared = employeeIds.find((e) => a.employeeIds.includes(e));
    if (shared) fail('EMPLOYEE_CONFLICT', { code: tx.find('employees', shared)?.code ?? '', team: tx.find('teams', a.teamId)?.code ?? '' });
  }
  return {
    sectorId: i.sectorId, teamId: i.teamId, activity: team.activity, leaderId, employeeIds, vehicleId: vehicle?.id ?? null, equipmentIds: [...new Set(i.equipmentIds ?? [])],
    startDate: i.startDate, endDate, schedule: { ...sch, days: [...new Set(sch.days)].sort() }, kind, replacesId: i.replacesId ?? null, status: 'ACTIVE' as const, notes: i.notes?.trim() ?? '',
  };
}

export const assignTeam = (db: OpsDb, i: AssignmentInput): Promise<SectorAssignment> =>
  db.run('assignment.manage', (tx) => tx.insert('assignments', validate(tx, i), i.kind === 'TEMPORARY' ? 'replace' : 'assign'));

/** Hands a sector over to another team from a given day. The previous assignment is closed, never overwritten. */
export const reassignTeam = (db: OpsDb, id: string, i: Omit<AssignmentInput, 'sectorId' | 'kind' | 'replacesId'>, reason: string): Promise<SectorAssignment> =>
  db.run('assignment.manage', (tx) => {
    const prev = tx.must('assignments', id);
    if (prev.status !== 'ACTIVE') fail('INVALID_TRANSITION', { from: prev.status, to: 'ENDED' });
    const why = requireText(reason);
    if (!isDay(i.startDate)) fail('INVALID_VALUE', { field: 'startDate' });
    if (i.startDate <= prev.startDate) tx.update('assignments', id, { status: 'CANCELLED', notes: why }, 'end');
    else { const last = addDays(i.startDate, -1); tx.update('assignments', id, { endDate: last, status: last < tx.today ? 'ENDED' : 'ACTIVE', notes: why }, 'end'); }
    return tx.insert('assignments', validate(tx, { ...i, sectorId: prev.sectorId, kind: prev.kind, notes: i.notes || why }, id), 'reassign');
  });

export const endAssignment = (db: OpsDb, id: string, endDate: string, reason: string): Promise<SectorAssignment> =>
  db.run('assignment.manage', (tx) => {
    const a = tx.must('assignments', id);
    if (a.status !== 'ACTIVE') fail('INVALID_TRANSITION', { from: a.status, to: 'ENDED' });
    if (!isDay(endDate)) fail('INVALID_VALUE', { field: 'endDate' });
    const notes = requireText(reason);
    if (endDate < a.startDate) return tx.update('assignments', id, { status: 'CANCELLED', notes }, 'end');
    // A handover planned for later keeps the assignment active until its last day.
    return tx.update('assignments', id, { status: endDate < tx.today ? 'ENDED' : 'ACTIVE', endDate, notes }, 'end');
  });
