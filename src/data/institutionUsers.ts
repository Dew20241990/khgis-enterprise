import type { MockUser } from '@/lib/auth';

/** Demonstration accounts for the roles of OUReS NADHAF. Client-side only: not a real sign-in. */
export const INSTITUTION_USERS: MockUser[] = [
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
