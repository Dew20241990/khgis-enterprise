import { useState } from 'react';
import type { Feature as GeoFeature } from 'geojson';
import { FileUp } from 'lucide-react';
import { Modal } from '@/components/ui';
import { toast } from '@/components/ui/toastStore';
import { ApiError, api } from '../core/client';
import { change, useData } from '../core/store';
import { readFeatures } from '../geoImport';
import { Btn, useL } from '../ui/kit';
import type { LayerId } from './layers';

interface Result { total: number; valid: number; saved: number; errors: { index: number; code: string; params: Record<string, string | number> }[] }
/** File → choice of layer → trial run on the server → import. Nothing is saved before the last step. */
export function ImportDialog({ layers, onClose, onDone }: { layers: { id: LayerId; api: string }[]; onClose: () => void; onDone: (layer: LayerId) => void }) {
  const l = useL(); const s = useData(); const [file, setFile] = useState<{ name: string; features: GeoFeature[] } | null>(null); const [layer, setLayer] = useState<LayerId>(layers[0].id); const [commune, setCommune] = useState(''); const [source, setSource] = useState(''); const [trial, setTrial] = useState<Result | null>(null); const [busy, setBusy] = useState(false); const target = layers.find((x) => x.id === layer)!;
  const pick = (f?: File) => { if (f) readFeatures(f).then((features) => { setFile({ name: f.name, features }); setSource(source || f.name); setTrial(null); }, (e) => toast.error(l.error(e))); };
  const send = async (dryRun: boolean, skipInvalid = false) => {
    setBusy(true);
    try {
      const work = () => api.post<Result>(`/map/import/${target.api}`, { source, communeId: commune || null, features: file!.features.map((f) => ({ geometry: f.geometry, properties: f.properties ?? {} })), dryRun, skipInvalid }); const r = dryRun ? await work() : await change(work);
      if (dryRun) setTrial(r); else { toast.success(l.t('i.saved', { n: r.saved })); onDone(layer); onClose(); }
    } catch (e) { toast.error(l.error(e)); } finally { setBusy(false); }
  };
  const field = 'mt-1.5 input min-h-[2.75rem]';
  return <Modal open onClose={onClose} size="lg" title={l.t('i.title')} subtitle={l.t('i.help')} footer={file && <>{!trial ? <Btn kind="primary" busy={busy} disabled={!source.trim()} onClick={() => void send(true)}>{l.t('i.check')}</Btn> : <>{trial.errors.length > 0 && trial.valid > 0 && <Btn busy={busy} onClick={() => void send(false, true)}>{l.t('i.validOnly', { n: trial.valid })}</Btn>}{trial.errors.length === 0 && <Btn kind="primary" busy={busy} onClick={() => void send(false)}>{l.t('i.import', { n: trial.valid })}</Btn>}</>}</>}>
    <div className="space-y-4 text-sm"><label className="btn-outline min-h-[2.75rem] cursor-pointer"><FileUp className="h-4 w-4" />{file ? `${file.name} (${l.num(file.features.length)})` : l.t('i.file')}<input type="file" className="sr-only" accept=".geojson,.json,.kml,.kmz,.zip" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} /></label>
      {file && <div className="grid gap-4 sm:grid-cols-2"><label className="font-medium">{l.t('i.layer')}<select className={field} value={layer} onChange={(e) => { setLayer(e.target.value as LayerId); setTrial(null); }}>{layers.map((x) => <option key={x.id} value={x.id}>{l.t(`m.${x.id}`)}</option>)}</select></label><label className="font-medium">{l.t('i.commune')}<select className={field} value={commune} onChange={(e) => { setCommune(e.target.value); setTrial(null); }}><option value="">{l.t('i.fromFile')}</option>{s.communes.map((c) => <option key={c.id} value={c.id}>{l.name(c)}</option>)}</select></label><label className="font-medium sm:col-span-2">{l.t('of.source')}<input className={field} value={source} onChange={(e) => setSource(e.target.value)} /></label></div>}
      {trial && <div role="status"><p className="font-semibold">{l.t('i.result', { ok: trial.valid, total: trial.total })}</p>{trial.errors.length > 0 && <ul className="mt-2 max-h-52 divide-y divide-ink-100 overflow-y-auto rounded-xl border border-ink-200 dark:divide-ink-800 dark:border-ink-700">{trial.errors.map((e) => <li key={e.index} className="flex gap-3 px-3 py-2"><span className="tabular-nums text-ink-500">{e.index + 1}</span>{l.error(new ApiError(e.code, 422, e.params))}</li>)}</ul>}</div>}</div></Modal>;
}
