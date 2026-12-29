import { useState } from 'react';
import { FileUp } from 'lucide-react';
import type { Feature } from 'geojson';
import { Modal, Notice, PageHeader, toast } from './noticeKit';
import type { AreaGeometry } from '@/ops/domain/types';
import { api } from '../core/client';
import { useData, usePermission } from '../core/store';
import { readAreas } from '../geoImport';
import { Form } from '../ui/Form';
import { AreaShape, BaseMap, rings } from '../ui/Map';
import { Btn, Pill, useAct, useL } from '../ui/kit';

/** Administrative structure, kept apart from operational sectors, with the state of verification of each element. */
export default function Communes() {
  const l = useL(); const s = useData(); const { act } = useAct(); const manage = usePermission('geo.import'); const [confirm, setConfirm] = useState<string | null>(null); const [file, setFile] = useState<{ name: string; features: Feature<AreaGeometry>[] } | null>(null); const [index, setIndex] = useState(0);
  const dairas = [...new Map(s.communes.map((c) => [c.dairaId, { nameAr: c.dairaAr, nameFr: c.dairaFr }])).entries()]; const pending = s.communes.filter((c) => c.membershipStatus === 'PENDING').length; const f = file?.features[index]; const title = (x: Feature) => String(x.properties?.name ?? x.properties?.NAME ?? x.properties?.nameFr ?? '');
  return <><PageHeader title={l.t('n.communes')} subtitle={l.t('g.subtitle', { d: dairas.length, c: s.communes.length })} actions={manage && <label className="btn-primary min-h-[2.5rem] cursor-pointer"><FileUp className="h-4 w-4" />{l.t('g.import')}<input type="file" className="sr-only" accept=".geojson,.json,.kml,.kmz,.zip" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) readAreas(x).then((features) => { setIndex(0); setFile({ name: x.name, features }); }, (err) => toast.error(l.error(err))); }} /></label>} />
    {pending > 0 && <Notice tone="warning" className="mb-5">{l.t('g.pendingNote', { n: pending })}</Notice>}
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_30rem]"><div className="card divide-y divide-ink-100 dark:divide-ink-800">{dairas.map(([id, d]) => <section key={id} className="p-4"><h2 className="mb-2 text-sm font-semibold">{l.t('g.daira')} {l.name(d)}</h2><ul className="space-y-1">{s.communes.filter((c) => c.dairaId === id).map((c) => { const b = s.communeBoundaries.find((x) => x.communeId === c.id); return <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1 text-sm"><span className="min-w-[8rem] flex-1 font-medium">{l.name(c)}</span><span className="text-xs text-ink-600 dark:text-ink-300">{b ? `${l.num(b.areaM2 / 1e6, 1)} km² · ${b.source}${b.verified ? '' : ` · ${l.t('g.pendingBoundary')}`}` : l.t('g.noBoundary')}</span><Pill group="membership" code={c.membershipStatus} />{manage && c.membershipStatus === 'PENDING' && <Btn kind="ghost" onClick={() => setConfirm(c.id)}>{l.t('g.confirm')}</Btn>}</li>; })}</ul></section>)}</div>
      <BaseMap className="h-[60vh]" fit={s.communeBoundaries.flatMap((b) => rings(b.geometry)).flat(2)} signature={String(s.communeBoundaries.length)}>{s.communeBoundaries.map((b) => <AreaShape key={b.id} geometry={b.geometry} color="#0A5A9C" dashed={!b.verified} />)}</BaseMap></div>
    <Modal open={!!confirm} onClose={() => setConfirm(null)} title={l.t('g.confirm')} subtitle={l.name(s.communes.find((c) => c.id === confirm))}><Form fields={[{ key: 'source', kind: 'text', required: true, label: 'g.reference' }]} onSubmit={async (v) => { if (await act(() => api.post(`/communes/${confirm}/confirm`, v))) setConfirm(null); }} /></Modal>
    <Modal open={!!f} onClose={() => setFile(null)} title={l.t('g.import')} subtitle={file && f ? `${file.name} — ${index + 1}/${file.features.length} ${title(f)}` : ''}>{f && file && <><Form key={index} fields={[{ key: 'communeId', kind: 'commune', required: true }, { key: 'source', kind: 'text', required: true }, { key: 'verified', kind: 'check', label: 'g.verified' }]} initial={{ communeId: s.communes.find((c) => [c.nameAr, c.nameFr.toLowerCase()].includes(title(f).toLowerCase()))?.id ?? null }} onSubmit={async (v) => { if (await act(() => api.put(`/communes/${v.communeId}/boundary`, { geometry: f.geometry, source: v.source, verified: v.verified === true, fileName: file.name }))) { if (index + 1 < file.features.length) setIndex(index + 1); else setFile(null); } }} /><Btn kind="ghost" onClick={() => (index + 1 < file.features.length ? setIndex(index + 1) : setFile(null))}>{l.t('s.skip')}</Btn></>}</Modal></>;
}
