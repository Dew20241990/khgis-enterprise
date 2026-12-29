import { useState } from 'react';
import { Plus } from 'lucide-react';
import { EnterpriseDataTable, Modal, PageHeader } from '@/components/ui';
import { localDay } from '@/ops/domain/rules';
import type { FuelRecord } from '@/ops/domain/types';
import { api } from '../core/client';
import { useData, usePermission } from '../core/store';
import { Form } from '../ui/Form';
import { Btn, useAct, useL, useRef_ } from '../ui/kit';
export default function Fuel() {
  const l = useL(); const s = useData(); const ref = useRef_(); const { act } = useAct(); const manage = usePermission('fleet.manage'); const [add, setAdd] = useState(false); const col = (key: 'liters' | 'costDa' | 'odometerKm') => ({ key, header: l.t(`of.${key}`), align: 'end' as const, sortable: true, render: (f: FuelRecord) => l.num(f[key]) });
  return <><PageHeader title={l.t('n.fuel')} actions={manage && <Btn kind="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdd(true)}>{l.t('c.add')}</Btn>} /><EnterpriseDataTable<FuelRecord> rows={[...s.fuel].reverse()} rowKey={(f) => f.id} selectable={false} exportName="fuel" emptyText={l.t('c.emptyRegister')} columns={[{ key: 'date', header: l.t('of.date'), sortable: true, render: (f) => l.date(f.date) }, { key: 'vehicleId', header: l.t('of.vehicleId'), render: (f) => ref('vehicles', f.vehicleId), exportValue: (f) => ref('vehicles', f.vehicleId) }, col('liters'), col('costDa'), col('odometerKm'), { key: 'receiptRef', header: l.t('of.receiptRef') }]} />
    <Modal open={add} onClose={() => setAdd(false)} title={l.t('n.fuel')}><Form fields={[{ key: 'vehicleId', kind: 'ref', coll: 'vehicles', required: true }, { key: 'date', kind: 'date', required: true }, { key: 'liters', kind: 'number', min: 0, required: true }, { key: 'costDa', kind: 'number', min: 0 }, { key: 'odometerKm', kind: 'number', integer: true, min: 0 }, { key: 'receiptRef', kind: 'text' }]} initial={{ date: localDay(new Date()) }} onCancel={() => setAdd(false)} onSubmit={async (v) => { if (await act(() => api.post('/fuel', v))) setAdd(false); }} /></Modal></>;
}
