import { describe, expect, it } from 'vitest';
import type { Feature } from './layers';
import { anchor, candidates, linesOf, place, type Label } from './labels';
import { frameScale, niceLength, SCALES, zoomFor } from './paper';

const f = (layer: string, id: string, raw: object = {}, x = 7): Feature => ({ id, layer, code: id, raw, geometry: { type: 'Point', coordinates: [x, 35] }, color: '#000' }) as unknown as Feature;
const label = (key: string, x: number, rank: number): Label => ({ key, at: [0, x], lines: [{ text: key, lang: 'fr' }], kind: 'area', layer: 'streets', color: '#000', rank });
describe('map labels', () => {
  it('writes Arabic, French or both, and falls back to the name that exists, then to the code', () => {
    const n = { nameAr: 'خنشلة', nameFr: 'Khenchela', code: 'K1' };
    expect(linesOf(n, 'ar').map((x) => x.text)).toEqual(['خنشلة']); expect(linesOf(n, 'both').map((x) => x.lang)).toEqual(['ar', 'fr']); expect(linesOf(n, 'none')).toEqual([]);
    expect(linesOf({ nameAr: '', nameFr: 'Kais', code: 'x' }, 'ar')[0].text).toBe('Kais'); expect(linesOf({ code: 'BAC-1' }, 'both')[0].text).toBe('BAC-1'); expect(linesOf({ nameAr: 'RN 32', nameFr: 'RN 32', code: '' }, 'both')).toHaveLength(1);
  });
  it('names small things only when the map is close', () => {
    const list = [f('lighting', 'a'), f('streets', 'b', { type: 'national_road' }), f('streets', 'c', { type: 'alley' })]; const at = (z: number) => candidates(list, (x) => ({ code: x.code }), 'fr', z).map((x) => x.key);
    expect(at(10)).toEqual(['streets:b']); expect(at(16)).toEqual(['streets:b', 'streets:c']); expect(at(19)).toHaveLength(3);
  });
  it('drops a name that would touch a more important one or leave the frame', () => {
    const r = place([label('a', 100, 0), label('b', 120, 1), label('c', 300, 2), label('d', 495, 3)], ([, x]) => ({ x, y: 50 }), () => ({ w: 60, h: 14 }), { w: 500, h: 100 }); expect(r.map((x) => x.key)).toEqual(['a', 'c']);
  });
  it('puts the name of a bent area inside it', () => { const g = { type: 'Polygon' as const, coordinates: [[[0, 0], [10, 0], [10, 1], [1, 1], [1, 10], [0, 10], [0, 0]]] }; const [y, x] = anchor(g); expect(x <= 1 || y <= 1).toBe(true); });
});
describe('printed scale', () => {
  it('one centimetre on paper is the announced distance on the ground', () => {
    for (const s of SCALES) { const z = zoomFor(s, 35.4); const metresPerPixel = (2 * Math.PI * 6378137 * Math.cos((35.4 * Math.PI) / 180)) / (256 * 2 ** z); expect((metresPerPixel * 96) / 2.54 / (s / 100)).toBeCloseTo(1, 6); }
  });
  it('chooses the first standard scale that shows the whole view, and a round scale bar', () => {
    expect(frameScale(2000, 1500, 200, 150)).toBe(10000); expect(frameScale(2100, 1500, 200, 150)).toBe(25000); expect(niceLength(10000, 50)).toBe(500); expect(niceLength(25000, 50)).toBe(1000); expect(niceLength(2500, 50)).toBe(100);
  });
});
