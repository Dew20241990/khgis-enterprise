import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Lightbulb, Route, Scale, Trash2, Trees, Truck, type LucideIcon } from 'lucide-react';
import { EnterpriseDataTable, PageHeader } from '@/components/ui';
import { cn } from '@/lib/cn';
import { alerts, cleanlinessMetrics, countedWaste, inPeriod, sumTonnes, fleetMetrics, greenMetrics, lightingMetrics, sectorMetrics, sectorPerformance, teamPerformance, type Performance } from '@/ops/domain/metrics';
import { ACTIVITIES, CONTAINER_STATUSES, GPS_STATUSES } from '@/ops/domain/types';
import { localDay } from '@/ops/domain/rules';
import type { TranslationKey } from '@/i18n/translations';
import { useData } from '../core/store';
import { Bars, Split, WasteColumns } from '../dashboard/Charts';
import { wasteSeries } from '../dashboard/series';
import { Figure, Pill, Tabs, useL } from '../ui/kit';

const MapPreview = lazy(() => import('../dashboard/MapPreview'));
const BLUE = 'bg-brand-50 text-brand-600 dark:bg-brand-600/25 dark:text-brand-200'; const GREY = 'bg-ink-100 text-ink-700 dark:bg-ink-800 dark:text-ink-200'; const AMBER = 'bg-warning-100 text-warning-800 dark:bg-warning-600/20 dark:text-warning-200'; const GREEN = 'bg-success-100 text-success-700 dark:bg-success-600/25 dark:text-success-200';
type Range = 'today' | 'week' | 'month' | 'year';
const START: Record<Range, number> = { today: 0, week: 6, month: 29, year: 364 };
function usePeriod() {
  const l = useL(); const [range, setRange] = useState<Range>('month'); const today = localDay(new Date());
  const from = localDay(new Date(Date.now() - START[range] * 864e5));
  return { today, period: { from, to: today }, picker: <Tabs value={range} onChange={setRange} items={(['today', 'week', 'month', 'year'] as const).map((id) => ({ id, label: l.t(`range.${id}`) }))} /> };
}
function Section({ title, color, to, children }: { title: string; color: string; to: string; children: ReactNode }) {
  return <section className="card overflow-hidden"><h3 className="border-b border-ink-100 px-4 py-2.5 text-sm font-semibold dark:border-ink-800"><Link to={to} className="flex w-fit items-center gap-2.5 hover:underline"><span className="h-3 w-3 rounded-full" style={{ background: color }} aria-hidden="true" />{title}</Link></h3><div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] py-1.5">{children}</div></section>;
}
/** One headline figure. The second line says what qualifies it; only a real problem is coloured. */
function Kpi({ icon: Icon, tint, label, value, unit, note, alarm, share, to }: { icon: LucideIcon; tint: string; label: string; value: string; unit?: string; note: string; alarm?: 'danger' | 'warning' | false; share?: number | null; to: string }) {
  return <Link to={to} className="card flex min-h-[8.5rem] flex-col p-3.5 transition-colors hover:border-brand-400"><span className="flex items-center gap-2.5"><span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg', tint)}><Icon className="h-5 w-5" aria-hidden="true" /></span><span className="text-sm font-medium leading-snug text-ink-700 dark:text-ink-200">{label}</span></span>
    <span className="mt-2 text-2xl font-bold tabular-nums">{value}{unit && <> <span className="text-sm font-medium text-ink-600 dark:text-ink-300">{unit}</span></>}</span>{share !== undefined && share !== null && <span className="mt-1 block h-1.5 rounded-full bg-ink-100 dark:bg-ink-800" aria-hidden="true"><span className="block h-1.5 rounded-full bg-success-500" style={{ width: `${Math.round(share * 100)}%` }} /></span>}
    <span className={cn('mt-auto flex items-center gap-1.5 pt-1.5 text-sm', alarm === 'danger' ? 'font-medium text-danger-700 dark:text-danger-300' : alarm === 'warning' ? 'font-medium text-warning-800 dark:text-warning-300' : 'text-ink-600 dark:text-ink-300')}>{alarm && <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />}{note}</span></Link>;
}
function Panel({ title, to, extra, children, flush }: { title: string; to?: string; extra?: ReactNode; children: ReactNode; flush?: boolean }) {
  return <section className="card min-w-0 overflow-hidden"><div className="flex min-h-[3rem] items-center justify-between gap-3 border-b border-ink-100 px-4 py-2 dark:border-ink-800"><h2 className="text-base font-semibold">{to ? <Link to={to} className="hover:underline">{title}</Link> : title}</h2>{extra}</div><div className={flush ? undefined : 'p-4'}>{children}</div></section>;
}
export default function Dashboard() {
  const l = useL(); const s = useData(); const { today, period, picker } = usePeriod(); const n = l.num;
  const c = cleanlinessMetrics(s, period); const li = lightingMetrics(s, period); const g = greenMetrics(s, period); const f = fleetMetrics(s, period); const x = sectorMetrics(s, today); const list = alerts(s, new Date()); const urgent = list.filter((a) => a.level !== 'info'); const follow = list.filter((a) => a.level === 'info');
  const empty = !s.sectors.length && !s.teams.length; const awaiting = c.waste.records - c.waste.approved; const lost = CONTAINER_STATUSES.filter((k) => ['DAMAGED', 'MISSING'].includes(k)).reduce((m, k) => m + (c.byStatus[k] ?? 0), 0); const out = f.vehicles - f.operational - f.maintenance;
  // One day alone draws nothing useful: the chart then shows the week that ends today.
  const from = period.from === today ? localDay(new Date(Date.now() - 6 * 864e5)) : period.from; const slots = useMemo(() => wasteSeries(s.waste, from, today), [s.waste, from, today]); const monthly = slots.length < 14 && from < localDay(new Date(Date.now() - 62 * 864e5));
  const byCategory = useMemo(() => { const w = countedWaste(s.waste).filter((r) => inPeriod(r.at, { from, to: today })); return s.wasteCategories.map((k) => ({ key: k.id, label: l.name(k), value: sumTonnes(w.filter((r) => r.categoryId === k.id)) })).filter((r) => r.value > 0); }, [s.waste, s.wasteCategories, from, today, l]);
  const latest = useMemo(() => [...s.interventions].sort((a, b) => b.performedAt.localeCompare(a.performedAt)).slice(0, 6), [s.interventions]); const dates = <span className="text-sm text-ink-600 dark:text-ink-300">{l.date(from)} — {l.date(today)}</span>;
  return <>
    <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3"><div><h1 className="text-2xl font-bold">{l.t('n.dashboard')}</h1><p className="mt-0.5 text-sm text-ink-600 dark:text-ink-300">{l.t('d.subtitle')}</p></div><div className="max-w-full [&>div]:mb-0">{picker}</div></div>
    {empty && <div className="card mb-4 p-5"><h2 className="font-semibold">{l.t('d.emptyTitle')}</h2><ol className="mt-3 list-decimal space-y-1.5 ps-5 text-sm text-ink-700 dark:text-ink-200">{([['/people', 'd.step1'], ['/fleet', 'd.step2'], ['/sectors', 'd.step3'], ['/assignments', 'd.step4'], ['/tours', 'd.step5']] as const).map(([to, k]) => <li key={to}><Link className="text-brand-700 hover:underline dark:text-brand-300" to={to}>{l.t(k)}</Link></li>)}</ol></div>}
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Kpi icon={Route} tint={BLUE} label={l.t('d.toursDone')} value={n(c.completedTours)} unit={l.t('d.ofTotal', { n: n(c.tours) })} share={c.tours ? c.completedTours / c.tours : null} note={l.t('d.nowActive', { n: n(c.activeTours) })} to="/tours" />
      <Kpi icon={Scale} tint={BLUE} label={l.t('w.total')} value={c.waste.records ? n(c.waste.tonnes, 2) : '—'} unit={c.waste.records ? l.e('unit', 't') : undefined} note={awaiting ? l.t('d.toApprove', { n: n(awaiting) }) : l.t('d.nRecords', { n: n(c.waste.records) })} alarm={awaiting > 0 && 'warning'} to="/waste" />
      <Kpi icon={Trash2} tint={BLUE} label={l.t('n.containers')} value={n(c.containers)} note={lost ? l.t('d.lost', { n: n(lost) }) : l.t('d.inService', { n: n(c.active) })} alarm={lost > 0 && 'danger'} to="/containers" />
      <Kpi icon={Truck} tint={GREY} label={l.t('d.readyVehicles')} value={n(f.operational)} unit={l.t('d.ofTotal', { n: n(f.vehicles) })} share={f.vehicles ? f.operational / f.vehicles : null} note={l.t('d.inRepair', { n: n(f.maintenance) })} to="/fleet" />
      <Kpi icon={Lightbulb} tint={AMBER} label={l.t('n.lighting')} value={n(li.assets)} note={li.faulty ? l.t('d.faulty', { n: n(li.faulty) }) : l.t('d.working', { n: n(li.operational) })} alarm={li.faulty > 0 && 'danger'} to="/lighting" />
      <Kpi icon={Trees} tint={GREEN} label={l.t('n.green')} value={n(g.areas)} note={`${n(g.verifiedAreaM2, 0)} ${l.e('unit', 'm2')}`} to="/green" />
    </div>
    <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_23rem]">
      <Panel title={l.t('d.mapTitle')} flush extra={<Link to="/map" className="btn-outline min-h-[2.5rem] py-1">{l.t('d.openMap')}</Link>}><Suspense fallback={<div className="h-[29rem]" />}><MapPreview /></Suspense></Panel>
      <div className="min-w-0 space-y-4">
        <section className={cn('card overflow-hidden', urgent.length > 0 && 'border-danger-300 dark:border-danger-600/60')}><div className={cn('flex min-h-[3rem] items-center justify-between gap-3 px-4 py-2', urgent.length > 0 ? 'bg-danger-50 text-danger-800 dark:bg-danger-600/15 dark:text-danger-200' : 'border-b border-ink-100 dark:border-ink-800')}><h2 className="flex items-center gap-2 text-base font-semibold">{urgent.length > 0 && <AlertTriangle className="h-5 w-5" aria-hidden="true" />}{l.t('d.urgent')}<span className="tabular-nums">({n(urgent.length)})</span></h2><Link to="/alerts" className="text-sm font-medium hover:underline">{l.t('d.seeAll')}</Link></div><div className="max-h-[17rem] overflow-y-auto px-4" tabIndex={urgent.length > 4 ? 0 : undefined}><AlertList items={urgent.slice(0, 8)} /></div></section>
        {follow.length > 0 && <Panel title={`${l.t('d.follow')} (${n(follow.length)})`} to="/alerts" flush><div className="px-4"><AlertList items={follow.slice(0, 3)} /></div></Panel>}
        <Panel title={l.t('d.latest')} to="/evidence" flush>{latest.length ? <ul className="divide-y divide-ink-100 px-4 dark:divide-ink-800">{latest.slice(0, urgent.length > 3 ? 3 : 5).map((i) => <li key={i.id} className="flex items-center gap-3 py-2.5 text-sm"><span className="min-w-0 flex-1"><span className="block font-medium">{l.e('opType', i.opType)}</span><span className="block text-ink-600 dark:text-ink-300">{i.ref} · {l.time(i.performedAt)}</span></span><Pill group="interventionStatus" code={i.status} /></li>)}</ul> : <p className="p-6 text-center text-sm text-ink-600 dark:text-ink-300">{l.t('d.noLatest')}</p>}</Panel>
      </div>
    </div>
    <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <div className="lg:col-span-2 xl:col-span-1"><Panel title={`${l.t('d.wasteByDay')} (${l.e('unit', 't')})`} extra={dates}><WasteColumns slots={slots} monthly={monthly} /></Panel></div>
      <Panel title={l.t('d.byCategory')} to="/waste">{byCategory.length ? <Bars rows={byCategory} unit={l.e('unit', 't')} /> : <p className="py-6 text-center text-sm text-ink-600 dark:text-ink-300">{l.t('d.noWaste')}</p>}</Panel>
      <Panel title={l.t('d.fleetState')} to="/fleet">{f.vehicles ? <Split parts={[{ key: 'ok', label: l.e('vehicleStatus', 'OPERATIONAL'), value: f.operational, color: '#128A34' }, { key: 'repair', label: l.e('vehicleStatus', 'MAINTENANCE'), value: f.maintenance, color: '#F59E0B' }, { key: 'out', label: l.e('vehicleStatus', 'OUT_OF_SERVICE'), value: out, color: '#94A3B8' }]} /> : <p className="py-6 text-center text-sm text-ink-600 dark:text-ink-300">{l.t('d.noVehicle')}</p>}</Panel>
    </div>
    <div className="mt-4 gap-4 lg:columns-2 2xl:columns-3 [&>*]:mb-4 [&>*]:break-inside-avoid">
        <Section title={l.e('activity', 'cleanliness')} color="#0A5A9C" to="/tours">
          <Figure label={l.t('d.tours')} value={n(c.tours)} /><Figure label={l.t('d.completedTours')} value={n(c.completedTours)} /><Figure label={l.t('d.activeTours')} value={n(c.activeTours)} /><Figure label={l.t('d.interventions')} value={n(c.interventions)} />
          <Figure label={l.t('w.records')} value={n(c.waste.records)} /><Figure label={l.t('w.awaiting')} value={n(awaiting)} tone={awaiting ? 'warning' : undefined} /><Figure label={l.t('d.unverified')} value={n(c.unverified)} tone={c.unverified ? 'warning' : undefined} />
          <Figure label={l.t('d.points')} value={n(c.points)} /><Figure label={l.t('d.openSpots')} value={n(c.openSpots)} tone={c.openSpots ? 'danger' : undefined} />
        </Section>
        <Section title={l.t('n.containers')} color="#0A5A9C" to="/containers"><Figure label={l.t('d.registered')} value={n(c.containers)} /><Figure label={l.t('d.qrGenerated')} value={n(c.qrGenerated)} /><Figure label={l.t('d.distributed')} value={n(c.distributed)} /><Figure label={l.t('d.installed')} value={n(c.installed)} /><Figure label={l.e('containerStatus', 'ACTIVE')} value={n(c.active)} />{CONTAINER_STATUSES.filter((k) => ['DAMAGED', 'MISSING', 'MAINTENANCE'].includes(k) && c.byStatus[k]).map((k) => <Figure key={k} label={l.e('containerStatus', k)} value={n(c.byStatus[k])} tone="danger" />)}</Section>
        <Section title={l.e('activity', 'lighting')} color="#F59E0B" to="/lighting"><Figure label={l.t('d.assets')} value={n(li.assets)} /><Figure label={l.e('condition', 'OPERATIONAL')} value={n(li.operational)} /><Figure label={l.e('condition', 'FAULTY')} value={n(li.faulty)} tone={li.faulty ? 'danger' : undefined} /><Figure label={l.e('condition', 'UNVERIFIED')} value={n(li.unverified)} /><Figure label={l.t('d.openRequests')} value={n(li.openRequests)} /><Figure label={l.t('d.repairs')} value={n(li.completedRepairs)} /></Section>
        <Section title={l.e('activity', 'green')} color="#128A34" to="/green"><Figure label={l.t('d.areas')} value={n(g.areas)} /><Figure label={l.t('d.verifiedArea')} value={n(g.verifiedAreaM2, 0)} unit={l.e('unit', 'm2')} /><Figure label={l.t('d.maintenance')} value={n(g.maintenance)} /><Figure label={l.t('d.irrigations')} value={n(g.irrigation)} /><Figure label={l.t('d.pending')} value={n(g.pending)} /></Section>
        <Section title={l.t('n.fleet')} color="#64748B" to="/fleet"><Figure label={l.t('d.vehicles')} value={n(f.vehicles)} /><Figure label={l.e('vehicleStatus', 'OPERATIONAL')} value={n(f.operational)} /><Figure label={l.e('vehicleStatus', 'MAINTENANCE')} value={n(f.maintenance)} /><Figure label={l.t('d.onTour')} value={n(f.onTour)} /><Figure label={l.t('d.fuel')} value={n(f.fuelLiters)} unit="L" />{GPS_STATUSES.filter((k) => f.gps[k] || k === 'CONNECTED').map((k) => <Figure key={k} label={`GPS: ${l.e('gpsStatus', k)}`} value={n(f.gps[k])} />)}</Section>
        <Section title={l.t('d.sectorsTeams')} color="#063E70" to="/assignments"><Figure label={l.t('d.activeSectors')} value={n(x.active)} /><Figure label={l.t('d.assigned')} value={n(x.assigned)} /><Figure label={l.t('d.unassigned')} value={n(x.unassigned)} tone={x.unassigned ? 'warning' : undefined} />{ACTIVITIES.map((a) => <Figure key={a} label={`${l.t('d.teams')}: ${l.e('activity', a)}`} value={n(x.teams[a])} />)}<Figure label={l.t('d.openOrders')} value={n(x.openOrders)} /><Figure label={l.t('d.overdue')} value={n(x.overdue)} tone={x.overdue ? 'danger' : undefined} /></Section>
    </div>
  </>;
}
function AlertList({ items }: { items: ReturnType<typeof alerts> }) {
  const l = useL();
  if (!items.length) return <p className="flex items-center gap-2 py-4 text-sm text-ink-600 dark:text-ink-300"><CheckCircle2 className="h-4 w-4 text-success-500" />{l.t('d.noAlerts')}</p>;
  return <ul className="divide-y divide-ink-100 dark:divide-ink-800">{items.map((a) => <li key={a.id}><Link to={a.to} className="flex gap-2.5 py-2.5 text-sm hover:bg-ink-50 dark:hover:bg-ink-800/50"><AlertTriangle className={cn('mt-0.5 h-4 w-4 shrink-0', a.level === 'critical' ? 'text-danger-600' : a.level === 'warning' ? 'text-warning-600' : 'text-brand-500')} /><span className="min-w-0"><span className="block font-medium">{l.e('alert', a.kind)}</span><span className="block break-words text-ink-600 dark:text-ink-300" dir="auto">{a.label}</span><span className="text-xs text-ink-500">{l.date(a.since.slice(0, 10))}</span></span></Link></li>)}</ul>;
}
export function Alerts() { const l = useL(); const s = useData(); return <><PageHeader title={l.t('n.alerts')} subtitle={l.t('d.alertsSub')} /><div className="card max-w-3xl px-4"><AlertList items={alerts(s, new Date())} /></div></>; }

