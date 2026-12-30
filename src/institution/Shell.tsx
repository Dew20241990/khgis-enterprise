import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronDown, ChevronRight, CloudOff, FlaskConical, LogOut, Menu, Moon, PanelRightClose, PanelRightOpen, RefreshCw, Sun, UploadCloud, X } from 'lucide-react';
import { BrandLogo } from '@/components/shell/BrandLogo';
import { Modal } from '@/components/ui/Modal';
import { toast } from '@/components/ui/toastStore';
import type { Locale } from '@/i18n/translations';
import { cn } from '@/lib/cn';
import { useApp } from '@/store/appStore';
import { api, useConnection } from './core/client';
import { flush, useOutbox } from './core/outbox';
import { change, signOut, sync, useSession } from './core/store';
import { NAV, whereIs } from './nav';
import { switchWorkspace } from './workspace';
import { Btn, useL } from './ui/kit';

const LANGS: { id: Locale; label: string; full: string }[] = [
  { id: 'ar', label: 'ع', full: 'العربية' }, // i18n-ignore: language endonym
  { id: 'fr', label: 'FR', full: 'Français' },
  { id: 'en', label: 'EN', full: 'English' },
];
export function LanguageButtons() {
  const { locale, setLocale, t } = useApp();
  return <div role="group" aria-label={t('language')} className="flex rounded-lg border border-ink-300 bg-white p-0.5 dark:border-ink-700 dark:bg-ink-900">{LANGS.map((x) => <button key={x.id} type="button" title={x.full} aria-pressed={locale === x.id} onClick={() => setLocale(x.id)} className={cn('h-9 min-w-[2.25rem] rounded-md text-xs font-semibold', locale === x.id ? 'bg-brand-600 text-white' : 'text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800')}>{x.label}</button>)}</div>;
}
function ConnectionBadge() {
  const l = useL(); const { state, lastSync } = useConnection(); const { cached, cachedAt } = useSession();
  const tone = { CONNECTED: 'bg-success-50 text-success-700 ring-success-300 dark:bg-success-600/20 dark:text-success-200', SYNCHRONIZING: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-600/20 dark:text-sky-200', DISCONNECTED: 'bg-danger-50 text-danger-700 ring-danger-200 dark:bg-danger-600/20 dark:text-danger-200', ERROR: 'bg-warning-100 text-warning-800 ring-warning-300 dark:bg-warning-600/20 dark:text-warning-200' }[state];
  const at = cached ? cachedAt : lastSync;
  return <button type="button" onClick={() => void sync().then(() => flush())} title={at ? `${l.t('c.lastSync')} ${l.time(at)}` : undefined} aria-live="polite" data-connection={state} className={cn('chip min-h-[2rem] whitespace-nowrap ring-1', tone)}>{state === 'DISCONNECTED' ? <CloudOff className="h-3.5 w-3.5" /> : <RefreshCw className={cn('h-3.5 w-3.5', state === 'SYNCHRONIZING' && 'animate-spin')} />}<span>{l.t(`conn.${state}`)}</span></button>;
}
/** The narrow sidebar is a habit of one person on one computer, so it stays in the browser. */
const narrowSaved = () => { try { return localStorage.getItem('oures.sidebar') === 'narrow'; } catch { return false; } };
/** Section and page, on wide screens. */
function Trail() {
  const { t } = useApp(); const { pathname } = useLocation(); const at = whereIs(pathname);
  if (!at || pathname === '/') return null; const { group: g, item: i } = at; const deep = pathname !== i.to;
  return <nav aria-label={t('c.trail')} className="hidden min-w-0 items-center gap-1.5 text-sm text-ink-600 dark:text-ink-300 xl:flex"><span>{t(g.label)}</span><ChevronRight className="h-3.5 w-3.5 shrink-0 rtl:rotate-180" aria-hidden="true" />{deep ? <Link to={i.to} className="font-medium text-brand-700 hover:underline dark:text-brand-300">{t(i.label)}</Link> : <span aria-current="page" className="font-medium text-ink-900 dark:text-white">{t(i.label)}</span>}</nav>;
}
/** Groups left open are a habit of one person on one computer. */
const openSaved = (): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem('oures.nav') ?? 'null'); return Array.isArray(v) ? v.map(String) : ['n.command']; } catch { return ['n.command']; } };
function Nav({ onPick, narrow }: { onPick?: () => void; narrow?: boolean }) {
  const { t } = useApp(); const perms = useSession((s) => s.user?.permissions) ?? []; const { pathname } = useLocation(); const here = whereIs(pathname)?.group.label; const uid = useId(); const [open, setOpen] = useState(openSaved); const [shut, setShut] = useState<string | null>(null);
  const toggle = (id: string, now: boolean) => { const next = now ? open.filter((x) => x !== id) : [...open, id]; setOpen(next); setShut(now && id === here ? pathname : null); try { localStorage.setItem('oures.nav', JSON.stringify(next)); } catch { /* a convenience only */ } };
  return <nav aria-label={t('c.menu')} className={cn('sidebar-scroll flex-1 overflow-y-auto px-3 py-3', narrow ? 'space-y-2' : 'space-y-1')}>{NAV.map((g) => {
    const items = g.items.filter((i) => perms.includes(i.needs)); if (!items.length) return null;
    const isHere = g.label === here; const shown = narrow || open.includes(g.label) || (isHere && shut !== pathname); const id = `${uid}${g.label}`;
    return <div key={g.label}>{narrow ? <hr className="mb-2 border-white/15" /> : <button type="button" aria-expanded={shown} aria-controls={id} onClick={() => toggle(g.label, shown)} className={cn('side-group', isHere && 'text-white')}><g.icon className="h-[18px] w-[18px] shrink-0 text-success-300" aria-hidden="true" /><span className="min-w-0 flex-1 text-start leading-snug">{t(g.label)}</span><ChevronDown className={cn('h-4 w-4 shrink-0 text-success-200 transition-transform', !shown && 'ltr:-rotate-90 rtl:rotate-90')} aria-hidden="true" /></button>}
      {shown && <div id={id} className={narrow ? 'space-y-1' : 'mb-2 ms-[1.3rem] space-y-0.5 border-s border-white/15 ps-2'}>{items.map((i) => <NavLink key={i.to} to={i.to} end={i.to === '/'} onClick={onPick} title={narrow ? t(i.label) : undefined} aria-label={narrow ? t(i.label) : undefined} className={({ isActive }) => cn('side-link', narrow && 'justify-center px-0', isActive && 'side-link-active')}><i.icon className={cn('shrink-0', narrow ? 'h-5 w-5' : 'h-4 w-4')} aria-hidden="true" />{!narrow && <span className="min-w-0 flex-1 leading-snug">{t(i.label)}</span>}</NavLink>)}</div>}</div>;
  })}</nav>;
}
export function Shell({ children }: { children: ReactNode }) {
  const l = useL(); const { t, theme, toggleTheme } = useApp(); const { user, data, cached, cachedAt } = useSession(); const pending = useOutbox((s) => s.items); const location = useLocation(); const navigate = useNavigate();
  const role = data.roles.find((r) => r.code === user?.roles[0]); const [open, setOpen] = useState(false); const [bell, setBell] = useState(false); const [leaving, setLeaving] = useState(false); const unread = data.notices.filter((n) => !n.readAt).length;
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  const out = async () => { try { await signOut(); } catch { toast.warning(t('c.logoutOffline')); } };
  const [narrow, setNarrow] = useState(narrowSaved); const drawer = useRef<HTMLDivElement>(null);
  const fold = () => { setNarrow(!narrow); try { localStorage.setItem('oures.sidebar', narrow ? 'wide' : 'narrow'); } catch { /* a convenience only */ } };
  useEffect(() => { if (!open) return; drawer.current?.focus(); const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); }; document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key); }, [open]);
  const brand = (small: boolean) => <Link to="/" title={small ? t('appShort') : undefined} className={cn('flex min-h-[4rem] shrink-0 items-center gap-3 border-b border-white/15 py-2.5', small ? 'justify-center px-2' : 'px-4')}><BrandLogo size={44} />{!small && <span className="min-w-0"><span className="block truncate font-bold text-white">{t('appShort')}</span><span className="block text-xs text-success-100">{t('appSubtitle')}</span></span>}</Link>;
  const icon = 'grid h-10 w-10 shrink-0 place-items-center rounded-xl text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800';
  return (
    <div className="flex min-h-screen bg-ink-50 text-ink-900 dark:bg-ink-950 dark:text-ink-100">
      <a href="#content" className="sr-only z-[200] rounded-lg bg-white px-4 py-2 font-medium text-brand-700 focus:not-sr-only focus:fixed focus:start-4 focus:top-3">{t('c.skip')}</a>
      <aside className={cn('sticky top-0 hidden h-screen shrink-0 flex-col bg-side text-white dark:border-e dark:border-ink-800 lg:flex', narrow ? 'w-[4.75rem]' : 'w-[17rem]')}>{brand(narrow)}<Nav narrow={narrow} /><div className="shrink-0 border-t border-white/15"><button type="button" onClick={fold} aria-expanded={!narrow} title={t(narrow ? 'c.unfold' : 'c.fold')} className={cn('side-link mx-3 my-2 w-[calc(100%-1.5rem)]', narrow && 'justify-center px-0')}>{narrow ? <PanelRightOpen className="h-[18px] w-[18px] ltr:rotate-180" aria-hidden="true" /> : <PanelRightClose className="h-[18px] w-[18px] ltr:rotate-180" aria-hidden="true" />}<span className={narrow ? 'sr-only' : ''}>{t(narrow ? 'c.unfold' : 'c.fold')}</span></button></div></aside>
      {open && <div className="fixed inset-0 z-[90] lg:hidden"><div className="absolute inset-0 bg-ink-950/50" onClick={() => setOpen(false)} /><div ref={drawer} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('c.menu')} className="absolute inset-y-0 start-0 flex w-[19rem] max-w-[88vw] flex-col bg-side text-white outline-none"><div className="pe-12">{brand(false)}</div><button aria-label={t('ui.dialog.close')} className="absolute end-2 top-3 grid h-11 w-11 place-items-center rounded-lg text-white hover:bg-white/10" onClick={() => setOpen(false)}><X className="h-5 w-5" /></button><Nav onPick={() => setOpen(false)} /><div className="flex shrink-0 justify-center border-t border-white/15 p-3 text-ink-900 sm:hidden"><LanguageButtons /></div></div></div>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-16 items-center gap-1.5 border-b border-ink-200 bg-white px-3 dark:border-ink-800 dark:bg-ink-900 lg:gap-3 lg:px-6">
          <button aria-label={t('openSidebar')} className={cn(icon, 'lg:hidden')} onClick={() => setOpen(true)}><Menu className="h-5 w-5" /></button>
          <Trail />
          <ConnectionBadge />
          <span className="chip hidden bg-brand-50 text-brand-700 dark:bg-brand-600/20 dark:text-brand-200 2xl:inline-flex">{l.e('env', 'operational')}</span>
          {pending.length > 0 && <Link to="/field" className="chip min-h-[2rem] bg-warning-100 text-warning-800 dark:bg-warning-600/20 dark:text-warning-200"><UploadCloud className="h-3.5 w-3.5" />{t('c.unsent', { n: pending.length })}</Link>}
          <div className="flex-1" />
          <div className="hidden sm:block"><LanguageButtons /></div>
          <button className={cn(icon, 'hidden sm:grid')} aria-label={theme === 'light' ? t('darkMode') : t('lightMode')} onClick={toggleTheme}>{theme === 'light' ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}</button>
          <button className={cn(icon, 'relative')} aria-label={t('notifications')} onClick={() => { setBell(true); if (unread) void change(() => api.post('/notifications/read')).then(() => undefined, () => undefined); }}><Bell className="h-5 w-5" />{unread > 0 && <span className="absolute end-1 top-1 grid h-4 min-w-[1rem] place-items-center rounded-full bg-danger-600 px-1 text-2xs font-bold text-white">{unread}</span>}</button>
          <span className="hidden max-w-[11rem] px-2 text-sm leading-tight xl:block"><span className="block truncate font-semibold">{user?.displayName}</span>{role && <span className="block truncate text-xs text-ink-600 dark:text-ink-300">{l.name(role)}</span>}</span>
          <button className={icon} aria-label={t('logout')} title={t('logout')} onClick={() => (pending.length ? setLeaving(true) : void out())}><LogOut className="h-5 w-5 rtl:rotate-180" /></button>
        </header>
        {cached && <p role="status" className="border-b border-warning-300 bg-warning-50 px-4 py-2.5 text-sm text-warning-800 dark:border-warning-600/40 dark:bg-warning-600/10 dark:text-warning-200 lg:px-6">{t('c.cachedNotice', { at: l.time(cachedAt) })}</p>}
        <main id="content" tabIndex={-1} className={cn('w-full flex-1 outline-none', location.pathname !== '/map' && 'mx-auto max-w-[1600px] p-4 lg:p-6')}>{children}</main>
        <div className={cn('flex items-center justify-between gap-3 border-t border-ink-200 px-4 py-3 text-xs', location.pathname === '/map' && 'hidden', 'text-ink-500 dark:border-ink-800 dark:text-ink-400 lg:px-6')}><span>{t('govFooter')}</span><span className="sm:hidden"><LanguageButtons /></span><button onClick={() => switchWorkspace('demo')} className="flex items-center gap-1.5 hover:underline"><FlaskConical className="h-3.5 w-3.5" />{t('c.openDemo')}</button></div>
      </div>
      <Modal open={bell} onClose={() => setBell(false)} title={t('notifications')}>
        {data.notices.length === 0 ? <p className="py-6 text-center text-sm text-ink-500">{t('c.noNotices')}</p> : <ul className="divide-y divide-ink-100 dark:divide-ink-800">{data.notices.map((n) => <li key={n.id}><button className="w-full py-3 text-start text-sm" onClick={() => { setBell(false); navigate(n.link); }}><span className="block font-medium">{t(`notice.${n.kind}` as 'notice.order_assigned')}</span><span className="block text-ink-600 dark:text-ink-300" dir="auto">{n.subject}</span><span className="text-xs text-ink-500">{l.time(n.createdAt)}</span></button></li>)}</ul>}
      </Modal>
      <Modal open={leaving} onClose={() => setLeaving(false)} title={t('logout')} footer={<><Btn kind="ghost" onClick={() => setLeaving(false)}>{t('cancel')}</Btn><Btn kind="danger" onClick={() => { setLeaving(false); void out(); }}>{t('logout')}</Btn></>}><p className="text-sm leading-relaxed">{t('c.logoutPending', { n: pending.length })}</p></Modal>
    </div>
  );
}
