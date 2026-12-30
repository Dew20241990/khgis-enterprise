import { useCallback, useMemo, useState, type ReactNode, useEffect, useId, useRef } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import type { TranslationKey } from '@/i18n/translations';
import { useApp } from '@/store/appStore';
import { formatDate, formatNumber } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { toast } from '@/components/ui/toastStore';
import { ApiError } from '../core/client';
import { change, useData, type Data } from '../core/store';

/** Keeps a date or a measure whole when it stands beside words of the other direction. Files are written without these marks. */
const isolate = (s: string) => `\u2068${s}\u2069`;
/** Text and formatting helpers bound to the active language. */
// eslint-disable-next-line react-refresh/only-export-components
export function useL() {
  const { t, locale } = useApp();
  return useMemo(() => {
    const has = (key: string) => { const s = t(key as TranslationKey); return s === key ? null : s; };
    const error = (e: unknown): string => {
      const code = e instanceof ApiError ? e.code : 'UNEXPECTED';
      const p = e instanceof ApiError ? { ...e.params } : {};
      if (typeof p.field === 'string') p.field = has(`of.${p.field}`) ?? p.field;
      const s = t(`oerr.${code}` as TranslationKey, { field: '', code: '', ref: '', team: '', sector: '', sectors: '', area: '', max: '', ...p });
      return s.startsWith('oerr.') ? t('oerr.UNEXPECTED') : s.replace(/\s*\(\s*(م²|m²)\)/, '').replace(/\s*[:：]\s*$/, '.');
    };
    return {
      t, locale, error,
      e: (group: string, code: string | null | undefined): string => (code ? has(`oe.${group}.${code}`) ?? code : '—'),
      name: (r: { nameAr?: string; nameFr?: string; nameEn?: string } | null | undefined): string => (r ? { ar: r.nameAr || r.nameFr, fr: r.nameFr || r.nameAr, en: r.nameEn || r.nameFr || r.nameAr }[locale] ?? '' : '—'),
      list: (items: string[]): string => items.join(t('c.listSeparator')),
      date: (v: string | null | undefined): string => (v ? isolate(formatDate(locale, v.length === 10 ? `${v}T12:00:00` : v)) : '—'),
      time: (v: string | null | undefined): string => (v ? isolate(formatDate(locale, v, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })) : '—'),
      num: (v: number | null | undefined, max = 2): string => (v === null || v === undefined ? '—' : formatNumber(locale, v, { maximumFractionDigits: max })),
    };
  }, [t, locale]);
}
export type L = ReturnType<typeof useL>;

/** Name of a linked record: code and name. */
// eslint-disable-next-line react-refresh/only-export-components
export function useRef_() {
  const data = useData(); const l = useL();
  return useCallback((coll: keyof Data, id: string | null | undefined): string => {
    if (!id) return '—';
    const r = (data[coll] as { id: string; code?: string; nameAr?: string; nameFr?: string; registration?: string }[]).find((x) => x.id === id);
    if (!r) return '—';
    const name = r.registration ?? l.name(r);
    return coll === 'communes' ? name : [r.code, name].filter(Boolean).join(' · ');
  }, [data, l]);
}
/** Runs one change, reports the server's answer, and says "saved" only after its confirmation. */
// eslint-disable-next-line react-refresh/only-export-components
export function useAct() {
  const l = useL(); const [busy, setBusy] = useState(false);
  const act = useCallback(async (work: () => Promise<unknown>, done: TranslationKey | null = 'c.saved'): Promise<boolean> => {
    setBusy(true);
    try { await change(work); if (done) toast.success(l.t(done)); return true; } catch (e) { toast.error(l.error(e)); return false; } finally { setBusy(false); }
  }, [l]);
  return { act, busy };
}

