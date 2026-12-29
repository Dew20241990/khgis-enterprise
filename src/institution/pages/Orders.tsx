import { useState } from 'react';
import { Plus } from 'lucide-react';
import { EnterpriseDataTable, Modal, PageHeader } from '@/components/ui';
import { isOpenOrder, localDay } from '@/ops/domain/rules';
import { isOverdue } from '@/ops/domain/metrics';
import { OPERATION_TYPES, ORDER_ACTIVITIES, TARGET_COLLECTION, type MaintenancePlan, type OrderActivity, type TargetType, type WorkOrder } from '@/ops/domain/types';
import { api } from '../core/client';
import { useData, usePermission } from '../core/store';
import { Form, type Field, type Values } from '../ui/Form';
import { Btn, Facts, Pill, Tabs, useAct, useL, useRef_ } from '../ui/kit';
import { ServerPhoto } from '../ui/Photo';
import { WorkForm } from './WorkForm';

const PRIORITIES = ['critical', 'high', 'medium', 'low'];
const TARGETS: Record<OrderActivity, TargetType[]> = { cleanliness: ['point', 'container', 'sector'], lighting: ['lighting'], green: ['green'], fleet: ['vehicle', 'equipment'] };
interface Preset { activity?: OrderActivity; targetType?: TargetType; targetId?: string | null }
function useTargetFields(): Field[] {
  const l = useL();
  const only = <T,>(f: T) => f as unknown as Field['show'];
  const op = (a: OrderActivity): Field => ({ key: 'opType', kind: 'enum', enumName: 'opType', options: OPERATION_TYPES[a], required: true, show: only((v: Values) => v.activity === a) });
  const type = (a: OrderActivity): Field => ({ key: 'targetType', kind: 'enum', choices: TARGETS[a].map((x) => ({ value: x, label: l.e('targetType', x) })), required: true, show: only((v: Values) => v.activity === a) });
  const target = (x: TargetType): Field => ({ key: 'targetId', kind: 'ref', coll: TARGET_COLLECTION[x], required: true, show: only((v: Values) => v.targetType === x && TARGETS[v.activity as OrderActivity]?.includes(x)) });
  return [{ key: 'activity', kind: 'enum', enumName: 'activity', options: ORDER_ACTIVITIES, required: true }, ...ORDER_ACTIVITIES.map(op), ...ORDER_ACTIVITIES.map(type), ...(Object.keys(TARGET_COLLECTION) as TargetType[]).map(target)];
}
export function OrderForm({ open, onClose, preset }: { open: boolean; onClose: () => void; preset?: Preset }) {
  const l = useL(); const { act } = useAct(); const base = useTargetFields(); const locked = !!preset?.targetId;
  const fields: Field[] = [...(locked ? base.filter((f) => f.key === 'opType') : base), { key: 'priority', kind: 'enum', enumName: 'priority', options: PRIORITIES, required: true }, { key: 'title', kind: 'text', required: true }, { key: 'description', kind: 'textarea' }];
  return <Modal open={open} onClose={onClose} title={l.t('o.report')} size="lg">{open && <Form fields={fields} initial={{ priority: 'medium', ...preset }} submitLabel={l.t('o.sendReport')} onCancel={onClose} onSubmit={async (v) => { if (await act(() => api.post('/orders', { ...(locked ? preset : {}), ...v }), 'o.reported')) onClose(); }} />}</Modal>;
}
export default function Orders() {
  const l = useL(); const s = useData(); const ref = useRef_(); const today = localDay(new Date()); const canReport = usePermission('order.report'); const [tab, setTab] = useState<'open' | 'verify' | 'done' | 'plans'>('open'); const [id, setId] = useState<string | null>(null); const [report, setReport] = useState(false);
  const sets = { open: s.workOrders.filter((o) => isOpenOrder(o) && !['REPORTED', 'SUBMITTED'].includes(o.status)), verify: s.workOrders.filter((o) => ['REPORTED', 'SUBMITTED', 'VERIFIED'].includes(o.status)), done: s.workOrders.filter((o) => ['CLOSED', 'REJECTED', 'CANCELLED'].includes(o.status)) };
  const o = s.workOrders.find((x) => x.id === id);
  return <>
    <PageHeader title={l.t('n.orders')} subtitle={l.t('o.subtitle')} actions={canReport && <Btn kind="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setReport(true)}>{l.t('o.report')}</Btn>} />
    <Tabs value={tab} onChange={setTab} items={[{ id: 'open', label: l.t('o.tab.open'), count: sets.open.length }, { id: 'verify', label: l.t('o.tab.verify'), count: sets.verify.length }, { id: 'done', label: l.t('o.tab.done'), count: sets.done.length }, { id: 'plans', label: l.t('oe.entity.plans'), count: s.plans.length }]} />
    {tab === 'plans' ? <Plans /> : <EnterpriseDataTable<WorkOrder> key={tab} rows={[...sets[tab]].reverse()} rowKey={(x) => x.id} selectable={false} exportName="work-orders" emptyText={l.t('o.empty')} onRowClick={(x) => setId(x.id)} filters={[{ key: 'activity', label: l.t('of.activity'), type: 'select', options: ORDER_ACTIVITIES.map((a) => ({ value: a, label: l.e('activity', a) })) }]}
      columns={[{ key: 'ref', header: l.t('of.ref'), sortable: true, render: (x) => <span dir="ltr" className="whitespace-nowrap font-medium">{x.ref}</span> }, { key: 'title', header: l.t('of.title') }, { key: 'activity', header: l.t('of.activity'), render: (x) => l.e('activity', x.activity), exportValue: (x) => l.e('activity', x.activity) }, { key: 'targetId', header: l.t('of.targetId'), render: (x) => ref(TARGET_COLLECTION[x.targetType], x.targetId), exportValue: (x) => ref(TARGET_COLLECTION[x.targetType], x.targetId) }, { key: 'priority', header: l.t('of.priority'), render: (x) => <Pill group="priority" code={x.priority} />, exportValue: (x) => l.e('priority', x.priority) }, { key: 'dueDate', header: l.t('of.dueDate'), sortable: true, render: (x) => <span className={isOverdue(x, today) ? 'font-semibold text-danger-600' : ''}>{l.date(x.dueDate)}</span> }, { key: 'teamId', header: l.t('of.teamId'), render: (x) => ref('teams', x.teamId), exportValue: (x) => ref('teams', x.teamId) }, { key: 'status', header: l.t('of.status'), render: (x) => <Pill group="orderStatus" code={x.status} />, exportValue: (x) => l.e('orderStatus', x.status) }]} />}
    {o && <OrderDialog o={o} onClose={() => setId(null)} />}<OrderForm open={report} onClose={() => setReport(false)} />
  </>;
}
export function OrderDialog({ o, onClose }: { o: WorkOrder; onClose: () => void }) {
  const l = useL(); const s = useData(); const ref = useRef_(); const { act, busy } = useAct(); const verify = usePermission('order.verify'); const manage = usePermission('order.manage'); const execute = usePermission('order.execute'); const [mode, setMode] = useState<'issue' | 'assign' | 'work' | 'reject' | 'cancel' | null>(null);
  const x = s.interventions.find((i) => i.id === o.interventionId); const step = async (path: string, body?: unknown) => { if (await act(() => api.post(`/orders/${o.id}/${path}`, body))) setMode(null); }; const reason: Field[] = [{ key: 'reason', kind: 'textarea', required: true }];
  const footer = mode ? undefined : <>
    {verify && o.status === 'REPORTED' && <><Btn kind="ghost" onClick={() => setMode('reject')}>{l.t('c.reject')}</Btn><Btn kind="primary" busy={busy} onClick={() => void step('validate', { accept: true })}>{l.t('o.validate')}</Btn></>}
    {manage && ['VALIDATED', 'ORDERED', 'ASSIGNED', 'IN_PROGRESS'].includes(o.status) && <Btn kind="ghost" onClick={() => setMode('cancel')}>{l.t('c.cancelIt')}</Btn>}
    {manage && o.status === 'VALIDATED' && <Btn kind="primary" onClick={() => setMode('issue')}>{l.t('o.issue')}</Btn>}{manage && ['ORDERED', 'ASSIGNED'].includes(o.status) && <Btn kind={o.status === 'ORDERED' ? 'primary' : 'outline'} onClick={() => setMode('assign')}>{l.t('o.assign')}</Btn>}
    {execute && o.status === 'ASSIGNED' && <Btn kind="primary" busy={busy} onClick={() => void step('start')}>{l.t('o.start')}</Btn>}{execute && o.status === 'IN_PROGRESS' && <Btn kind="primary" onClick={() => setMode('work')}>{l.t('o.submit')}</Btn>}
    {verify && o.status === 'SUBMITTED' && <><Btn onClick={() => setMode('reject')}>{l.t('t.return')}</Btn><Btn kind="primary" busy={busy} onClick={() => void step('verify', { accept: true })}>{l.t('c.verify')}</Btn></>}{verify && o.status === 'VERIFIED' && <Btn kind="primary" busy={busy} onClick={() => void step('close')}>{l.t('t.close')}</Btn>}
  </>;
  return <Modal open onClose={onClose} title={`${o.ref} · ${o.title}`} subtitle={l.e('orderStatus', o.status)} size="lg" footer={footer}>
    {mode === 'issue' && <Form fields={[{ key: 'priority', kind: 'enum', enumName: 'priority', options: PRIORITIES, required: true }, { key: 'dueDate', kind: 'date', required: true }]} initial={{ priority: o.priority, dueDate: o.dueDate ?? localDay(new Date(Date.now() + 864e5)) }} onCancel={() => setMode(null)} onSubmit={(v) => step('issue', v)} />}
    {mode === 'assign' && <Form fields={[{ key: 'teamId', kind: 'ref', coll: 'teams', required: true, only: ((t: { activity: string; status: string }) => t.status === 'ACTIVE' && (o.activity === 'fleet' || t.activity === o.activity)) as Field['only'] }, { key: 'employeeId', kind: 'ref', coll: 'employees', only: ((e: { id: string }, v: Values) => s.teams.find((t) => t.id === v.teamId)?.memberIds.includes(e.id)) as Field['only'] }]} initial={{ teamId: o.teamId, employeeId: o.employeeId }} onCancel={() => setMode(null)} onSubmit={(v) => step('assign', v)} />}
    {mode === 'work' && <WorkForm order activity={o.activity} opType={o.opType} target={{ type: o.targetType, id: o.targetId }} path={`/orders/${o.id}/submit`} label={`${o.ref} · ${o.title}`} onDone={() => setMode(null)} />}
    {mode === 'reject' && <Form fields={reason} onCancel={() => setMode(null)} onSubmit={(v) => step(o.status === 'REPORTED' ? 'validate' : 'verify', { accept: false, reason: v.reason })} />}{mode === 'cancel' && <Form fields={reason} onCancel={() => setMode(null)} onSubmit={(v) => step('cancel', v)} />}
    {!mode && <div className="space-y-5"><Facts items={[[l.t('of.activity'), l.e('activity', o.activity)], [l.t('of.opType'), l.e('opType', o.opType)], [l.t('of.targetId'), ref(TARGET_COLLECTION[o.targetType], o.targetId)], [l.t('of.sectorId'), o.sectorCode || '—'], [l.t('of.priority'), <Pill key="p" group="priority" code={o.priority} />], [l.t('of.dueDate'), l.date(o.dueDate)], [l.t('of.teamId'), ref('teams', o.teamId)], [l.t('of.employeeId'), ref('employees', o.employeeId)], [l.t('of.origin'), l.e('orderOrigin', o.origin)], [l.t('o.createdBy'), `${o.createdBy ?? '—'} · ${l.time(o.createdAt)}`], [l.t('of.partsUsed'), o.partsUsed || '—'], [l.t('of.costDa'), l.num(o.costDa)], [l.t('of.description'), o.description || '—'], ...(o.reason ? [[l.t('of.reason'), o.reason] as [string, string]] : [])]} />
      {x && <div className="grid grid-cols-2 gap-3"><figure><ServerPhoto id={x.beforePhotoId} alt={l.t('f.before')} /><figcaption className="mt-1 text-xs text-ink-500">{l.t('f.before')}</figcaption></figure><figure><ServerPhoto id={x.afterPhotoId} alt={l.t('f.after')} /><figcaption className="mt-1 text-xs text-ink-500">{l.t('f.after')}</figcaption></figure></div>}</div>}
  </Modal>;
}
function Plans() {
  const l = useL(); const s = useData(); const ref = useRef_(); const { act, busy } = useAct(); const manage = usePermission('order.manage'); const [add, setAdd] = useState(false); const base = useTargetFields(); const today = localDay(new Date()); const due = s.plans.filter((p) => p.status === 'ACTIVE' && p.nextDate <= today).length;
  return <>{manage && <div className="mb-3 flex flex-wrap justify-end gap-2"><Btn busy={busy} disabled={!due} onClick={() => void act(() => api.post('/plans/issue-due'))}>{l.t('o.issueDue', { n: due })}</Btn><Btn kind="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdd(true)}>{l.t('o.addPlan')}</Btn></div>}
    <EnterpriseDataTable<MaintenancePlan> rows={s.plans} rowKey={(p) => p.id} selectable={false} exportName="plans" emptyText={l.t('o.noPlan')} columns={[{ key: 'code', header: l.t('of.code') }, { key: 'opType', header: l.t('of.opType'), render: (p) => l.e('opType', p.opType), exportValue: (p) => l.e('opType', p.opType) }, { key: 'targetId', header: l.t('of.targetId'), render: (p) => ref(TARGET_COLLECTION[p.targetType], p.targetId), exportValue: (p) => ref(TARGET_COLLECTION[p.targetType], p.targetId) }, { key: 'everyDays', header: l.t('of.everyDays'), align: 'end' }, { key: 'nextDate', header: l.t('of.nextDate'), sortable: true, render: (p) => l.date(p.nextDate) }, { key: 'status', header: l.t('of.status'), render: (p) => (manage ? <Btn kind="ghost" onClick={() => void act(() => api.post(`/plans/${p.id}/status`, { status: p.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }))}>{l.e('activeStatus', p.status)}</Btn> : l.e('activeStatus', p.status)), exportValue: (p) => l.e('activeStatus', p.status) }]} />
    <Modal open={add} onClose={() => setAdd(false)} title={l.t('o.addPlan')} size="lg"><Form fields={[...base, { key: 'everyDays', kind: 'number', integer: true, min: 1, max: 730, required: true }, { key: 'nextDate', kind: 'date', required: true }, { key: 'priority', kind: 'enum', enumName: 'priority', options: PRIORITIES, required: true }]} initial={{ activity: 'green', priority: 'medium', nextDate: today }} onCancel={() => setAdd(false)} onSubmit={async (v) => { if (await act(() => api.post('/plans', v))) setAdd(false); }} /></Modal></>;
}
