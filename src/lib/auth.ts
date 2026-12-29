export type Role = 'admin' | 'environment' | 'municipality' | 'cet' | 'contractor' | 'wali'
  // Roles of OUReS NADHAF; what each may do with operational data is defined in src/ops/core/permissions.ts
  | 'director' | 'gis_admin' | 'dispatcher' | 'supervisor' | 'agent';

/**
 * DEMO AUTHENTICATION ONLY.
 * Accounts and passwords below ship inside the client bundle, so this is a UI gate, not security.
 * Replace with server-side authentication before any real deployment. Set VITE_DEMO_MODE=false to
 * disable demo sign-in entirely.
 */
export const DEMO_MODE: boolean = import.meta.env.VITE_DEMO_MODE !== 'false';

export interface MockUser {
  username: string;
  password: string;
  name: string;
  nameAr: string;
  nameFr: string;
  role: Role;
  roleLabel: string;
  roleLabelAr: string;
  roleLabelFr: string;
  email: string;
  department: string;
  departmentAr: string;
  avatarColor: string;
  initials: string;
  permissions: Permission[];
  readonly: boolean;
}

export type Permission =
  | 'dashboard'
  | 'gis'
  | 'municipalities'
  | 'neighborhoods'
  | 'black-spots'
  | 'illegal-dumping'
  | 'containers'
  | 'shops'
  | 'inspections'
  | 'routes'
  | 'work-orders'
  | 'vehicles'
  | 'drivers'
  | 'truck-tracking'
  | 'cet-centers'
  | 'contractors'
  | 'complaints'
  | 'reports'
  | 'analytics'
  | 'statistics'
  | 'documents'
  | 'users'
  | 'roles'
  | 'permissions'
  | 'audit-logs'
  | 'ai-assistant'
  | 'settings'
  // Executive permissions (Wali-exclusive)
  | 'exec-dashboard'
  // EPWG — Public Wilaya Establishment for Technical Landfill Centers
  | 'epwg'
  | 'epwg-facilities'
  | 'epwg-gis'
  | 'epwg-service-areas'
  | 'epwg-work-orders'
  | 'epwg-collection'
  | 'epwg-sorting'
  | 'epwg-equipment'
  | 'epwg-vehicles'
  | 'epwg-environment'
  | 'epwg-reports'
  | 'epwg-documents';

const EPWG_PERMISSIONS: Permission[] = [
  'epwg', 'epwg-facilities', 'epwg-gis', 'epwg-service-areas',
  'epwg-work-orders', 'epwg-collection', 'epwg-sorting', 'epwg-equipment',
  'epwg-vehicles', 'epwg-environment', 'epwg-reports', 'epwg-documents',
];

const ALL_PERMISSIONS: Permission[] = [
  'dashboard', 'gis', 'municipalities', 'neighborhoods', 'black-spots',
  'illegal-dumping', 'containers', 'shops', 'inspections', 'routes',
  'work-orders', 'vehicles', 'drivers', 'truck-tracking', 'cet-centers',
  'contractors', 'complaints', 'reports', 'analytics', 'statistics',
  'documents', 'users', 'roles', 'permissions', 'audit-logs',
  'ai-assistant', 'settings',
  'exec-dashboard',
  ...EPWG_PERMISSIONS,
];

const EXEC_PERMISSIONS: Permission[] = [
  'exec-dashboard',
  'gis', 'analytics', 'statistics', 'reports', 'documents',
  ...EPWG_PERMISSIONS,
];

