import { useMemo, useState } from 'react';
import type { Geometry, Position } from 'geojson';

export type Shape = 'area' | 'line' | 'point';
/** An editable shape: open paths, each belonging to a part (a polygon of the shape). The first path of a part is its outline, the others are holes. */
export interface Path { part: number; pts: Position[] }
export interface Sketch { shape: Shape; paths: Path[] }

export const empty = (shape: Shape): Sketch => ({ shape, paths: [{ part: 0, pts: [] }] });
export function fromGeometry(g: Geometry): Sketch {
  const open = (r: Position[]) => r.slice(0, -1).map((p) => p.slice(0, 2));
  switch (g.type) {
    case 'Point': return { shape: 'point', paths: [{ part: 0, pts: [g.coordinates.slice(0, 2)] }] };
    case 'LineString': return { shape: 'line', paths: [{ part: 0, pts: g.coordinates }] };
    case 'MultiLineString': return { shape: 'line', paths: g.coordinates.map((pts, part) => ({ part, pts })) };
    case 'Polygon': return { shape: 'area', paths: g.coordinates.map((r) => ({ part: 0, pts: open(r) })) };
    case 'MultiPolygon': return { shape: 'area', paths: g.coordinates.flatMap((p, part) => p.map((r) => ({ part, pts: open(r) }))) };
    default: throw new Error(`unsupported ${g.type}`);
  }
}
export function toGeometry(s: Sketch): Geometry {
  if (s.shape === 'point') return { type: 'Point', coordinates: s.paths[0].pts[0] };
  if (s.shape === 'line') return s.paths.length === 1 ? { type: 'LineString', coordinates: s.paths[0].pts } : { type: 'MultiLineString', coordinates: s.paths.map((p) => p.pts) };
  const parts = new Map<number, Position[][]>();
  for (const p of s.paths) parts.set(p.part, [...(parts.get(p.part) ?? []), [...p.pts, p.pts[0]]]);
  const list = [...parts.values()];
  return list.length === 1 ? { type: 'Polygon', coordinates: list[0] } : { type: 'MultiPolygon', coordinates: list };
}
export const LEAST: Record<Shape, number> = { area: 3, line: 2, point: 1 };
export const complete = (s: Sketch): boolean => s.paths.every((p) => p.pts.length >= LEAST[s.shape]);
export const moved = (s: Sketch, dx: number, dy: number): Sketch => ({ ...s, paths: s.paths.map((p) => ({ ...p, pts: p.pts.map(([x, y]) => [round(x + dx), round(y + dy)]) })) });
export const without = (s: Sketch, path: number, i: number): Sketch => ({ ...s, paths: s.paths.map((p, k) => (k === path ? { ...p, pts: p.pts.filter((_, j) => j !== i) } : p)) });
export const inserted = (s: Sketch, path: number, at: number, pos: Position): Sketch => ({ ...s, paths: s.paths.map((p, k) => (k === path ? { ...p, pts: [...p.pts.slice(0, at), pos, ...p.pts.slice(at)] } : p)) });
export const replaced = (s: Sketch, path: number, i: number, pos: Position): Sketch => ({ ...s, paths: s.paths.map((p, k) => (k === path ? { ...p, pts: p.pts.map((q, j) => (j === i ? pos : q)) } : p)) });
export const round = (n: number) => Math.round(n * 1e7) / 1e7;

/** The shape being edited with its earlier states, so that every step can be undone. */
export function useSketch() {
  const [s, set] = useState<{ now: Sketch | null; past: Sketch[] }>({ now: null, past: [] });
  return useMemo(() => ({
    now: s.now, changed: s.past.length > 0,
    begin: (x: Sketch | null) => set({ now: x, past: [] }),
    /** `quiet` updates during a drag; the state before the drag was already kept. */
    put: (x: Sketch, quiet = false) => set((o) => ({ now: x, past: quiet || !o.now ? o.past : [...o.past.slice(-99), o.now] })),
    undo: () => set((o) => (o.past.length ? { now: o.past[o.past.length - 1], past: o.past.slice(0, -1) } : o)),
  }), [s]);
}
