import { OpsError } from './errors';
import { migrate, SCHEMA_VERSION } from './migrations';
import type { StoredRecord } from './storage';
import { COLLECTION_NAMES, type PhotoRecord } from '../domain/types';

export interface BackupFile { format: 'oures-geomanager-backup'; schema: number; environment: 'operational' | 'demo'; exportedAt: string; records: StoredRecord[]; photos: PhotoRecord[] }

export const makeBackup = (environment: BackupFile['environment'], data: { records: StoredRecord[]; photos: PhotoRecord[] }): BackupFile =>
  ({ format: 'oures-geomanager-backup', schema: SCHEMA_VERSION, environment, exportedAt: new Date().toISOString(), ...data });

/** Accepts a backup only when it is complete, readable, and made in the same data environment. */
export function readBackup(text: string, environment: BackupFile['environment']): { records: StoredRecord[]; photos: PhotoRecord[] } {
  let b: Partial<BackupFile>;
  try { b = JSON.parse(text) as Partial<BackupFile>; } catch { throw new OpsError('BACKUP_INVALID'); }
  const known = new Set<string>([...COLLECTION_NAMES, 'audit']);
  const okRecord = (r: StoredRecord) => !!r && known.has(r.coll) && typeof r.id === 'string' && !!r.value && typeof r.value === 'object' && (r.value as { id?: unknown }).id === r.id;
  const okPhoto = (p: PhotoRecord) => !!p && typeof p.id === 'string' && typeof p.dataUrl === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(p.dataUrl);
  if (b.format !== 'oures-geomanager-backup' || b.environment !== environment || typeof b.schema !== 'number' || !Array.isArray(b.records) || !Array.isArray(b.photos) || !b.photos.every(okPhoto)) throw new OpsError('BACKUP_INVALID');
  const records = migrate(b.schema, b.records);
  if (!records.every(okRecord)) throw new OpsError('BACKUP_INVALID');
  return { records, photos: b.photos };
}
