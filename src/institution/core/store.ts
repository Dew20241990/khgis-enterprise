import { create } from 'zustand';
import type { MultiLineString, MultiPolygon } from 'geojson';
import { emptyState } from '@/ops/core/storage';
import type { AuditEntry, CollectionName, State } from '@/ops/domain/types';
import { localDay } from '@/ops/domain/rules';
import { ApiError, api, isNetwork, refreshSession, setConnection, setToken, useConnection, whenSessionLost, type Profile, type SessionResponse } from './client';
import { device } from './localdb';

export type Permission = 'ops.view' | 'report.view' | 'audit.view' | 'user.manage' | 'geo.import' | 'sector.manage' | 'team.manage' | 'assignment.manage' | 'point.manage' | 'container.manage' | 'container.deploy' | 'asset.manage'
  | 'tour.manage' | 'tour.operate' | 'waste.record' | 'waste.approve' | 'waste.configure' | 'gis.edit' | 'gis.delete' | 'gis.configure' | 'gis.export' | 'gis.verify' | 'field.submit' | 'field.verify' | 'order.report' | 'order.manage' | 'order.execute' | 'order.verify' | 'fleet.manage' | 'gps.manage' | 'data.admin' | 'tracking.record' | 'tracking.live' | 'tracking.history' | 'tracking.close';
export interface CommuneRow { id: string; dairaId: string; nameAr: string; nameFr: string; dairaAr: string; dairaFr: string; membershipStatus: 'PENDING' | 'CONFIRMED'; membershipSource: string }
export interface UserRow { id: string; username: string; displayName: string; isActive: boolean; mustChangePassword: boolean; lockedUntil: string | null; lastLoginAt: string | null; roles: string[] }
export interface RoleRow { code: string; nameAr: string; nameFr: string; nameEn: string; permissions: string[] }
export interface Notice { id: string; kind: string; level: 'critical' | 'warning' | 'info'; subject: string; link: string; createdAt: string; readAt: string | null }
/** Records carry the row version used to detect that someone else changed them. */
export type Versioned<T> = T & { version?: string };
export interface WasteCategory { id: string; code: string; nameAr: string; nameFr: string; nameEn: string; status: 'ACTIVE' | 'INACTIVE'; official: boolean; position: number; version: string }
export interface Center { id: string; code: string; nameAr: string; nameFr: string; communeId: string | null; lat: number | null; lng: number | null; locationSource: string; status: 'ACTIVE' | 'INACTIVE'; notes: string; version: string }
export interface WasteCorrection { id: string; ref: string; wasteId: string; kind: 'CHANGE' | 'VOID'; before: Record<string, unknown>; after: Record<string, unknown>; reason: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; requestedBy: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string; createdAt: string }
export interface MapFeature { id: string; code: string; nameAr: string; nameFr: string; type: string; communeId: string; sectorId: string | null; source: string; notes: string; archivedAt: string | null; archiveReason: string; version: string }
export interface AreaFeature extends MapFeature { geometry: MultiPolygon; areaM2: number }
export interface LineFeature extends MapFeature { geometry: MultiLineString; lengthM: number }
export interface PointFeature extends MapFeature { lat: number; lng: number }
export interface Outline { id: string; kind: 'daira' | 'wilaya'; nameAr: string; nameFr: string; geometry: MultiPolygon }
export interface MapLayerSetting { id: string; resource: string; roles: string[] | null; shown: boolean; position: number }
export interface MapProvider { id: string; code: string; name: string; kind: 'streets' | 'satellite' | 'hybrid'; url: string; overlayUrls: string[]; attribution: string; maxZoom: number; enabled: boolean; licenceConfirmed: boolean; licenceNote: string; position: number; version: string }
export type QualityStatus = 'VERIFIED_OFFICIAL' | 'REFERENCE_DIGITIZED' | 'PRELIMINARY' | 'UNVERIFIED';
/** How far the position or shape of one record can be trusted. No line means UNVERIFIED. */
export interface FeatureQuality { id: string; layer: string; recordId: string; status: QualityStatus; source: string; digitizedOn: string | null; accuracyM: number | null; sourceCrs: string; reference: string; setBy: string | null; updatedAt: string }
export interface ReferenceMap { id: string; name: string; fileId: string; bounds: [number, number, number, number]; source: string; licenceNote: string; mapDate: string; status: QualityStatus; method: string; sourceCrs: string; controlPoints: { label: string; lng: number; lat: number; errorM: number }[]; rmseM: number; maxErrorM: number; notes: string; enabled: boolean; createdBy: string | null; version: string }
export interface Data extends State { featureQuality: FeatureQuality[]; referenceMaps: ReferenceMap[]; neighborhoods: AreaFeature[]; streets: LineFeature[]; routes: LineFeature[]; assets: PointFeature[]; outlines: Outline[]; mapLayers: MapLayerSetting[]; mapProviders: MapProvider[]; wasteCategories: WasteCategory[]; centers: Center[]; wasteCorrections: WasteCorrection[]; communes: CommuneRow[]; users: UserRow[]; roles: RoleRow[]; notices: Notice[] }
type Resource = Exclude<keyof Data, 'notices'>;

