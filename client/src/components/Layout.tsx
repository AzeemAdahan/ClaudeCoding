import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, BarChart3, Landmark, LayoutDashboard, LogOut, Menu as MenuIcon, Moon, PiggyBank, Plus, Repeat, Settings, Sun, Tags, Target, Monitor, X } from 'lucide-react';
import { api } from '../lib/api';
import { applyTheme, useTheme } from '../lib/store';
import { useSession } from '../lib/hooks';
import { cx, IconButton, Menu } from './ui';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/accounts', label: 'Accounts', icon: Landmark },
  { to: '/budgets', label: 'Budgets', icon: PiggyBank },
  { to: '/recurring', label: 'Bills & Subscriptions', icon: Repeat },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/goals', label: 'Goals', icon: Target },
  { to: '/categories', label: 'Categories & Rules', icon: Tags },
];

export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="9" fill="var(--brand)" /><path d="M9 21.5 14 15l3.5 3.5L23 10.5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /><circle cx="23" cy="10.5" r="2" fill="#fff" /></svg>
  );
}

function ThemeToggle() {
  const t = useTheme();
  const next = t === 'light' ? 'dark' : t === 'dark' ? 'system' : 'light';
  const Ico = t === 'light' ? Sun : t === 'dark' ? Moon : Monitor;
  return <IconButton label={`Theme: ${t}. Switch to ${next}`} onClick={() => applyTheme(next)}><Ico size={18} /></IconButton>;
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { data } = useSession();
  const qc = useQueryClient();
  const nav = useNavigate();
  const user = data?.user;
  const logout = async () => { await api.post('/auth/logout'); qc.clear(); nav('/'); await qc.invalidateQueries(); };
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2.5 px-5 h-16 shrink-0">
        <Logo /><span className="text-[17px] font-semibold tracking-tight">Ledger</span>
      </div>
      <div className="px-3 pb-2">
        <Menu label="Add new" align="left" trigger={<span className="flex items-center justify-center gap-2 h-10 w-[13.5rem] rounded-xl bg-brand text-white dark:text-[#0a0d14] text-sm font-medium hover:bg-brand-strong shadow-sm shadow-brand/20 transition-colors"><Plus size={16} />Add new</span>}
          items={[{ label: 'Transaction', icon: <ArrowLeftRight size={16} />, onClick: () => { nav('/transactions?new=1'); onNavigate?.(); } }, { label: 'Bill or subscription', icon: <Repeat size={16} />, onClick: () => { nav('/recurring?new=1'); onNavigate?.(); } },
            { label: 'Savings goal', icon: <Target size={16} />, onClick: () => { nav('/goals?new=1'); onNavigate?.(); } }, { label: 'Manual account', icon: <Landmark size={16} />, onClick: () => { nav('/accounts?new=1'); onNavigate?.(); } }]} />
      </div>
      <nav className="flex-1 px-3 py-2 space-y-0.5 overflow-y-auto" aria-label="Main">
        {NAV.map(({ to, label, icon: I, end }) => (
          <NavLink key={to} to={to} end={end} onClick={onNavigate}
            className={({ isActive }) => cx('group flex items-center gap-3 rounded-xl px-3 h-10 text-sm font-medium transition-all', isActive ? 'bg-brand-soft text-brand' : 'text-muted hover:bg-surface-2 hover:text-ink')}>
            <I size={18} strokeWidth={2} />{label}
          </NavLink>
        ))}
      </nav>
      <div className="p-3 border-t border-line">
        <div className="flex items-center gap-2.5 rounded-xl p-2">
          <div className="size-9 rounded-full bg-brand-soft text-brand grid place-items-center font-semibold text-sm">{(user?.name || 'U')[0]}</div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium truncate">{user?.name}</p>
            <p className="text-xs text-muted">{user?.is_demo ? 'Demo data' : 'Signed in with Plaid'}</p>
          </div>
          <ThemeToggle />
        </div>
        <div className="flex gap-1 mt-1">
          <NavLink to="/settings" onClick={onNavigate} className={({ isActive }) => cx('flex-1 flex items-center gap-2 rounded-lg px-3 h-9 text-sm', isActive ? 'bg-brand-soft text-brand' : 'text-muted hover:bg-surface-2 hover:text-ink')}><Settings size={16} />Settings</NavLink>
          <button onClick={logout} className="flex-1 flex items-center gap-2 rounded-lg px-3 h-9 text-sm text-muted hover:bg-surface-2 hover:text-ink"><LogOut size={16} />Sign out</button>
        </div>
      </div>
    </div>
  );
}

export function Shell() {
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  return (
    <div className="min-h-dvh">
      <aside className="hidden lg:block fixed inset-y-0 left-0 w-64 bg-surface border-r border-line z-30"><Sidebar /></aside>

      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between h-14 px-4 bg-surface/90 backdrop-blur border-b border-line">
        <div className="flex items-center gap-2"><Logo size={28} /><span className="font-semibold">Ledger</span></div>
        <div className="flex items-center gap-1">
          <IconButton label="Add transaction" onClick={() => nav('/transactions?new=1')}><Plus size={20} /></IconButton>
          <IconButton label="Open menu" onClick={() => setOpen(true)}><MenuIcon size={20} /></IconButton>
        </div>
      </header>
      {open && (
        <div className="lg:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/40 anim-fade" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-0 h-full w-72 bg-surface border-r border-line anim-slide">
            <IconButton label="Close menu" className="absolute right-3 top-3" onClick={() => setOpen(false)}><X size={18} /></IconButton>
            <Sidebar onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}

      <main className="lg:pl-64 pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
