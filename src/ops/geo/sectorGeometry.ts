import * as turf from '@turf/turf';
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import { validateGeometry } from '@/lib/geometry';
import { calcArea, difference, intersect, isPointInPolygon, union, type PolygonalFeature } from '@/lib/spatialEngine';
import { fail, type OpsErrorCode } from '../core/errors';
import type { AreaGeometry, Sector } from '../domain/types';

/** Overlaps smaller than this are digitising noise along shared borders. */
export const OVERLAP_TOLERANCE_M2 = 5;

export const toFeature = (geometry: AreaGeometry): PolygonalFeature => ({ type: 'Feature', geometry, properties: {} }) as Feature<Polygon | MultiPolygon>;
export const areaOf = (g: AreaGeometry): number => Math.round(calcArea(toFeature(g)));

export function areaProblem(g: unknown): OpsErrorCode | null {
  const geom = g as AreaGeometry | null;
  if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon') || validateGeometry(geom)) return 'GEOM_INVALID';
  const polygons = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  for (const rings of polygons) for (const ring of rings) {
    if (new Set(ring.map(([x, y]) => `${x},${y}`)).size < 3) return 'GEOM_EMPTY';
  }
  for (const coordinates of polygons) if (turf.kinks({ type: 'Polygon', coordinates }).features.length > 0) return 'GEOM_SELF_INTERSECT';
  return areaOf(geom) <= 0 ? 'GEOM_EMPTY' : null;
}
export function assertArea(g: unknown): asserts g is AreaGeometry {
  const problem = areaProblem(g);
  if (problem) fail(problem);
}

/** Rounds to 7 decimals (about 1 cm), so borders drawn from the same vertices are exactly equal. */
export function snapArea<T extends AreaGeometry>(g: T): T {
  const round = (v: unknown): unknown => (Array.isArray(v) ? v.map(round) : typeof v === 'number' ? Math.round(v * 1e7) / 1e7 : v);
  return { ...g, coordinates: round(g.coordinates) } as T;
}

export interface Overlap { sectorId: string; code: string; areaM2: number }
export function findOverlaps(geometry: AreaGeometry, sectors: readonly Sector[], ignore: readonly string[] = []): Overlap[] {
  const f = toFeature(geometry);
  const out: Overlap[] = [];
  for (const s of sectors) {
    if (s.status !== 'ACTIVE' || ignore.includes(s.id)) continue;
    const common = intersect(f, toFeature(s.geometry));
    const areaM2 = common ? Math.round(calcArea(common)) : 0;
    if (areaM2 > OVERLAP_TOLERANCE_M2) out.push({ sectorId: s.id, code: s.code, areaM2 });
  }
  return out;
}

/** Part of `coverage` that belongs to no active sector, or null when fully covered. */
export function uncoveredArea(coverage: AreaGeometry, sectors: readonly Sector[]): { geometry: AreaGeometry; areaM2: number } | null {
  let rest: PolygonalFeature | null = toFeature(coverage);
  for (const s of sectors) {
    if (s.status !== 'ACTIVE' || !rest) continue;
    rest = difference(rest, toFeature(s.geometry));
  }
  if (!rest) return null;
  const areaM2 = Math.round(calcArea(rest));
  return areaM2 > OVERLAP_TOLERANCE_M2 ? { geometry: rest.geometry, areaM2 } : null;
}

export function sectorAt(lat: number | null, lng: number | null, sectors: readonly Sector[]): Sector | undefined {
  if (lat === null || lng === null) return undefined;
  return sectors.find((s) => s.status === 'ACTIVE' && isPointInPolygon([lat, lng], toFeature(s.geometry)));
}

/** Union of adjacent sectors; refuses when the result would be in several pieces. */
export function mergeAreas(geometries: AreaGeometry[]): AreaGeometry {
  const merged = union(geometries.map((g) => toFeature(snapArea(g))));
  if (!merged || merged.geometry.type !== 'Polygon') fail('MERGE_NOT_ADJACENT');
  return merged.geometry;
}

interface Hit { seg: number; t: number; edge: number; u: number; p: Position }

/**
 * Cuts a simple polygon along a drawn line. The line must enter and leave the polygon exactly once; the two
 * parts share the drawn border exactly, so no gap or sliver is created between them.
 */
export function splitArea(geometry: AreaGeometry, line: Position[]): [Polygon, Polygon] {
  if (geometry.type !== 'Polygon' || geometry.coordinates.length !== 1 || line.length < 2) fail('SPLIT_LINE');
  const ring = geometry.coordinates[0].slice(0, -1);
  const n = ring.length;
  const hits: Hit[] = [];
  for (let seg = 0; seg < line.length - 1; seg++) {
    const [ax, ay] = line[seg]; const [bx, by] = line[seg + 1];
    for (let edge = 0; edge < n; edge++) {
      const [cx, cy] = ring[edge]; const [dx, dy] = ring[(edge + 1) % n];
      const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
      if (Math.abs(den) < 1e-18) continue;
      const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den;
      const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const p: Position = [ax + t * (bx - ax), ay + t * (by - ay)];
      if (!hits.some((h) => Math.abs(h.p[0] - p[0]) < 1e-10 && Math.abs(h.p[1] - p[1]) < 1e-10)) hits.push({ seg, t, edge, u, p });
    }
  }
  if (hits.length !== 2) fail('SPLIT_LINE');
  hits.sort((a, b) => a.seg - b.seg || a.t - b.t);
  const [h1, h2] = hits;
  const inner = line.slice(h1.seg + 1, h2.seg + 1);

  const walk = (from: Hit, to: Hit): Position[] => {
    const count = from.edge === to.edge ? (from.u <= to.u ? 0 : n) : (to.edge - from.edge + n) % n;
    return Array.from({ length: count }, (_, k) => ring[(from.edge + 1 + k) % n]);
  };
  const close = (pts: Position[]): Polygon => {
    const clean = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
    return snapArea({ type: 'Polygon', coordinates: [[...clean, clean[0]]] });
  };
  const a = close([h1.p, ...walk(h1, h2), h2.p, ...[...inner].reverse()]);
  const b = close([h2.p, ...walk(h2, h1), h1.p, ...inner]);
  if (areaProblem(a) || areaProblem(b)) fail('SPLIT_LINE');
  return [a, b];
}
