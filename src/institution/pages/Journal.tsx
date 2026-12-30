import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/ui';
import type { AuditEntry } from '@/ops/domain/types';
import type { TranslationKey } from '@/i18n/translations';
import { loadAudit } from '../core/store';
import { Btn, useL } from '../ui/kit';

const ENTITY: Record<string, string> = { sector_assignments: 'assignments', collection_points: 'points', lighting_assets: 'lighting', green_spaces: 'green', qr_codes: 'qrCodes', collection_tours: 'tours', waste_records: 'waste', weighbridge_records: 'waste', waste_corrections: 'wasteCorrections', waste_categories: 'wasteCategories', unloading_centers: 'centers', work_orders: 'workOrders', maintenance_plans: 'plans', gps_devices: 'gpsDevices', vehicle_positions: 'vehicleLocations', fuel_records: 'fuel', commune_boundaries: 'communeBoundaries', map_assets: 'assets', tracking_sessions: 'trackingSessions', map_layers: 'mapLayers', map_providers: 'mapProviders', feature_quality: 'featureQuality', reference_maps: 'referenceMaps' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/;
const GROUPS = ['containerStatus', 'tourStatus', 'orderStatus', 'interventionStatus', 'vehicleStatus', 'activeStatus', 'condition', 'spotState', 'gpsStatus', 'membership', 'locationSource', 'quantityKind', 'wasteStatus', 'correctionStatus', 'poleCondition'];
export default function Journal() {
  const l = useL(); const [rows, setRows] = useState<AuditEntry[]>([]); const [page, setPage] = useState(1); const [total, setTotal] = useState(0); const [error, setError] = useState<string | null>(null);
  useEffect(() => { let live = true; loadAudit(page).then((r) => { if (live) { setRows(r.items); setTotal(r.total); setError(null); } }, (e) => { if (live) setError(l.error(e)); }); return () => { live = false; }; }, [page, l]);
  const coded = (v: string) => GROUPS.map((g) => l.e(g, v)).find((x) => x !== v) ?? v;
  const field = (k: string) => { const key = `of.${k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())}`; const s = l.t(key as TranslationKey); return s === key ? k : s; };
  const text = (v: unknown) => (typeof v === 'string' && /^[A-Z][A-Z_]+$/.test(v) ? coded(v) : v === null || v === undefined || v === '' ? '∅' : typeof v === 'object' ? JSON.stringify(v) : String(v)); const pages = Math.max(1, Math.ceil(total / 100));
  return <><PageHeader title={l.t('n.journal')} subtitle={l.t('j.subtitle')} />{error && <p role="alert" className="card mb-4 p-4 text-sm text-danger-700">{error}</p>}
    <div tabIndex={0} className="card overflow-x-auto"><table className="w-full min-w-[46rem] text-sm"><thead className="border-b border-ink-200 text-start text-ink-600 dark:border-ink-800 dark:text-ink-300"><tr>{(['j.when', 'j.who', 'j.action', 'j.what', 'j.changes'] as const).map((k) => <th key={k} className="px-4 py-3 text-start font-medium">{l.t(k)}</th>)}</tr></thead><tbody className="divide-y divide-ink-100 dark:divide-ink-800">{rows.map((r) => <tr key={r.id} className="align-top"><td className="whitespace-nowrap px-4 py-2.5">{l.time(r.at)}</td><td className="px-4 py-2.5" dir="ltr">{r.actor}</td><td className="px-4 py-2.5">{l.e('auditAction', r.action)}</td><td className="px-4 py-2.5">{l.e('entity', ENTITY[r.entity] ?? r.entity)} <span dir="ltr">{r.label}</span></td><td className="max-w-md px-4 py-2.5 text-xs text-ink-600 dark:text-ink-300">{Object.entries(r.changes).filter(([k, v]) => !k.endsWith('_at') && !UUID.test(String(v?.to ?? v?.from ?? ''))).slice(0, 5).map(([k, v]) => <p key={k} className="truncate">{field(k)}: {text(v?.from)} {l.locale === 'ar' ? '←' : '→'} {text(v?.to)}</p>)}</td></tr>)}</tbody></table></div>
    <div className="mt-4 flex items-center justify-center gap-3 text-sm"><Btn disabled={page <= 1} onClick={() => setPage(page - 1)}>{l.t('c.previous')}</Btn><span className="tabular-nums">{page} / {pages}</span><Btn disabled={page >= pages} onClick={() => setPage(page + 1)}>{l.t('c.next')}</Btn></div></>;
}
