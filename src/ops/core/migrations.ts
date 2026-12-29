import { OpsError } from './errors';
import type { StoredRecord } from './storage';

/**
 * Version of the stored data model. When a type in `domain/types.ts` changes shape:
 *  1. increase SCHEMA_VERSION, 2. add the step `MIGRATIONS[previousVersion]`, 3. add a test with an old record.
 * Steps are pure, run in order, and are applied both to the browser store and to restored backups.
 */
export const SCHEMA_VERSION = 1;
export type Migration = (records: StoredRecord[]) => StoredRecord[];
export const MIGRATIONS: Record<number, Migration> = {};

export function migrate(from: number, records: StoredRecord[], steps: Record<number, Migration> = MIGRATIONS, target = SCHEMA_VERSION): StoredRecord[] {
  if (from > target) throw new OpsError('SCHEMA_NEWER', { found: from, supported: target });
  let out = records;
  for (let v = from; v < target; v++) {
    const step = steps[v];
    if (!step) throw new OpsError('BACKUP_INVALID');
    out = step(out);
  }
  return out;
}
