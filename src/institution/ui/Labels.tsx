import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QR from 'qrcode';
import logo from '@/assets/brand/oures-nadhaf-logo.webp';
import { cn } from '@/lib/cn';
import { translate } from '@/i18n/translations';
import { useL } from './kit';

export interface Label { code: string; kind: 'container' | 'lighting' | 'green' }
/** A4 sheet of durable labels. The QR holds only the permanent code: no name, address or internal information. */
export function LabelSheet({ labels, layout, onClosed }: { labels: Label[]; layout: '2x4' | '3x7' | '1x1'; onClosed: () => void }) {
  const l = useL(); const [svg, setSvg] = useState<string[] | null>(null);
  useEffect(() => { let live = true; void Promise.all(labels.map((x) => QR.toString(x.code, { type: 'svg', errorCorrectionLevel: 'H', margin: 2 }))).then((r) => { if (live) setSvg(r); }); return () => { live = false; }; }, [labels]);
  useEffect(() => { if (!svg) return; const done = () => onClosed(); window.addEventListener('afterprint', done, { once: true }); const t = setTimeout(() => window.print(), 250); return () => { clearTimeout(t); window.removeEventListener('afterprint', done); }; }, [svg, onClosed]);
  if (!svg) return null;
  return createPortal(<div className={cn('print-root labels', `labels-${layout}`)}>{labels.map((x, i) => <section key={x.code} className="label"><header><img src={logo} alt="" /><div><b>{translate('ar', 'k.org').split(' — ')[0]}</b><span dir="ltr">{translate('fr', 'k.org').split(' — ')[0]}</span></div></header><div className="qr" dangerouslySetInnerHTML={{ __html: svg[i] }} /><p className="code" dir="ltr">{x.code}</p><p className="hint">{l.t('k.scanHint')}</p></section>)}</div>, document.body);
}