const TONES: Record<string, BadgeTone> = {
  VERIFIED_OFFICIAL: 'success', REFERENCE_DIGITIZED: 'info', PRELIMINARY: 'warning', UNVERIFIED: 'neutral',
  ACTIVE: 'success', INSTALLED: 'success', OPERATIONAL: 'success', AVAILABLE: 'success', VERIFIED: 'success', CLOSED: 'neutral', RESOLVED: 'success', GOOD: 'success', CONNECTED: 'success', CONFIRMED: 'success', DONE: 'success',
  APPROVED: 'success', RECORDED: 'warning', VOID: 'neutral',
  OFFLINE: 'neutral', SYNC_PENDING: 'warning', IN_PROGRESS: 'warning', MAINTENANCE: 'warning', SUBMITTED: 'warning', COMPLETED: 'warning', PENDING: 'warning', PENDING_CONNECTION: 'warning', FAIR: 'warning', PARTIAL: 'warning', UNDER_MAINTENANCE: 'warning',
  FAULTY: 'danger', DAMAGED: 'danger', MISSING: 'danger', OPEN: 'danger', REJECTED: 'danger', OUT_OF_SERVICE: 'danger', POOR: 'danger', critical: 'danger', REFUSED: 'danger', NOT_DONE: 'danger', INACCESSIBLE: 'danger', DISCONNECTED: 'danger',
  high: 'warning', medium: 'info', ASSIGNED: 'info', ORDERED: 'info', VALIDATED: 'info', PLANNED: 'info', REPORTED: 'info', DISTRIBUTED: 'info', READY_FOR_DISTRIBUTION: 'info', QR_GENERATED: 'info', DEVICE_INSTALLED: 'info',
};
export function Pill({ group, code }: { group: string; code: string | null | undefined }) {
  const l = useL();
  return code ? <Badge tone={TONES[code] ?? 'neutral'} dot>{l.e(group, code)}</Badge> : <span className="text-ink-500">—</span>;
}
export function Btn({ children, onClick, kind = 'outline', busy, disabled, icon, type = 'button', className, pressed }: { pressed?: boolean; children?: ReactNode; onClick?: () => void; kind?: 'primary' | 'outline' | 'ghost' | 'danger'; busy?: boolean; disabled?: boolean; icon?: ReactNode; type?: 'button' | 'submit'; className?: string }) {
  const k = { primary: 'btn-primary', outline: 'btn-outline', ghost: 'btn-ghost', danger: 'btn bg-danger-600 text-white hover:bg-danger-700' }[kind];
  return <button type={type} onClick={onClick} disabled={disabled || busy} aria-pressed={pressed} className={cn(k, 'min-h-[2.75rem]', pressed && 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-600/25 dark:text-brand-100', className)}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : icon}{children}</button>;
}
/** A button that opens a short list of choices. Closed by a choice, Escape or a click elsewhere. */
export function Menu({ name, label, icon, children }: { name: string; label: string; icon?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null); const button = useRef<HTMLButtonElement>(null); const id = useId();
  useEffect(() => {
    if (!open) return; box.current?.querySelector<HTMLElement>('[data-list] button')?.focus();
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('focusin', away); document.addEventListener('keydown', key); return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('focusin', away); document.removeEventListener('keydown', key); };
  }, [open]);
  return <div ref={box} className="relative"><button ref={button} type="button" data-menu={name} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="btn-outline min-h-[2.75rem]">{icon}{label}<ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden="true" /></button>{open && <div id={id} data-list="" onClick={() => setOpen(false)} className="card absolute start-0 top-full z-[1300] mt-1 w-60 p-1.5 shadow-lifted">{children}</div>}</div>;
}
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string; count?: number }[] }) {
  return (
    <div role="tablist" className="mb-4 flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg bg-ink-200/60 p-1 dark:bg-ink-800/60">
      {items.map((i) => (
        <button key={i.id} role="tab" aria-selected={value === i.id} onClick={() => onChange(i.id)} className={cn('min-h-[2.5rem] whitespace-nowrap rounded-md px-3 text-sm font-medium transition', value === i.id ? 'bg-white text-brand-700 shadow-soft dark:bg-ink-900 dark:text-brand-300' : 'text-ink-600 hover:text-ink-900 dark:text-ink-300 dark:hover:text-white')}>
          {i.label}{i.count !== undefined && <span className="ms-1.5 text-xs tabular-nums text-ink-500 dark:text-ink-400">{i.count}</span>}
        </button>
      ))}
    </div>
  );
}
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-2 text-sm">{items.map(([k, v]) => <div key={k} className="contents"><dt className="text-ink-500 dark:text-ink-400">{k}</dt><dd className="min-w-0 break-words font-medium text-ink-800 dark:text-ink-100">{v}</dd></div>)}</dl>;
}
export function Figure({ label, value, tone, unit }: { label: string; value: ReactNode; tone?: 'danger' | 'warning'; unit?: string }) {
  return (
    <div className="min-w-0 px-4 py-2.5 max-sm:px-3">
      <p className={cn('text-xl font-bold tabular-nums', tone === 'danger' ? 'text-danger-600 dark:text-danger-400' : tone === 'warning' ? 'text-warning-700 dark:text-warning-400' : 'text-ink-900 dark:text-white')}>{value}{unit && <> <span className="text-sm font-medium text-ink-500">{unit}</span></>}</p>
      <p className="mt-0.5 text-sm text-ink-600 hyphens-auto break-words dark:text-ink-300">{label}</p>
    </div>
  );
}
