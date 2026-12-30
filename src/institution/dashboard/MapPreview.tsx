import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { useData } from '../core/store';
import { def, useFeatures, useLayerAccess, type LayerId } from '../map/layers';
import { Labels, Shapes, Swatch } from '../map/Shapes';
import { useLive } from '../tracking/model';
import { BaseMap, rings } from '../ui/Map';
import { useL } from '../ui/kit';

const CHOICES: LayerId[] = ['sectors', 'spots', 'orders', 'tracking', 'containers', 'lighting'];
/** What needs attention, on the real records of the map. A click opens the register of the record. */
export default function MapPreview() {
  const l = useL(); const s = useData(); const allowed = useLayerAccess(); const navigate = useNavigate(); const [on, setOn] = useState<LayerId[]>(['sectors', 'spots', 'orders', 'tracking']); const choices = CHOICES.filter(allowed);
  const phones = useLive(on.includes('tracking') && allowed('tracking')); const all = useFeatures(phones.sessions); const list = useMemo(() => all.filter((f) => !f.archived && allowed(f.layer) && (f.layer === 'boundaries' || (on.includes(f.layer) && (f.layer !== 'spots' || f.status?.[1] !== 'RESOLVED')))), [all, allowed, on]);
  const sectors = s.sectors.filter((x) => x.status === 'ACTIVE'); const fit = (sectors.length ? sectors : s.communeBoundaries).flatMap((x) => rings(x.geometry)).flat(2);
  return <><div className="flex flex-wrap gap-2 px-4 py-3">{choices.map((id) => { const active = on.includes(id); const n = all.filter((f) => f.layer === id && !f.archived && (id !== 'spots' || f.status?.[1] !== 'RESOLVED')).length; return <button key={id} type="button" aria-pressed={active} onClick={() => setOn(active ? on.filter((x) => x !== id) : [...on, id])} className={cn('inline-flex min-h-[2.25rem] items-center gap-2 rounded-lg border px-3 text-sm', active ? 'border-brand-500 bg-brand-50 font-medium text-brand-800 dark:bg-brand-600/20 dark:text-brand-100' : 'border-ink-300 text-ink-600 hover:bg-ink-50 dark:border-ink-600 dark:text-ink-300 dark:hover:bg-ink-800')}><Swatch shape={def(id).shape} color={def(id).color} />{l.t(id === 'tracking' ? 'd.phones' : `m.${id}`)}<span className="tabular-nums">{l.num(n)}</span></button>; })}</div>
    <BaseMap className="h-[22rem] !rounded-none !border-x-0 !border-b-0 sm:h-[26rem]" fit={fit} signature={String(fit.length)}><Shapes list={list} onPick={(f) => navigate(f.to ?? '/map')} /><Labels list={list} language={l.locale === 'ar' ? 'ar' : 'fr'} most={40} /></BaseMap></>; // i18n-ignore: language of the names written on the map
}