export function PerformancePage() {
  const l = useL(); const s = useData(); const { today, period, picker } = usePeriod(); const [by, setBy] = useState<'sector' | 'team'>('sector');
  type R = Performance & { id: string; label: string; extra: string };
  const rows: R[] = by === 'sector' ? s.sectors.filter((x) => x.status !== 'SUPERSEDED').map((x) => ({ id: x.id, label: `${x.code} · ${l.name(x)}`, extra: l.name(s.communes.find((c) => c.id === x.communeId)), ...sectorPerformance(s, x, today, period) })) : s.teams.map((t) => ({ id: t.id, label: `${t.code} · ${l.name(t)}`, extra: l.e('activity', t.activity), ...teamPerformance(s, t, today, period) }));
  const col = (key: keyof Performance, k: TranslationKey) => ({ key, header: l.t(k), align: 'end' as const, sortable: true, render: (r: R) => <span className="tabular-nums">{l.num(r[key])}</span>, exportValue: (r: R) => r[key] ?? '' });
  return <><PageHeader title={l.t('n.performance')} subtitle={l.t('d.perfSub')} />{picker}<Tabs value={by} onChange={setBy} items={[{ id: 'sector', label: l.t('n.sectors'), count: s.sectors.filter((x) => x.status !== 'SUPERSEDED').length }, { id: 'team', label: l.t('d.teams'), count: s.teams.length }]} />
    <EnterpriseDataTable<R> key={by} rows={rows} rowKey={(r) => r.id} selectable={false} exportName={`performance-${by}`} columns={[{ key: 'label', header: by === 'sector' ? l.t('of.sectorId') : l.t('of.teamId'), sortable: true }, { key: 'extra', header: by === 'sector' ? l.t('of.communeId') : l.t('of.activity') }, col('tours', 'd.tours'), col('toursDone', 'd.completedTours'), col('tonnes', 'd.tonnes'), col('interventions', 'd.interventions'), col('verified', 'd.verified'), col('rejected', 'd.rejected'), col('openOrders', 'd.openOrders'), col('overdue', 'd.overdue')]} /></>;
}
