import { lazy, useEffect, type ComponentType } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, LOCAL } from './lib/api';
import { setCurrency } from './lib/format';
import { useSession } from './lib/hooks';
import { Shell } from './components/Layout';
import { OAuthResume } from './components/plaid';
import { SignIn, signInWithPlaid } from './pages/SignIn';
import { Skeleton, ToastHost } from './components/ui';
import { Transactions } from './pages/Transactions';
import { Calendar } from './pages/Calendar';
import { Plan } from './pages/Plan';
import { More } from './pages/More';
import { Onboarding } from './components/Onboarding';

// The screens you open first ship in the main file. The rest load on first visit, and are
// fetched quietly a few seconds after start so a later tap never waits.
const later: (() => Promise<unknown>)[] = [];
function page<M>(load: () => Promise<M>, pick: (m: M) => ComponentType) {
  later.push(load);
  return lazy(() => load().then((m) => ({ default: pick(m) })));
}
const Dashboard = page(() => import('./pages/Dashboard'), (m) => m.Dashboard);
const Accounts = page(() => import('./pages/Accounts'), (m) => m.Accounts);
const AccountDetail = page(() => import('./pages/AccountDetail'), (m) => m.AccountDetail);
const DataPage = page(() => import('./pages/DataPage'), (m) => m.DataPage);
const Budgets = page(() => import('./pages/Budgets'), (m) => m.Budgets);
const Recurring = page(() => import('./pages/Recurring'), (m) => m.Recurring);
const Reports = page(() => import('./pages/Reports'), (m) => m.Reports);
const Savings = page(() => import('./pages/Savings'), (m) => m.Savings);
const Goals = page(() => import('./pages/Goals'), (m) => m.Goals);
const Categories = page(() => import('./pages/Categories'), (m) => m.Categories);
const SettingsPage = page(() => import('./pages/Settings'), (m) => m.SettingsPage);
const Debts = page(() => import('./pages/Debts'), (m) => m.Debts);
const Forecast = page(() => import('./pages/Forecast'), (m) => m.Forecast);
const People = page(() => import('./pages/People'), (m) => m.People);
const Tools = page(() => import('./pages/Tools'), (m) => m.Tools);
const Trips = page(() => import('./pages/Trips'), (m) => m.Trips);
const TripDetailPage = page(() => import('./pages/Trips'), (m) => m.TripDetailPage);
const CaptureLink = page(() => import('./pages/CaptureLink'), (m) => m.CaptureLink);
let warmed = false;
function warmPages() {
  if (warmed) return;
  warmed = true;
  const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 300));
  setTimeout(() => { let i = 0; const next = () => { if (i < later.length) later[i++]().catch(() => {}).finally(() => idle(next)); }; idle(next); }, 2500);
}

function Gate() {
  const { data, isLoading, error } = useSession();
  const qc = useQueryClient();
  useEffect(() => {
    const h = () => qc.invalidateQueries({ queryKey: ['session'] });
    window.addEventListener('ledger:unauth', h);
    return () => window.removeEventListener('ledger:unauth', h);
  }, [qc]);
  useEffect(() => { if (data?.user) setCurrency(data.user.currency); }, [data?.user]);
  useEffect(() => { if (data?.user?.onboarded) warmPages(); }, [data?.user?.onboarded]);

  if (isLoading) return <div className="min-h-dvh grid place-items-center"><Skeleton className="h-10 w-40" /></div>;
  if (error || !data) return <div className="min-h-dvh grid place-items-center text-muted p-6 text-center">{LOCAL ? 'Finance Pro could not start on this device. Close the app and open it again.' : "Can't reach the Finance Pro server. Is it running?"}</div>;
  if (!data.user) return <SignIn config={data.config} />;
  if (data.user.onboarded === 0) return <Onboarding />;
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Plan />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="debts" element={<Debts />} />
        <Route path="forecast" element={<Forecast />} />
        <Route path="people" element={<People />} />
        <Route path="tools" element={<Tools />} />
        <Route path="more" element={<More />} />
        <Route path="capture" element={<CaptureLink />} />
        <Route path="trips" element={<Trips />} />
        <Route path="trips/:id" element={<TripDetailPage />} />
        <Route path="calendar" element={<Calendar />} />
        <Route path="transactions" element={<Transactions />} />
        <Route path="accounts" element={<Accounts />} />
        <Route path="accounts/:id" element={<AccountDetail />} />
        <Route path="data" element={<DataPage />} />
        <Route path="budgets" element={<Budgets />} />
        <Route path="recurring" element={<Recurring />} />
        <Route path="reports" element={<Reports />} />
        <Route path="savings" element={<Savings />} />
        <Route path="goals" element={<Goals />} />
        <Route path="categories" element={<Categories />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

function OAuthRoute() {
  const nav = useNavigate();
  const qc = useQueryClient();
  return (
    <OAuthResume
      onDone={() => nav('/', { replace: true })}
      onSuccess={async (purpose, pt) => {
        if (purpose === 'signin') await signInWithPlaid(pt);
        else await api.post('/plaid/exchange', { public_token: pt });
        await qc.invalidateQueries();
      }}
    />
  );
}

// A static host cannot rewrite deep links, so the phone-only build keeps the page in the URL hash.
const Router = LOCAL ? HashRouter : BrowserRouter;

export default function App() {
  return (
    <Router>
      <Routes>
        <Route path="/oauth" element={<OAuthRoute />} />
        <Route path="/*" element={<Gate />} />
      </Routes>
      <ToastHost />
    </Router>
  );
}
