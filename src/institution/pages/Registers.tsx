import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Pencil, Plus, QrCode } from 'lucide-react';
import { EnterpriseDataTable, Modal, PageHeader, type EnterpriseColumn } from '@/components/ui';
import type { TranslationKey } from '@/i18n/translations';
import { inUse } from '@/ops/domain/metrics';
import { isSpot, REGISTRY, type RegistryName } from '@/ops/domain/fields';
import type { Collections, GreenSpace, LightingAsset, State, Vehicle } from '@/ops/domain/types';
import { useVehicleActions, GreenBoundary } from './AssetActions';
import { api } from '../core/client';
import { useData, usePermission, type Permission, type Versioned } from '../core/store';
import { Form, type Field, type Values } from '../ui/Form';
import { Btn, Facts, Pill, Tabs, useAct, useL, useRef_ } from '../ui/kit';
import { OrderForm } from './Orders';

type Rec<N extends RegistryName> = Versioned<Collections[N]>;
interface Props<N extends RegistryName> { name: N; title: TranslationKey; subtitle?: TranslationKey; columns: EnterpriseColumn<Rec<N>>[]; rows?: Rec<N>[]; initial?: Values; actions?: (r: Rec<N>) => ReactNode; facts?: (r: Rec<N>) => [string, ReactNode][]; above?: ReactNode; bare?: boolean }

