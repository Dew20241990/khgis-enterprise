/* eslint-disable react-refresh/only-export-components */
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { workspace } from './institution/workspace';

// Two separate applications: the institution's records (central API) and the demonstration (bundled samples).
const Root = workspace === 'demo' ? lazy(() => import('./DemoRoot')) : lazy(() => import('./institution/InstitutionApp'));

createRoot(document.getElementById('root')!).render(<StrictMode><Suspense fallback={null}><Root /></Suspense></StrictMode>);
