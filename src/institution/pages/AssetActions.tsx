import { useState } from 'react';
import type { Position } from 'geojson';
import { MapPin, Satellite } from 'lucide-react';
import { Modal } from '@/components/ui';
import type { GreenSpace, GpsStatus, Vehicle } from '@/ops/domain/types';
import { localDay } from '@/ops/domain/rules';
import { api } from '../core/client';
import { useData, usePermission } from '../core/store';
import { Form } from '../ui/Form';
import { AreaShape, BaseMap, rings, Sketch } from '../ui/Map';
import { Btn, useAct, useL } from '../ui/kit';

const NEXT: Record<GpsStatus, GpsStatus[]> = { NOT_INSTALLED: [], DEVICE_INSTALLED: ['PENDING_CONNECTION', 'UNDER_MAINTENANCE', 'NOT_INSTALLED'], PENDING_CONNECTION: ['CONNECTED', 'UNDER_MAINTENANCE', 'NOT_INSTALLED'], CONNECTED: ['DISCONNECTED', 'UNDER_MAINTENANCE'], DISCONNECTED: ['CONNECTED', 'UNDER_MAINTENANCE', 'NOT_INSTALLED'], UNDER_MAINTENANCE: ['PENDING_CONNECTION', 'NOT_INSTALLED'] };
/** GPS registration and manually entered positions of a vehicle. */
// eslint-disable-next-line react-refresh/only-export-components
export function useVehicleActions() {
  const l = useL(); const s = useData(); const { act, busy } = useAct(); const gps = usePermission('gps.manage'); const operate = usePermission('tour.operate');
  const [v, setV] = useState<Vehicle | null>(null); const [mode, setMode] = useState<'gps' | 'pos'>('gps'); const cur = s.vehicles.find((x) => x.id === v?.id); const close = () => setV(null);
  const last = (id: string) => { const p = s.vehicleLocations.filter((x) => x.vehicleId === id).at(-1); return p ? <span><span dir="ltr">{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</span> · {l.time(p.recordedAt)} · {l.e('locationSource', p.source)}</span> : l.t('v.noPosition'); };
  const buttons = (x: Vehicle) => <>{operate && <Btn icon={<MapPin className="h-4 w-4" />} onClick={() => { setMode('pos'); setV(x); }}>{l.t('v.enterPosition')}</Btn>}{gps && <Btn icon={<Satellite className="h-4 w-4" />} onClick={() => { setMode('gps'); setV(x); }}>{l.t('of.gpsStatus')}</Btn>}</>;
  const dialogs = <>
    <Modal open={!!cur && mode === 'pos'} onClose={close} title={l.t('v.enterPosition')} subtitle={l.t('v.manualNote')}><Form fields={[{ key: 'location', kind: 'location', required: false, label: 'of.location' }, { key: 'note', kind: 'text', label: 'of.notes' }]} onSubmit={async (x) => { if (await act(() => api.post('/positions', { vehicleId: cur!.id, lat: x.lat, lng: x.lng, note: x.note }))) close(); }} /></Modal>
    <Modal open={!!cur && mode === 'gps'} onClose={close} title={cur?.registration} subtitle={`${l.t('of.gpsStatus')}: ${l.e('gpsStatus', cur?.gpsStatus)}`}>
      <p className="mb-4 text-sm leading-relaxed text-ink-600 dark:text-ink-300">{l.t('v.gpsNote')}</p>
      {cur?.gpsStatus === 'NOT_INSTALLED' ? <Form fields={[{ key: 'serial', kind: 'text', required: true, label: 'of.serial' }, { key: 'date', kind: 'date', required: true, label: 'of.installedOn' }]} initial={{ date: localDay(new Date()) }} submitLabel={l.t('v.install')} onSubmit={async (x) => {
        const free = s.gpsDevices.find((d) => d.serial.toLowerCase() === String(x.serial).trim().toLowerCase() && !d.vehicleId);
        await act(async () => { const d = free ?? await api.post<{ id: string }>('/gps-devices', { serial: x.serial }); await api.post(`/gps-devices/${d.id}/install`, { vehicleId: cur.id, date: x.date }); });
      }} /> : <div className="flex flex-wrap gap-2">{cur && NEXT[cur.gpsStatus].map((n) => <Btn key={n} busy={busy} onClick={() => void act(() => api.post(`/vehicles/${cur.id}/gps-status`, { status: n }))}>{l.e('gpsStatus', n)}</Btn>)}</div>}
    </Modal>
  </>;
  return { buttons, dialogs, last };
}
export function GreenBoundary({ space, onClose }: { space: GreenSpace; onClose: () => void }) {
  const l = useL(); const { act, busy } = useAct(); const s = useData(); const [pts, setPts] = useState<Position[]>([]); const sector = s.sectors.find((x) => x.id === space.sectorId); const g = space.geometry ?? sector?.geometry;
  const save = async () => { if (await act(() => api.put(`/green/${space.id}/boundary`, { geometry: { type: 'Polygon', coordinates: [[...pts, pts[0]]] } }))) onClose(); };
  return <Modal open onClose={onClose} size="xl" title={l.t('r.drawBoundary')} subtitle={l.t('s.drawHelp')} footer={<><Btn kind="ghost" onClick={() => setPts(pts.slice(0, -1))} disabled={!pts.length}>{l.t('s.undo')}</Btn><Btn kind="primary" busy={busy} disabled={pts.length < 3} onClick={() => void save()}>{l.t('save')}</Btn></>}>
    <BaseMap className="h-[55vh]" fit={g ? rings(g).flat(2) : []} signature={space.id}>{sector && <AreaShape geometry={sector.geometry} color="#0A5A9C" fill={0.04} />}{space.geometry && <AreaShape geometry={space.geometry} color="#128A34" />}<Sketch points={pts} onChange={setPts} closed snapTo={[]} /></BaseMap>
  </Modal>;
}