/** One register: list, detail, creation and correction. The form fields come from the shared register definition. */
function Register<N extends RegistryName>({ name, title, subtitle, columns, rows, initial, actions, facts, above, bare }: Props<N>) {
  const l = useL(); const data = useData(); const ref = useRef_(); const spec = REGISTRY[name]; const manage = usePermission(spec.permission as Permission); const { act } = useAct(); const accounts = usePermission('user.manage');
  const [edit, setEdit] = useState<Rec<N> | 'new' | null>(null); const [openId, setOpenId] = useState<string | null>(null);
  const [old, setOld] = useState(false); const every = rows ?? ((data as State)[name] as unknown as Rec<N>[]); const archived = every.filter((r) => !inUse(r)).length; const list = every.filter((r) => inUse(r) !== old); const open = ((data as State)[name] as unknown as Rec<N>[]).find((r) => r.id === openId) ?? null;
  // Linking an account decides who may approve what: only those who manage accounts see that field.
  const fields = (spec.fields as readonly Field[]).filter((f) => f.kind !== 'photos' && (f.key !== 'username' || accounts));
  const keep = (r: Rec<N>): Values => { const o: Values = {}; for (const f of spec.fields as readonly Field[]) if (f.kind === 'location') { const x = r as unknown as Values; o.lat = x.lat; o.lng = x.lng; o.locationSource = x.locationSource; } else if (f.kind !== 'photos') o[f.key] = (r as unknown as Values)[f.key]; if (name === 'lighting') o.streetId = (r as unknown as Values).streetId; return o; };
  const save = async (v: Values) => { const base = edit === 'new' || !edit ? {} : keep(edit); const ok = await act(() => (edit === 'new' ? api.post(`/${name}`, v) : api.put(`/${name}/${(edit as Rec<N>).id}`, { ...base, ...v, version: (edit as Rec<N>).version }))); if (ok) setEdit(null); };
  const show = (f: Field, r: Values): ReactNode => { const v = r[f.key]; switch (f.kind) { case 'enum': return <Pill group={f.enumName ?? ''} code={v as string} />; case 'ref': return ref(f.coll!, v as string); case 'refs': return l.list((v as string[]).map((id) => ref(f.coll!, id))) || '—'; case 'commune': return ref('communes', v as string); case 'date': return l.date(v as string); case 'number': return l.num(v as number); case 'location': return r.lat === null ? '—' : <span dir="ltr">{Number(r.lat).toFixed(6)}, {Number(r.lng).toFixed(6)} <span className="text-ink-500">({l.e('locationSource', r.locationSource as string)})</span></span>; default: return (v as string) || '—'; } };
  const add = manage && <Btn kind="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit('new')}>{l.t('c.add')}</Btn>;
  return <>
    {bare ? <div className="mb-3 flex justify-end">{add}</div> : <PageHeader title={l.t(title)} subtitle={subtitle && l.t(subtitle)} actions={add} />}
    {above}
    {archived > 0 && <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={old} onChange={(e) => setOld(e.target.checked)} />{l.t('m.archivedOnly', { n: archived })}</label>}
    <EnterpriseDataTable<Rec<N>> key={name} rows={list} rowKey={(r) => r.id} columns={columns} selectable={false} exportName={name} onRowClick={(r) => setOpenId(r.id)} emptyText={l.t('c.emptyRegister')} />
    <Modal open={!!open && !edit} onClose={() => setOpenId(null)} title={open ? [open.code, 'nameAr' in open ? l.name(open as never) : ''].filter(Boolean).join(' · ') : ''} size="lg" footer={open && <>{actions?.(open)}{manage && inUse(open) && <Btn icon={<Pencil className="h-4 w-4" />} onClick={() => setEdit(open)}>{l.t('edit')}</Btn>}</>}>
      {open && <Facts items={[...(facts?.(open) ?? []), ...fields.filter((f) => f.key !== 'code').map((f): [string, ReactNode] => [l.t(`of.${f.key}` as TranslationKey), show(f, open as unknown as Values)])]} />}
    </Modal>
    <Modal open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? l.t('c.add') : l.t('edit')} size="lg">{edit && <Form fields={fields} initial={edit === 'new' ? { status: (spec.defaults as Values).status, irrigation: 'none', ...initial } : keep(edit)} onSubmit={save} onCancel={() => setEdit(null)} />}</Modal>
  </>;
}
function useCols() {
  const l = useL(); const ref = useRef_();
  return {
    code: { key: 'code', header: l.t('of.code'), sortable: true, render: (r: { code: string }) => <span dir="ltr" className="whitespace-nowrap font-medium">{r.code}</span> },
    name: { key: 'nameAr', header: l.t('of.name'), sortable: true, render: (r: { nameAr: string; nameFr: string }) => l.name(r), exportValue: (r: { nameAr: string; nameFr: string }) => l.name(r) },
    en: (key: string, group: string) => ({ key, header: l.t(`of.${key}` as TranslationKey), sortable: true, render: (r: object) => <Pill group={group} code={(r as Values)[key] as string} />, exportValue: (r: object) => l.e(group, (r as Values)[key] as string) }),
    ref: (key: string, coll: 'sectors' | 'teams' | 'employees' | 'communes') => ({ key, header: l.t(`of.${key}` as TranslationKey), sortable: true, render: (r: object) => ref(coll, (r as Values)[key] as string), exportValue: (r: object) => ref(coll, (r as Values)[key] as string) }),
    text: (key: string) => ({ key, header: l.t(`of.${key}` as TranslationKey), sortable: true, render: (r: object) => String((r as Values)[key] ?? '') || '—' }),
  };
}
export function Points() {
  const l = useL(); const c = useCols(); const data = useData(); const [q, setQ] = useSearchParams(); const tab = q.get('t') === 'spots' ? 'spots' : 'all'; const [report, setReport] = useState<string | null>(null); const canReport = usePermission('order.report');
  const spots = data.points.filter((p) => isSpot(p.type));
  return <><Register name="points" title="n.points" subtitle="r.pointsSub" rows={tab === 'spots' ? spots : data.points} initial={{ type: tab === 'spots' ? 'black_spot' : 'public_point' }} above={<Tabs value={tab} onChange={(v) => setQ(v === 'spots' ? { t: 'spots' } : {})} items={[{ id: 'all', label: l.t('c.all'), count: data.points.length }, { id: 'spots', label: l.t('r.spots'), count: spots.length }]} />}
    columns={[c.code, c.name, c.en('type', 'pointType'), ...(tab === 'spots' ? [c.en('spotState', 'spotState')] : []), c.ref('communeId', 'communes'), c.ref('sectorId', 'sectors'), c.en('status', 'activeStatus')]} facts={(p) => (p.spotState ? [[l.t('of.spotState'), <Pill key="s" group="spotState" code={p.spotState} />]] : [])}
    actions={(p) => canReport && <Btn onClick={() => setReport(p.id)}>{l.t('o.report')}</Btn>} />
    <OrderForm open={!!report} onClose={() => setReport(null)} preset={{ activity: 'cleanliness', targetType: 'point', targetId: report }} /></>;
}
export function Lighting() {
  const l = useL(); const c = useCols(); const [report, setReport] = useState<string | null>(null); const canReport = usePermission('order.report');
  return <><Register name="lighting" title="n.lighting" subtitle="r.lightingSub" columns={[c.code, c.text('poleRef'), c.text('lampRef'), c.en('lampTech', 'lampTech'), c.en('condition', 'condition'), c.ref('communeId', 'communes'), c.ref('sectorId', 'sectors')]} facts={(r: Versioned<LightingAsset>) => [[l.t('of.condition'), <Pill key="c" group="condition" code={r.condition} />], [l.t('r.verifiedAt'), l.time(r.conditionVerifiedAt)]]}
    actions={(r) => <><Link className="btn-outline" to="/containers?tab=labels&type=lighting"><QrCode className="h-4 w-4" />{l.t('k.labels')}</Link>{canReport && <Btn onClick={() => setReport(r.id)}>{l.t('o.reportFault')}</Btn>}</>} />
    <OrderForm open={!!report} onClose={() => setReport(null)} preset={{ activity: 'lighting', targetType: 'lighting', targetId: report }} /></>;
}
export function Green() {
  const l = useL(); const c = useCols(); const [report, setReport] = useState<string | null>(null); const [area, setArea] = useState<GreenSpace | null>(null); const canReport = usePermission('order.report'); const manage = usePermission('asset.manage');
  return <><Register name="green" title="n.green" subtitle="r.greenSub" columns={[c.code, c.name, c.en('type', 'greenType'), c.en('condition', 'condition'), { key: 'areaM2', header: l.t('of.areaM2'), align: 'end' as const, sortable: true, render: (r) => l.num(r.areaM2, 0) }, c.ref('communeId', 'communes'), c.ref('sectorId', 'sectors')]} facts={(r) => [[l.t('of.condition'), <Pill key="c" group="condition" code={r.condition} />], [l.t('of.areaM2'), r.areaM2 === null ? l.t('r.noBoundary') : l.num(r.areaM2, 0)]]}
    actions={(r) => <>{manage && <Btn onClick={() => setArea(r)}>{l.t('r.drawBoundary')}</Btn>}{canReport && <Btn onClick={() => setReport(r.id)}>{l.t('o.report')}</Btn>}</>} />
    <OrderForm open={!!report} onClose={() => setReport(null)} preset={{ activity: 'green', targetType: 'green', targetId: report }} />{area && <GreenBoundary space={area} onClose={() => setArea(null)} />}</>;
}
export function People() {
  const l = useL(); const c = useCols(); const s = useData(); const [tab, setTab] = useState<'employees' | 'teams'>('employees');
  return <><PageHeader title={l.t('n.people')} subtitle={l.t('r.peopleSub')} /><Tabs value={tab} onChange={setTab} items={[{ id: 'employees', label: l.t('oe.entity.employees'), count: s.employees.length }, { id: 'teams', label: l.t('oe.entity.teams'), count: s.teams.length }]} />
    {tab === 'employees' ? <Register bare name="employees" title="oe.entity.employees" columns={[c.code, c.name, c.en('function', 'employeeFunction'), c.text('phone'), c.text('username'), c.en('status', 'activeStatus')]} /> : <Register bare name="teams" title="oe.entity.teams" columns={[c.code, c.name, c.en('activity', 'activity'), c.ref('leaderId', 'employees'), { key: 'memberIds', header: l.t('of.memberIds'), align: 'end' as const, render: (r) => l.num(r.memberIds.length), exportValue: (r) => r.memberIds.length }, c.en('status', 'activeStatus')]} />}</>;
}
export function Fleet() {
  const l = useL(); const c = useCols(); const [report, setReport] = useState<string | null>(null); const canReport = usePermission('order.report'); const { buttons, dialogs, last } = useVehicleActions();
  return <><Register name="vehicles" title="n.fleet" subtitle="r.fleetSub" columns={[c.code, c.text('registration'), c.en('type', 'vehicleType'), c.en('status', 'vehicleStatus'), c.ref('driverId', 'employees'), c.ref('teamId', 'teams'), c.en('gpsStatus', 'gpsStatus')]} facts={(v: Versioned<Vehicle>) => [[l.t('of.gpsStatus'), <Pill key="g" group="gpsStatus" code={v.gpsStatus} />], [l.t('v.lastPosition'), last(v.id)]]}
    actions={(v) => <>{buttons(v)}{canReport && <Btn onClick={() => setReport(v.id)}>{l.t('v.maintenance')}</Btn>}</>} />{dialogs}
    <OrderForm open={!!report} onClose={() => setReport(null)} preset={{ activity: 'fleet', targetType: 'vehicle', targetId: report }} /></>;
}
export function Equipment() { const l = useL(); const c = useCols(); return <Register name="equipment" title="n.equipment" columns={[c.code, c.name, c.en('category', 'equipmentCategory'), { key: 'quantity', header: l.t('of.quantity'), align: 'end' as const, sortable: true, render: (r) => l.num(r.quantity) }, c.ref('teamId', 'teams'), c.en('status', 'equipmentStatus')]} />; }
