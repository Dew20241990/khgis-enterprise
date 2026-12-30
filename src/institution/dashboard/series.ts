import { countedWaste, sumTonnes } from '@/ops/domain/metrics';
import { localDay } from '@/ops/domain/rules';
import type { WasteRecord } from '@/ops/domain/types';

export interface Slot { /** First day of the slot. */ day: string; tonnes: number; records: number }
/** Recorded tonnes per day, or per month beyond two months. A day without any record stays at zero, it is not skipped. */
export function wasteSeries(waste: readonly WasteRecord[], from: string, to: string): Slot[] {
  const days: string[] = []; for (let d = new Date(`${from}T12:00:00`); localDay(d) <= to; d.setDate(d.getDate() + 1)) days.push(localDay(d));
  const key = days.length > 62 ? (x: string) => `${x.slice(0, 7)}-01` : (x: string) => x; const groups = new Map<string, WasteRecord[]>(); for (const d of days) if (!groups.has(key(d))) groups.set(key(d), []);
  for (const w of countedWaste(waste)) { const d = localDay(new Date(w.at)); if (d >= from && d <= to) groups.get(key(d))?.push(w); }
  return [...groups].map(([day, list]) => ({ day, tonnes: list.length ? sumTonnes(list) : 0, records: list.length }));
}
/** Smallest round number (1, 2, 2.5 or 5 times a power of ten) not below the highest value: the top of the axis. */
export function ceiling(max: number): number { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((x) => x >= max)!; }
