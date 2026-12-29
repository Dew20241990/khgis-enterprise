import { useState } from 'react';
import { LocateFixed } from 'lucide-react';
import { toast } from '@/components/ui/toastStore';
import { OPERATION_TYPES, type CollectionPoint, type OperationType, type OrderActivity, type Outcome, type TargetType } from '@/ops/domain/types';
import { PHOTO_REQUIRED } from './workRules';
import { ApiError, newKey } from '../core/client';
import { submit, useOutbox, type PendingPhoto } from '../core/outbox';
import { readPosition } from '../ui/Form';
import { Btn, useL } from '../ui/kit';
import { PhotoInput } from '../ui/Photo';

interface Props { activity: OrderActivity; path: string; label: string; target?: { type: TargetType; id: string } | null; opType?: OperationType; points?: CollectionPoint[]; scanned?: boolean; order?: boolean; onDone: () => void }
/** One field operation with evidence and position. It is stored on the phone first and shown as recorded only after the server's answer. */
export function WorkForm({ activity, path, label, target, opType, points, scanned, order, onDone }: Props) {
  const l = useL(); const [key] = useState(newKey); const [op, setOp] = useState<OperationType>(opType ?? OPERATION_TYPES[activity][0]); const [outcome, setOutcome] = useState<Outcome>('DONE'); const [point, setPoint] = useState(target?.id ?? ''); const [notes, setNotes] = useState(''); const [parts, setParts] = useState(''); const [cost, setCost] = useState('');
  const [before, setBefore] = useState<PendingPhoto | null>(null); const [after, setAfter] = useState<PendingPhoto | null>(null); const [pos, setPos] = useState<{ lat: number; lng: number; accuracyM: number | null; source: 'MOBILE_GPS' | 'MANUAL' } | null>(null); const [busy, setBusy] = useState(false); const [locating, setLocating] = useState(false); const [lat, setLat] = useState(''); const [lng, setLng] = useState(''); const [manual, setManual] = useState(false);
  const need = PHOTO_REQUIRED.includes(op) && (outcome === 'DONE' || outcome === 'PARTIAL');
  const locate = async () => { setLocating(true); try { setPos({ ...(await readPosition()), source: 'MOBILE_GPS' }); setManual(false); } catch { toast.warning(l.t('c.noPosition')); setManual(true); } finally { setLocating(false); } };
  const send = async () => {
    if (need && (!before || !after)) { toast.warning(l.t('oerr.PHOTO_REQUIRED')); return; }
    const typed = manual && lat && lng ? { lat: Number(lat), lng: Number(lng), accuracyM: null, source: 'MANUAL' as const } : null; const where = pos ?? typed;
    const location = where ? { lat: where.lat, lng: where.lng, source: where.source, accuracyM: where.accuracyM } : null; const targetId = target?.id ?? (point || null);
    const common = { outcome, location, notes, performedAt: new Date().toISOString() };
    const body = order ? { ...common, partsUsed: parts, costDa: cost === '' ? null : Number(cost) } : { ...common, activity, opType: op, targetType: targetId ? target?.type ?? 'point' : null, targetId, qrScanned: !!scanned };
    setBusy(true);
    const r = await submit({ key, label, path, body, before, after }); setBusy(false);
    if (r === 'sent') toast.success(l.t('f.recorded')); else if (r === 'waiting') toast.warning(l.t('f.waiting'), l.t('f.waitingHint'));
    else { const e = useOutbox.getState().items.find((w) => w.key === key)?.error; toast.error(l.t('f.refused'), e ? l.error(new ApiError(e.code, 422, e.params)) : undefined); }
    onDone();
  };
  const sel = 'input min-h-[2.75rem]';
  return <div className="space-y-5">
    <div className="grid gap-4 sm:grid-cols-2">
      {points && !target && <label className="text-sm font-medium sm:col-span-2">{l.t('of.pointId')}<select className={`${sel} mt-1.5`} value={point} onChange={(e) => setPoint(e.target.value)}><option value="">{l.t('t.freeStop')}</option>{points.map((p) => <option key={p.id} value={p.id}>{p.code} · {l.name(p)}</option>)}</select></label>}
      {!order && <label className="text-sm font-medium">{l.t('of.opType')}<select className={`${sel} mt-1.5`} value={op} onChange={(e) => setOp(e.target.value as OperationType)}>{OPERATION_TYPES[activity].map((o) => <option key={o} value={o}>{l.e('opType', o)}</option>)}</select></label>}
      <label className="text-sm font-medium">{l.t('of.outcome')}<select className={`${sel} mt-1.5`} value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)}>{(['DONE', 'PARTIAL', 'NOT_DONE', 'INACCESSIBLE'] as const).map((o) => <option key={o} value={o}>{l.e('outcome', o)}</option>)}</select></label>
    </div>
    <div className="grid grid-cols-2 gap-3"><PhotoInput label={l.t('f.before')} value={before} onChange={setBefore} required={need} /><PhotoInput label={l.t('f.after')} value={after} onChange={setAfter} required={need} /></div>
    <div><div className="flex flex-wrap items-center gap-3"><Btn busy={locating} icon={<LocateFixed className="h-4 w-4" />} onClick={() => void locate()}>{l.t('c.myPosition')}</Btn><span className="text-sm text-ink-600 dark:text-ink-300">{pos ? <span dir="ltr">{pos.lat.toFixed(5)}, {pos.lng.toFixed(5)} (±{pos.accuracyM} m)</span> : l.t('f.noPosition')}</span></div>
      {manual && !pos && <div className="mt-3 grid grid-cols-2 gap-3"><input className={sel} dir="ltr" inputMode="decimal" aria-label={l.t('of.lat')} placeholder={l.t('of.lat')} value={lat} onChange={(e) => setLat(e.target.value)} /><input className={sel} dir="ltr" inputMode="decimal" aria-label={l.t('of.lng')} placeholder={l.t('of.lng')} value={lng} onChange={(e) => setLng(e.target.value)} /></div>}</div>
    {order && <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium">{l.t('of.partsUsed')}<input className={`${sel} mt-1.5`} value={parts} onChange={(e) => setParts(e.target.value)} /></label><label className="text-sm font-medium">{l.t('of.costDa')}<input className={`${sel} mt-1.5`} type="number" min={0} dir="ltr" value={cost} onChange={(e) => setCost(e.target.value)} /></label></div>}
    <label className="block text-sm font-medium">{l.t('of.notes')}<textarea className="input mt-1.5" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
    <Btn kind="primary" busy={busy} onClick={() => void send()} className="min-h-[3rem] w-full">{l.t('f.submit')}</Btn>
  </div>;
}
