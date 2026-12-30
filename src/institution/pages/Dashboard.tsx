import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { EnterpriseDataTable, PageHeader } from '@/components/ui';
import { cn } from '@/lib/cn';
import { alerts, cleanlinessMetrics, fleetMetrics, greenMetrics, lightingMetrics, sectorMetrics, sectorPerformance, teamPerformance, type Performance } from '@/ops/domain/metrics';
import { ACTIVITIES, CONTAINER_STATUSES, GPS_STATUSES } from '@/ops/domain/types';
import { localDay } from '@/ops/domain/rules';
import type { TranslationKey } from '@/i18n/translations';
import { useData } from '../core/store';
import { Figure, Tabs, useL } from '../ui/kit';

type Range = 'today' | 'week' | 'month' | 'year';
const START: Record<Range, number> = { today: 0, week: 6, month: 29, year: 364 };
function usePeriod() {
  const l = useL(); const [range, setRange] = useState<Range>('month'); const today = localDay(new Date());
  const from = localDay(new Date(Date.now() - START[range] * 864e5));
  return { today, period: { from, to: today }, picker: <Tabs value={range} onChange={setRange} items={(['today', 'week', 'month', 'year'] as const).map((id) => ({ id, label: l.t(`range.${id}`) }))} /> };
}
function Section({ title, color, to, children }: { title: string; color: string; to: string; children: ReactNode }) {
  return <section className="card overflow-hidden"><h2 className="flex items-center justify-between gap-3 border-b border-ink-100 px-4 py-3 text-sm font-semibold dark:border-ink-800"><Link to={to} className="flex items-center gap-2.5 hover:underline"><span className="h-3 w-3 rounded-full" style={{ background: color }} aria-hidden="true" />{title}</Link></h2><div className="grid grid-cols-2 divide-ink-100 dark:divide-ink-800 sm:grid-cols-3 xl:grid-cols-4">{children}</div></section>;
}
export default function Dashboard() {
  const l = useL(); const s = useData(); const { today, period, picker } = usePeriod(); const n = l.num;
  const c = cleanlinessMetrics(s, period); const li = lightingMetrics(s, period); const g = greenMetrics(s, period); const f = fleetMetrics(s, period); const x = sectorMetrics(s, today); const list = alerts(s, new Date());
  const empty = !s.sectors.length && !s.teams.length;
  return <>
    <PageHeader title={l.t('n.dashboard')} subtitle={l.t('d.subtitle')} />
    {empty && <div className="card mb-5 p-5"><h2 className="font-semibold">{l.t('d.emptyTitle')}</h2><ol className="mt-3 list-decimal space-y-1.5 ps-5 text-sm text-ink-700 dark:text-ink-200">{([['/people', 'd.step1'], ['/fleet', 'd.step2'], ['/sectors', 'd.step3'], ['/assignments', 'd.step4'], ['/tours', 'd.step5']] as const).map(([to, k]) => <li key={to}><Link className="text-brand-700 hover:underline dark:text-brand-300" to={to}>{l.t(k)}</Link></li>)}</ol></div>}
    {picker}
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-5">
        <Section title={l.e('activity', 'cleanliness')} color="#0A5A9C" to="/tours">
          <Figure label={l.t('d.tours')} value={n(c.tours)} /><Figure label={l.t('d.completedTours')} value={n(c.completedTours)} /><Figure label={l.t('d.activeTours')} value={n(c.activeTours)} /><Figure label={l.t('d.interventions')} value={n(c.interventions)} />
          <Figure label={l.t('w.total')} value={c.waste.records ? n(c.waste.tonnes, 3) : '—'} unit={c.waste.records ? l.e('unit', 't') : undefined} /><Figure label={l.t('w.records')} value={n(c.waste.records)} /><Figure label={l.t('w.awaiting')} value={n(c.waste.records - c.waste.approved)} tone={c.waste.records > c.waste.approved ? 'warning' : undefined} /><Figure label={l.t('d.unverified')} value={n(c.unverified)} tone={c.unverified ? 'warning' : undefined} />
          <Figure label={l.t('d.points')} value={n(c.points)} /><Figure label={l.t('d.openSpots')} value={n(c.openSpots)} tone={c.openSpots ? 'danger' : undefined} />
        </Section>
        <Section title={l.t('n.containers')} color="#0A5A9C" to="/containers"><Figure label={l.t('d.registered')} value={n(c.containers)} /><Figure label={l.t('d.qrGenerated')} value={n(c.qrGenerated)} /><Figure label={l.t('d.distributed')} value={n(c.distributed)} /><Figure label={l.t('d.installed')} value={n(c.installed)} /><Figure label={l.e('containerStatus', 'ACTIVE')} value={n(c.active)} />{CONTAINER_STATUSES.filter((k) => ['DAMAGED', 'MISSING', 'MAINTENANCE'].includes(k) && c.byStatus[k]).map((k) => <Figure key={k} label={l.e('containerStatus', k)} value={n(c.byStatus[k])} tone="danger" />)}</Section>
        <div className="grid gap-5 lg:grid-cols-2">
          <Section title={l.e('activity', 'lighting')} color="#F59E0B" to="/lighting"><Figure label={l.t('d.assets')} value={n(li.assets)} /><Figure label={l.e('condition', 'OPERATIONAL')} value={n(li.operational)} /><Figure label={l.e('condition', 'FAULTY')} value={n(li.faulty)} tone={li.faulty ? 'danger' : undefined} /><Figure label={l.e('condition', 'UNVERIFIED')} value={n(li.unverified)} /><Figure label={l.t('d.openRequests')} value={n(li.openRequests)} /><Figure label={l.t('d.repairs')} value={n(li.completedRepairs)} /></Section>
          <Section title={l.e('activity', 'green')} color="#128A34" to="/green"><Figure label={l.t('d.areas')} value={n(g.areas)} /><Figure label={l.t('d.verifiedArea')} value={n(g.verifiedAreaM2, 0)} unit={l.e('unit', 'm2')} /><Figure label={l.t('d.maintenance')} value={n(g.maintenance)} /><Figure label={l.t('d.irrigations')} value={n(g.irrigation)} /><Figure label={l.t('d.pending')} value={n(g.pending)} /></Section>
          <Section title={l.t('n.fleet')} color="#64748B" to="/fleet"><Figure label={l.t('d.vehicles')} value={n(f.vehicles)} /><Figure label={l.e('vehicleStatus', 'OPERATIONAL')} value={n(f.operational)} /><Figure label={l.e('vehicleStatus', 'MAINTENANCE')} value={n(f.maintenance)} /><Figure label={l.t('d.onTour')} value={n(f.onTour)} /><Figure label={l.t('d.fuel')} value={n(f.fuelLiters)} unit="L" />{GPS_STATUSES.filter((k) => f.gps[k] || k === 'CONNECTED').map((k) => <Figure key={k} label={`GPS: ${l.e('gpsStatus', k)}`} value={n(f.gps[k])} />)}</Section>
          <Section title={l.t('d.sectorsTeams')} color="#063E70" to="/assignments"><Figure label={l.t('d.activeSectors')} value={n(x.active)} /><Figure label={l.t('d.assigned')} value={n(x.assigned)} /><Figure label={l.t('d.unassigned')} value={n(x.unassigned)} tone={x.unassigned ? 'warning' : undefined} />{ACTIVITIES.map((a) => <Figure key={a} label={`${l.t('d.teams')}: ${l.e('activity', a)}`} value={n(x.teams[a])} />)}<Figure label={l.t('d.openOrders')} value={n(x.openOrders)} /><Figure label={l.t('d.overdue')} value={n(x.overdue)} tone={x.overdue ? 'danger' : undefined} /></Section>
        </div>
      </div>
      <aside className="card h-fit p-4"><h2 className="mb-2 flex items-center justify-between text-sm font-semibold"><Link to="/alerts" className="hover:underline">{l.t('n.alerts')}</Link><span className="tabular-nums text-ink-500">{list.length}</span></h2><AlertList items={list.slice(0, 8)} /></aside>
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
