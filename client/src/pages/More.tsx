import { NavLink, Navigate } from 'react-router-dom';
import { ChevronRight, LogOut, Plus, ScanText, Settings } from 'lucide-react';
import { openQuickAdd, openScan, useShowIncome } from '../lib/store';
import { useSession } from '../lib/hooks';
import { NAV } from '../components/nav';
import { ThemePicker, useLogout } from '../components/Layout';

/** The "More" tab: every screen, grouped, with a hint under each name. Like the Settings app. */
export function More() {
  const { data } = useSession();
  const showIncome = useShowIncome();
  const logout = useLogout();
  // On a wide screen the sidebar already lists everything.
  if (typeof matchMedia === 'function' && matchMedia('(min-width: 1024px)').matches) return <Navigate to="/" replace />;
  return (
    <div className="pb-6">
      <h1 className="text-[34px] leading-tight font-bold tracking-tight px-1 pt-1">More</h1>
      <p className="text-sm text-muted px-1 mb-4">{data?.user?.is_demo ? 'Demo data' : data?.user?.name}</p>

      <div className="grid grid-cols-2 gap-3">
        <button onClick={() => openQuickAdd()} className="press rounded-[22px] bg-pill text-on-pill p-4 text-left"><Plus size={22} /><span className="block mt-3 font-semibold">Add expense</span></button>
        <button onClick={openScan} className="press rounded-[22px] bg-brand-soft text-ink p-4 text-left"><ScanText size={22} className="text-brand" /><span className="block mt-3 font-semibold">Scan screenshot</span></button>
      </div>

      {NAV.map((g) => {
        // The tab bar already holds Plan, Activity and Budgets.
        const items = g.items.filter((i) => (showIncome || !i.needsIncome) && !['/', '/calendar', '/transactions', '/budgets'].includes(i.to));
        if (!items.length) return null;
        return (
          <section key={g.group} className="mt-6">
            <h2 className="text-[13px] font-semibold text-muted px-3 mb-1.5">{g.group}</h2>
            <div className="rounded-[22px] bg-surface border border-line divide-y divide-line overflow-hidden">
              {items.map(({ to, label, desc, icon: I }) => (
                <NavLink key={to} to={to} className="press flex items-center gap-3.5 px-4 min-h-[60px] py-2">
                  <span className="size-9 rounded-[11px] bg-brand-soft text-brand grid place-items-center shrink-0"><I size={18} /></span>
                  <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{label}</span><span className="block text-xs text-muted truncate">{desc}</span></span>
                  <ChevronRight size={18} className="text-subtle shrink-0" />
                </NavLink>
              ))}
            </div>
          </section>
        );
      })}

      <section className="mt-6">
        <h2 className="text-[13px] font-semibold text-muted px-3 mb-1.5">Appearance</h2>
        <div className="rounded-[22px] bg-surface border border-line p-3"><ThemePicker /></div>
      </section>

      <section className="mt-6">
        <div className="rounded-[22px] bg-surface border border-line divide-y divide-line overflow-hidden">
          <NavLink to="/settings" className="press flex items-center gap-3.5 px-4 min-h-[56px]"><span className="size-9 rounded-[11px] bg-surface-2 grid place-items-center shrink-0"><Settings size={18} /></span><span className="flex-1 text-[15px] font-medium">Settings and backup</span><ChevronRight size={18} className="text-subtle" /></NavLink>
          <button onClick={logout} className="press w-full flex items-center gap-3.5 px-4 min-h-[56px] text-left"><span className="size-9 rounded-[11px] bg-surface-2 grid place-items-center shrink-0"><LogOut size={18} /></span><span className="flex-1 text-[15px] font-medium">Lock Finance Pro</span></button>
        </div>
      </section>
    </div>
  );
}
