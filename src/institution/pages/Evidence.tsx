import { useState } from 'react';
import { EmptyState, Modal, PageHeader } from '@/components/ui';
import { TARGET_COLLECTION, type Intervention } from '@/ops/domain/types';
import { api } from '../core/client';
import { useData, usePermission } from '../core/store';
import { Form } from '../ui/Form';
import { Btn, Pill, Tabs, useAct, useL, useRef_ } from '../ui/kit';
import { ServerPhoto } from '../ui/Photo';

/** Side-by-side comparison of before and after photographs, and approval of standalone operations. */
export default function Evidence() {
  const l = useL(); const s = useData(); const ref = useRef_(); const { act, busy } = useAct(); const verify = usePermission('field.verify'); const [tab, setTab] = useState<'pending' | 'photos' | 'all'>('pending'); const [shown, setShown] = useState(24); const [reject, setReject] = useState<Intervention | null>(null);
  const sets = { pending: s.interventions.filter((x) => x.status === 'SUBMITTED' && !x.tourId && !x.workOrderId), photos: s.interventions.filter((x) => x.beforePhotoId || x.afterPhotoId), all: s.interventions }; const rows = [...sets[tab]].reverse();
  return <><PageHeader title={l.t('n.evidence')} subtitle={l.t('e.subtitle')} />
    <Tabs value={tab} onChange={(v) => { setTab(v); setShown(24); }} items={(['pending', 'photos', 'all'] as const).map((id) => ({ id, label: l.t(`e.tab.${id}`), count: sets[id].length }))} />
    {rows.length === 0 && <div className="card"><EmptyState title={l.t('e.empty')} /></div>}
    <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">{rows.slice(0, shown).map((x) => <article key={x.id} className="card p-4 text-sm">
      <div className="grid grid-cols-2 gap-2">{([['f.before', x.beforePhotoId], ['f.after', x.afterPhotoId]] as const).map(([k, id]) => <figure key={k}><ServerPhoto id={id} alt={l.t(k)} /><figcaption className="mt-1 text-xs text-ink-500">{l.t(k)}</figcaption></figure>)}</div>
      <div className="mt-3 flex items-start justify-between gap-2"><h2 className="font-semibold">{l.e('opType', x.opType)}</h2><Pill group="interventionStatus" code={x.status} /></div>
      <p>{x.targetType && x.targetId ? ref(TARGET_COLLECTION[x.targetType], x.targetId) : l.t('t.freeStop')}</p><p className="text-ink-600 dark:text-ink-300">{x.ref} · {l.time(x.performedAt)} · {x.sectorCode || '—'}</p><p className="text-ink-600 dark:text-ink-300">{ref('employees', x.employeeId)} · {ref('teams', x.teamId)} · {l.e('locationSource', x.location.source)}</p>
      {x.outsideAssignment && <p className="mt-1 font-medium text-warning-700 dark:text-warning-300">{l.t('e.outside')}</p>}{x.notes && <p className="mt-1">{x.notes}</p>}{x.rejectReason && <p className="mt-1 text-danger-700 dark:text-danger-300">{x.rejectReason}</p>}
      {verify && x.status === 'SUBMITTED' && !x.tourId && !x.workOrderId && <div className="mt-3 flex gap-2"><Btn kind="primary" busy={busy} onClick={() => void act(() => api.post(`/interventions/${x.id}/verify`, { accept: true }))}>{l.t('c.verify')}</Btn><Btn onClick={() => setReject(x)}>{l.t('c.reject')}</Btn></div>}
    </article>)}</div>
    {rows.length > shown && <div className="mt-5 text-center"><Btn onClick={() => setShown(shown + 24)}>{l.t('c.more')}</Btn></div>}
    <Modal open={!!reject} onClose={() => setReject(null)} title={l.t('c.reject')}><Form fields={[{ key: 'reason', kind: 'textarea', required: true }]} onSubmit={async (v) => { if (await act(() => api.post(`/interventions/${reject!.id}/verify`, { accept: false, reason: v.reason }))) setReject(null); }} /></Modal></>;
}
