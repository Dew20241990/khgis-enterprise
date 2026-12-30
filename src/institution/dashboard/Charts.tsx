import { cn } from '@/lib/cn';
import { useL } from '../ui/kit';
import { ceiling, type Slot } from './series';

/** Tonnes over time. Columns, not a line: a day without a record is a real zero, not a point between two others. */
export function WasteColumns({ slots, monthly }: { slots: Slot[]; monthly: boolean }) {
  const l = useL(); const top = ceiling(Math.max(...slots.map((x) => x.tonnes))); const day = (d: string) => l.date(d); const label = (x: Slot) => (monthly ? new Intl.DateTimeFormat({ ar: 'ar-DZ', fr: 'fr-DZ', en: 'en-GB' }[l.locale], { month: 'short' }).format(new Date(`${x.day}T12:00:00`)) : `${x.day.slice(8)}/${x.day.slice(5, 7)}`); const every = monthly ? 1 : Math.ceil(slots.length / 7); const total = slots.reduce((n, x) => n + x.tonnes, 0);
  if (!total) return <p className="grid h-44 place-items-center text-sm text-ink-600 dark:text-ink-300">{l.t('d.noWaste')}</p>;
  return <figure dir="ltr"><div className="relative ms-10 h-40">{[1, 0.5, 0].map((k) => <div key={k} className="absolute inset-x-0 border-t border-ink-200 dark:border-ink-700" style={{ top: `${(1 - k) * 100}%` }}><span className="absolute -start-10 -top-2.5 w-8 text-end text-xs tabular-nums text-ink-500">{l.num(top * k)}</span></div>)}
    <div className="absolute inset-0 flex items-end gap-[2px]">{slots.map((x) => <div key={x.day} className="group relative flex h-full min-w-0 flex-1 items-end justify-center hover:bg-ink-100/70 dark:hover:bg-ink-800/60"><div className="w-full max-w-[1.75rem] rounded-t bg-brand-500 dark:bg-brand-400" style={{ height: `${(x.tonnes / top) * 100}%`, minHeight: x.tonnes ? 2 : 0 }} /><span role="tooltip" dir="auto" className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-md bg-ink-900 px-2 py-1 text-xs text-white group-hover:block">{monthly ? label(x) : day(x.day)}: {l.num(x.tonnes, 3)} {l.e('unit', 't')}</span></div>)}</div></div>
    <div className="ms-10 mt-1.5 flex gap-[2px]" aria-hidden="true">{slots.map((x, i) => <span key={x.day} className="relative h-5 min-w-0 flex-1 text-xs tabular-nums text-ink-600 dark:text-ink-300">{i % every === 0 && <span dir="auto" className={cn('absolute top-0 whitespace-nowrap', slots.length > 7 && !monthly ? 'start-0' : 'start-1/2 -translate-x-1/2')}>{label(x)}</span>}</span>)}</div>
    <figcaption className="sr-only" dir="auto">{l.list(slots.filter((x) => x.tonnes).map((x) => `${day(x.day)}: ${l.num(x.tonnes, 3)} ${l.e('unit', 't')}`))}</figcaption></figure>;
}
/** Shares of a whole, longest first, each with its figure. */
export function Bars({ rows, unit, color = 'bg-brand-500 dark:bg-brand-400' }: { rows: { key: string; label: string; value: number }[]; unit?: string; color?: string }) {
  const l = useL(); const total = rows.reduce((n, x) => n + x.value, 0); const most = Math.max(...rows.map((x) => x.value));
  return <ul className="space-y-3">{[...rows].sort((a, b) => b.value - a.value).map((x) => <li key={x.key}><div className="mb-1 flex justify-between gap-3 text-sm"><span className="min-w-0"><bdi>{x.label}</bdi></span><span className="shrink-0 font-semibold tabular-nums">{l.num(x.value, 2)}{unit && ` ${unit}`} <span className="font-normal text-ink-500">({l.num((x.value / total) * 100, 0)}%)</span></span></div><div className="h-2 rounded-full bg-ink-100 dark:bg-ink-800"><div className={cn('h-2 rounded-full', color)} style={{ width: `${(x.value / most) * 100}%` }} /></div></li>)}</ul>;
}
/** One bar cut in parts, with its legend: how a count is divided between states. */
export function Split({ parts }: { parts: { key: string; label: string; value: number; color: string }[] }) {
  const l = useL(); const total = parts.reduce((n, x) => n + x.value, 0); const seen = parts.filter((x) => x.value > 0);
  return <div><div className="flex h-3 gap-[2px] overflow-hidden rounded-full bg-ink-100 dark:bg-ink-800" aria-hidden="true">{seen.map((x) => <div key={x.key} style={{ width: `${(x.value / total) * 100}%`, background: x.color }} />)}</div><ul className="mt-3 space-y-1.5 text-sm">{parts.map((x) => <li key={x.key} className="flex items-center gap-2.5"><span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: x.color }} aria-hidden="true" /><span className="flex-1">{x.label}</span><span className="font-semibold tabular-nums">{l.num(x.value)}</span></li>)}</ul></div>;
}
