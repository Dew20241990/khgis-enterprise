import { SCHEMA_VERSION } from './migrations';
import { COLLECTION_NAMES, type AuditEntry, type CollectionName, type PhotoRecord, type State } from '../domain/types';

export interface StoredRecord { coll: CollectionName | 'audit'; id: string; value: unknown }
export interface LoadResult { seq: number; schema: number; records: StoredRecord[] }

/**
 * Persistence boundary. The application only talks to this interface, so a server adapter can replace the
 * browser one without touching the business rules.
 */
export interface StorageAdapter {
  load(): Promise<LoadResult>;
  /** Writes all records atomically if the store is still at `expectedSeq`; resolves `false` when another tab wrote first. */
  commit(expectedSeq: number, puts: StoredRecord[]): Promise<boolean>;
  /** Replaces all records after a data-model migration; photographs are untouched. */
  upgrade(expectedSeq: number, records: StoredRecord[]): Promise<boolean>;
  /** Replaces everything (restore). */
  replaceAll(puts: StoredRecord[], photos: PhotoRecord[]): Promise<void>;
  putPhoto(p: PhotoRecord): Promise<void>;
  getPhoto(id: string): Promise<PhotoRecord | null>;
  allPhotos(): Promise<PhotoRecord[]>;
}

export function emptyState(): State {
  const s = { audit: [] as AuditEntry[] } as unknown as State;
  for (const c of COLLECTION_NAMES) (s as unknown as Record<string, unknown[]>)[c] = [];
  return s;
}

/** Used by tests and as a last resort when the browser blocks IndexedDB (records then last until the tab closes). */
export class MemoryAdapter implements StorageAdapter {
  private seq = 0;
  schema = SCHEMA_VERSION;
  private records = new Map<string, StoredRecord>();
  private photos = new Map<string, PhotoRecord>();
  async load() { return { seq: this.seq, schema: this.schema, records: [...this.records.values()].map((r) => structuredClone(r)) }; }
  async commit(expectedSeq: number, puts: StoredRecord[]) {
    if (expectedSeq !== this.seq) return false;
    for (const p of puts) this.records.set(`${p.coll}/${p.id}`, structuredClone(p));
    this.seq += 1;
    return true;
  }
  async upgrade(expectedSeq: number, records: StoredRecord[]) {
    if (expectedSeq !== this.seq) return false;
    this.records = new Map(records.map((p) => [`${p.coll}/${p.id}`, structuredClone(p)]));
    this.schema = SCHEMA_VERSION;
    this.seq += 1;
    return true;
  }
  async replaceAll(puts: StoredRecord[], photos: PhotoRecord[]) {
    this.records = new Map(puts.map((p) => [`${p.coll}/${p.id}`, structuredClone(p)]));
    this.photos = new Map(photos.map((p) => [p.id, p]));
    this.seq += 1;
  }
  async putPhoto(p: PhotoRecord) { this.photos.set(p.id, p); }
  async getPhoto(id: string) { return this.photos.get(id) ?? null; }
  async allPhotos() { return [...this.photos.values()]; }
}

const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (tx: IDBTransaction): Promise<void> => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error ?? new Error('aborted')); });

export class IndexedDbAdapter implements StorageAdapter {
  private db: Promise<IDBDatabase> | null = null;
  constructor(private readonly name: string) {}

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((res, rej) => {
      const r = indexedDB.open(this.name, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('records', { keyPath: ['coll', 'id'] });
        r.result.createObjectStore('photos', { keyPath: 'id' });
        r.result.createObjectStore('meta');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => { this.db = null; rej(r.error); };
    });
    return this.db;
  }

  async load(): Promise<LoadResult> {
    const tx = (await this.open()).transaction(['records', 'meta'], 'readonly');
    const meta = tx.objectStore('meta');
    const [seq, schema, records] = await Promise.all([req(meta.get('seq')), req(meta.get('schema')), req(tx.objectStore('records').getAll())]);
    return { seq: (seq as number | undefined) ?? 0, schema: (schema as number | undefined) ?? SCHEMA_VERSION, records: records as StoredRecord[] };
  }

  commit(expectedSeq: number, puts: StoredRecord[]): Promise<boolean> { return this.write(expectedSeq, puts, false); }
  upgrade(expectedSeq: number, records: StoredRecord[]): Promise<boolean> { return this.write(expectedSeq, records, true); }

  private async write(expectedSeq: number, puts: StoredRecord[], clear: boolean): Promise<boolean> {
    const tx = (await this.open()).transaction(['records', 'meta'], 'readwrite');
    const finished = done(tx);
    const meta = tx.objectStore('meta');
    const seq = ((await req(meta.get('seq'))) as number | undefined) ?? 0;
    if (seq !== expectedSeq) { await finished; return false; }
    if (clear) tx.objectStore('records').clear();
    for (const p of puts) tx.objectStore('records').put(p);
    meta.put(seq + 1, 'seq');
    meta.put(SCHEMA_VERSION, 'schema');
    await finished;
    return true;
  }

  async replaceAll(puts: StoredRecord[], photos: PhotoRecord[]): Promise<void> {
    const tx = (await this.open()).transaction(['records', 'photos', 'meta'], 'readwrite');
    const finished = done(tx);
    const meta = tx.objectStore('meta');
    const seq = ((await req(meta.get('seq'))) as number | undefined) ?? 0;
    tx.objectStore('records').clear();
    tx.objectStore('photos').clear();
    for (const p of puts) tx.objectStore('records').put(p);
    for (const p of photos) tx.objectStore('photos').put(p);
    meta.put(seq + 1, 'seq');
    meta.put(SCHEMA_VERSION, 'schema');
    await finished;
  }

  async putPhoto(p: PhotoRecord) {
    const tx = (await this.open()).transaction('photos', 'readwrite');
    const finished = done(tx);
    tx.objectStore('photos').put(p);
    await finished;
  }
  async getPhoto(id: string) {
    const tx = (await this.open()).transaction('photos', 'readonly');
    return ((await req(tx.objectStore('photos').get(id))) as PhotoRecord | undefined) ?? null;
  }
  async allPhotos() {
    const tx = (await this.open()).transaction('photos', 'readonly');
    return (await req(tx.objectStore('photos').getAll())) as PhotoRecord[];
  }
}
