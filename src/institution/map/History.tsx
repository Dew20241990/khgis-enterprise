import { useEffect, useState } from 'react';
import type { Geometry } from 'geojson';
import { api } from '../core/client';
import { Btn, useL } from '../ui/kit';

interface Version { id: string; geometry: Geometry; reason: string; changedBy: string | null; changedAt: string }
/** Earlier positions and shapes of a record, newest first. One can be opened in the editor and saved again. */
export function History({ id, version, onOpen }: { id: string; version?: string; onOpen?: (g: Geometry) => void }) {
  const l = useL(); const [list, setList] = useState<Version[]>([]);
  useEffect(() => { let live = true; api.get<Version[]>(`/features/${id}/history`).then((r) => { if (live) setList(r); }, () => undefined); return () => { live = false; }; }, [id, version]);
  if (!list.length) return null;
  return <div className="mt-4 border-t border-ink-100 pt-3 dark:border-ink-800"><h3 className="mb-1 font-medium">{l.t('m.history')}</h3><ul>{list.slice(0, 10).map((v) => <li key={v.id} className="flex items-center justify-between gap-2 py-1 text-xs"><span className="text-ink-600 dark:text-ink-300">{l.time(v.changedAt)} · {v.changedBy}{v.reason && ` — ${v.reason}`}</span>{onOpen && <Btn kind="ghost" className="!min-h-0 !px-2 !py-1 text-xs" onClick={() => onOpen(v.geometry)}>{l.t('m.openOld')}</Btn>}</li>)}</ul></div>;
}
