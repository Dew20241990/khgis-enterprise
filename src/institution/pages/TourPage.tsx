import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, Ban, Check, CheckCheck, Flag, Lock, MapPin, Play, Scale, Undo2, UserPlus } from 'lucide-react';
import { CircleMarker, Tooltip } from 'react-leaflet';
import { Modal, PageHeader } from '@/components/ui';
import { cn } from '@/lib/cn';
import { localDay, responsibleAssignment } from '@/ops/domain/rules';
import type { CollectionTour, Intervention } from '@/ops/domain/types';
import { api } from '../core/client';
import { useData, usePermission } from '../core/store';
import { Form, type Field, type Values } from '../ui/Form';
import { AreaShape, BaseMap, rings } from '../ui/Map';
import { Btn, Facts, Pill, useAct, useL, useRef_ } from '../ui/kit';
import { ServerPhoto } from '../ui/Photo';
import { WorkForm } from './WorkForm';

const STEPS = ['PLANNED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'VERIFIED', 'CLOSED'] as const;
type Dialog = 'assign' | 'stop' | 'waste' | 'incident' | 'cancel' | 'return' | null;
export default function TourPage() {
  const { id } = useParams(); const s = useData(); const l = useL(); const t = s.tours.find((x) => x.id === id);
  return t ? <Tour t={t} /> : <p className="card p-6 text-sm">{l.t('oerr.NOT_FOUND')} <Link className="text-brand-700 underline" to="/tours">{l.t('n.tours')}</Link></p>;
}
function Tour({ t }: { t: CollectionTour }) {
  const l = useL(); const s = useData(); const ref = useRef_(); const { act, busy } = useAct(); const [dialog, setDialog] = useState<Dialog>(null); const [point, setPoint] = useState<string | null>(null);
  const manage = usePermission('tour.manage'); const operate = usePermission('tour.operate'); const verify = usePermission('field.verify'); const weigh = usePermission('waste.record');
  const stops = s.interventions.filter((x) => x.tourId === t.id); const waste = s.waste.filter((w) => w.tourId === t.id); const sector = s.sectors.find((x) => x.id === t.sectorId); const done = new Set(stops.filter((x) => x.status !== 'REJECTED').map((x) => x.targetId));
  const step = (path: string, body?: unknown) => act(() => api.post(`/tours/${t.id}/${path}`, body)); const close = () => { setDialog(null); setPoint(null); };
  const send = async (path: string, body: unknown) => { if (await step(path, body)) close(); };
  const planned = t.pointIds.map((p) => s.points.find((x) => x.id === p)).filter((x) => !!x);
  // The team in charge of the sector on that day is proposed; the planner can change everything.
  const crew = useMemo((): Values => { const a = responsibleAssignment(s.assignments, t.sectorId, 'cleanliness', t.date); const team = s.teams.find((x) => x.id === (t.teamId ?? a?.teamId)); const v = t.vehicleId ?? a?.vehicleId ?? null; return { teamId: team?.id ?? null, vehicleId: v, driverId: t.driverId ?? s.vehicles.find((x) => x.id === v)?.driverId ?? null, leaderId: t.leaderId ?? a?.leaderId ?? team?.leaderId ?? null, memberIds: t.memberIds.length ? t.memberIds : a?.employeeIds ?? team?.memberIds ?? [] }; }, [s, t]);
  const crewFields: Field[] = [{ key: 'teamId', kind: 'ref', coll: 'teams', required: true, only: ((x: { activity: string; status: string }) => x.activity === 'cleanliness' && x.status === 'ACTIVE') as Field['only'] }, { key: 'vehicleId', kind: 'ref', coll: 'vehicles', required: true, only: ((x: { status: string }) => x.status === 'OPERATIONAL') as Field['only'] }, { key: 'driverId', kind: 'ref', coll: 'employees', required: true, only: ((x: { function: string; status: string }) => x.function === 'driver' && x.status === 'ACTIVE') as Field['only'] }, { key: 'leaderId', kind: 'ref', coll: 'employees', required: true, only: ((x: { id: string }, v: Values) => ((v.memberIds as string[]) ?? []).includes(x.id)) as Field['only'] }, { key: 'memberIds', kind: 'refs', coll: 'employees', required: true, only: ((x: { status: string }) => x.status === 'ACTIVE') as Field['only'] }];
  const wasteFields: Field[] = [{ key: 'kind', kind: 'enum', enumName: 'quantityKind', options: ['ESTIMATED', 'MEASURED', 'WEIGHBRIDGE'], required: true, label: 'of.quantityKind' }, { key: 'destination', kind: 'text', required: true }, { key: 'quantity', kind: 'number', min: 0, required: true, show: (v) => v.kind !== 'WEIGHBRIDGE' }, { key: 'unit', kind: 'enum', enumName: 'unit', options: ['t', 'm3'], show: (v) => v.kind !== 'WEIGHBRIDGE' }, { key: 'weighbridgeRef', kind: 'text', required: true, show: (v) => v.kind === 'WEIGHBRIDGE' }, { key: 'grossT', kind: 'number', min: 0, required: true, show: (v) => v.kind === 'WEIGHBRIDGE' }, { key: 'tareT', kind: 'number', min: 0, required: true, show: (v) => v.kind === 'WEIGHBRIDGE' }];
  const reason: Field[] = [{ key: 'reason', kind: 'textarea', required: true }]; const ic = 'h-4 w-4'; const at = STEPS.indexOf(t.status as 'PLANNED');
  const actions: ReactNode = <>
    {operate && t.status === 'ASSIGNED' && <Btn kind="primary" busy={busy} icon={<Play className={ic} />} onClick={() => void step('start')}>{l.t('t.start')}</Btn>}
    {operate && t.status === 'IN_PROGRESS' && <><Btn kind="primary" icon={<MapPin className={ic} />} onClick={() => setDialog('stop')}>{l.t('t.stop')}</Btn><Btn icon={<AlertTriangle className={ic} />} onClick={() => setDialog('incident')}>{l.t('t.incident')}</Btn><Btn busy={busy} icon={<Flag className={ic} />} onClick={() => void step('complete')}>{l.t('t.complete')}</Btn></>}
    {weigh && ['IN_PROGRESS', 'COMPLETED'].includes(t.status) && <Btn icon={<Scale className={ic} />} onClick={() => setDialog('waste')}>{l.t('t.unload')}</Btn>}
    {verify && t.status === 'COMPLETED' && <><Btn kind="primary" busy={busy} icon={<CheckCheck className={ic} />} onClick={() => void step('verify')}>{l.t('c.verify')}</Btn><Btn icon={<Undo2 className={ic} />} onClick={() => setDialog('return')}>{l.t('t.return')}</Btn></>}
    {manage && t.status === 'VERIFIED' && <Btn kind="primary" busy={busy} icon={<Lock className={ic} />} onClick={() => void step('close')}>{l.t('t.close')}</Btn>}
    {manage && ['PLANNED', 'ASSIGNED'].includes(t.status) && <Btn kind={t.status === 'PLANNED' ? 'primary' : 'outline'} icon={<UserPlus className={ic} />} onClick={() => setDialog('assign')}>{l.t('t.assign')}</Btn>}
    {manage && ['PLANNED', 'ASSIGNED', 'IN_PROGRESS'].includes(t.status) && !stops.length && !waste.length && <Btn kind="ghost" icon={<Ban className={ic} />} onClick={() => setDialog('cancel')}>{l.t('c.cancelIt')}</Btn>}
  </>;
  return <>
    <PageHeader title={t.ref} subtitle={`${ref('sectors', t.sectorId)} — ${l.date(t.date)}`} actions={actions} />
    {t.status === 'CANCELLED' ? <p className="card mb-5 p-4 text-sm"><Pill group="tourStatus" code="CANCELLED" /> <span className="ms-2">{t.cancelReason}</span></p> : <ol className="mb-5 flex gap-1 overflow-x-auto pb-1">{STEPS.map((x, i) => <li key={x} aria-current={i === at ? 'step' : undefined} className={cn('flex min-w-[6.5rem] flex-1 items-center gap-2 border-t-4 px-1 pt-2 text-xs font-medium', i < at ? 'border-success-500 text-success-700 dark:text-success-300' : i === at ? 'border-brand-500 text-brand-700 dark:text-brand-300' : 'border-ink-200 text-ink-500 dark:border-ink-700')}>{i < at && <Check className="h-3.5 w-3.5" />}{l.e('tourStatus', x)}</li>)}</ol>}
    {t.returnReason && t.status === 'IN_PROGRESS' && <p role="note" className="mb-5 rounded-xl border border-warning-300 bg-warning-50 px-4 py-3 text-sm text-warning-800 dark:bg-warning-600/10 dark:text-warning-200">{l.t('t.returned')}: {t.returnReason}</p>}
    <div className="grid gap-5 xl:grid-cols-[22rem_minmax(0,1fr)]">
      <div className="space-y-5">
        <section className="card p-4"><h2 className="mb-3 text-sm font-semibold">{l.t('t.details')}</h2><Facts items={[[l.t('of.vehicleId'), ref('vehicles', t.vehicleId)], [l.t('of.driverId'), ref('employees', t.driverId)], [l.t('of.teamId'), ref('teams', t.teamId)], [l.t('of.leaderId'), ref('employees', t.leaderId)], [l.t('of.memberIds'), l.list(t.memberIds.map((m) => ref('employees', m))) || '—'], [l.t('of.plannedDeparture'), <span key="p" dir="ltr">{t.plannedDeparture}</span>], [l.t('of.actualDeparture'), l.time(t.actualDeparture)], [l.t('of.actualReturn'), l.time(t.actualReturn)], [l.t('of.wasteType'), l.e('wasteType', t.wasteType)], [l.t('of.destination'), t.destination || '—'], [l.t('of.verifiedBy'), t.verifiedBy ?? '—'], [l.t('of.closedBy'), t.closedBy ?? '—'], [l.t('of.notes'), t.notes || '—']]} /></section>
        <section className="card p-4"><h2 className="mb-3 text-sm font-semibold">{l.t('t.unloadings')}</h2>{waste.length ? <ul className="space-y-3 text-sm">{waste.map((w) => <li key={w.id}><p className="font-semibold tabular-nums">{l.num(w.quantity, 3)} {l.e('unit', w.unit)}</p><p className="text-ink-600 dark:text-ink-300">{l.e('quantityKind', w.kind)} · {w.destination}{w.weighbridgeRef && <> · <span dir="ltr">{w.weighbridgeRef} ({l.num(w.grossT, 3)} − {l.num(w.tareT, 3)})</span></>}</p><p className="text-xs text-ink-500">{l.time(w.at)}</p></li>)}</ul> : <p className="text-sm text-ink-500">{l.t('t.noUnloading')}</p>}</section>
        {t.exceptions.length > 0 && <section className="card p-4"><h2 className="mb-3 text-sm font-semibold">{l.t('t.incidents')}</h2><ul className="space-y-3 text-sm">{t.exceptions.map((x) => <li key={x.at}><p className="font-medium">{l.e('exceptionType', x.type)}</p><p>{x.note}</p>{x.toVehicleId && <p className="text-ink-600 dark:text-ink-300">{ref('vehicles', x.fromVehicleId)} ← {ref('vehicles', x.toVehicleId)}</p>}<p className="text-xs text-ink-500">{l.time(x.at)}</p></li>)}</ul></section>}
      </div>
      <div className="min-w-0 space-y-5">
        <BaseMap className="h-80" fit={sector ? rings(sector.geometry).flat(2) : []} signature={t.id}>{sector && <AreaShape geometry={sector.geometry} color="#0A5A9C" />}{planned.filter((p) => p.lat !== null).map((p) => <CircleMarker key={p.id} center={[p.lat!, p.lng!]} radius={7} pathOptions={{ color: done.has(p.id) ? '#128A34' : '#64748B', fillOpacity: 0.8 }}><Tooltip>{p.code} · {l.name(p)}</Tooltip></CircleMarker>)}{stops.filter((x) => x.location.lat !== null).map((x) => <CircleMarker key={x.id} center={[x.location.lat!, x.location.lng!]} radius={5} pathOptions={{ color: '#0A5A9C', fillOpacity: 1 }}><Tooltip>{x.ref}</Tooltip></CircleMarker>)}</BaseMap>
        {planned.length > 0 && <section className="card p-4"><h2 className="mb-3 text-sm font-semibold">{l.t('of.pointIds')} <span className="tabular-nums text-ink-500">{planned.filter((p) => done.has(p.id)).length}/{planned.length}</span></h2><ul className="divide-y divide-ink-100 dark:divide-ink-800">{planned.map((p) => <li key={p.id} className="flex min-h-[2.75rem] items-center justify-between gap-3 text-sm"><span>{p.code} · {l.name(p)}</span>{done.has(p.id) ? <span className="flex items-center gap-1 text-success-700 dark:text-success-300"><Check className={ic} />{l.t('t.recorded')}</span> : operate && t.status === 'IN_PROGRESS' ? <Btn kind="ghost" onClick={() => { setPoint(p.id); setDialog('stop'); }}>{l.t('t.stop')}</Btn> : <span className="text-ink-500">{l.t('t.notRecorded')}</span>}</li>)}</ul></section>}
        <section className="card p-4"><h2 className="mb-3 text-sm font-semibold">{l.t('t.operations')} <span className="tabular-nums text-ink-500">{stops.length}</span></h2>{stops.length ? <ul className="divide-y divide-ink-100 dark:divide-ink-800">{stops.map((x) => <Stop key={x.id} x={x} />)}</ul> : <p className="text-sm text-ink-500">{l.t('t.noOperation')}</p>}</section>
      </div>
    </div>
    <Modal open={dialog === 'assign'} onClose={close} title={l.t('t.assign')} size="lg"><Form fields={crewFields} initial={crew} onCancel={close} onSubmit={(v) => send('assign', v)} /></Modal>
    <Modal open={dialog === 'stop'} onClose={close} title={l.t('t.stop')} subtitle={l.t('t.noQrNeeded')} size="lg">{dialog === 'stop' && <WorkForm activity="cleanliness" path={`/tours/${t.id}/stops`} label={t.ref} target={point ? { type: 'point', id: point } : null} points={s.points.filter((p) => p.status === 'ACTIVE' && !done.has(p.id) && (p.sectorId === t.sectorId || t.pointIds.includes(p.id)))} onDone={close} />}</Modal>
    <Modal open={dialog === 'waste'} onClose={close} title={l.t('t.unload')} subtitle={l.t('t.unloadHelp')}><Form fields={wasteFields} initial={{ kind: 'WEIGHBRIDGE', unit: 't', destination: t.destination }} onCancel={close} onSubmit={(v) => send('waste', v)} /></Modal>
    <Modal open={dialog === 'incident'} onClose={close} title={l.t('t.incident')}><Form fields={[{ key: 'type', kind: 'enum', enumName: 'exceptionType', options: ['breakdown', 'road_blocked', 'weather', 'staff', 'other'], required: true, label: 'of.incidentType' }, { key: 'note', kind: 'textarea', required: true, label: 'of.notes' }, { key: 'replacementVehicleId', kind: 'ref', coll: 'vehicles', only: ((x: { status: string; id: string }) => x.status === 'OPERATIONAL' && x.id !== t.vehicleId) as Field['only'] }]} onCancel={close} onSubmit={(v) => send('incidents', v)} /></Modal>
    <Modal open={dialog === 'cancel'} onClose={close} title={l.t('c.cancelIt')}><Form fields={reason} submitLabel={l.t('c.cancelIt')} onSubmit={(v) => send('cancel', v)} /></Modal>
    <Modal open={dialog === 'return'} onClose={close} title={l.t('t.return')}><Form fields={reason} submitLabel={l.t('t.return')} onSubmit={(v) => send('return', v)} /></Modal>
    {t.status === 'ASSIGNED' && t.date !== localDay(new Date()) && <p className="mt-4 text-xs text-ink-500">{l.t('t.otherDay')}</p>}
  </>;
}
function Stop({ x }: { x: Intervention }) {
  const l = useL(); const ref = useRef_();
  return <li className="flex flex-wrap items-center gap-3 py-3 text-sm"><div className="min-w-0 flex-1"><p className="font-medium">{l.e('opType', x.opType)} · {x.targetId ? ref(x.targetType === 'container' ? 'containers' : 'points', x.targetId) : l.t('t.freeStop')}</p><p className="text-ink-600 dark:text-ink-300">{l.time(x.performedAt)} · {l.e('outcome', x.outcome)} · {l.e('locationSource', x.location.source)}{x.location.accuracyM !== null && ` ±${l.num(x.location.accuracyM, 0)} m`}</p>{x.notes && <p>{x.notes}</p>}</div>{(x.beforePhotoId || x.afterPhotoId) && <div className="grid w-40 grid-cols-2 gap-1.5"><ServerPhoto id={x.beforePhotoId} alt={l.t('f.before')} /><ServerPhoto id={x.afterPhotoId} alt={l.t('f.after')} /></div>}<Pill group="interventionStatus" code={x.status} /></li>;
}
