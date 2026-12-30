import L from 'leaflet';
import type { Feature, LayerId } from './layers';

/** Pictograms drawn for this platform on a 24-unit grid; one per layer or type of public facility. */
const COLUMNS = 'M4 21h16M6 21V10M10 21V10M14 21V10M18 21V10M3 10l9-6 9 6z'; const SHED = 'M3 21V10l9-6 9 6v11M8 21v-7h8v7'; const CROSS = 'M12 4v16M4 12h16'; const BOOK = 'M2 9l10-5 10 5-10 5zM6 11.5V17c3 2.5 9 2.5 12 0v-5.5'; const BUS = 'M5 4h14v13H5zM5 11h14M8 17v3M16 17v3'; const BALL = 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM3 12h18M12 3v18'; const TREE = 'M12 22v-7M12 3l6 8h-3l3 4H6l3-4H6z';
const BY_TYPE: Record<string, string> = {
  administration: COLUMNS, office: COLUMNS, court: COLUMNS, security: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z', civil_protection: 'M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 2-6 2 1 3 2 3 4 1-2 2-5 1-9z', hospital: CROSS, clinic: CROSS, school: BOOK, university: BOOK, mosque: 'M4 21v-8a8 7 0 0 1 16 0v8zM12 6V2M10 21v-4a2 2 0 0 1 4 0v4', cemetery: 'M6 21V9a6 6 0 0 1 12 0v12M4 21h16', post_office: 'M3 6h18v12H3zM3 7l9 7 9-7', market: 'M4 9l2-5h12l2 5zM5 9v11h14V9',
  youth_center: BALL, sports: BALL, bus_station: BUS, taxi_station: BUS, parking: 'M8 20V4h5a4.5 4.5 0 0 1 0 9H8', fuel_station: 'M5 21V4h9v17M3 21h13M5 11h9M14 8l4 3v7a2 2 0 0 0 3 0V9l-3-3', depot: SHED, workshop: SHED, water_point: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z', electrical_cabinet: 'M13 2L5 14h6l-1 8 8-12h-6z', tree: TREE,
};
const BY_LAYER: Partial<Record<LayerId, string>> = { containers: 'M4 8h16M6 8l1 12h10l1-12M9 8V5h6v3', lighting: 'M7 21V6a3 3 0 0 1 3-3h4M14 3h5v3h-5zM4 21h6', points: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', spots: 'M12 4l9 16H3zM12 10v4M12 17v.5', centers: SHED };
/** Pictogram of a record, or null when a plain dot says enough. */
export const glyph = (f: Pick<Feature, 'layer' | 'raw'>): string | null => (f.layer === 'assets' ? BY_TYPE[String(f.raw.type)] ?? null : BY_LAYER[f.layer] ?? null);
const cache = new Map<string, L.DivIcon>();
export function symbol(path: string, color: string, size: number): L.DivIcon {
  const k = `${path}|${color}|${size}`; let i = cache.get(k);
  if (!i) { i = L.divIcon({ className: 'map-symbol', iconSize: [size, size], html: `<svg viewBox="-6 -6 36 36" width="${size}" height="${size}" aria-hidden="true"><circle cx="12" cy="12" r="16.5" fill="${color}" stroke="#fff" stroke-width="2.5"/><path d="${path}" transform="translate(3.6 3.6) scale(.7)" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>` }); cache.set(k, i); }
  return i;
}
/** National, wilaya and communal roads have their own colour and width; other lines keep that of their layer. */
export const ROAD: Record<string, { color: string; weight: number }> = { national_road: { color: '#B91C1C', weight: 5 }, wilaya_road: { color: '#C2410C', weight: 4 }, communal_road: { color: '#A16207', weight: 3.5 }, avenue: { color: '#B45309', weight: 4 }, alley: { color: '#B45309', weight: 2.5 }, path: { color: '#B45309', weight: 2 } };
/** A line placed with an error above 100 m is drawn broken, so nobody measures on it. */
export const ROUGH_M = 100;
export const isRough = (f: Pick<Feature, 'quality'>): boolean => (f.quality.accuracyM ?? 0) > ROUGH_M;
