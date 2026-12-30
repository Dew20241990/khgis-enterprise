import { describe, expect, it } from 'vitest';
import type { WasteRecord } from '@/ops/domain/types';
import { ceiling, wasteSeries } from './series';

const w = (at: string, kg: number, status = 'APPROVED') => ({ id: at, at, status, quantityKg: kg, quantity: kg, unit: 'kg', ticketId: null, tourId: null }) as unknown as WasteRecord;
describe('dashboard series', () => {
  it('has one slot per day, zero included, and leaves out cancelled records', () => {
    const s = wasteSeries([w('2026-12-02T10:00:00', 1500), w('2026-12-02T11:00:00', 500), w('2026-12-03T10:00:00', 900, 'VOID'), w('2026-11-30T10:00:00', 700)], '2026-12-01', '2026-12-04');
    expect(s.map((x) => x.day)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']); expect(s.map((x) => x.records)).toEqual([0, 2, 0, 0]); expect(s[1].tonnes).toBe(2);
  });
  it('groups a year by month', () => { const s = wasteSeries([w('2026-03-31T10:00:00', 1000)], '2026-01-01', '2026-12-31'); expect(s).toHaveLength(12); expect(s[2]).toMatchObject({ day: '2026-03-01', tonnes: 1 }); });
  it('rounds the top of the axis up', () => { expect([0, 0.7, 9.1, 21, 100].map(ceiling)).toEqual([1, 1, 10, 25, 100]); });
});
