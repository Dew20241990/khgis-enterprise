/** Paper sizes and scales. One CSS pixel is 1/96 inch, on the screen of the preview and on paper alike. */
export const MM = 96 / 25.4;
export const PAPERS = { A4: [210, 297], A3: [297, 420] } as const;
export type Paper = keyof typeof PAPERS;
export const SCALES = [1000, 2500, 5000, 10000, 25000, 50000, 100000, 200000, 250000, 500000, 1000000] as const;
const WORLD = 2 * Math.PI * 6378137;
/** Zoom level at which the map has this scale at this latitude. */
export const zoomFor = (scale: number, lat: number): number => Math.log2((WORLD * Math.cos((lat * Math.PI) / 180)) / 256 / (scale / 1000 / MM));
/** Smallest standard scale at which an area of so many metres fits in so many millimetres. */
export const frameScale = (widthM: number, heightM: number, widthMm: number, heightMm: number): number => SCALES.find((s) => widthM / s * 1000 <= widthMm && heightM / s * 1000 <= heightMm) ?? SCALES[SCALES.length - 1];
/** Longest round length (1, 2 or 5 times a power of ten) that fits in so many millimetres, in metres. */
export function niceLength(scale: number, mm: number): number { const m = (scale * mm) / 1000; const p = 10 ** Math.floor(Math.log10(m)); return [5, 2, 1].map((k) => k * p).find((x) => x <= m)!; }
