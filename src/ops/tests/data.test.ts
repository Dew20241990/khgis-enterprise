// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { makeBackup, readBackup } from '../core/backup';
import { DraftBox } from '../core/drafts';
import { OpsError } from '../core/errors';
import { migrate, MIGRATIONS, SCHEMA_VERSION } from '../core/migrations';
import { MemoryAdapter } from '../core/storage';
import { Bench, seed } from './helpers';

const code = (f: () => unknown) => { try { f(); return 'accepted'; } catch (e) { return (e as OpsError).code; } };

describe('versioned data', () => {
  it('runs every step in order and refuses data from a newer version', () => {
    const steps = { 1: (r: never[]) => [...r, 'a'], 2: (r: never[]) => [...r, 'b'] } as never;
    expect(migrate(1, [], steps, 3)).toEqual(['a', 'b']);
    expect(code(() => migrate(4, [], steps, 3))).toBe('SCHEMA_NEWER');
    expect(code(() => migrate(0, [], steps, 3))).toBe('BACKUP_INVALID');
  });
  it('has a step for every past version', () => {
    for (let v = 1; v < SCHEMA_VERSION; v++) expect(MIGRATIONS[v]).toBeTypeOf('function');
  });
  it('will not open a store written by a newer version', async () => {
    const m = new MemoryAdapter(); m.schema = SCHEMA_VERSION + 1;
    await expect(new Bench(m).db.reload()).rejects.toMatchObject({ code: 'SCHEMA_NEWER' });
  });
});
describe('backup files', () => {
  it('round-trips and refuses damaged files or files from the other environment', async () => {
    const b = new Bench(); await seed(b);
    const text = JSON.stringify(makeBackup('operational', await b.db.exportAll()));
    expect(readBackup(text, 'operational').records.length).toBeGreaterThan(10);
    expect(code(() => readBackup(text, 'demo'))).toBe('BACKUP_INVALID');
    expect(code(() => readBackup('{', 'operational'))).toBe('BACKUP_INVALID');
    expect(code(() => readBackup(text.replace('"coll":"teams"', '"coll":"nope"'), 'operational'))).toBe('BACKUP_INVALID');
  });
});
describe('drafts', () => {
  it('stay apart from records until submitted, and survive corrupted storage', () => {
    const m = new Map<string, string>();
    const box = new DraftBox<{ a: number }>('d', () => ({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }));
    box.save('k', { a: 1 }); box.save('k', { a: 2 });
    expect(box.list().map((d) => d.values.a)).toEqual([2]);
    box.remove('k'); expect(box.list()).toEqual([]);
    m.set('d', '{broken'); expect(box.list()).toEqual([]);
  });
});
