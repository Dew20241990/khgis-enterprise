import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useApp } from '@/store/appStore';
import { OpsDb } from './core/db';
import { roleCan, type OpsPermission } from './core/permissions';
import { IndexedDbAdapter, MemoryAdapter } from './core/storage';
import type { PhotoRecord, State } from './domain/types';

/** `operational` holds the institution's real records and starts empty; `demo` holds invented examples. Each has its own database. */
export type Workspace = 'operational' | 'demo';
const KEY = 'oures-workspace';

function readWorkspace(): Workspace {
  try { return localStorage.getItem(KEY) === 'demo' ? 'demo' : 'operational'; } catch { return 'operational'; }
}
export const workspace: Workspace = readWorkspace();
/** Reloads the page on purpose: no screen can keep a record of the other workspace in memory. */
export function switchWorkspace(next: Workspace): void {
  try { localStorage.setItem(KEY, next); } catch { return; }
  window.location.assign(import.meta.env.BASE_URL);
}

export const persistent: boolean = typeof indexedDB !== 'undefined';
const actor = () => { const u = useApp.getState().user; return u ? { username: u.username, role: u.role } : null; };
export const db = new OpsDb(persistent ? new IndexedDbAdapter(`oures-${workspace}`) : new MemoryAdapter(), actor, `oures-${workspace}`);

let loading: Promise<void> | null = null;
export const loadOps = (): Promise<void> => (loading ??= db.reload().catch((e) => { loading = null; throw e; }));

export function useOps(): State { return useSyncExternalStore(db.subscribe, db.snapshot); }
export function useCan(): (p: OpsPermission) => boolean {
  const role = useApp((s) => s.user?.role);
  return useCallback((p) => roleCan(role, p), [role]);
}
export function usePhoto(id: string | null | undefined): PhotoRecord | null {
  const [photo, setPhoto] = useState<PhotoRecord | null>(null);
  useEffect(() => {
    let live = true;
    setPhoto(null);
    if (id) void db.photo(id).then((p) => { if (live) setPhoto(p); });
    return () => { live = false; };
  }, [id]);
  return photo;
}
