import { useState } from 'react';
import { Modal } from '@/components/ui';
import { toast } from '@/components/ui/toastStore';
import type { WasteRecord } from '@/ops/domain/types';
import { ApiError, api } from '../core/client';
import { change, useData, type Data } from '../core/store';
import { Form, type Field, type Values } from '../ui/Form';
import { Btn, useL, type L } from '../ui/kit';

/** The institution's day and time, whatever the device's zone. */
const local = (iso: string) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map((x) => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }; };
const free = (v: Values) => !v.tourId;
const fields = (s: Data, l: L, withTour: boolean, w?: WasteRecord): Field[] => [
  ...(withTour ? [{ key: 'tourId', kind: 'enum', choices: s.tours.filter((t) => t.id === w?.tourId || ['IN_PROGRESS', 'COMPLETED', 'VERIFIED'].includes(t.status)).reverse().map((t) => ({ value: t.id, label: `${t.ref} · ${l.date(t.date)} · ${t.sectorCode}` })) } as Field] : []),
  { key: 'date', kind: 'date', required: true }, { key: 'time', kind: 'time', required: true }, { key: 'quantity', kind: 'number', min: 0, required: true }, { key: 'unit', kind: 'enum', enumName: 'unit', options: ['kg', 't'], required: true },
  { key: 'categoryId', kind: 'enum', required: true, choices: s.wasteCategories.filter((c) => c.status === 'ACTIVE' || c.id === w?.categoryId).sort((a, b) => a.position - b.position).map((c) => ({ value: c.id, label: l.name(c) })) },
  { key: 'centerId', kind: 'ref', coll: 'centers', required: true, only: ((c: { status: string }) => c.status === 'ACTIVE') as Field['only'] },
  ...(withTour ? [{ key: 'vehicleId', kind: 'ref', coll: 'vehicles', required: true, show: free }, { key: 'driverId', kind: 'ref', coll: 'employees', only: ((e: { function: string }) => e.function === 'driver') as Field['only'], show: free }, { key: 'communeId', kind: 'commune', show: free }, { key: 'sectorId', kind: 'ref', coll: 'sectors', only: ((x: { status: string; communeId: string }, v: Values) => x.status === 'ACTIVE' && (!v.communeId || x.communeId === v.communeId)) as Field['only'], show: free }] as Field[] : []),
  { key: 'notes', kind: 'textarea' },
];
/** New record, change of an unapproved one, or a correction request for an approved one. */
export function WasteForm({ tourId, categoryCode, record, correction, onDone }: { tourId?: string; categoryCode?: string; record?: WasteRecord; correction?: boolean; onDone: () => void }) {
  const l = useL(); const s = useData(); const [twin, setTwin] = useState<{ ref: string; values: Values } | null>(null); const [busy, setBusy] = useState(false);
  const send = async (v: Values, confirmed = false) => {
    const body = { ...v, ...(tourId ? { tourId } : {}), ...(confirmed ? { confirmed } : {}) };
    setBusy(true);
    try {
      await change(() => (correction ? api.post(`/waste/${record!.id}/corrections`, body) : record ? api.put(`/waste/${record.id}`, { ...body, version: (record as { version?: string }).version }) : api.post('/waste', body)));
      toast.success(l.t(correction ? 'w.requested' : 'c.saved')); onDone();
    } catch (e) { if (e instanceof ApiError && e.code === 'WASTE_DUPLICATE') setTwin({ ref: String(e.params.ref), values: v }); else toast.error(l.error(e)); } finally { setBusy(false); }
  };
  const initial: Values = record ? { ...local(record.at), quantity: record.quantity, unit: record.unit, categoryId: record.categoryId, centerId: record.centerId, vehicleId: record.vehicleId, driverId: record.driverId, communeId: record.communeId, sectorId: record.sectorId, tourId: record.tourId, notes: record.notes }
    : { ...local(new Date().toISOString()), unit: 'kg', categoryId: s.wasteCategories.find((c) => c.code === categoryCode && c.status === 'ACTIVE')?.id ?? null, centerId: s.centers.filter((c) => c.status === 'ACTIVE').length === 1 ? s.centers.find((c) => c.status === 'ACTIVE')!.id : null };
  const list = fields(s, l, !tourId, record);
  return <>
    {!s.centers.some((c) => c.status === 'ACTIVE') && <p role="note" className="mb-4 rounded-xl border border-warning-300 bg-warning-50 px-4 py-3 text-sm text-warning-800 dark:bg-warning-600/10 dark:text-warning-200">{l.t('w.needCenter')}</p>}
    {!tourId && !record && <p className="mb-4 text-sm text-ink-600 dark:text-ink-300">{l.t('w.tourFills')}</p>}
    <Form fields={correction ? [...list, { key: 'reason', kind: 'textarea', required: true }] : list} initial={initial} submitLabel={correction ? l.t('w.askCorrection') : undefined} onCancel={onDone} onSubmit={(v) => send(v)} />
    <Modal open={!!twin} onClose={() => setTwin(null)} title={l.t('w.twinTitle')} footer={<><Btn kind="ghost" onClick={() => setTwin(null)}>{l.t('w.twinNo')}</Btn><Btn kind="primary" busy={busy} onClick={() => { const v = twin!.values; setTwin(null); void send(v, true); }}>{l.t('w.twinYes')}</Btn></>}><p className="text-sm">{l.t('w.twinBody', { ref: twin?.ref ?? '' })}</p></Modal>
  </>;
}
