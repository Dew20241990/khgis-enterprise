import type { LineString, MultiPolygon, Polygon } from 'geojson';

/**
 * Operational domain of OUReS GeoManager.
 *
 * Every enumerated value is a stable code; labels live in `src/i18n/modules/opsEnums.ts`.
 * Dates are `YYYY-MM-DD` (local calendar days), timestamps are ISO-8601 UTC.
 */

export const ACTIVITIES = ['cleanliness', 'lighting', 'green'] as const;
export type Activity = (typeof ACTIVITIES)[number];
/** Work orders also cover fleet and equipment maintenance, which belongs to no field activity. */
export const ORDER_ACTIVITIES = [...ACTIVITIES, 'fleet'] as const;
export type OrderActivity = (typeof ORDER_ACTIVITIES)[number];

export type AreaGeometry = Polygon | MultiPolygon;

export const LOCATION_SOURCES = ['GPS_DEVICE', 'MOBILE_GPS', 'MANUAL', 'UNKNOWN'] as const;
export type LocationSource = (typeof LOCATION_SOURCES)[number];
export interface GeoLocation { lat: number | null; lng: number | null; source: LocationSource; accuracyM: number | null }

export interface Base {
  id: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface Sector extends Base {
  code: string;
  nameAr: string;
  nameFr: string;
  communeId: string;
  geometry: AreaGeometry;
  geometryVersion: number;
  areaM2: number;
  status: 'ACTIVE' | 'INACTIVE' | 'SUPERSEDED';
  managerId: string | null;
  source: string;
  parentIds: string[];
}
/** A previous boundary of a sector, kept when the boundary changes. */
export interface SectorVersion extends Base {
  sectorId: string;
  version: number;
  geometry: AreaGeometry;
  areaM2: number;
  validTo: string;
  reason: string;
}
export interface CommuneBoundary extends Base {
  communeId: string;
  geometry: AreaGeometry;
  areaM2: number;
  source: string;
  fileName: string;
  importedOn: string;
  verified: boolean;
}

export const EMPLOYEE_FUNCTIONS = ['driver', 'collector', 'sweeper', 'electrician', 'gardener', 'leader', 'supervisor', 'mechanic', 'other'] as const;
export interface Employee extends Base {
  code: string;
  nameAr: string;
  nameFr: string;
  function: (typeof EMPLOYEE_FUNCTIONS)[number];
  phone: string;
  /** Sign-in account of this person, when they use the platform. Drives the no-self-approval rule. */
  username: string;
  status: 'ACTIVE' | 'INACTIVE';
}
export interface Team extends Base {
  code: string;
  nameAr: string;
  nameFr: string;
  activity: Activity;
  leaderId: string;
  memberIds: string[];
  status: 'ACTIVE' | 'INACTIVE';
}
export interface Schedule { days: number[]; start: string; end: string }
export interface SectorAssignment extends Base {
  sectorId: string;
  teamId: string;
  activity: Activity;
  leaderId: string;
  employeeIds: string[];
  vehicleId: string | null;
  equipmentIds: string[];
  startDate: string;
  endDate: string | null;
  schedule: Schedule;
  kind: 'PERMANENT' | 'TEMPORARY';
  replacesId: string | null;
  status: 'ACTIVE' | 'ENDED' | 'CANCELLED';
  notes: string;
}

export const GPS_STATUSES = ['NOT_INSTALLED', 'DEVICE_INSTALLED', 'PENDING_CONNECTION', 'CONNECTED', 'DISCONNECTED', 'UNDER_MAINTENANCE'] as const;
export type GpsStatus = (typeof GPS_STATUSES)[number];
export interface Vehicle extends Base {
  code: string;
  registration: string;
  type: 'compactor' | 'tipper' | 'tractor' | 'sweeper' | 'tanker' | 'bucket_truck' | 'pickup' | 'other';
  capacityT: number | null;
  status: 'OPERATIONAL' | 'MAINTENANCE' | 'OUT_OF_SERVICE';
  driverId: string | null;
  teamId: string | null;
  gpsStatus: GpsStatus;
  notes: string;
}
export interface GpsDevice extends Base {
  code: string;
  serial: string;
  vehicleId: string | null;
  installedOn: string | null;
  lastCommunicationAt: string | null;
  dataSource: string;
  verification: 'UNVERIFIED' | 'VERIFIED';
}
/** Location of a vehicle typed by a person. Never a GPS position. */
export interface VehicleLocation extends Base { vehicleId: string; lat: number; lng: number; source: 'MANUAL'; recordedAt: string; note: string }
export interface FuelRecord extends Base {
  vehicleId: string;
  date: string;
  liters: number;
  costDa: number | null;
  odometerKm: number | null;
  receiptRef: string;
}
export interface Equipment extends Base {
  code: string;
  nameAr: string;
  nameFr: string;
  category: 'tool' | 'machine' | 'ppe' | 'garden' | 'lighting' | 'other';
  quantity: number;
  teamId: string | null;
  status: 'AVAILABLE' | 'MAINTENANCE' | 'OUT_OF_SERVICE';
}

export const POINT_TYPES = ['public_point', 'street_accumulation', 'container_point', 'illegal_dump', 'black_spot', 'emergency'] as const;
export type PointType = (typeof POINT_TYPES)[number];
/** Point types that represent a problem to eliminate rather than a place served on every tour. */
export const SPOT_TYPES: readonly PointType[] = ['illegal_dump', 'black_spot'];
interface Located { lat: number | null; lng: number | null; locationSource: LocationSource; sectorId: string | null; communeId: string }
export interface CollectionPoint extends Base, Located {
  code: string;
  type: PointType;
  nameAr: string;
  nameFr: string;
  status: 'ACTIVE' | 'INACTIVE';
  /** Only meaningful for black spots and illegal dumps. */
  spotState: 'OPEN' | 'RESOLVED' | null;
  resolvedAt: string | null;
  photoIds: string[];
  notes: string;
}

export const CONTAINER_STATUSES = ['REGISTERED', 'QR_GENERATED', 'READY_FOR_DISTRIBUTION', 'DISTRIBUTED', 'INSTALLED', 'ACTIVE', 'MAINTENANCE', 'DAMAGED', 'MISSING', 'REPLACED', 'RETIRED'] as const;
export type ContainerStatus = (typeof CONTAINER_STATUSES)[number];
export interface Container extends Base, Located {
  code: string;
  type: 'wheeled_bin' | 'metal_skip' | 'underground' | 'sorting' | 'other';
  capacityL: number;
  material: 'hdpe' | 'galvanized' | 'steel' | 'other';
  neighborhood: string;
  installedOn: string | null;
  distributedOn: string | null;
  distributedTo: string;
  teamId: string | null;
  collectionDays: number[];
  status: ContainerStatus;
  replacedById: string | null;
  notes: string;
}
export interface QRCodeRecord extends Base {
  code: string;
  targetType: 'container' | 'lighting' | 'green';
  targetId: string;
  printCount: number;
  lastPrintedAt: string | null;
}

export const TOUR_STATUSES = ['PLANNED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'VERIFIED', 'CLOSED', 'CANCELLED'] as const;
export type TourStatus = (typeof TOUR_STATUSES)[number];
export interface TourException { at: string; by: string; type: 'breakdown' | 'road_blocked' | 'weather' | 'staff' | 'other'; note: string; fromVehicleId: string | null; toVehicleId: string | null }
export interface CollectionTour extends Base {
  ref: string;
  date: string;
  sectorId: string;
  /** Sector identity at planning time; a later boundary or name change does not rewrite it. */
  sectorCode: string;
  sectorVersion: number;
  vehicleId: string | null;
  driverId: string | null;
  teamId: string | null;
  leaderId: string | null;
  memberIds: string[];
  pointIds: string[];
  route: LineString | null;
  plannedDeparture: string;
  actualDeparture: string | null;
  actualReturn: string | null;
  status: TourStatus;
  destination: string;
  /** Code of a configurable waste category. */
  wasteType: string;
  exceptions: TourException[];
  completedBy: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  closedBy: string | null;
  closedAt: string | null;
  cancelReason: string;
  returnReason: string;
  notes: string;
}
/** Only `MANUAL` is recorded now; the other kinds label past records. */
export type QuantityKind = 'MANUAL' | 'ESTIMATED' | 'MEASURED' | 'WEIGHBRIDGE';
export type WasteStatus = 'RECORDED' | 'APPROVED' | 'VOID';
export interface WasteRecord extends Base {
  ref?: string;
  tourId: string | null;
  kind: QuantityKind;
  quantity: number;
  unit: 'kg' | 't' | 'm3';
  /** The weight in kilograms, the only figure used in calculations; null for a past volume. */
  quantityKg?: number | null;
  categoryId?: string | null; centerId?: string | null; vehicleId?: string | null; driverId?: string | null; communeId?: string | null; sectorId?: string | null;
  notes?: string; status?: WasteStatus; approvedBy?: string | null; approvedAt?: string | null; voidReason?: string;
  grossT: number | null;
  tareT: number | null;
  weighbridgeRef: string;
  destination: string;
  at: string;
  photoId: string | null;
}

export const TARGET_TYPES = ['point', 'container', 'lighting', 'green', 'vehicle', 'equipment', 'sector'] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export const OPERATION_TYPES = {
  cleanliness: ['collection', 'cleanup', 'street_cleaning', 'washing', 'container_repair', 'inspection'],
  lighting: ['lamp_replacement', 'pole_replacement', 'repair', 'installation', 'inspection'],
  green: ['irrigation', 'pruning', 'cleaning', 'planting', 'maintenance', 'inspection'],
  fleet: ['repair', 'servicing', 'tyres', 'inspection'],
} as const satisfies Record<OrderActivity, readonly string[]>;
export type OperationType = (typeof OPERATION_TYPES)[OrderActivity][number];

export type Outcome = 'DONE' | 'PARTIAL' | 'NOT_DONE' | 'INACCESSIBLE';
/** One field operation: a stop of a tour, a scanned container, or the execution of a work order. */
export interface Intervention extends Base {
  ref: string;
  /** Generated on the phone when the form opens; makes a repeated submission harmless. */
  clientKey: string;
  activity: OrderActivity;
  opType: OperationType;
  outcome: Outcome;
  targetType: TargetType | null;
  targetId: string | null;
  tourId: string | null;
  workOrderId: string | null;
  sectorId: string | null;
  sectorCode: string;
  sectorVersion: number | null;
  teamId: string | null;
  employeeId: string | null;
  vehicleId: string | null;
  /** True when the submitting team was not the one assigned to the sector for this activity. */
  outsideAssignment: boolean;
  performedAt: string;
  submittedAt: string;
  status: 'SUBMITTED' | 'VERIFIED' | 'REJECTED';
  verifiedBy: string | null;
  verifiedAt: string | null;
  rejectReason: string;
  beforePhotoId: string | null;
  afterPhotoId: string | null;
  location: GeoLocation;
  notes: string;
}

export const ORDER_STATUSES = ['REPORTED', 'VALIDATED', 'ORDERED', 'ASSIGNED', 'IN_PROGRESS', 'SUBMITTED', 'VERIFIED', 'CLOSED', 'REJECTED', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type Priority = 'critical' | 'high' | 'medium' | 'low';
export interface WorkOrder extends Base {
  ref: string;
  activity: OrderActivity;
  origin: 'report' | 'inspection' | 'plan';
  opType: OperationType;
  title: string;
  description: string;
  targetType: TargetType;
  targetId: string;
  sectorId: string | null;
  sectorCode: string;
  sectorVersion: number | null;
  priority: Priority;
  status: OrderStatus;
  dueDate: string | null;
  teamId: string | null;
  employeeId: string | null;
  startedAt: string | null;
  submittedAt: string | null;
  submittedBy: string | null;
  verifiedAt: string | null;
  verifiedBy: string | null;
  closedAt: string | null;
  closedBy: string | null;
  interventionId: string | null;
  partsUsed: string;
  costDa: number | null;
  reason: string;
  planId: string | null;
}
/** Recurring operation (irrigation, pruning, servicing…) that produces work orders when due. */
export interface MaintenancePlan extends Base {
  code: string;
  activity: OrderActivity;
  opType: OperationType;
  targetType: TargetType;
  targetId: string;
  everyDays: number;
  nextDate: string;
  priority: Priority;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface LightingAsset extends Base, Located {
  code: string;
  poleRef: string;
  lampRef: string;
  poleType: 'steel' | 'concrete' | 'wood' | 'wall' | 'other';
  lampTech: 'led' | 'sodium' | 'mercury' | 'halide' | 'solar' | 'other';
  powerW: number | null;
  condition: 'UNVERIFIED' | 'OPERATIONAL' | 'FAULTY' | 'OUT_OF_SERVICE';
  conditionVerifiedAt: string | null;
  installedOn: string | null;
  teamId: string | null;
  notes: string;
}
export interface GreenSpace extends Base {
  code: string;
  nameAr: string;
  nameFr: string;
  type: 'park' | 'garden' | 'green_area' | 'tree_zone' | 'planting_zone' | 'irrigation_zone' | 'maintenance_area';
  communeId: string;
  sectorId: string | null;
  geometry: AreaGeometry | null;
  areaM2: number | null;
  vegetation: string;
  condition: 'UNVERIFIED' | 'GOOD' | 'FAIR' | 'POOR';
  irrigation: 'none' | 'manual' | 'drip' | 'sprinkler' | 'out_of_order';
  teamId: string | null;
  notes: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  role: string;
  action: string;
  entity: CollectionName;
  entityId: string;
  label: string;
  changes: Record<string, { from: unknown; to: unknown }>;
}
export interface PhotoRecord {
  id: string;
  dataUrl: string;
  sha256: string;
  width: number;
  height: number;
  bytes: number;
  capturedAt: string;
  by: string;
}

export interface Collections {
  sectors: Sector;
  sectorVersions: SectorVersion;
  communeBoundaries: CommuneBoundary;
  employees: Employee;
  teams: Team;
  assignments: SectorAssignment;
  vehicles: Vehicle;
  gpsDevices: GpsDevice;
  vehicleLocations: VehicleLocation;
  fuel: FuelRecord;
  equipment: Equipment;
  points: CollectionPoint;
  containers: Container;
  qrCodes: QRCodeRecord;
  tours: CollectionTour;
  waste: WasteRecord;
  interventions: Intervention;
  workOrders: WorkOrder;
  plans: MaintenancePlan;
  lighting: LightingAsset;
  green: GreenSpace;
}
export type CollectionName = keyof Collections;
export const COLLECTION_NAMES: readonly CollectionName[] = [
  'sectors', 'sectorVersions', 'communeBoundaries', 'employees', 'teams', 'assignments', 'vehicles', 'gpsDevices', 'vehicleLocations',
  'fuel', 'equipment', 'points', 'containers', 'qrCodes', 'tours', 'waste', 'interventions', 'workOrders', 'plans', 'lighting', 'green',
];
export type State = { [K in CollectionName]: Collections[K][] } & { audit: AuditEntry[] };

export const TARGET_COLLECTION = {
  point: 'points', container: 'containers', lighting: 'lighting', green: 'green', vehicle: 'vehicles', equipment: 'equipment', sector: 'sectors',
} as const satisfies Record<TargetType, CollectionName>;
