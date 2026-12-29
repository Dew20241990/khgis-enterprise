/**
 * Local drafts of field operations. A draft is not a record: it has no reference, appears in no figure and is not
 * audited. It becomes a record only when `submitIntervention` accepts it, and `clientKey` makes a retry harmless.
 */
export interface Draft<T> { clientKey: string; savedAt: string; values: T }
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export class DraftBox<T> {
  constructor(private readonly key: string, private readonly store: () => Store = () => localStorage) {}
  list(): Draft<T>[] {
    try {
      const v = JSON.parse(this.store().getItem(this.key) ?? '[]') as unknown;
      return Array.isArray(v) ? (v as Draft<T>[]).filter((d) => typeof d?.clientKey === 'string' && !!d.values) : [];
    } catch { return []; }
  }
  save(clientKey: string, values: T): boolean { return this.write([...this.list().filter((d) => d.clientKey !== clientKey), { clientKey, savedAt: new Date().toISOString(), values }]); }
  remove(clientKey: string): boolean { return this.write(this.list().filter((d) => d.clientKey !== clientKey)); }
  private write(list: Draft<T>[]): boolean { try { this.store().setItem(this.key, JSON.stringify(list)); return true; } catch { return false; } }
}
