import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, setToken, useConnection } from './client';
import { discard, flush, refresh, submit, useOutbox } from './outbox';
import { useSession } from './store';

interface Call { method: string; path: string; body: unknown; key: string | null }
let calls: Call[] = []; let answer: (c: Call) => Response | Promise<Response>;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const photo = () => ({ blob: new Blob(['x']), capturedAt: '2026-12-29T08:00:00Z', fileId: null });
const work = (key: string) => ({ key, label: key, path: '/interventions', body: { notes: key }, before: photo(), after: null });
const posts = () => calls.filter((c) => c.path.endsWith('/interventions'));

beforeEach(async () => {
  calls = []; setToken('t'); useSession.setState({ user: { id: '1', username: 'agent', displayName: '', roles: [], permissions: [], employeeId: null, mustChangePassword: false } });
  vi.stubGlobal('fetch', async (path: string, o: RequestInit) => {
    const c = { method: o.method!, path: path.split('?')[0], body: typeof o.body === 'string' ? JSON.parse(o.body) : null, key: (o.headers as Record<string, string>)['Idempotency-Key'] ?? null };
    calls.push(c); return answer(c);
  });
  await refresh(); for (const w of useOutbox.getState().items) await discard(w.key);
});
const accept = (c: Call) => (c.path.endsWith('/files') ? json(201, { id: `file-${calls.length}` }) : c.method === 'GET' ? json(200, { items: [], total: 0, cursor: '0', changes: [] }) : json(201, { id: 'x' }));

describe('unsent field work', () => {
  it('is reported as sent only after the server accepts it, then leaves the device', async () => {
    answer = accept;
    expect(await submit(work('a'))).toBe('sent');
    expect(useOutbox.getState().items).toHaveLength(0);
    expect(posts()[0].key).toBe('a');
  });
  it('stays on the device when the connection is lost, and says so', async () => {
    answer = () => { throw new TypeError('offline'); };
    expect(await submit(work('b'))).toBe('waiting');
    expect(useOutbox.getState().items[0]).toMatchObject({ key: 'b', state: 'PENDING' });
    expect(useConnection.getState().state).toBe('DISCONNECTED');
  });
  it('repeats an unanswered request with the same key and the same photograph', async () => {
    let lost = true;
    answer = (c) => { if (c.path.endsWith('/interventions') && lost) { lost = false; throw new TypeError('lost'); } return accept(c); };
    expect(await submit(work('c'))).toBe('waiting');
    await flush();
    expect(posts()).toHaveLength(2); expect(posts()[1]).toEqual(posts()[0]);
    expect(calls.filter((c) => c.path.endsWith('/files'))).toHaveLength(1);
    expect(useOutbox.getState().items).toHaveLength(0);
  });
  it('is not sent twice when the periodic retry runs during a slow upload', async () => {
    answer = async (c) => { if (c.path.endsWith('/files')) await new Promise((r) => setTimeout(r, 40)); return accept(c); };
    const first = submit(work('d')); await new Promise((r) => setTimeout(r, 10)); await flush(); await first;
    expect(posts()).toHaveLength(1);
  });
  it('keeps refused work with the reason and does not retry it', async () => {
    answer = (c) => (c.path.endsWith('/interventions') ? json(422, { code: 'NOT_PARTICIPANT', params: {} }) : accept(c));
    expect(await submit(work('e'))).toBe('refused');
    await flush();
    expect(posts()).toHaveLength(1); expect(useOutbox.getState().items[0]).toMatchObject({ state: 'REFUSED', error: { code: 'NOT_PARTICIPANT' } });
  });
  it('is not visible to, or sent by, another account on the same phone', async () => {
    answer = () => { throw new TypeError('offline'); }; await submit(work('f'));
    useSession.setState({ user: { ...useSession.getState().user!, username: 'other' } }); answer = accept; calls = [];
    await flush();
    expect(posts()).toHaveLength(0); expect(useOutbox.getState().items).toHaveLength(0);
    useSession.setState({ user: { ...useSession.getState().user!, username: 'agent' } });
  });
});

describe('office requests', () => {
  it('reuse their key when the first answer was lost, and take a new one after an answer', async () => {
    let n = 0; answer = () => { n += 1; if (n === 1) throw new TypeError('lost'); return json(201, {}); };
    await expect(api.post('/fuel', { liters: 40 })).rejects.toMatchObject({ code: 'NETWORK' });
    await api.post('/fuel', { liters: 40 }); await api.post('/fuel', { liters: 40 });
    expect(calls[1].key).toBe(calls[0].key); expect(calls[2].key).not.toBe(calls[0].key);
  });
  it('treat a page answered by a static host as no server', async () => {
    answer = () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } });
    await expect(api.get('/me')).rejects.toMatchObject({ code: 'NETWORK' });
  });
});
