import type { Role } from '@/lib/auth';
import { OpsError, fail } from './errors';
import { roleCan, type OpsPermission } from './permissions';
import { migrate, SCHEMA_VERSION } from './migrations';
import { emptyState, type LoadResult, type StorageAdapter, type StoredRecord } from './storage';
import type { AuditEntry, Base, CollectionName, Collections, PhotoRecord, State } from '../domain/types';

export interface Actor { username: string; role: Role }
type Stamped = keyof Base;
export type NewRecord<K extends CollectionName> = Omit<Collections[K], Stamped>;

const newId = (): string => crypto.randomUUID();

/**
 * One atomic change. Reads see the changes already made in the same transaction, every write is audited, and
 * nothing reaches the store unless the whole function succeeds. Records are never deleted.
 */
export class Tx {
  readonly now = new Date().toISOString();
  private readonly puts = new Map<string, StoredRecord>();
  private readonly draft: State;
  constructor(base: State, readonly actor: Actor) { this.draft = { ...base }; }

  /** Calendar day of this change, in the device's time zone. */
  get today(): string { return localDay(new Date(this.now)); }

  require(p: OpsPermission): void { if (!roleCan(this.actor.role, p)) fail('FORBIDDEN', { action: p }); }

  all<K extends CollectionName>(coll: K): readonly Collections[K][] { return this.draft[coll] as Collections[K][]; }
  find<K extends CollectionName>(coll: K, id: string | null | undefined): Collections[K] | undefined {
    return id ? this.all(coll).find((r) => r.id === id) : undefined;
  }
  /** The record, or a "not found" refusal. */
  must<K extends CollectionName>(coll: K, id: string | null | undefined): Collections[K] {
    return this.find(coll, id) ?? fail('NOT_FOUND', { entity: coll });
  }
  /** Checks that an optional reference exists. */
  ref<K extends CollectionName>(coll: K, id: string | null | undefined): void {
    if (id && !this.find(coll, id)) fail('INVALID_REFERENCE', { entity: coll });
  }

  insert<K extends CollectionName>(coll: K, data: NewRecord<K>, action = 'create'): Collections[K] {
    const rec = { ...data, id: newId(), createdAt: this.now, createdBy: this.actor.username, updatedAt: this.now, updatedBy: this.actor.username } as unknown as Collections[K];
    this.write(coll, rec, [...this.all(coll), rec]);
    this.audit(coll, rec, action, {});
    return rec;
  }

  update<K extends CollectionName>(coll: K, id: string, patch: Partial<NewRecord<K>>, action = 'update'): Collections[K] {
    const prev = this.must(coll, id);
    const changes: AuditEntry['changes'] = {};
    for (const key of Object.keys(patch)) {
      const from = (prev as unknown as Record<string, unknown>)[key];
      const to = (patch as Record<string, unknown>)[key];
      if (JSON.stringify(from) !== JSON.stringify(to)) changes[key] = { from: summarise(from), to: summarise(to) };
    }
    if (Object.keys(changes).length === 0) return prev;
    const rec = { ...prev, ...patch, updatedAt: this.now, updatedBy: this.actor.username } as Collections[K];
    this.write(coll, rec, this.all(coll).map((r) => (r.id === id ? rec : r)));
    this.audit(coll, rec, action, changes);
    return rec;
  }

  private write<K extends CollectionName>(coll: K, rec: Collections[K], next: Collections[K][]): void {
    (this.draft as unknown as Record<string, unknown>)[coll] = next;
    this.puts.set(`${coll}/${rec.id}`, { coll, id: rec.id, value: rec });
  }
  private audit(entity: CollectionName, rec: Base, action: string, changes: AuditEntry['changes']): void {
    const r = rec as unknown as Record<string, unknown>;
    const entry: AuditEntry = { id: newId(), at: this.now, actor: this.actor.username, role: this.actor.role, action, entity, entityId: rec.id, label: String(r.ref ?? r.code ?? ''), changes };
    this.draft.audit = [...this.draft.audit, entry];
    this.puts.set(`audit/${entry.id}`, { coll: 'audit', id: entry.id, value: entry });
  }
  /** @internal */
  result(): { state: State; puts: StoredRecord[] } { return { state: this.draft, puts: [...this.puts.values()] }; }
}

/** Geometries and long lists would bloat the journal; their full history is kept by `sectorVersions`. */
function summarise(v: unknown): unknown {
  if (v && typeof v === 'object' && 'coordinates' in v) return `[${String((v as { type?: unknown }).type)}]`;
  return v === undefined ? null : v;
}

