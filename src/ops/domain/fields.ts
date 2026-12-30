import type { OpsPermission } from '../core/permissions';
import { ACTIVITIES, EMPLOYEE_FUNCTIONS, POINT_TYPES, SPOT_TYPES, type CollectionName, type Collections } from './types';

/**
 * Field definitions of the registers. The same definition drives the form, the validation in the data layer
 * and the exports. A field that is absent here (a container's status, a vehicle's GPS status…) cannot be set through a
 * register form: it only changes through its workflow.
 */
export interface FieldSpec {
  key: string;
  kind: 'text' | 'textarea' | 'number' | 'enum' | 'date' | 'commune' | 'ref' | 'refs' | 'days' | 'location' | 'photos';
  required?: boolean;
  /** Enumeration name (label group) and its codes. */
  enumName?: string;
  options?: readonly string[];
  coll?: CollectionName;
  /** Keeps only some records in a reference list. */
  only?: (record: never, values: Record<string, unknown>) => boolean;
  min?: number;
  max?: number;
  integer?: boolean;
  /** Restores this value when the form leaves the field empty. */
  empty?: unknown;
}
export interface RegistrySpec<K extends CollectionName = CollectionName> {
  coll: K;
  permission: OpsPermission;
  /** Prefix of automatically numbered codes. */
  prefix: string;
  pad: number;
  fields: readonly FieldSpec[];
  defaults: Partial<Collections[K]>;
}

const activeEmployee = ((e: { status: string }) => e.status === 'ACTIVE') as FieldSpec['only'];
const text = (key: string, required = false): FieldSpec => ({ key, kind: 'text', required, empty: '' });
const notes: FieldSpec = { key: 'notes', kind: 'textarea', empty: '' };
const en = (key: string, enumName: string, options: readonly string[], required = true): FieldSpec => ({ key, kind: 'enum', enumName, options, required });
const ref = (key: string, coll: CollectionName, only?: FieldSpec['only'], required = false): FieldSpec => ({ key, kind: 'ref', coll, only, required, empty: null });
const num = (key: string, min = 0, max?: number, integer = false, required = false): FieldSpec => ({ key, kind: 'number', min, max, integer, required, empty: null });
const commune: FieldSpec = { key: 'communeId', kind: 'commune', required: true };
const activeSector = ((s: { status: string; communeId: string }, v: Record<string, unknown>) => s.status === 'ACTIVE' && (!v.communeId || s.communeId === v.communeId)) as FieldSpec['only'];
const teamOf = (activity: string) => ((t: { status: string; activity: string }) => t.status === 'ACTIVE' && t.activity === activity) as FieldSpec['only'];
const code: FieldSpec = { key: 'code', kind: 'text', empty: '' };
const ACTIVE = ['ACTIVE', 'INACTIVE'];

const spec = <K extends CollectionName>(s: RegistrySpec<K>): RegistrySpec<K> => s;

export const REGISTRY = {
  employees: spec({
    coll: 'employees', permission: 'team.manage', prefix: 'EMP', pad: 4,
    fields: [code, text('nameAr', true), text('nameFr'), en('function', 'employeeFunction', EMPLOYEE_FUNCTIONS), text('phone'), text('username'), en('status', 'activeStatus', ACTIVE)],
    defaults: { status: 'ACTIVE' },
  }),
  teams: spec({
    coll: 'teams', permission: 'team.manage', prefix: 'EQ', pad: 3,
    fields: [code, text('nameAr', true), text('nameFr'), en('activity', 'activity', ACTIVITIES), { key: 'memberIds', kind: 'refs', coll: 'employees', only: activeEmployee, required: true }, ref('leaderId', 'employees', activeEmployee, true), en('status', 'activeStatus', ACTIVE)],
    defaults: { status: 'ACTIVE' },
  }),
  vehicles: spec({
    coll: 'vehicles', permission: 'fleet.manage', prefix: 'VH', pad: 3,
    fields: [code, text('registration', true), en('type', 'vehicleType', ['compactor', 'tipper', 'tractor', 'sweeper', 'tanker', 'bucket_truck', 'pickup', 'other']), num('capacityT', 0, 60),
      en('status', 'vehicleStatus', ['OPERATIONAL', 'MAINTENANCE', 'OUT_OF_SERVICE']), ref('driverId', 'employees', ((e: { status: string; function: string }) => e.status === 'ACTIVE' && e.function === 'driver') as FieldSpec['only']), ref('teamId', 'teams'), notes],
    defaults: { status: 'OPERATIONAL', gpsStatus: 'NOT_INSTALLED' },
  }),
  equipment: spec({
    coll: 'equipment', permission: 'fleet.manage', prefix: 'MAT', pad: 4,
    fields: [code, text('nameAr', true), text('nameFr'), en('category', 'equipmentCategory', ['tool', 'machine', 'ppe', 'garden', 'lighting', 'other']), num('quantity', 0, 100000, true, true), ref('teamId', 'teams'), en('status', 'equipmentStatus', ['AVAILABLE', 'MAINTENANCE', 'OUT_OF_SERVICE'])],
    defaults: { status: 'AVAILABLE' },
  }),
  points: spec({
    coll: 'points', permission: 'point.manage', prefix: 'PC', pad: 4,
    fields: [code, en('type', 'pointType', POINT_TYPES), text('nameAr', true), text('nameFr'), commune, ref('sectorId', 'sectors', activeSector), { key: 'location', kind: 'location' }, en('status', 'activeStatus', ACTIVE), { key: 'photoIds', kind: 'photos', empty: [] }, notes],
    defaults: { status: 'ACTIVE', spotState: null, resolvedAt: null, photoIds: [] },
  }),
  lighting: spec({
    coll: 'lighting', permission: 'asset.manage', prefix: 'OU-NAD-EP', pad: 6,
    fields: [code, text('poleRef'), text('lampRef'), en('poleType', 'poleType', ['steel', 'concrete', 'wood', 'wall', 'other']), en('lampTech', 'lampTech', ['led', 'sodium', 'mercury', 'halide', 'solar', 'other']), num('powerW', 0, 5000), en('poleCondition', 'poleCondition', ['UNVERIFIED', 'GOOD', 'DAMAGED', 'LEANING', 'MISSING'], false), commune, ref('sectorId', 'sectors', activeSector),
      { key: 'location', kind: 'location' }, { key: 'installedOn', kind: 'date', empty: null }, ref('teamId', 'teams', teamOf('lighting')), notes],
    defaults: { condition: 'UNVERIFIED', conditionVerifiedAt: null },
  }),
  green: spec({
    coll: 'green', permission: 'asset.manage', prefix: 'OU-NAD-EV', pad: 5,
    fields: [code, text('nameAr', true), text('nameFr'), en('type', 'greenType', ['park', 'garden', 'green_area', 'tree_zone', 'planting_zone', 'irrigation_zone', 'maintenance_area']), commune, ref('sectorId', 'sectors', activeSector),
      text('vegetation'), en('irrigation', 'irrigation', ['none', 'manual', 'drip', 'sprinkler', 'out_of_order']), ref('teamId', 'teams', teamOf('green')), notes],
    defaults: { geometry: null, areaM2: null, condition: 'UNVERIFIED', irrigation: 'none' },
  }),
} as const;
export type RegistryName = keyof typeof REGISTRY;
export const isSpot = (type: string): boolean => (SPOT_TYPES as readonly string[]).includes(type);
