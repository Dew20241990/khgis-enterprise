/** `operational`: the institution's records, served by the central API only. `demo`: the bundled sample screens. They share no data. */
export type Workspace = 'operational' | 'demo';
const KEY = 'oures-workspace';
export const workspace: Workspace = (() => { try { return localStorage.getItem(KEY) === 'demo' ? 'demo' : 'operational'; } catch { return 'operational'; } })();
/** Reloads the page on purpose, so nothing of the other environment stays in memory. */
export function switchWorkspace(next: Workspace): void {
  try { localStorage.setItem(KEY, next); } catch { return; }
  window.location.assign(import.meta.env.BASE_URL);
}
