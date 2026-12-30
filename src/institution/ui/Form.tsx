import { useId, useState, type FormEvent } from 'react';
import { LocateFixed } from 'lucide-react';
import { cn } from '@/lib/cn';
import { weekdayLabel } from '@/lib/format';
import type { FieldSpec } from '@/ops/domain/fields';
import type { TranslationKey } from '@/i18n/translations';
import { toast } from '@/components/ui/toastStore';
import { useData, type Data } from '../core/store';
import { Btn, useL } from './kit';

export type Values = Record<string, unknown>;
export type Field = Omit<FieldSpec, 'kind' | 'coll'> & { coll?: keyof Data; kind: FieldSpec['kind'] | 'time' | 'password' | 'check'; label?: TranslationKey; choices?: { value: string; label: string }[]; show?: (v: Values) => boolean };
const input = 'input min-h-[2.75rem]';

/** Reads the phone's position after explicit permission; never invents one. */
// eslint-disable-next-line react-refresh/only-export-components
export function readPosition(): Promise<{ lat: number; lng: number; accuracyM: number }> {
  return new Promise((res, rej) => {
    if (!navigator.geolocation || !window.isSecureContext) { rej(new Error('unavailable')); return; }
    navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy) }), rej, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });
  });
}

export function Form({ fields, initial, onSubmit, submitLabel, onCancel }: { fields: readonly Field[]; initial?: Values; onSubmit: (v: Values) => Promise<boolean | void>; submitLabel?: string; onCancel?: () => void }) {
  const l = useL(); const data = useData(); const uid = useId();
  const [v, setV] = useState<Values>(() => ({ ...initial })); const [tried, setTried] = useState(false); const [busy, setBusy] = useState(false); const [locating, setLocating] = useState(false);
  const set = (patch: Values) => setV((p) => ({ ...p, ...patch }));
  const shown = fields.filter((f) => !f.show || f.show(v));
  const missing = (f: Field) => !!f.required && (v[f.key] === undefined || v[f.key] === null || v[f.key] === '' || (Array.isArray(v[f.key]) && (v[f.key] as unknown[]).length === 0));
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setTried(true);
    if (shown.some(missing)) { toast.warning(l.t('c.fillRequired')); return; }
    setBusy(true);
    // Hidden fields are not sent, so a value typed before a choice was changed cannot slip through.
    const out: Values = {};
    for (const f of shown) { if (f.kind === 'location') { out.lat = v.lat ?? null; out.lng = v.lng ?? null; out.locationSource = v.locationSource ?? null; } else out[f.key] = v[f.key] === '' || v[f.key] === undefined ? (f.kind === 'text' || f.kind === 'textarea' ? '' : null) : v[f.key]; }
    try { await onSubmit(out); } finally { setBusy(false); }
  };
  const locate = async () => {
    setLocating(true);
    try { const p = await readPosition(); set({ lat: Number(p.lat.toFixed(6)), lng: Number(p.lng.toFixed(6)), locationSource: 'MOBILE_GPS' }); } catch { toast.warning(l.t('c.noPosition')); } finally { setLocating(false); }
  };
  const records = (f: Field) => ((data[f.coll as keyof Data] ?? []) as { id: string; code?: string; nameAr?: string; nameFr?: string; registration?: string }[])
    .filter((r) => !(r as { archivedAt?: string }).archivedAt || v[f.key] === r.id).filter((r) => !f.only || f.only(r as never, v) || v[f.key] === r.id).map((r) => ({ value: r.id, label: [r.code, r.registration ?? l.name(r)].filter(Boolean).join(' · ') }));

  const control = (f: Field) => {
    const id = `${uid}-${f.key}`; const bad = tried && missing(f); const common = { id, 'aria-invalid': bad || undefined, 'aria-describedby': bad ? `${id}-e` : undefined, className: cn(input, bad && 'border-danger-500') };
    const str = (v[f.key] as string | null | undefined) ?? '';
    const select = (items: { value: string; label: string }[]) => <select {...common} value={str} onChange={(e) => set({ [f.key]: e.target.value || null })}><option value="">{l.t('c.choose')}</option>{items.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
    switch (f.kind) {
      case 'textarea': return <textarea {...common} rows={3} value={str} onChange={(e) => set({ [f.key]: e.target.value })} />;
      case 'number': return <input {...common} type="number" inputMode="decimal" step={f.integer ? 1 : 'any'} min={f.min} max={f.max} dir="ltr" value={(v[f.key] as number | null) ?? ''} onChange={(e) => set({ [f.key]: e.target.value === '' ? null : Number(e.target.value) })} />;
      case 'date': case 'time': case 'password': return <input {...common} type={f.kind} dir="ltr" autoComplete={f.kind === 'password' ? 'new-password' : undefined} value={str} onChange={(e) => set({ [f.key]: e.target.value || null })} />;
      case 'enum': return select(f.choices ?? (f.options ?? []).map((o) => ({ value: o, label: l.e(f.enumName ?? '', o) })));
      case 'commune': return select(data.communes.map((c) => ({ value: c.id, label: l.name(c) })));
      case 'ref': return select(records(f));
      case 'refs': {
        const chosen = (v[f.key] as string[] | undefined) ?? []; const list = f.choices ?? records(f);
        return <div id={id} role="group" className={cn('max-h-48 overflow-y-auto rounded-xl border border-ink-200 p-1.5 dark:border-ink-700', bad && 'border-danger-500')}>
          {list.length === 0 && <p className="p-2 text-sm text-ink-500">{l.t('c.nothingToChoose')}</p>}
          {list.map((o) => <label key={o.value} className="flex min-h-[2.25rem] cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm hover:bg-ink-50 dark:hover:bg-ink-800"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={chosen.includes(o.value)} onChange={(e) => set({ [f.key]: e.target.checked ? [...chosen, o.value] : chosen.filter((x) => x !== o.value) })} />{o.label}</label>)}
        </div>;
      }
      case 'days': {
        const days = (v[f.key] as number[] | undefined) ?? [];
        return <div id={id} role="group" className="flex flex-wrap gap-1.5">{[0, 1, 2, 3, 4, 5, 6].map((d) => <button key={d} type="button" aria-pressed={days.includes(d)} onClick={() => set({ [f.key]: days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort() })} className={cn('min-h-[2.5rem] rounded-lg border px-3 text-sm', days.includes(d) ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-200 dark:border-ink-700', bad && 'border-danger-500')}>{weekdayLabel(l.locale, d, 'long')}</button>)}</div>;
      }
      case 'check': return <label className="flex min-h-[2.75rem] items-center gap-2.5 text-sm"><input id={id} type="checkbox" className="h-4 w-4 accent-brand-600" checked={v[f.key] === true} onChange={(e) => set({ [f.key]: e.target.checked })} />{l.t((f.label ?? `of.${f.key}`) as TranslationKey)}</label>;
      case 'location': return <div className="flex flex-wrap items-center gap-2">
        {(['lat', 'lng'] as const).map((k) => <input key={k} id={k === 'lat' ? id : undefined} type="number" step="any" dir="ltr" aria-label={l.t(`of.${k}`)} placeholder={l.t(`of.${k}`)} className={cn(input, 'w-36 flex-1', bad && 'border-danger-500')} value={(v[k] as number | null) ?? ''} onChange={(e) => set({ [k]: e.target.value === '' ? null : Number(e.target.value), locationSource: 'MANUAL' })} />)}
        <Btn onClick={() => void locate()} busy={locating} icon={<LocateFixed className="h-4 w-4" />}>{l.t('c.myPosition')}</Btn>
        {!!v.locationSource && v.locationSource !== 'UNKNOWN' && v.lat !== null && <span className="text-xs text-ink-500">{l.e('locationSource', v.locationSource as string)}</span>}
      </div>;
      default: return <input {...common} type="text" value={str} onChange={(e) => set({ [f.key]: e.target.value })} />;
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        {shown.filter((f) => f.kind !== 'photos').map((f) => (
          <div key={f.key} className={cn(['textarea', 'refs', 'days', 'location'].includes(f.kind) && 'sm:col-span-2')}>
            {f.kind !== 'check' && <label htmlFor={`${uid}-${f.key}`} className="mb-1.5 block text-sm font-medium text-ink-700 dark:text-ink-200">{l.t((f.label ?? `of.${f.key}`) as TranslationKey)}{f.required && <span className="text-danger-600" aria-hidden="true"> *</span>}</label>}
            {control(f)}
            {tried && missing(f) && <p id={`${uid}-${f.key}-e`} className="mt-1 text-xs font-medium text-danger-700 dark:text-danger-300">{l.t('c.requiredField')}</p>}
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-2">{onCancel && <Btn kind="ghost" onClick={onCancel}>{l.t('cancel')}</Btn>}<Btn type="submit" kind="primary" busy={busy}>{submitLabel ?? l.t('save')}</Btn></div>
    </form>
  );
}
