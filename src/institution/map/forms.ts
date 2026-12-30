import { booleanPointInPolygon, centerOfMass } from '@turf/turf';
import type { Geometry, MultiPolygon, Polygon } from 'geojson';
import { REGISTRY } from '@/ops/domain/fields';
import { localDay } from '@/ops/domain/rules';
import type { Data } from '../core/store';
import type { Field, Values } from '../ui/Form';
import type { L } from '../ui/kit';
import type { Feature, LayerId } from './layers';

export const OWN_TYPES: Partial<Record<LayerId, [string, string[]]>> = {
  neighborhoods: ['neighborhoodType', ['neighborhood', 'district', 'housing_estate', 'industrial_zone', 'rural']], streets: ['streetType', ['national_road', 'wilaya_road', 'communal_road', 'street', 'avenue', 'road', 'alley', 'path']], routes: ['routeType', ['collection', 'sweeping', 'transfer']], assets: ['assetType', ['administration', 'court', 'security', 'civil_protection', 'hospital', 'clinic', 'school', 'university', 'mosque', 'cemetery', 'post_office', 'market', 'youth_center', 'sports', 'bus_station', 'taxi_station', 'parking', 'fuel_station', 'office', 'depot', 'workshop', 'water_point', 'electrical_cabinet', 'tree', 'bench', 'sign', 'other']],
};
const sectorField: Field = { key: 'sectorId', kind: 'ref', coll: 'sectors', only: ((x: { status: string; communeId: string }, v: Values) => x.status === 'ACTIVE' && (!v.communeId || x.communeId === v.communeId)) as Field['only'] };
const names: Field[] = [{ key: 'nameAr', kind: 'text', required: true }, { key: 'nameFr', kind: 'text' }]; const code: Field = { key: 'code', kind: 'text' }; const notes: Field = { key: 'notes', kind: 'textarea' }; const commune: Field = { key: 'communeId', kind: 'commune', required: true }; const source: Field = { key: 'source', kind: 'text', required: true };
const registry = (name: 'points' | 'lighting' | 'green'): Field[] => (REGISTRY[name].fields as readonly Field[]).filter((f) => f.kind !== 'location' && f.kind !== 'photos' && f.key !== 'status').flatMap((f) => (name === 'lighting' && f.key === 'communeId' ? [f, { key: 'streetId', kind: 'ref', coll: 'streets' } as Field] : [f]));

/** Attributes asked for each kind of record. `edit`: the record exists already. */
export function fieldsOf(layer: LayerId, edit: boolean): Field[] {
  const own = OWN_TYPES[layer];
  if (own) return [...names, { key: 'type', kind: 'enum', enumName: own[0], options: own[1], required: true }, commune, sectorField, source, ...(edit ? [] : [code]), notes];
  switch (layer) {
    case 'boundaries': return [commune, source, { key: 'verified', kind: 'check', label: 'g.verified' }];
    case 'sectors': return edit ? [...names, { key: 'managerId', kind: 'ref', coll: 'employees' }] : [...names, commune, { key: 'managerId', kind: 'ref', coll: 'employees' }, source, code];
    case 'points': return registry('points').map((f) => (f.key === 'type' ? { ...f, options: ['public_point', 'street_accumulation', 'container_point', 'emergency'] } : f));
    case 'spots': return registry('points').map((f) => (f.key === 'type' ? { ...f, options: ['black_spot', 'illegal_dump'] } : f));
    case 'lighting': return registry('lighting'); case 'green': return registry('green');
    case 'containers': return [{ key: 'type', kind: 'enum', enumName: 'containerType', options: ['wheeled_bin', 'metal_skip', 'underground', 'sorting', 'other'], required: true }, { key: 'capacityL', kind: 'number', integer: true, min: 1, max: 40000, required: true }, { key: 'material', kind: 'enum', enumName: 'material', options: ['hdpe', 'galvanized', 'steel', 'other'], required: true }, commune, { key: 'surveyedOn', kind: 'date', required: true }, { key: 'neighborhood', kind: 'text' }, notes];
    case 'centers': return [...names, { ...commune, required: false }, notes];
    default: return [];
  }
}
/** Commune and sector are proposed from what is already drawn around the shape; the user can change them. */
export function around(s: Data, g: Geometry): { communeId: string | null; sectorId: string | null } {
  const c = g.type === 'Point' ? g : centerOfMass(g as Polygon).geometry; const inside = (x: { geometry: Polygon | MultiPolygon }) => booleanPointInPolygon(c, x.geometry);
  const sec = s.sectors.find((x) => x.status === 'ACTIVE' && inside(x)); return { communeId: sec?.communeId ?? s.communeBoundaries.find(inside)?.communeId ?? null, sectorId: sec?.id ?? null };
}
export function initialOf(layer: LayerId, s: Data, g: Geometry, l: L): Values {
  const drawn = l.t('s.drawnHere'); const at = around(s, g); const b = { ...at, source: drawn };
  switch (layer) { case 'neighborhoods': return { ...b, type: 'neighborhood' }; case 'streets': return { ...b, sectorId: null, type: 'street' }; case 'routes': return { ...b, type: 'collection' }; case 'spots': return { ...at, type: 'black_spot' }; case 'points': return { ...at, type: 'public_point' }; case 'green': return { ...at, irrigation: 'none' }; case 'containers': return { ...at, surveyedOn: localDay(new Date()) }; default: return b; }
}
export const valuesOf = (f: Feature): Values => { const v: Values = {}; for (const k of fieldsOf(f.layer, true)) v[k.key] = f.raw[k.key]; return v; };
