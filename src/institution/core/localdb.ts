/** Small IndexedDB store of the device: the outbox of unsent field work and the last copy of the server's data. Neither is an official record. */
const NAME = 'oures-device';
export type Shelf = 'outbox' | 'cache';
let opening: Promise<IDBDatabase> | null = null;
const open = (): Promise<IDBDatabase> => (opening ??= new Promise((res, rej) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('outbox'); r.result.createObjectStore('cache'); };
  r.onsuccess = () => res(r.result);
  r.onerror = () => { opening = null; rej(r.error); };
}));
async function run<T>(shelf: Shelf, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await open()).transaction(shelf, mode);
  return new Promise((res, rej) => { const q = f(tx.objectStore(shelf)); tx.oncomplete = () => res(q.result); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
}
export const device = {
  get: <T>(s: Shelf, key: string) => run<T | undefined>(s, 'readonly', (o) => o.get(key) as IDBRequest<T | undefined>),
  all: <T>(s: Shelf) => run<T[]>(s, 'readonly', (o) => o.getAll() as IDBRequest<T[]>),
  put: (s: Shelf, key: string, value: unknown) => run(s, 'readwrite', (o) => o.put(value, key)),
  remove: (s: Shelf, key: string) => run(s, 'readwrite', (o) => o.delete(key)),
  clear: (s: Shelf) => run(s, 'readwrite', (o) => o.clear()),
};