type Phase = 'starting' | 'anonymous' | 'password' | 'loading' | 'ready';
interface Session { phase: Phase; user: Profile | null; data: Data; /** True when the screens show a copy kept on this device. */ cached: boolean; cachedAt: string | null }
const blank = (): Data => ({ ...emptyState(), communes: [], users: [], roles: [], notices: [], wasteCategories: [], centers: [], wasteCorrections: [], neighborhoods: [], streets: [], routes: [], assets: [], outlines: [], mapLayers: [], mapProviders: [], featureQuality: [], referenceMaps: [] });
export const useSession = create<Session>(() => ({ phase: 'starting', user: null, data: blank(), cached: false, cachedAt: null }));
export const can = (p: Permission): boolean => useSession.getState().user?.permissions.includes(p) ?? false;

const NEEDS: Partial<Record<Resource, Permission>> = { audit: 'audit.view', users: 'user.manage', roles: 'user.manage', fuel: 'report.view', gpsDevices: 'report.view' };
const RESOURCES: readonly Resource[] = ['mapLayers', 'mapProviders', 'featureQuality', 'referenceMaps', 'outlines', 'neighborhoods', 'streets', 'routes', 'assets', 'communes', 'communeBoundaries', 'sectors', 'sectorVersions', 'employees', 'teams', 'assignments', 'vehicles', 'gpsDevices', 'vehicleLocations', 'fuel', 'equipment', 'points', 'containers', 'qrCodes', 'tours', 'waste', 'wasteCorrections', 'wasteCategories', 'centers', 'interventions', 'workOrders', 'plans', 'lighting', 'green', 'users', 'roles'];
/** Growing journals are loaded for the last 400 days; older entries stay on the server. */
const RECENT: readonly Resource[] = ['interventions', 'waste', 'vehicleLocations', 'fuel'];
/** Server table named by the change feed → resources to reload. */
const TABLES: Record<string, Resource[]> = {
  employees: ['employees'], teams: ['teams'], sectors: ['sectors', 'sectorVersions'], sector_assignments: ['assignments'], vehicles: ['vehicles'], gps_devices: ['gpsDevices'], vehicle_positions: ['vehicleLocations'], fuel_records: ['fuel'], equipment: ['equipment'],
  collection_points: ['points'], containers: ['containers'], lighting_assets: ['lighting'], green_spaces: ['green'], qr_codes: ['qrCodes'], collection_tours: ['tours'], tour_exceptions: ['tours'], waste_records: ['waste'], waste_corrections: ['wasteCorrections'], waste_categories: ['wasteCategories'], unloading_centers: ['centers'],
  work_orders: ['workOrders'], maintenance_records: ['workOrders'], maintenance_plans: ['plans'], interventions: ['interventions', 'workOrders'], communes: ['communes'], commune_boundaries: ['communeBoundaries', 'outlines'], neighborhoods: ['neighborhoods'], streets: ['streets'], routes: ['routes'], map_assets: ['assets'], map_providers: ['mapProviders'], feature_quality: ['featureQuality'], reference_maps: ['referenceMaps'], map_layers: ['mapLayers', 'outlines', 'communeBoundaries', 'neighborhoods', 'streets', 'routes', 'points', 'containers', 'lighting', 'green', 'assets', 'centers', 'vehicleLocations'], users: ['users'], roles: ['roles'],
};

interface Page<T> { items: T[]; total: number; page: number; pageSize: number }
async function load(name: Resource): Promise<unknown[]> {
  const from = RECENT.includes(name) ? `&from=${localDay(new Date(Date.now() - 400 * 864e5))}` : '';
  const out: unknown[] = [];
  for (let page = 1; ; page++) {
    const r = await api.get<Page<unknown>>(`/resources/${name}?pageSize=1000&page=${page}${from}`);
    out.push(...r.items);
    if (out.length >= r.total || r.items.length === 0) return out;
  }
}
const allowed = (r: Resource): boolean => { const p = NEEDS[r]; return !p || can(p); };
let cursor = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let syncing: Promise<void> | null = null;

