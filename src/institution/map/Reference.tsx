import { useEffect, useState } from 'react';
import { ImageOverlay, Pane } from 'react-leaflet';
import { FileJson, ImageUp, Plus } from 'lucide-react';
import { Modal } from '@/components/ui';
import { toast } from '@/components/ui/toastStore';
import { api } from '../core/client';
import { useData, type ReferenceMap } from '../core/store';
import { Form } from '../ui/Form';
import { Btn, Facts, Pill, useAct, useL } from '../ui/kit';

/** Old maps chosen by the user, each with its opacity. They lie under the records and cannot be selected. */
export function ReferenceImages({ shown }: { shown: Record<string, number> }) {
  const list = useData().referenceMaps.filter((x) => x.enabled && shown[x.id] !== undefined);
  return <Pane name="reference" style={{ zIndex: 250 }}>{list.map((x) => <Picture key={x.id} map={x} opacity={shown[x.id]} />)}</Pane>;
}
function Picture({ map, opacity }: { map: ReferenceMap; opacity: number }) {
  const l = useL(); const [url, setUrl] = useState<string | null>(null); const error = l.error;
  useEffect(() => { let u: string | null = null; let live = true; api.file(map.fileId).then((b) => { if (live) { u = URL.createObjectURL(b); setUrl(u); } }, (e) => { if (live) toast.error(error(e)); }); return () => { live = false; if (u) URL.revokeObjectURL(u); }; }, [map.fileId, error]);
  const [w, s, e, n] = map.bounds; return url && <ImageOverlay url={url} bounds={[[s, w], [n, e]]} opacity={opacity} pane="reference" />;
}
export function ReferencePanel({ shown, onChange }: { shown: Record<string, number>; onChange: (v: Record<string, number>) => void }) {
  const l = useL(); const list = useData().referenceMaps.filter((x) => x.enabled); if (!list.length) return null;
  return <fieldset className="mt-4"><legend className="mb-1 text-xs font-semibold text-ink-500">{l.t('rm.title')}</legend>{list.map((x) => <div key={x.id}><label className="flex min-h-[2.25rem] cursor-pointer items-center gap-2.5"><input type="checkbox" className="h-4 w-4 shrink-0 accent-brand-600" checked={shown[x.id] !== undefined} onChange={() => { const n = { ...shown }; if (n[x.id] === undefined) n[x.id] = 0.6; else delete n[x.id]; onChange(n); }} /><span className="flex-1"><bdi>{x.name}</bdi></span></label>
    {shown[x.id] !== undefined && <div className="mb-2 ms-6 space-y-1.5 text-xs text-ink-600 dark:text-ink-300"><label className="flex items-center gap-2">{l.t('rm.opacity')}<input type="range" min={0.1} max={1} step={0.05} value={shown[x.id]} className="h-6 flex-1 accent-brand-600" onChange={(e) => onChange({ ...shown, [x.id]: Number(e.target.value) })} /></label><p>{l.t('rm.error', { mean: l.num(x.rmseM, 0), max: l.num(x.maxErrorM, 0) })}</p></div>}</div>)}</fieldset>;
}

