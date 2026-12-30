import { centerOfMass, pointOnFeature, booleanPointInPolygon } from '@turf/turf';
import type { Geometry, MultiLineString, Polygon } from 'geojson';
import type { Feature } from './layers';

export type LabelLanguage = 'none' | 'ar' | 'fr' | 'both';
export const LABEL_LANGUAGES: LabelLanguage[] = ['none', 'ar', 'fr', 'both'];
export interface Line { text: string; lang: 'ar' | 'fr' }
export interface Label { key: string; at: [number, number]; lines: Line[]; kind: 'area' | 'road' | 'point'; layer: Feature['layer']; color: string; rank: number }
/** Zoom levels between which the name of a record is useful. Smaller things are named only when the map is close enough. */
export function range(f: Pick<Feature, 'layer' | 'raw'>): [from: number, to: number] | null {
  switch (f.layer) {
    case 'outlines': return f.raw.kind === 'wilaya' ? [6, 9] : [9, 10.5]; case 'boundaries': return [9.5, 14]; case 'sectors': return [12.5, 17]; case 'neighborhoods': return [13.5, 19]; case 'routes': return [15, 22]; case 'green': return [15, 22]; case 'centers': return [12, 22]; case 'assets': return [15.5, 22]; case 'points': case 'spots': return [16.5, 22]; case 'containers': case 'lighting': return [18, 22];
    case 'streets': return ({ national_road: [9, 22], wilaya_road: [10.5, 22], communal_road: [12.5, 22], avenue: [14.5, 22], road: [14.5, 22] } as Record<string, [number, number]>)[String(f.raw.type)] ?? [16, 22];
    default: return null;
  }
}
const RANK: Partial<Record<Feature['layer'], number>> = { outlines: 0, boundaries: 1, sectors: 3, neighborhoods: 4, centers: 5, green: 6, assets: 7, routes: 8, spots: 9, points: 9, containers: 10, lighting: 11 };
const rank = (f: Feature) => (f.layer === 'streets' ? ({ national_road: 2, wilaya_road: 2.5 } as Record<string, number>)[String(f.raw.type)] ?? 7.5 : RANK[f.layer] ?? 20);

export function linesOf(names: { nameAr?: string; nameFr?: string; code: string }, want: LabelLanguage): Line[] {
  const ar: Line | null = names.nameAr ? { text: names.nameAr, lang: 'ar' } : null; const fr: Line | null = names.nameFr ? { text: names.nameFr, lang: 'fr' } : null; const code: Line = { text: names.code, lang: 'fr' };
  if (want === 'none') return []; const one = want === 'ar' ? ar ?? fr : want === 'fr' ? fr ?? ar : null;
  const list = want === 'both' ? [ar, fr].filter((x): x is Line => !!x) : one ? [one] : []; return list.length ? list.filter((x, i) => list.findIndex((y) => y.text === x.text) === i) : names.code ? [code] : [];
}
const anchors = new WeakMap<Geometry, [number, number]>();
/** Where the name goes: inside an area, on the middle vertex of the longest part of a line. */
export function anchor(g: Geometry): [number, number] {
  let a = anchors.get(g); if (a) return a;
  if (g.type === 'Point') a = [g.coordinates[1], g.coordinates[0]];
  else if (g.type === 'LineString' || g.type === 'MultiLineString') { const parts = g.type === 'LineString' ? [g.coordinates] : (g as MultiLineString).coordinates; const p = parts.reduce((m, x) => (x.length > m.length ? x : m)); const i = Math.floor((p.length - 1) / 2); const q = p.length === 2 ? [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2] : p[i]; a = [q[1], q[0]]; }
  else { const c = centerOfMass(g as Polygon); const p = booleanPointInPolygon(c, g as Polygon) ? c : pointOnFeature(g as Polygon); a = [p.geometry.coordinates[1], p.geometry.coordinates[0]]; }
  anchors.set(g, a); return a;
}
export function candidates(list: Feature[], names: (f: Feature) => { nameAr?: string; nameFr?: string; code: string }, want: LabelLanguage, zoom: number): Label[] {
  if (want === 'none') return []; const out: Label[] = [];
  for (const f of list) { const r = range(f); if (!r || zoom < r[0] || zoom >= r[1]) continue; const lines = linesOf(names(f), want); if (lines.length) out.push({ key: `${f.layer}:${f.id}`, at: anchor(f.geometry), lines, kind: f.geometry.type === 'Point' ? 'point' : /Line/.test(f.geometry.type) ? 'road' : 'area', layer: f.layer, color: f.color, rank: rank(f) }); }
  return out.sort((a, b) => a.rank - b.rank || a.key.localeCompare(b.key));
}
/** Keeps the most important names that do not touch each other, so the map never fills with text. */
export function place(list: Label[], project: (at: [number, number]) => { x: number; y: number }, size: (l: Label) => { w: number; h: number }, view: { w: number; h: number }, most = 120): Label[] {
  const taken: [number, number, number, number][] = []; const out: Label[] = [];
  for (const l of list) {
    if (out.length >= most) break; const p = project(l.at); const s = size(l); const y = l.kind === 'point' ? p.y + 14 + s.h / 2 : p.y; const b: [number, number, number, number] = [p.x - s.w / 2 - 4, y - s.h / 2 - 2, p.x + s.w / 2 + 4, y + s.h / 2 + 2];
    if (b[0] < 0 || b[1] < 0 || b[2] > view.w || b[3] > view.h || taken.some((t) => t[0] < b[2] && t[2] > b[0] && t[1] < b[3] && t[3] > b[1])) continue;
    taken.push(b); out.push(l);
  }
  return out;
}
