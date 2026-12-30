import { useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { BrandLogo } from '@/components/shell/BrandLogo';
import { useApp } from '@/store/appStore';
import { ApiError } from './core/client';
import { changePassword, signIn, signOut, useSession } from './core/store';
import { LanguageButtons } from './Shell';
import { switchWorkspace } from './workspace';
import { Btn, useL } from './ui/kit';

export function SignIn() {
  const l = useL(); const { t } = useApp(); const mustChange = useSession((s) => s.phase === 'password');
  const [a, setA] = useState(''); const [b, setB] = useState(''); const [again, setAgain] = useState(''); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async () => {
    setError(null);
    if (mustChange && b !== again) { setError(t('c.passwordsDiffer')); return; }
    setBusy(true);
    try { if (mustChange) await changePassword(a, b); else await signIn(a.trim(), b); } catch (e) { setError(e instanceof ApiError ? l.error(e) : t('oerr.UNEXPECTED')); } finally { setBusy(false); }
    if (!mustChange) setB('');
  };
  const field = 'input min-h-[3rem]';
  const box = (id: string, label: string, value: string, set: (v: string) => void, type: string, auto: string) => (
    <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label><input id={id} className={field} type={type} value={value} autoComplete={auto} autoCapitalize="none" dir="ltr" required onChange={(e) => set(e.target.value)} /></div>
  );
  return (
    <div className="grid min-h-screen bg-white text-ink-900 dark:bg-ink-950 dark:text-ink-100 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="relative flex flex-col items-center justify-center gap-5 overflow-hidden bg-side px-6 py-8 text-center text-white lg:gap-8 lg:p-12">
        <Contours />
        <BrandLogo size={240} className="relative !h-28 !w-28 lg:!h-60 lg:!w-60" />
        <div className="relative"><p className="text-2xl font-bold lg:text-3xl">{t('appShort')}</p><p className="mt-2 max-w-md text-base text-success-100">{t('appName')}</p></div>
      </div>
      <div className="flex flex-col"><div className="flex justify-end p-4"><LanguageButtons /></div>
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-5 pb-16">
        <h1 className="text-2xl font-bold">{t(mustChange ? 'c.setPassword' : 'signIn')}</h1>
        <form className="mt-6 space-y-5" onSubmit={(e) => { e.preventDefault(); void go(); }}>
          {mustChange && <p className="text-sm leading-relaxed text-ink-600 dark:text-ink-300">{t('c.mustChange')}</p>}
          {error && <p role="alert" className="rounded-xl bg-danger-50 px-3.5 py-3 text-sm text-danger-700 dark:bg-danger-600/15 dark:text-danger-300">{error}</p>}
          {mustChange ? <>{box('cur', t('c.currentPassword'), a, setA, 'password', 'current-password')}{box('new', t('c.newPassword'), b, setB, 'password', 'new-password')}{box('rep', t('c.repeatPassword'), again, setAgain, 'password', 'new-password')}</>
            : <>{box('user', t('username'), a, setA, 'text', 'username')}{box('pass', t('password'), b, setB, 'password', 'current-password')}</>}
          <Btn type="submit" kind="primary" busy={busy} className="min-h-[3rem] w-full">{mustChange ? t('c.setPassword') : t('signIn')}</Btn>
          {mustChange && <Btn kind="ghost" className="w-full" onClick={() => void signOut().catch(() => undefined)}>{t('logout')}</Btn>}
        </form>
        {!mustChange && <button type="button" onClick={() => switchWorkspace('demo')} className="mt-8 flex min-h-[2.75rem] items-center justify-center gap-2 text-sm text-ink-600 underline-offset-4 hover:underline dark:text-ink-300"><FlaskConical className="h-4 w-4" aria-hidden="true" />{t('c.openDemo')}</button>}
      </main></div>
    </div>
  );
}
/** Contour lines, as on a relief map. Decoration only. */
function Contours() {
  const ring = (r: number, k: number) => Array.from({ length: 73 }, (_, i) => { const a = (i * Math.PI) / 36; const d = r * (1 + 0.16 * Math.sin(3 * a + k) + 0.09 * Math.cos(5 * a - k * 1.7)); return `${i ? 'L' : 'M'}${(d * Math.cos(a)).toFixed(1)} ${(d * 0.8 * Math.sin(a)).toFixed(1)}`; }).join('');
  return <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox="-300 -400 600 800" preserveAspectRatio="xMidYMid slice"><g fill="none" stroke="#97D36F" strokeOpacity=".16">{Array.from({ length: 15 }, (_, i) => <path key={i} d={ring(90 + i * 34, 0.4 + i * 0.13)} strokeWidth={i % 5 ? 1 : 2} />)}</g></svg>;
}
