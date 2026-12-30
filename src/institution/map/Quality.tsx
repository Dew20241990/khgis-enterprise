import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Modal } from '@/components/ui';
import { localDay } from '@/ops/domain/rules';
import { api } from '../core/client';
import { useSession, type Permission } from '../core/store';
import { Form, type Field, type Values } from '../ui/Form';
import { Btn, Facts, Pill, useAct, useL } from '../ui/kit';
import { def, type Feature } from './layers';

/** Where a position comes from, how exact it is, and who said so. */
export function Quality({ feature }: { feature: Feature }) {
  const l = useL(); const { act } = useAct(); const [open, setOpen] = useState(false); const perms = useSession((s) => s.user?.permissions); const can = (p?: Permission) => !!p && !!perms?.includes(p); const d = def(feature.layer); const q = feature.quality;
  if (!d.api) return null;
  const verify = can('gis.verify'); const may = !feature.archived && (verify || (can(d.edit) && q.status !== 'VERIFIED_OFFICIAL'));
  const fields: Field[] = [{ key: 'status', kind: 'enum', enumName: 'verification', label: 'of.verification', required: true, options: [...(verify ? ['VERIFIED_OFFICIAL'] : []), 'REFERENCE_DIGITIZED', 'PRELIMINARY', 'UNVERIFIED'] }, { key: 'reference', kind: 'text', required: true, show: (v: Values) => v.status === 'VERIFIED_OFFICIAL' }, { key: 'source', kind: 'text' }, { key: 'digitizedOn', kind: 'date' }, { key: 'accuracyM', kind: 'number', min: 0 }, { key: 'sourceCrs', kind: 'text' }];
  return <section className="mt-4 border-t border-ink-100 pt-3 dark:border-ink-800"><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">{l.t('of.verification')}</h3><Pill group="verification" code={q.status} /></div>
    <Facts items={[...(q.accuracyM !== null ? [[l.t('of.accuracyM'), `${l.num(q.accuracyM, 1)} m`] as [string, string]] : []), ...(q.digitizedOn ? [[l.t('of.digitizedOn'), l.date(q.digitizedOn)] as [string, string]] : []), ...(q.source ? [[l.t('of.source'), q.source] as [string, string]] : []), ...(q.sourceCrs ? [[l.t('of.sourceCrs'), q.sourceCrs] as [string, string]] : []), ...(q.reference ? [[l.t('of.reference'), q.reference] as [string, string]] : []), ...(q.setBy ? [[l.t('q.setBy'), q.setBy] as [string, string]] : [])]} />
    {may && <div className="mt-3"><Btn icon={<ShieldCheck className="h-4 w-4" />} onClick={() => setOpen(true)}>{l.t('q.change')}</Btn></div>}
    <Modal open={open} onClose={() => setOpen(false)} title={l.t('q.change')} subtitle={l.t(verify ? 'q.officialNote' : 'q.notOfficialNote')}>{open && <Form fields={fields} initial={{ status: q.status, source: q.source ?? feature.raw.source, digitizedOn: q.digitizedOn ?? localDay(new Date()), accuracyM: q.accuracyM, sourceCrs: q.sourceCrs ?? 'EPSG:4326', reference: q.reference ?? '' }} onCancel={() => setOpen(false)} onSubmit={async (v) => { if (await act(() => api.put(`/map/quality/${d.api!}/${feature.id}`, v))) setOpen(false); }} />}</Modal></section>;
}
