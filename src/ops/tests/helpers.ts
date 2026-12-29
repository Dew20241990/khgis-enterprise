import type { Role } from '@/lib/auth';
import type { AreaGeometry } from '../domain/types';
import { OpsDb } from '../core/db';
import { OpsError, type OpsErrorCode } from '../core/errors';
import { MemoryAdapter, type StorageAdapter } from '../core/storage';
import { createRecord } from '../services/registry';
import { createSector } from '../services/sectors';
import { expect } from 'vitest';

export class Bench {
  user: { username: string; role: Role } | null = { username: 'admin', role: 'admin' };
  db: OpsDb;
  constructor(readonly storage: StorageAdapter = new MemoryAdapter()) { this.db = new OpsDb(storage, () => this.user); }
  as(role: Role, username: string = role): this { this.user = { username, role }; return this; }
  get s() { return this.db.snapshot(); }
  photo = (n: string) => this.db.addPhoto({ dataUrl: `data:image/jpeg;base64,${n}`, sha256: `sha-${n}`, width: 1, height: 1, bytes: 1, capturedAt: new Date().toISOString() });
}
export async function refused(p: Promise<unknown>, code: OpsErrorCode): Promise<void> {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(OpsError);
  expect((err as OpsError).code).toBe(code);
}
/** Square of `size` degrees with its south-west corner at (lng, lat). */
export const box = (lng: number, lat: number, size = 0.01, h = size): AreaGeometry => ({ type: 'Polygon', coordinates: [[[lng, lat], [lng + size, lat], [lng + size, lat + h], [lng, lat + h], [lng, lat]]] });
export const today = (offset = 0): string => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const DAY = { days: [0, 1, 2, 3, 4, 5, 6], start: '06:00', end: '12:00' };

export async function seed(b: Bench) {
  const emp = (nameAr: string, fn: string, username = '') => createRecord(b.db, 'employees', { nameAr, function: fn, username, status: 'ACTIVE' });
  const [driver, driver2, collector, collector2, sup, elec, gard] = [await emp('driver', 'driver'), await emp('driver 2', 'driver'), await emp('collector', 'collector', 'agent'), await emp('collector 2', 'collector'), await emp('supervisor', 'supervisor', 'supervisor'), await emp('electrician', 'electrician', 'elec'), await emp('gardener', 'gardener', 'gard')];
  const team = (nameAr: string, activity: string, ids: string[]) => createRecord(b.db, 'teams', { nameAr, activity, memberIds: ids, leaderId: ids[0], status: 'ACTIVE' });
  const [clean, clean2, light, green] = [await team('clean 1', 'cleanliness', [collector.id, driver.id]), await team('clean 2', 'cleanliness', [collector2.id, driver2.id]), await team('light', 'lighting', [elec.id]), await team('green', 'green', [gard.id])];
  const truck = await createRecord(b.db, 'vehicles', { registration: '00001-100-40', type: 'compactor', status: 'OPERATIONAL' });
  const truck2 = await createRecord(b.db, 'vehicles', { registration: '00002-100-40', type: 'tipper', status: 'OPERATIONAL' });
  const sector = await createSector(b.db, { nameAr: 'sector A', communeId: 'khenchela', geometry: box(7.14, 35.42), source: 'test' });
  return { driver, driver2, collector, collector2, sup, elec, gard, clean, clean2, light, green, truck, truck2, sector };
}