export const MOCK_USERS: MockUser[] = [
  {
    username: 'admin', password: 'admin',
    name: 'System Administrator', nameAr: 'مدير النظام', nameFr: 'Administrateur Système',
    role: 'admin', roleLabel: 'System Administrator', roleLabelAr: 'مدير النظام', roleLabelFr: 'Administrateur Système',
    email: 'admin@khenchela-gov.dz',
    department: 'Information Technology', departmentAr: 'تقنيات الإعلام الآلي',
    avatarColor: 'from-brand-500 to-brand-700', initials: 'AD',
    permissions: ALL_PERMISSIONS, readonly: false,
  },
  {
    username: 'wali', password: 'admin',
    name: 'Governor', nameAr: 'الوالي', nameFr: 'Gouverneur',
    role: 'wali', roleLabel: 'Governor', roleLabelAr: 'الوالي', roleLabelFr: 'Gouverneur',
    email: 'wali@khenchela-gov.dz',
    department: 'Wilaya Executive', departmentAr: 'التنفيذية للولاية',
    avatarColor: 'from-brand-600 to-brand-900', initials: 'WA',
    permissions: EXEC_PERMISSIONS, readonly: true,
  },
  {
    username: 'environment', password: 'admin',
    name: 'Environment Directorate', nameAr: 'مديرية البيئة', nameFr: 'Direction de l\'Environnement',
    role: 'environment', roleLabel: 'Environment Directorate', roleLabelAr: 'مديرية البيئة', roleLabelFr: 'Direction de l\'Environnement',
    email: 'environment@khenchela-gov.dz',
    department: 'Environment Directorate', departmentAr: 'مديرية البيئة',
    avatarColor: 'from-success-500 to-accent-600', initials: 'EN',
    permissions: [
      'dashboard', 'gis', 'black-spots', 'illegal-dumping', 'containers',
      'shops', 'inspections', 'routes', 'work-orders', 'reports',
      'statistics', 'documents', 'ai-assistant', 'settings',
      ...EPWG_PERMISSIONS,
    ],
    readonly: false,
  },
  {
    username: 'municipality', password: 'admin',
    name: 'Municipality Office', nameAr: 'بلدية خنشلة', nameFr: 'Commune de Khenchela',
    role: 'municipality', roleLabel: 'Municipality', roleLabelAr: 'البلدية', roleLabelFr: 'Commune',
    email: 'municipality@khenchela-gov.dz',
    department: 'Municipality', departmentAr: 'البلدية',
    avatarColor: 'from-accent-500 to-accent-700', initials: 'MU',
    permissions: [
      'dashboard', 'gis', 'routes', 'containers', 'complaints',
      'black-spots', 'work-orders', 'municipalities', 'neighborhoods',
      'reports', 'statistics', 'documents',
      'epwg', 'epwg-facilities', 'epwg-gis', 'epwg-service-areas',
      'epwg-collection', 'epwg-reports', 'epwg-documents',
    ],
    readonly: false,
  },
  {
    username: 'cet', password: 'admin',
    name: 'CET Manager', nameAr: 'مدير مركز الطرح', nameFr: 'Gestionnaire CET',
    role: 'cet', roleLabel: 'CET Manager', roleLabelAr: 'مدير مركز الطرح', roleLabelFr: 'Gestionnaire CET',
    email: 'cet@khenchela-gov.dz',
    department: 'Technical Landfill Center', departmentAr: 'مركز الطرح التقني',
    avatarColor: 'from-warning-500 to-warning-700', initials: 'CE',
    permissions: [
      'dashboard', 'gis', 'routes', 'vehicles', 'work-orders',
      'cet-centers', 'drivers', 'reports', 'statistics', 'documents',
      ...EPWG_PERMISSIONS,
    ],
    readonly: false,
  },
  {
    username: 'contractor', password: 'admin',
    name: 'Private Contractor', nameAr: 'المقاول الخاص', nameFr: 'Prestataire Privé',
    role: 'contractor', roleLabel: 'Private Contractor', roleLabelAr: 'المقاول الخاص', roleLabelFr: 'Prestataire Privé',
    email: 'contractor@khenchela-gov.dz',
    department: 'Private Contractor', departmentAr: 'المقاول الخاص',
    avatarColor: 'from-warning-600 to-danger-600', initials: 'PC',
    permissions: [
      'dashboard', 'work-orders', 'black-spots', 'routes',
      'reports', 'documents',
    ],
    readonly: false,
  },
  {
    username: 'direction', password: 'admin',
    name: 'Management', nameAr: 'إدارة المؤسسة', nameFr: 'Direction',
    role: 'director', roleLabel: 'Director', roleLabelAr: 'المدير', roleLabelFr: 'Directeur',
    email: '', department: 'OUReS NADHAF', departmentAr: 'أوراس نظافة',
    avatarColor: 'from-brand-600 to-brand-800', initials: 'DI',
    permissions: ['settings'], readonly: false,
  },
  {
    username: 'sig', password: 'admin',
    name: 'GIS Administrator', nameAr: 'مدير نظام المعلومات الجغرافية', nameFr: 'Administrateur SIG',
    role: 'gis_admin', roleLabel: 'GIS Administrator', roleLabelAr: 'مدير النظام الجغرافي', roleLabelFr: 'Administrateur SIG',
    email: '', department: 'OUReS NADHAF', departmentAr: 'أوراس نظافة',
    avatarColor: 'from-accent-500 to-accent-700', initials: 'SI',
    permissions: ['settings'], readonly: false,
  },
  {
    username: 'exploitation', password: 'admin',
    name: 'Operations Office', nameAr: 'مصلحة الاستغلال', nameFr: 'Service Exploitation',
    role: 'dispatcher', roleLabel: 'Operations Planner', roleLabelAr: 'مسؤول الاستغلال', roleLabelFr: 'Responsable exploitation',
    email: '', department: 'OUReS NADHAF', departmentAr: 'أوراس نظافة',
    avatarColor: 'from-brand-500 to-success-600', initials: 'EX',
    permissions: ['settings'], readonly: false,
  },
  {
    username: 'superviseur', password: 'admin',
    name: 'Field Supervisor', nameAr: 'المشرف الميداني', nameFr: 'Superviseur terrain',
    role: 'supervisor', roleLabel: 'Field Supervisor', roleLabelAr: 'مشرف ميداني', roleLabelFr: 'Superviseur terrain',
    email: '', department: 'OUReS NADHAF', departmentAr: 'أوراس نظافة',
    avatarColor: 'from-warning-500 to-warning-700', initials: 'SU',
    permissions: ['settings'], readonly: false,
  },
  {
    username: 'agent', password: 'admin',
    name: 'Field Agent', nameAr: 'العون الميداني', nameFr: 'Agent de terrain',
    role: 'agent', roleLabel: 'Field Agent', roleLabelAr: 'عون ميداني', roleLabelFr: 'Agent de terrain',
    email: '', department: 'OUReS NADHAF', departmentAr: 'أوراس نظافة',
    avatarColor: 'from-success-500 to-success-700', initials: 'AG',
    permissions: ['settings'], readonly: false,
  },
];

/** A signed-in user as held in app state: never includes the password. */
export type SessionUser = Omit<MockUser, 'password'>;

function toSession(user: MockUser): SessionUser {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { password, ...session } = user;
  return session;
}

export function authenticate(username: string, password: string): SessionUser | null {
  if (!DEMO_MODE) return null;
  const user = MOCK_USERS.find((u) => u.username === username && u.password === password);
  return user ? toSession(user) : null;
}

/** Rebuilds a session user from its username (permissions always come from source, never from storage). */
export function findSessionUser(username: string | null | undefined): SessionUser | null {
  if (!DEMO_MODE || !username) return null;
  const user = MOCK_USERS.find((u) => u.username === username);
  return user ? toSession(user) : null;
}

export function hasPermission(user: SessionUser | null, perm: Permission): boolean {
  if (!user) return false;
  return user.permissions.includes(perm);
}

export function canEdit(user: SessionUser | null): boolean {
  return user !== null && !user.readonly;
}
