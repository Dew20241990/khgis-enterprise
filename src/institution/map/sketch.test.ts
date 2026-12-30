import { describe, expect, it } from 'vitest';
import type { Geometry } from 'geojson';
import { plain } from './layers';
import { complete, empty, fromGeometry, inserted, moved, replaced, toGeometry, without } from './sketch';

const square: Geometry = { type: 'Polygon', coordinates: [[[7, 35], [7.1, 35], [7.1, 35.1], [7, 35.1], [7, 35]]] };
describe('shape editor', () => {
  it('keeps every geometry unchanged when nothing is edited, holes and parts included', () => {
    const all: Geometry[] = [
      { type: 'Point', coordinates: [7.1, 35.4] }, { type: 'LineString', coordinates: [[7, 35], [7.1, 35.1]] }, { type: 'MultiLineString', coordinates: [[[7, 35], [7.1, 35]], [[7.2, 35], [7.3, 35]]] }, square,
      { type: 'MultiPolygon', coordinates: [[[[7, 35], [8, 35], [8, 36], [7, 36], [7, 35]], [[7.4, 35.4], [7.6, 35.4], [7.6, 35.6], [7.4, 35.4]]], [[[9, 35], [9.1, 35], [9.1, 35.1], [9, 35]]]] },
    ];
    for (const g of all) expect(toGeometry(fromGeometry(g))).toEqual(g);
  });
  it('closes the ring whichever corner is changed', () => {
    const s = replaced(fromGeometry(square), 0, 0, [6.9, 34.9]); const ring = (toGeometry(s) as { coordinates: number[][][] }).coordinates[0];
    expect(ring[0]).toEqual([6.9, 34.9]); expect(ring[ring.length - 1]).toEqual([6.9, 34.9]); expect(ring).toHaveLength(5);
  });
  it('adds, removes and moves corners without touching the original', () => {
    const s = fromGeometry(square); const more = inserted(s, 0, 1, [7.05, 35]);
    expect(more.paths[0].pts).toHaveLength(5); expect(without(more, 0, 1)).toEqual(s); expect(moved(s, 0.5, -0.5).paths[0].pts[0]).toEqual([7.5, 34.5]); expect(s.paths[0].pts[0]).toEqual([7, 35]);
  });
  it('is complete only with enough corners', () => {
    let s = empty('area'); expect(complete(s)).toBe(false);
    for (const p of [[7, 35], [7.1, 35], [7.1, 35.1]]) { expect(complete(s)).toBe(false); s = inserted(s, 0, s.paths[0].pts.length, p); }
    expect(complete(s)).toBe(true); expect(complete(empty('line'))).toBe(false); expect(complete(empty('point'))).toBe(false);
  });
});
describe('map search', () => {
  it('finds a name however it was typed', () => { expect(plain('حي الأمل')).toBe(plain('حي الامل')); expect(plain('المدرسة')).toBe(plain('المدرسه')); expect(plain('Cité ')).toBe('cite'); });
});
