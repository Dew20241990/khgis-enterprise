import { describe, expect, it } from 'vitest';
import { clock, kmh, segments, toGeoJson, type TrackDetail, type TrackPoint } from './model';

const p = (seq: number, s: number, lat: number, accuracyM = 5): TrackPoint => ({ seq, lat, lng: 7, accuracyM, speedMs: null, headingDeg: null, recordedAt: new Date(1e12 + s * 1000).toISOString(), receivedAt: '', simulated: false });
describe('recorded route', () => {
  it('is cut where the phone was silent, and the missing way is kept apart', () => {
    const r = segments([p(1, 0, 35), p(2, 60, 35.1), p(3, 600, 35.2), p(4, 660, 35.3)]);
    expect(r.known).toEqual([[[35, 7], [35.1, 7]], [[35.2, 7], [35.3, 7]]]); expect(r.unknown).toEqual([[[35.1, 7], [35.2, 7]]]);
  });
  it('leaves out imprecise points', () => { expect(segments([p(1, 0, 35), p(2, 10, 36, 400), p(3, 20, 35.1)]).known).toEqual([[[35, 7], [35.1, 7]]]); });
  it('exports longitude first, with every point', () => {
    const g = toGeoJson({ session: { ref: 'S' }, track: { points: [p(1, 0, 35), p(2, 10, 35.1)], distanceM: 1 } } as unknown as TrackDetail) as { features: { geometry: { coordinates: unknown } }[] };
    expect(g.features).toHaveLength(3); expect(g.features[0].geometry.coordinates).toEqual([[[7, 35], [7, 35.1]]]);
  });
  it('writes speed and duration', () => { expect(kmh(10)).toBe(36); expect(kmh(null)).toBeNull(); expect(clock(3900)).toBe('1:05'); });
});
