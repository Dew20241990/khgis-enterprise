import { useEffect, useState } from 'react';
import { Camera, ImageOff, RotateCcw } from 'lucide-react';
import { toast } from '@/components/ui/toastStore';
import { cn } from '@/lib/cn';
import { api } from '../core/client';
import type { PendingPhoto } from '../core/outbox';
import { useL } from './kit';

/** Photograph served by the API with the person's own access rights. */
export function ServerPhoto({ id, alt }: { id: string | null; alt: string }) {
  const [url, setUrl] = useState<string | null>(null); const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true; let made: string | null = null;
    setUrl(null); setFailed(false);
    if (id) api.file(id).then((b) => { if (live) { made = URL.createObjectURL(b); setUrl(made); } }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  if (!id || failed) return <div className="grid aspect-[4/3] place-items-center rounded-lg bg-ink-100 text-ink-400 dark:bg-ink-800"><ImageOff className="h-6 w-6" aria-label={alt} /></div>;
  return url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={alt} className="aspect-[4/3] w-full rounded-lg object-cover" /></a> : <div className="aspect-[4/3] animate-pulse rounded-lg bg-ink-100 dark:bg-ink-800" />;
}

/** Reduces a phone photograph to at most 1600 px, which keeps evidence readable and uploads short. */
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); img.close();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', 0.82));
}
export function PhotoInput({ label, value, onChange, required }: { label: string; value: PendingPhoto | null; onChange: (p: PendingPhoto | null) => void; required?: boolean }) {
  const l = useL(); const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { if (!value) { setUrl(null); return; } const u = URL.createObjectURL(value.blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [value]);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    try { onChange({ blob: await shrink(f), capturedAt: new Date(Math.min(f.lastModified, Date.now())).toISOString(), fileId: null }); } catch { toast.error(l.t('oerr.PHOTO_INVALID')); }
  };
  return (
    <label className={cn('relative flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border-2 border-dashed text-center text-sm font-medium', url ? 'border-success-500' : 'border-ink-300 text-ink-600 hover:border-brand-500 dark:border-ink-700 dark:text-ink-300')}>
      <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      {url ? <><img src={url} alt={label} className="absolute inset-0 h-full w-full object-cover" /><span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-ink-950/70 py-2 text-xs text-white"><RotateCcw className="h-3.5 w-3.5" />{label}</span></> : <><Camera className="h-7 w-7" aria-hidden="true" />{label}{required && ' *'}</>}
    </label>
  );
}
