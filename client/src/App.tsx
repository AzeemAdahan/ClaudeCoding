import { useEffect } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, LOCAL } from './lib/api';
import { setCurrency } from './lib/format';
import { useSession } from './lib/hooks';
import { Shell } from './components/Layout';
import { OAuthResume } from './components/plaid';
import { SignIn, signInWithPlaid } from './pages/SignIn';
import { Skeleton, ToastHost } from './components/ui';
import { Dashboard } from './pages/Dashboard';
import { Transactions } from './pages/Transactions';
import { Calendar } from './pages/Calendar';
import { Accounts } from './pages/Accounts';
import { AccountDetail } from './pages/AccountDetail';
import { DataPage } from './pages/DataPage';
import { Budgets } from './pages/Budgets';
import { Recurring } from './pages/Recurring';
import { Reports } from './pages/Reports';
import { Goals } from './pages/Goals';
import { Categories } from './pages/Categories';
import { SettingsPage } from './pages/Settings';
import { Plan } from './pages/Plan';
import { Debts } from './pages/Debts';
import { Forecast } from './pages/Forecast';
import { People } from './pages/People';
import { Tools } from './pages/Tools';
import { Trips, TripDetailPage } from './pages/Trips';
import { Onboarding } from './components/Onboarding';
import { CaptureLink } from './pages/CaptureLink';
import { More } from './pages/More';

function Gate() {
  const { data, isLoading, error } = useSession();
  const qc = useQueryClient();
  useEffect(() => {
    const h = () => qc.invalidateQueries({ queryKey: ['session'] });
    window.addEventListener('ledger:unauth', h);
    return () => window.removeEventListener('ledger:unauth', h);
  }, [qc]);
  useEffect(() => { if (data?.user) setCurrency(data.user.currency); }, [data?.user]);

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
