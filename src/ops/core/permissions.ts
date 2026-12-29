import type { Role } from '@/lib/auth';

/** Actions on operational data. A role that is not listed for an action cannot perform it (deny by default). */
export type OpsPermission =
  | 'ops.view' | 'report.view' | 'audit.view'
  | 'geo.import' | 'sector.manage'
  | 'team.manage' | 'assignment.manage'
  | 'point.manage' | 'container.manage' | 'container.deploy' | 'asset.manage'
  | 'tour.manage' | 'tour.operate' | 'waste.record'
  | 'field.submit' | 'field.verify'
  | 'order.report' | 'order.manage' | 'order.execute' | 'order.verify'
  | 'fleet.manage' | 'gps.manage'
  | 'data.admin';

const VIEW: OpsPermission[] = ['ops.view', 'report.view'];
const ALL: OpsPermission[] = [
  ...VIEW, 'audit.view', 'geo.import', 'sector.manage', 'team.manage', 'assignment.manage', 'point.manage', 'container.manage',
  'container.deploy', 'asset.manage', 'tour.manage', 'tour.operate', 'waste.record', 'field.submit', 'field.verify', 'order.report',
  'order.manage', 'order.execute', 'order.verify', 'fleet.manage', 'gps.manage', 'data.admin',
];

export const ROLE_PERMISSIONS: Record<Role, readonly OpsPermission[]> = {
  admin: ALL,
  director: [...VIEW, 'audit.view', 'order.report', 'order.verify', 'field.verify', 'tour.manage'],
  gis_admin: [...VIEW, 'audit.view', 'geo.import', 'sector.manage', 'point.manage', 'asset.manage', 'container.deploy', 'order.report'],
  dispatcher: [...VIEW, 'team.manage', 'assignment.manage', 'point.manage', 'container.manage', 'container.deploy', 'asset.manage', 'tour.manage', 'tour.operate', 'waste.record', 'order.report', 'order.manage', 'fleet.manage'],
  supervisor: [...VIEW, 'point.manage', 'container.deploy', 'tour.operate', 'waste.record', 'field.submit', 'field.verify', 'order.report', 'order.execute', 'order.verify'],
  agent: ['ops.view', 'tour.operate', 'waste.record', 'field.submit', 'order.report', 'order.execute'],
  wali: VIEW,
  environment: [...VIEW, 'order.report'],
  municipality: [...VIEW, 'order.report'],
  cet: [...VIEW, 'waste.record'],
  contractor: [],
};

export const roleCan = (role: Role | null | undefined, p: OpsPermission): boolean => !!role && (ROLE_PERMISSIONS[role]?.includes(p) ?? false);
