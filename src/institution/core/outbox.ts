import { create } from 'zustand';
import { ApiError, api, isNetwork } from './client';
import { device } from './localdb';
import { sync, useSession } from './store';

export interface PendingPhoto { blob: Blob; capturedAt: string; fileId: string | null }
/** Field work kept on the phone until the server confirms it. It has no reference and counts in no figure. */
export interface PendingWork {
  key: string; username: string; label: string; path: string; body: Record<string, unknown>; before: PendingPhoto | null; after: PendingPhoto | null;
  createdAt: string; state: 'PENDING' | 'SENDING' | 'REFUSED'; error: { code: string; params: Record<string, string | number> } | null;
}
export const useOutbox = create<{ items: PendingWork[] }>(() => ({ items: [] }));
const save = async (w: PendingWork): Promise<void> => { await device.put('outbox', w.key, w); await refresh(); };
export async function refresh(): Promise<void> {
  const me = useSession.getState().user?.username;
  const all = await device.all<PendingWork>('outbox').catch(() => []);
  useOutbox.setState({ items: all.filter((w) => w.username === me).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) });
}
export const discard = async (key: string): Promise<void> => { await device.remove('outbox', key); await refresh(); };

async function deliver(w: PendingWork): Promise<'sent' | 'waiting' | 'refused'> {
  await save({ ...w, state: 'SENDING', error: null });
  const cur = { ...w };
  try {
    // The identifier of each uploaded photograph is saved at once: a retry reuses it and the request stays identical.
    for (const [slot, category] of [['before', 'BEFORE'], ['after', 'AFTER']] as const) {
      const p = cur[slot];
      if (p && !p.fileId) { cur[slot] = { ...p, fileId: await api.upload(p.blob, category, p.capturedAt) }; await save({ ...cur, state: 'SENDING', error: null }); }
    }
    await api.post(cur.path, { ...cur.body, clientKey: cur.key, beforePhotoId: cur.before?.fileId ?? null, afterPhotoId: cur.after?.fileId ?? null }, cur.key);
    await discard(cur.key);
    return 'sent';
  } catch (e) {
    const wait = isNetwork(e) || (e instanceof ApiError && (e.status >= 500 || e.status === 401 || e.status === 429));
    const known = e instanceof ApiError ? { code: e.code, params: e.params } : { code: 'UNEXPECTED', params: {} };
    await save({ ...cur, state: wait ? 'PENDING' : 'REFUSED', error: wait ? null : known });
    return wait ? 'waiting' : 'refused';
  }
}
let working: Promise<void> | null = null;
/** Sends everything that waits, oldest first, and stops as soon as the server cannot be reached. */
export function flush(): Promise<void> {
  working ??= (async () => {
    await refresh();
    let sent = 0;
    for (const w of useOutbox.getState().items) {
      if (w.state === 'REFUSED') continue;
      const r = await deliver(w);
      if (r === 'waiting') break;
      if (r === 'sent') sent += 1;
    }
    if (sent) await sync();
  })().finally(() => { working = null; });
  return working;
}
/** Stores the work on the device first, then tries to send it. The answer says what really happened. */
export async function submit(w: Omit<PendingWork, 'username' | 'createdAt' | 'state' | 'error'>): Promise<'sent' | 'waiting' | 'refused'> {
  const user = useSession.getState().user;
  if (!user) throw new ApiError('UNAUTHENTICATED', 401);
  while (working) await working;
  // Holds the same lock as `flush`, so the periodic retry cannot send this work a second time during a slow upload.
  const sending = deliver({ ...w, username: user.username, createdAt: new Date().toISOString(), state: 'PENDING', error: null });
  working = sending.then(() => undefined, () => undefined).finally(() => { working = null; });
  const r = await sending;
  if (r === 'sent') await sync();
  return r;
}
export function watchConnectivity(): () => void {
  const go = () => { void sync().then(() => flush()); };
  void refresh().then(() => flush());
  window.addEventListener('online', go);
  const t = setInterval(() => { if (useOutbox.getState().items.some((w) => w.state !== 'REFUSED')) void flush(); }, 20_000);
  return () => { window.removeEventListener('online', go); clearInterval(t); };
}