export function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toState(loaded: LoadResult): State {
  const s = emptyState();
  for (const r of loaded.records) (s as unknown as Record<string, unknown[]>)[r.coll]?.push(r.value);
  for (const key of Object.keys(s) as (keyof State)[]) {
    (s[key] as { at?: string; createdAt?: string; code?: string; ref?: string }[]).sort((a, b) =>
      (a.createdAt ?? a.at ?? '').localeCompare(b.createdAt ?? b.at ?? '') || (a.ref ?? a.code ?? '').localeCompare(b.ref ?? b.code ?? ''));
  }
  return s;
}

export class OpsDb {
  private state: State = emptyState();
  private seq = 0;
  private listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private channel: BroadcastChannel | null = null;

  constructor(readonly storage: StorageAdapter, private readonly getActor: () => Actor | null, channelName?: string) {
    if (channelName && typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(channelName);
      this.channel.onmessage = () => { void this.reload(); };
    }
  }

  snapshot = (): State => this.state;
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  private publish(state: State, seq: number): void { this.state = state; this.seq = seq; this.listeners.forEach((l) => l()); }

  /** Loads the store, first bringing records written by an older version of the platform to the current data model. */
  private async read(): Promise<LoadResult> {
    for (;;) {
      const loaded = await this.storage.load();
      if (loaded.schema === SCHEMA_VERSION) return loaded;
      const records = migrate(loaded.schema, loaded.records);
      if (await this.storage.upgrade(loaded.seq, records)) return { seq: loaded.seq + 1, schema: SCHEMA_VERSION, records };
    }
  }

  async reload(): Promise<void> {
    const loaded = await this.read();
    if (loaded.seq !== this.seq || loaded.seq === 0) this.publish(toState(loaded), loaded.seq);
  }

  actor(): Actor { return this.getActor() ?? fail('UNAUTHENTICATED'); }

  /**
   * Single entry point for every change. The signed-in actor is read here, never supplied by a screen, and
   * the permission is checked before the change runs. If another tab wrote meanwhile, the rules run again on fresh data.
   */
  run<T>(permission: OpsPermission, change: (tx: Tx) => T): Promise<T> {
    const job = this.queue.then(async () => {
      const actor = this.actor();
      for (let attempt = 0; attempt < 4; attempt++) {
        const tx = new Tx(this.state, actor);
        tx.require(permission);
        const value = change(tx);
        const { state, puts } = tx.result();
        if (puts.length === 0) return value;
        let ok: boolean;
        try { ok = await this.storage.commit(this.seq, puts); } catch { throw new OpsError('STORAGE_FAILED'); }
        if (ok) {
          this.publish(state, this.seq + 1);
          this.channel?.postMessage('changed');
          return value;
        }
        const loaded = await this.read();
        this.publish(toState(loaded), loaded.seq);
      }
      return fail('STORAGE_CONFLICT');
    });
    this.queue = job.catch(() => undefined);
    return job;
  }

  async addPhoto(p: Omit<PhotoRecord, 'id' | 'by'>): Promise<PhotoRecord> {
    const actor = this.actor();
    if (!roleCan(actor.role, 'field.submit') && !roleCan(actor.role, 'waste.record') && !roleCan(actor.role, 'point.manage') && !roleCan(actor.role, 'order.report')) fail('FORBIDDEN');
    const rec: PhotoRecord = { ...p, id: newId(), by: actor.username };
    try { await this.storage.putPhoto(rec); } catch { throw new OpsError('STORAGE_FAILED'); }
    return rec;
  }
  /** Photographs are readable only by roles that may see operations. */
  async photo(id: string): Promise<PhotoRecord | null> {
    if (!roleCan(this.getActor()?.role, 'ops.view')) return null;
    return this.storage.getPhoto(id);
  }

  async exportAll(): Promise<{ records: StoredRecord[]; photos: PhotoRecord[] }> {
    if (!roleCan(this.actor().role, 'data.admin')) fail('FORBIDDEN');
    return { records: (await this.storage.load()).records, photos: await this.storage.allPhotos() };
  }
  async restoreAll(records: StoredRecord[], photos: PhotoRecord[]): Promise<void> {
    if (!roleCan(this.actor().role, 'data.admin')) fail('FORBIDDEN');
    await this.storage.replaceAll(records, photos);
    const loaded = await this.read();
    this.publish(toState(loaded), loaded.seq);
    this.channel?.postMessage('changed');
  }
}
