import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { BrandLogo } from '@/components/shell/BrandLogo';
import { Skeleton, SkeletonRows } from '@/components/ui/Feedback';
import { ToastContainer } from '@/components/ui/Toast';
import { useDocumentSettings } from '@/lib/useDocumentSettings';
import { useApp } from '@/store/appStore';
import { boot, useSession, type Permission } from './core/store';
import { watchConnectivity } from './core/outbox';
import { Shell } from './Shell';
import { SignIn } from './SignIn';

const Dashboard = lazy(() => import('./pages/Dashboard')); const MapPage = lazy(() => import('./pages/MapPage')); const Tours = lazy(() => import('./pages/Tours')); const TourPage = lazy(() => import('./pages/TourPage'));
const Containers = lazy(() => import('./pages/Containers')); const Orders = lazy(() => import('./pages/Orders')); const Evidence = lazy(() => import('./pages/Evidence')); const Sectors = lazy(() => import('./pages/Sectors')); const Assignments = lazy(() => import('./pages/Assignments'));
const Field = lazy(() => import('./pages/Field')); const Reports = lazy(() => import('./pages/Reports')); const Communes = lazy(() => import('./pages/Communes')); const Users = lazy(() => import('./pages/Users')); const Journal = lazy(() => import('./pages/Journal')); const Fuel = lazy(() => import('./pages/Fuel')); const Tracking = lazy(() => import('./pages/Tracking')); const MapSettings = lazy(() => import('./pages/MapSettings')); const Waste = lazy(() => import('./pages/Waste'));
const Alerts = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Alerts }))); const Performance = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.PerformancePage })));
const registers = () => import('./pages/Registers');
const Points = lazy(() => registers().then((m) => ({ default: m.Points }))); const Lighting = lazy(() => registers().then((m) => ({ default: m.Lighting }))); const Green = lazy(() => registers().then((m) => ({ default: m.Green }))); const People = lazy(() => registers().then((m) => ({ default: m.People }))); const Fleet = lazy(() => registers().then((m) => ({ default: m.Fleet }))); const Equipment = lazy(() => registers().then((m) => ({ default: m.Equipment })));

function Waiting() {
  const { t } = useApp();
  return <div className="grid min-h-screen place-items-center bg-ink-50 dark:bg-ink-950"><div className="flex flex-col items-center gap-4 text-sm text-ink-600 dark:text-ink-300"><BrandLogo size={112} /><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />{t('c.loading')}</div></div>;
}
/** The page's outline while its code loads. */
function PageLoading() {
  const { t } = useApp();
  return <div role="status"><span className="sr-only">{t('c.loading')}</span><Skeleton className="mb-6 h-9 w-56" /><div className="card"><SkeletonRows count={7} /></div></div>;
}
function Guard({ needs, children }: { needs: Permission; children: ReactNode }) {
  const ok = useSession((s) => s.user?.permissions.includes(needs) ?? false);
  return ok ? <>{children}</> : <Navigate to="/" replace />;
}
export default function InstitutionApp() {
  useDocumentSettings();
  const phase = useSession((s) => s.phase); const perms = useSession((s) => s.user?.permissions);
  useEffect(() => { void boot(); }, []);
  useEffect(() => (phase === 'ready' ? watchConnectivity() : undefined), [phase]);
  useEffect(() => {
    if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
  }, []);
  if (phase === 'starting' || phase === 'loading') return <Waiting />;
  if (phase !== 'ready') return <><SignIn /><ToastContainer /></>;
  const r = (path: string, needs: Permission, el: ReactNode) => <Route path={path} element={<Guard needs={needs}>{el}</Guard>} />;
  // Field workers open on their tasks, everyone else on the dashboard.
  const home = perms?.includes('report.view') ? <Dashboard /> : perms?.includes('field.submit') ? <Navigate to="/field" replace /> : <Dashboard />;
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Shell>
        <Suspense fallback={<PageLoading />}>
          <Routes>
            <Route path="/" element={home} />
            {r('/map', 'ops.view', <MapPage />)}{r('/alerts', 'ops.view', <Alerts />)}{r('/tracking', 'tracking.live', <Tracking />)}{r('/field', 'field.submit', <Field />)}{r('/tours', 'ops.view', <Tours />)}{r('/tours/:id', 'ops.view', <TourPage />)}{r('/waste', 'ops.view', <Waste />)}{r('/points', 'ops.view', <Points />)}{r('/containers', 'ops.view', <Containers />)}
            {r('/lighting', 'ops.view', <Lighting />)}{r('/green', 'ops.view', <Green />)}{r('/orders', 'ops.view', <Orders />)}{r('/evidence', 'report.view', <Evidence />)}{r('/sectors', 'ops.view', <Sectors />)}{r('/assignments', 'ops.view', <Assignments />)}{r('/communes', 'ops.view', <Communes />)}
            {r('/people', 'report.view', <People />)}{r('/fleet', 'report.view', <Fleet />)}{r('/equipment', 'report.view', <Equipment />)}{r('/fuel', 'report.view', <Fuel />)}{r('/performance', 'report.view', <Performance />)}{r('/reports', 'report.view', <Reports />)}{r('/users', 'user.manage', <Users />)}{r('/map-settings', 'gis.configure', <MapSettings />)}{r('/journal', 'audit.view', <Journal />)}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Shell>
      <ToastContainer />
    </BrowserRouter>
  );
}
