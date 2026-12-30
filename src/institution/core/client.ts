import { create } from 'zustand';

export type Connection = 'CONNECTED' | 'DISCONNECTED' | 'SYNCHRONIZING' | 'ERROR';
export const useConnection = create<{ state: Connection; lastSync: string | null }>(() => ({ state: 'SYNCHRONIZING', lastSync: null }));
export const setConnection = (state: Connection): void => {
  if (useConnection.getState().state !== state) useConnection.setState({ state });
};

/** A refusal or failure of the API. `NETWORK` means no answer came back, so nothing may be shown as recorded. */
export class ApiError extends Error {
  constructor(readonly code: string, readonly status: number, readonly params: Record<string, string | number> = {}) { super(code); this.name = 'ApiError'; }
}
export const isNetwork = (e: unknown): boolean => e instanceof ApiError && e.code === 'NETWORK';

export interface Profile { id: string; username: string; displayName: string; roles: string[]; permissions: string[]; employeeId: string | null; mustChangePassword: boolean }
export interface SessionResponse { accessToken: string; expiresIn: number; user: Profile }

const BASE = `${(import.meta.env.VITE_API_URL as string | undefined) ?? ''}/api/v1`;
const TIMEOUT_MS = 30_000;

/** The access token lives in memory only; the refresh token is an HttpOnly cookie that scripts cannot read. */
let token: string | null = null;
let refreshing: Promise<SessionResponse> | null = null;
let onSessionLost: () => void = () => {};
export const setToken = (t: string | null): void => { token = t; };
export const whenSessionLost = (f: () => void): void => { onSessionLost = f; };

async function send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
  const blob = body instanceof Blob;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(BASE + path, {
      method, credentials: 'same-origin', signal: abort.signal, body: body === undefined ? undefined : blob ? body : JSON.stringify(body),
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': blob ? 'application/octet-stream' : 'application/json' } : {}), ...headers },
    });
    // A static host or proxy without the API answers with a page, not with JSON: that is not our server.
    if ([502, 503, 504].includes(r.status) && !r.headers.get('content-type')?.includes('json')) throw new TypeError('gateway');
    return r;
  } catch { setConnection('DISCONNECTED'); throw new ApiError('NETWORK', 0); } finally { clearTimeout(timer); }
}
async function failure(r: Response): Promise<ApiError> {
  const j = (await r.json().catch(() => null)) as { code?: string; params?: Record<string, string | number> } | null;
  if (!j?.code) { setConnection('DISCONNECTED'); return new ApiError('NETWORK', r.status); }
  setConnection(r.status >= 500 ? 'ERROR' : 'CONNECTED');
  return new ApiError(j.code, r.status, j.params ?? {});
}
async function json<T>(r: Response): Promise<T> {
  if (!r.ok) throw await failure(r);
  if (r.status === 204) return undefined as T;
  if (!r.headers.get('content-type')?.includes('json')) { setConnection('DISCONNECTED'); throw new ApiError('NETWORK', r.status); }
  setConnection('CONNECTED');
  return (await r.json()) as T;
}

/** Exchanges the cookie for a new access token; simultaneous callers share one exchange. */
export function refreshSession(): Promise<SessionResponse> {
  refreshing ??= send('POST', '/auth/refresh', undefined, { 'X-Requested-With': 'oures' }).then((r) => json<SessionResponse>(r)).then((s) => { token = s.accessToken; return s; }).finally(() => { refreshing = null; });
  return refreshing;
}
async function authorised(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Response> {
  let r = await send(method, path, body, headers);
  if (r.status === 401) {
    try { await refreshSession(); } catch (e) { if (!isNetwork(e)) { token = null; onSessionLost(); } throw e; }
    r = await send(method, path, body, headers);
  }
  return r;
}

export const newKey = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

/** When an answer is lost, the server may still have recorded the request: the same request sent again reuses its key. */
const unanswered = new Map<string, string>();
async function postOnce(path: string, body: unknown, key?: string): Promise<Response> {
  const id = `${path} ${JSON.stringify(body)}`; const k = key ?? unanswered.get(id) ?? newKey();
  try { const r = await authorised('POST', path, body, { 'Idempotency-Key': k }); unanswered.delete(id); return r; } catch (e) { if (isNetwork(e)) unanswered.set(id, k); throw e; }
}

export const api = {
  get: async <T>(path: string): Promise<T> => json<T>(await authorised('GET', path)),
  /** Every creation or workflow step carries an idempotency key, so a repeated click or retry cannot run twice. */
  post: async <T = unknown>(path: string, body: unknown = {}, key?: string): Promise<T> => json<T>(await postOnce(path, body, key)),
  put: async <T = unknown>(path: string, body: unknown): Promise<T> => json<T>(await authorised('PUT', path, body)),
  /** Sign-in calls: no automatic refresh, a 401 is the answer itself. */
  auth: async (path: string, body?: unknown): Promise<SessionResponse> => json<SessionResponse>(await send('POST', path, body)),
  upload: async (blob: Blob, category: 'BEFORE' | 'AFTER' | 'ASSET' | 'MAINTENANCE' | 'DOCUMENT', capturedAt?: string): Promise<string> =>
    (await json<{ id: string }>(await authorised('POST', `/files?category=${category}${capturedAt ? `&capturedAt=${encodeURIComponent(capturedAt)}` : ''}`, blob))).id,
  file: async (id: string): Promise<Blob> => { const r = await authorised('GET', `/files/${id}`); if (!r.ok) throw await failure(r); return r.blob(); },
};
