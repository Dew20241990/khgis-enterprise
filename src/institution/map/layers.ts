import { useMemo } from 'react';
import type { Geometry } from 'geojson';
import { isOpenOrder } from '@/ops/domain/rules';
import { isSpot } from '@/ops/domain/fields';
import type { TranslationKey } from '@/i18n/translations';
import { useData, useSession, type Data, type LineFeature, type AreaFeature, type Permission, type FeatureQuality } from '../core/store';
import { useL, useRef_ } from '../ui/kit';
import { STATE_COLOR, type TrackSession } from '../tracking/model';
import { ROAD } from './symbols';
import type { Shape } from './sketch';

const NONE: TrackSession[] = [];

export type LayerId = 'outlines' | 'boundaries' | 'sectors' | 'neighborhoods' | 'streets' | 'routes' | 'points' | 'spots' | 'containers' | 'lighting' | 'green' | 'assets' | 'centers' | 'orders' | 'interventions' | 'vehicles' | 'tracking';
export interface LayerDef { id: LayerId; shape: Shape; color: string; group: 'territory' | 'network' | 'assets' | 'activity'; /** Name in the API; absent: the layer is only consulted. */ api?: string; edit?: Permission; /** Right needed to consult it, beyond the layer's roles. */ view?: Permission; /** Records that can be archived, restored and deleted by the common endpoints. */ common?: boolean }
export const LAYERS: LayerDef[] = [
  { id: 'outlines', shape: 'area', color: '#334155', group: 'territory' }, { id: 'boundaries', shape: 'area', color: '#64748B', group: 'territory', api: 'communeBoundaries', edit: 'geo.import' }, { id: 'sectors', shape: 'area', color: '#063E70', group: 'territory', api: 'sectors', edit: 'sector.manage' }, { id: 'neighborhoods', shape: 'area', color: '#9333EA', group: 'territory', api: 'neighborhoods', edit: 'gis.edit', common: true },
  { id: 'streets', shape: 'line', color: '#B45309', group: 'network', api: 'streets', edit: 'gis.edit', common: true }, { id: 'routes', shape: 'line', color: '#0D9488', group: 'network', api: 'routes', edit: 'gis.edit', common: true },
  { id: 'points', shape: 'point', color: '#0A5A9C', group: 'assets', api: 'points', edit: 'point.manage', common: true }, { id: 'spots', shape: 'point', color: '#DC2626', group: 'assets', api: 'points', edit: 'point.manage', common: true }, { id: 'containers', shape: 'point', color: '#3A8BC4', group: 'assets', api: 'containers', edit: 'container.manage' }, { id: 'lighting', shape: 'point', color: '#F59E0B', group: 'assets', api: 'lighting', edit: 'asset.manage', common: true },
  { id: 'green', shape: 'area', color: '#128A34', group: 'assets', api: 'green', edit: 'asset.manage', common: true }, { id: 'assets', shape: 'point', color: '#475569', group: 'assets', api: 'assets', edit: 'gis.edit', common: true }, { id: 'centers', shape: 'point', color: '#7C2D12', group: 'assets', api: 'centers', edit: 'waste.configure' },
  { id: 'orders', shape: 'point', color: '#E11D48', group: 'activity' }, { id: 'interventions', shape: 'point', color: '#0F172A', group: 'activity' }, { id: 'vehicles', shape: 'point', color: '#7C3AED', group: 'activity' }, { id: 'tracking', shape: 'point', color: '#128A34', group: 'activity', view: 'tracking.live' },
];
export const def = (id: LayerId): LayerDef => LAYERS.find((x) => x.id === id)!;
export interface Feature {
  id: string; layer: LayerId; code: string; title: string; /** Everything the record can be found by: code, both names, title. */ words: string; color: string; geometry: Geometry; box: [number, number, number, number]; status: [group: string, code: string] | null; communeId: string | null; sectorId: string | null; archived: boolean;
  quality: Pick<FeatureQuality, 'status' | 'accuracyM'> & Partial<FeatureQuality>; facts: [string, string][]; to: string | null; version?: string; raw: Record<string, unknown>;
}
/** Same letters whatever the case, the accents, the hamza or the final ta. */
export const plain = (s: string): string => s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u064b-\u0655]/g, '').replace(/[\u0622\u0623\u0625\u0627\u0671]/g, 'a').replace(/[\u0629\u0647]/g, 'h').replace(/[\u0649\u064a]/g, 'y');
const UNKNOWN: Feature['quality'] = { status: 'UNVERIFIED', accuracyM: null };
const GREY = '#94A3B8';
const boxOf = (g: Geometry): Feature['box'] => {
  const b: Feature['box'] = [180, 90, -180, -90];
  const walk = (c: unknown): void => { if (typeof (c as number[])[0] === 'number') { const [x, y] = c as number[]; if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; } else (c as unknown[]).forEach(walk); };
  if ('coordinates' in g) walk(g.coordinates); return b;
};
/** Layers this account may see: the server applies the same rule to the data itself. */
export function useLayerAccess(): (id: LayerId) => boolean {
  const list = useSession((s) => s.data.mapLayers); const roles = useSession((s) => s.user?.roles); const perms = useSession((s) => s.user?.permissions);
  return useMemo(() => (id) => { const v = def(id).view; if (v && !perms?.includes(v)) return false; const r = list.find((x) => x.id === id)?.roles; return !r || !!roles?.some((x) => x === 'SYSTEM_ADMIN' || r.includes(x)); }, [list, roles, perms]);
}
/** Every record with a position or a shape, in one form the map can draw, search and edit. */
export function useFeatures(phones: TrackSession[] = NONE): Feature[] {
  const l = useL(); const s = useData(); const ref = useRef_();
  return useMemo(() => {
    const out: Feature[] = []; const known = new Map(s.featureQuality.map((x) => [x.id, x])); const official = s.communeBoundaries.length > 0 && s.communeBoundaries.every((b) => known.get(`communeBoundaries:${b.id}`)?.status === 'VERIFIED_OFFICIAL');
    const add = (layer: LayerId, raw: object, geometry: Geometry | null, x: Omit<Partial<Feature>, 'raw' | 'geometry'> & { title: string }) => {
      if (!geometry) return; const r = raw as Record<string, unknown>; const archived = x.archived ?? !!r.archivedAt;
      out.push({ id: String(r.id), layer, code: String(r.code ?? ''), color: archived ? GREY : def(layer).color, status: null, communeId: (r.communeId as string) ?? null, sectorId: (r.sectorId as string) ?? null, quality: known.get(`${def(layer).api}:${r.id}`) ?? (layer === 'outlines' && official ? { status: 'VERIFIED_OFFICIAL', accuracyM: null } : UNKNOWN), facts: [], to: null, version: r.version as string | undefined, ...x, words: plain([x.title, r.code, r.nameAr, r.nameFr].filter(Boolean).join(' ')), archived, geometry, box: boxOf(geometry), raw: r });
    };
    const point = (r: { lat: number | null; lng: number | null }): Geometry | null => (r.lat === null || r.lng === null ? null : { type: 'Point', coordinates: [r.lng, r.lat] }); const f = (k: string, v: string): [string, string] => [l.t(k as TranslationKey), v]; const src = (x: string) => f('m.positionSource', l.e('locationSource', x)); const m2 = (n: number | null) => `${l.num(n, 0)} ${l.e('unit', 'm2')}`;
    for (const o of s.outlines) add('outlines', o, o.geometry, { title: l.name(o), status: ['outline', o.kind] });
    for (const b of s.communeBoundaries) add('boundaries', b, b.geometry, { title: ref('communes', b.communeId), facts: [f('of.source', b.source), f('of.areaM2', m2(b.areaM2)), f('m.savedOn', l.date(b.importedOn))], to: '/communes' });
    for (const x of s.sectors) if (x.status !== 'SUPERSEDED') add('sectors', x, x.geometry, { title: `${x.code} · ${l.name(x)}`, sectorId: x.id, status: ['sectorStatus', x.status], archived: x.status === 'INACTIVE', facts: [f('of.areaM2', m2(x.areaM2)), f('of.source', x.source)], to: '/sectors' });
    for (const x of s.neighborhoods as AreaFeature[]) add('neighborhoods', x, x.geometry, { title: `${x.code} · ${l.name(x)}`, facts: [f('of.type', l.e('neighborhoodType', x.type)), f('of.areaM2', m2(x.areaM2)), f('of.source', x.source)] });
    for (const layer of ['streets', 'routes'] as const) for (const x of s[layer] as LineFeature[]) add(layer, x, x.geometry, { title: `${x.code} · ${l.name(x)}`, ...(layer === 'streets' && ROAD[x.type] && !x.archivedAt ? { color: ROAD[x.type].color } : {}), facts: [f('of.type', l.e(layer === 'streets' ? 'streetType' : 'routeType', x.type)), f('m.length', `${l.num(x.lengthM, 0)} m`), f('of.source', x.source)] });
    for (const x of s.points) { const spot = isSpot(x.type); add(spot ? 'spots' : 'points', x, point(x), { title: `${x.code} · ${l.name(x)}`, ...(x.status === 'INACTIVE' || x.spotState === 'RESOLVED' ? { color: GREY } : {}), status: x.spotState ? ['spotState', x.spotState] : ['activeStatus', x.status], facts: [f('of.type', l.e('pointType', x.type)), src(x.locationSource)], to: spot ? '/points?t=spots' : '/points' }); }
    for (const x of s.containers) add('containers', x, point(x), { title: x.code, color: x.status === 'ACTIVE' ? def('containers').color : ['DAMAGED', 'MISSING'].includes(x.status) ? '#DC2626' : GREY, status: ['containerStatus', x.status], archived: ['RETIRED', 'REPLACED'].includes(x.status), facts: [f('of.type', l.e('containerType', x.type)), f('of.capacityL', l.num(x.capacityL)), f('of.installedOn', l.date(x.installedOn)), f('of.surveyedOn', l.date((x as unknown as { surveyedOn: string | null }).surveyedOn)), src(x.locationSource)], to: '/containers' });
    for (const x of s.lighting) add('lighting', x, point(x), { title: `${x.code}${x.poleRef ? ` · ${x.poleRef}` : ''}`, color: x.condition === 'FAULTY' ? '#DC2626' : x.condition === 'OPERATIONAL' ? def('lighting').color : GREY, status: ['condition', x.condition], facts: [f('of.poleType', l.e('poleType', x.poleType)), f('of.lampTech', l.e('lampTech', x.lampTech)), f('of.poleCondition', l.e('poleCondition', (x as unknown as { poleCondition: string }).poleCondition)), f('of.streetId', ref('streets', (x as unknown as { streetId: string | null }).streetId)), src(x.locationSource)], to: '/lighting' });
    for (const x of s.green) add('green', x, x.geometry, { title: `${x.code} · ${l.name(x)}`, status: ['condition', x.condition], facts: [f('of.type', l.e('greenType', x.type)), f('of.areaM2', m2(x.areaM2)), f('of.vegetation', x.vegetation || '—')], to: '/green' });
    for (const x of s.assets) add('assets', x, point(x), { title: `${x.code} · ${l.name(x)}`, facts: [f('of.type', l.e('assetType', x.type)), f('of.source', x.source)] });
    for (const x of s.centers) add('centers', x, point(x), { title: `${x.code} · ${l.name(x)}`, status: ['activeStatus', x.status], archived: x.status === 'INACTIVE', to: '/waste' });
    const at = (o: Data['workOrders'][number]) => { const c = o.targetType === 'point' ? s.points : o.targetType === 'container' ? s.containers : o.targetType === 'lighting' ? s.lighting : null; return (c as { id: string; lat: number | null; lng: number | null }[] | null)?.find((x) => x.id === o.targetId); };
    for (const o of s.workOrders) { const p = isOpenOrder(o) && at(o); if (p) add('orders', o, point(p), { code: o.ref, title: `${o.ref} · ${o.title}`, status: ['orderStatus', o.status], facts: [f('of.priority', l.e('priority', o.priority)), f('of.teamId', ref('teams', o.teamId)), f('of.dueDate', l.date(o.dueDate))], to: '/orders' }); }
    for (const x of s.interventions) if (x.status === 'VERIFIED') add('interventions', x, point(x.location as { lat: number | null; lng: number | null }), { code: x.ref, title: x.ref, status: ['interventionStatus', x.status], facts: [f('of.opType', l.e('opType', x.opType)), f('of.date', l.time(x.performedAt)), src(x.location.source)], to: '/evidence' });
    const last = new Map(s.vehicleLocations.map((x) => [x.vehicleId, x]));
    for (const v of s.vehicles) { const p = last.get(v.id); if (p) add('vehicles', v, point(p), { title: v.registration, status: ['vehicleStatus', v.status], facts: [src(p.source), f('m.recordedAt', l.time(p.recordedAt))], to: '/fleet' }); }
    for (const x of phones) if (x.last && x.status === 'ACTIVE') add('tracking', x, point(x.last), { code: x.vehicleCode, title: `${x.vehicleCode} · ${x.registration}`, color: STATE_COLOR[x.state], status: ['trackState', x.state], facts: [f('of.driverId', l.name({ nameAr: x.employeeAr, nameFr: x.employeeFr })), f('tr.tour', x.tourRef), f('tr.lastPoint', l.time(x.last.recordedAt)), src('MOBILE_GPS')], to: '/tracking' });
    return out;
  }, [s, l, ref, phones]);
}