async function reload(names: readonly Resource[]): Promise<void> {
  const list = [...new Set(names)].filter(allowed);
  // A layer closed to this role is refused by the server: it is shown as empty, everything else still loads.
  const loaded = await Promise.all(list.map((n) => load(n).catch((e: unknown) => { if (e instanceof ApiError && e.code === 'FORBIDDEN') return []; throw e; })));
  const data = { ...useSession.getState().data } as Record<string, unknown>;
  list.forEach((n, i) => { data[n] = loaded[i]; });
  if (can('ops.view')) data.notices = await api.get<Notice[]>('/notifications');
  useSession.setState({ data: data as unknown as Data, cached: false, cachedAt: null });
  useConnection.setState({ lastSync: new Date().toISOString() });
}
async function keepCopy(): Promise<void> {
  const { user, data } = useSession.getState();
  if (!user) return;
  // Accounts, roles and the journal are never kept on a device.
  try { await device.put('cache', 'state', { user, at: new Date().toISOString(), data: { ...data, users: [], roles: [], audit: [] } }); } catch { /* the copy is a convenience */ }
}

/** Fetches what changed since the last visit. Failures are shown by the connection badge and never replaced by other data. */
export function sync(): Promise<void> {
  syncing ??= (async () => {
    const { phase, cached } = useSession.getState();
    if (phase !== 'ready' || !can('ops.view')) return;
    const quiet = useConnection.getState().state === 'CONNECTED';
    if (!quiet) setConnection('SYNCHRONIZING');
    try {
      const c = await api.get<{ cursor: number; tables: string[] }>(`/changes?since=${cursor}`);
      const names = cached ? RESOURCES : c.tables.flatMap((t) => TABLES[t] ?? []);
      if (names.length) { await reload(names); void keepCopy(); } else useConnection.setState({ lastSync: new Date().toISOString() });
      cursor = c.cursor;
      setConnection('CONNECTED');
    } catch (e) { if (!isNetwork(e) && useSession.getState().phase === 'ready') setConnection('ERROR'); }
  })().finally(() => { syncing = null; });
  return syncing;
}
/** Runs a change, then shows the server's version of it. Resolves only after the server has confirmed. */
export async function change<T>(work: () => Promise<T>): Promise<T> {
  const r = await work();
  if (syncing) await syncing;
  await sync();
  return r;
}

async function enter(s: SessionResponse): Promise<void> {
  setToken(s.accessToken);
  if (s.user.mustChangePassword) { useSession.setState({ phase: 'password', user: s.user }); return; }
  useSession.setState({ phase: 'loading', user: s.user });
  setConnection('SYNCHRONIZING');
  if (can('ops.view')) {
    cursor = (await api.get<{ cursor: number }>('/changes')).cursor;
    await reload(RESOURCES);
  }
  useSession.setState({ phase: 'ready' });
  setConnection('CONNECTED');
  void keepCopy();
  timer ??= setInterval(() => { if (document.visibilityState === 'visible') void sync(); }, 15_000);
}
function leave(): void {
  setToken(null);
  if (timer) { clearInterval(timer); timer = null; }
  useSession.setState({ phase: 'anonymous', user: null, data: blank(), cached: false, cachedAt: null });
}
whenSessionLost(leave);

/** Opens the previous session. Without network, shows the copy kept on this device, clearly marked, so field work can be prepared. */
export async function boot(): Promise<void> {
  try { await enter(await refreshSession()); } catch (e) {
    const copy = isNetwork(e) ? await device.get<{ user: Profile; at: string; data: Data }>('cache', 'state').catch(() => undefined) : undefined;
    if (!copy) { leave(); return; }
    useSession.setState({ phase: 'ready', user: copy.user, data: { ...blank(), ...copy.data }, cached: true, cachedAt: copy.at });
    timer ??= setInterval(() => void sync(), 15_000);
  }
}
export async function signIn(username: string, password: string): Promise<void> {
  const s = await api.auth('/auth/login', { username, password });
  await device.remove('cache', 'state').catch(() => undefined);
  await enter(s);
}
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> { await enter(await api.post<SessionResponse>('/auth/password', { currentPassword, newPassword })); }
export async function signOut(): Promise<void> {
  try { await api.auth('/auth/logout'); } catch (e) { if (isNetwork(e)) throw e; }
  await device.remove('cache', 'state').catch(() => undefined);
  leave();
}
export const loadAudit = async (page: number): Promise<Page<AuditEntry>> => api.get<Page<AuditEntry>>(`/resources/audit?pageSize=100&page=${page}`);
export const useData = (): Data => useSession((s) => s.data);
export const usePermission = (p: Permission): boolean => useSession((s) => s.user?.permissions.includes(p) ?? false);
export const REF_COLLECTIONS: readonly CollectionName[] = ['sectors', 'employees', 'teams', 'vehicles', 'equipment', 'points', 'containers', 'lighting', 'green'];
export { ApiError };