type Description = Pick<ReferenceMap, 'name' | 'bounds' | 'source' | 'licenceNote' | 'mapDate' | 'status' | 'method' | 'sourceCrs' | 'controlPoints' | 'rmseM' | 'maxErrorM' | 'notes'>;
/** List and upload of straightened maps: the picture and the description written by the georeferencing script. */
export function ReferenceSettings() {
  const l = useL(); const s = useData(); const { act, busy } = useAct(); const [adding, setAdding] = useState(false); const [image, setImage] = useState<File | null>(null); const [about, setAbout] = useState<Description | null>(null); const [edit, setEdit] = useState<ReferenceMap | null>(null);
  const close = () => { setAdding(false); setImage(null); setAbout(null); };
  const read = async (f?: File) => { if (!f) return; try { const d = JSON.parse(await f.text()) as Description; if (!Array.isArray(d.bounds) || !Array.isArray(d.controlPoints)) throw new Error('form'); setAbout(d); } catch { toast.error(l.t('rm.badDescription')); } };
  const facts = (x: Description) => <Facts items={[[l.t('of.source'), x.source], [l.t('rm.method'), x.method], [l.t('of.sourceCrs'), x.sourceCrs], [l.t('rm.points'), l.num(x.controlPoints.length)], [l.t('rm.meanError'), `${l.num(x.rmseM, 0)} m`], [l.t('rm.maxError'), `${l.num(x.maxErrorM, 0)} m`], ...(x.licenceNote ? [[l.t('ms.licenceNote'), x.licenceNote] as [string, string]] : []), ...(x.notes ? [[l.t('of.notes'), x.notes] as [string, string]] : [])]} />;
  return <div className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><p className="max-w-prose text-sm text-ink-600 dark:text-ink-300">{l.t('rm.help')}</p><Btn kind="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>{l.t('rm.add')}</Btn></div>
    {s.referenceMaps.length === 0 ? <p className="card p-6 text-center text-sm text-ink-500">{l.t('rm.none')}</p> : <ul className="card divide-y divide-ink-100 dark:divide-ink-800">{s.referenceMaps.map((x) => <li key={x.id} className="p-4 text-sm"><div className="mb-3 flex flex-wrap items-center gap-3"><h2 className="min-w-0 flex-1 font-semibold"><bdi>{x.name}</bdi></h2><Pill group="activeStatus" code={x.enabled ? 'ACTIVE' : 'INACTIVE'} /><Pill group="verification" code={x.status} /><Btn kind="ghost" onClick={() => setEdit(x)}>{l.t('edit')}</Btn></div>{facts(x)}</li>)}</ul>}
    <Modal open={adding} onClose={close} title={l.t('rm.add')} subtitle={l.t('rm.addHelp')} size="lg" footer={<><Btn kind="ghost" onClick={close}>{l.t('cancel')}</Btn><Btn kind="primary" busy={busy} disabled={!image || !about} onClick={async () => { if (await act(async () => { const fileId = await api.upload(image!, 'DOCUMENT'); const { name, bounds, source, licenceNote, mapDate, status, method, sourceCrs, controlPoints, rmseM, maxErrorM, notes } = about!; return api.post('/map/references', { name, fileId, bounds, source, licenceNote, mapDate, status, method, sourceCrs, controlPoints, rmseM, maxErrorM, notes, enabled: true }); })) close(); }}>{l.t('save')}</Btn></>}>
      <div className="space-y-4 text-sm"><div className="flex flex-wrap gap-3"><label className="btn-outline min-h-[2.75rem] cursor-pointer"><ImageUp className="h-4 w-4" />{image ? <bdi>{image.name}</bdi> : l.t('rm.image')}<input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={(e) => { setImage(e.target.files?.[0] ?? null); e.target.value = ''; }} /></label><label className="btn-outline min-h-[2.75rem] cursor-pointer"><FileJson className="h-4 w-4" />{about ? <bdi>{about.name}</bdi> : l.t('rm.description')}<input type="file" className="sr-only" accept=".json,application/json" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} /></label></div>{about && facts(about)}</div></Modal>
    <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.name}>{edit && <Form fields={[{ key: 'name', kind: 'text', required: true }, { key: 'enabled', kind: 'check', label: 'ms.enabled' }, { key: 'licenceNote', kind: 'text', label: 'ms.licenceNote' }, { key: 'notes', kind: 'textarea' }]} initial={{ ...edit }} onCancel={() => setEdit(null)} onSubmit={async (v) => { const { fileId, bounds, source, mapDate, status, method, sourceCrs, controlPoints, rmseM, maxErrorM, version } = edit; if (await act(() => api.put(`/map/references/${edit.id}`, { fileId, bounds, source, mapDate, status, method, sourceCrs, controlPoints, rmseM, maxErrorM, version, ...v, enabled: v.enabled === true }))) setEdit(null); }} />}</Modal></div>;
}
