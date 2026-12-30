import { useEffect, useState } from 'react';
import { api, ApiError } from '../core/client';

export type TrackState = 'ACTIVE' | 'OFFLINE' | 'SYNC_PENDING' | 'COMPLETED';
export interface TrackSession {
  id: string; ref: string; employeeId: string; employeeAr: string; employeeFr: string; vehicleId: string; vehicleCode: string; registration: string; tourId: string; tourRef: string; sectorCode: string; state: TrackState; status: 'ACTIVE' | 'ENDED';
  startedAt: string; endedAt: string | null; endReason: '' | 'USER' | 'OFFICE'; closeNote: string; pending: number; received: number; expected: number | null; lastContactAt: string;
  last: { lat: number; lng: number; recordedAt: string; accuracyM: number | null; speedMs: number | null; headingDeg: number | null } | null; source: 'MOBILE_GPS'; device: string; appVersion: string;
}
export interface TrackPoint { seq: number; lat: number; lng: number; accuracyM: number | null; speedMs: number | null; headingDeg: number | null; recordedAt: string; receivedAt: string; simulated: boolean }
export interface TrackStop { lat: number; lng: number; from: string; to: string; seconds: number; point: { code: string; nameAr: string; nameFr: string } | null }
export interface TrackDetail { session: TrackSession; track: { points: TrackPoint[]; distanceM: number; missingSeconds: number; gaps: { from: string; to: string; seconds: number; metres: number }[]; stops: TrackStop[] } }
export const STATE_COLOR: Record<TrackState, string> = { ACTIVE: '#128A34', OFFLINE: '#64748B', SYNC_PENDING: '#D97706', COMPLETED: '#0A5A9C' };
export const EVERY_MS = 15_000;

/** Latest positions sent by phones, asked every fifteen seconds while the page is visible. On failure the previous answer stays, with its time. */
export function useLive(enabled: boolean): { sessions: TrackSession[]; at: string | null; failed: boolean; refresh: () => void } {
  const [s, set] = useState<{ sessions: TrackSession[]; at: string | null; failed: boolean }>({ sessions: [], at: null, failed: false }); const [n, bump] = useState(0);
  useEffect(() => {
    if (!enabled) return; let live = true;
    const ask = () => { if (document.visibilityState === 'visible') api.get<TrackSession[]>('/tracking/live').then((sessions) => { if (live) set({ sessions, at: new Date().toISOString(), failed: false }); }, (e: unknown) => { if (live && e instanceof ApiError) set((o) => ({ ...o, failed: true })); }); };
    ask(); const t = setInterval(ask, EVERY_MS); return () => { live = false; clearInterval(t); };
  }, [enabled, n]);
  return { ...s, refresh: () => bump((x) => x + 1) };
}
const GAP_MS = 180_000; const PRECISE_M = 50;
/** The route cut wherever the phone gave no position for more than three minutes: the way taken there is unknown and is not drawn as known. */
export function segments(points: TrackPoint[]): { known: [number, number][][]; unknown: [number, number][][] } {
  const known: [number, number][][] = []; const unknown: [number, number][][] = []; let last: TrackPoint | null = null;
  for (const p of points) {
    if (p.accuracyM !== null && p.accuracyM > PRECISE_M) continue;
    if (last && Date.parse(p.recordedAt) - Date.parse(last.recordedAt) <= GAP_MS) known[known.length - 1].push([p.lat, p.lng]);
    else { if (last) unknown.push([[last.lat, last.lng], [p.lat, p.lng]]); known.push([[p.lat, p.lng]]); }
    last = p;
  }
  return { known, unknown };
}
export const kmh = (ms: number | null): number | null => (ms === null ? null : Math.round(ms * 3.6));
/** Hours and minutes, without words, readable in the three languages. */
export const clock = (seconds: number): string => `${Math.floor(seconds / 3600)}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}`;
export function toGeoJson(d: TrackDetail): object {
  const s = d.session; const { known } = segments(d.track.points); const base = { session: s.ref, vehicle: s.vehicleCode, registration: s.registration, tour: s.tourRef, source: s.source };
  return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { ...base, startedAt: s.startedAt, endedAt: s.endedAt, distanceM: d.track.distanceM }, geometry: { type: 'MultiLineString', coordinates: known.filter((k) => k.length > 1).map((k) => k.map(([y, x]) => [x, y])) } },
    ...d.track.points.map((p) => ({ type: 'Feature', properties: { ...base, seq: p.seq, recordedAt: p.recordedAt, accuracyM: p.accuracyM, speedMs: p.speedMs, headingDeg: p.headingDeg }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } }))] };
}
