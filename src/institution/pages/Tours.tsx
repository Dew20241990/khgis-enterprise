import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { EnterpriseDataTable, Modal, PageHeader } from '@/components/ui';
import { TOUR_STATUSES, type CollectionTour } from '@/ops/domain/types';
import { localDay } from '@/ops/domain/rules';
import { tourTonnage } from '@/ops/domain/metrics';
import { api } from '../core/client';
import { useData, usePermission, type Data } from '../core/store';
import { Form, type Field, type Values } from '../ui/Form';
import { Btn, Pill, Tabs, useAct, useL, useRef_, type L } from '../ui/kit';

// eslint-disable-next-line react-refresh/only-export-components
export const planFields = (s: Data, l: L): Field[] => [
  { key: 'date', kind: 'date', required: true }, { key: 'plannedDeparture', kind: 'time', required: true }, { key: 'sectorId', kind: 'ref', coll: 'sectors', required: true, only: ((s: { status: string }) => s.status === 'ACTIVE') as Field['only'] },
  { key: 'wasteType', kind: 'enum', choices: s.wasteCategories.filter((c) => c.status === 'ACTIVE').map((c) => ({ value: c.code, label: l.name(c) })), required: true }, { key: 'destination', kind: 'text' }, { key: 'routeId', kind: 'ref', coll: 'routes', only: ((r: { sectorId: string | null }, v: Values) => !r.sectorId || !v.sectorId || r.sectorId === v.sectorId) as Field['only'] }, { key: 'pointIds', kind: 'refs', coll: 'points', only: ((p: { status: string; sectorId: string }, v: Values) => p.status === 'ACTIVE' && p.sectorId === v.sectorId) as Field['only'] }, { key: 'notes', kind: 'textarea' },
];
export default function Tours() {
  const l = useL(); const s = useData(); const ref = useRef_(); const go = useNavigate(); const { act } = useAct(); const manage = usePermission('tour.manage'); const [tab, setTab] = useState<'today' | 'open' | 'verify' | 'all'>('today'); const [plan, setPlan] = useState(false); const today = localDay(new Date());
  const sets = useMemo(() => ({ today: s.tours.filter((t) => t.date === today), open: s.tours.filter((t) => ['PLANNED', 'ASSIGNED', 'IN_PROGRESS'].includes(t.status)), verify: s.tours.filter((t) => t.status === 'COMPLETED'), all: s.tours }), [s.tours, today]);
  return <>
    <PageHeader title={l.t('n.tours')} subtitle={l.t('t.subtitle')} actions={manage && <Btn kind="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setPlan(true)}>{l.t('t.plan')}</Btn>} />
    <Tabs value={tab} onChange={setTab} items={(['today', 'open', 'verify', 'all'] as const).map((id) => ({ id, label: l.t(`t.tab.${id}`), count: sets[id].length }))} />
    <EnterpriseDataTable<CollectionTour> rows={[...sets[tab]].reverse()} rowKey={(t) => t.id} selectable={false} exportName="tours" emptyText={l.t('t.empty')} onRowClick={(t) => go(`/tours/${t.id}`)}
      filters={[{ key: 'status', label: l.t('of.status'), type: 'select', options: TOUR_STATUSES.map((x) => ({ value: x, label: l.e('tourStatus', x) })) }]}
      columns={[{ key: 'ref', header: l.t('of.ref'), sortable: true, render: (t) => <span dir="ltr" className="whitespace-nowrap font-medium">{t.ref}</span> }, { key: 'date', header: l.t('of.date'), sortable: true, render: (t) => l.date(t.date) }, { key: 'plannedDeparture', header: l.t('of.plannedDeparture'), render: (t) => <span dir="ltr">{t.plannedDeparture}</span> }, { key: 'sectorId', header: l.t('of.sectorId'), render: (t) => ref('sectors', t.sectorId), exportValue: (t) => t.sectorCode }, { key: 'vehicleId', header: l.t('of.vehicleId'), render: (t) => ref('vehicles', t.vehicleId), exportValue: (t) => ref('vehicles', t.vehicleId) }, { key: 'driverId', header: l.t('of.driverId'), render: (t) => ref('employees', t.driverId), exportValue: (t) => ref('employees', t.driverId) },
        { key: 'tonnes', header: l.t('d.tonnes'), align: 'end', render: (t) => { const q = tourTonnage(s.waste, t.id); return q === null ? '—' : l.num(q, 3); }, exportValue: (t) => tourTonnage(s.waste, t.id) ?? '' }, { key: 'status', header: l.t('of.status'), sortable: true, render: (t) => <Pill group="tourStatus" code={t.status} />, exportValue: (t) => l.e('tourStatus', t.status) }]} />
    <Modal open={plan} onClose={() => setPlan(false)} title={l.t('t.plan')} size="lg"><Form fields={planFields(s, l)} initial={{ date: today, plannedDeparture: '06:00', wasteType: 'household' }} onCancel={() => setPlan(false)} onSubmit={async (v) => { let id = ''; if (await act(async () => { id = (await api.post<{ id: string }>('/tours', v)).id; })) { setPlan(false); go(`/tours/${id}`); } }} /></Modal>
  </>;
}
