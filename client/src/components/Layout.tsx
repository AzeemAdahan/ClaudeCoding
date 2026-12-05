import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, BarChart3, CalendarCheck, Calculator, Eye, EyeOff, Landmark, LayoutGrid, LineChart, LogOut, Monitor, Moon, MoreHorizontal, PiggyBank, Plus, Repeat, Search, Settings, Sun, Tags, Target, TrendingDown, Users, X, ScanText } from 'lucide-react';
import { api } from '../lib/api';
import { applyTheme, openPalette, openQuickAdd, openScan, setPrivate, useTheme, usePrivate, type Theme } from '../lib/store';
import { useSession } from '../lib/hooks';
import { cx, IconButton } from './ui';
import { NAV } from './nav';
import { QuickAdd } from './QuickAdd';
import { ScanSheet } from './ScanSheet';
import { CommandPalette } from './CommandPalette';

export { NAV };

export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="10" fill="var(--pill)" /><path d="M9 21.5 14 15l3.5 3.5L23 10.5" fill="none" stroke="var(--on-pill)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /><circle cx="23" cy="10.5" r="2" fill="var(--on-pill)" /></svg>
  );
}

function ThemeToggle() {
  const t = useTheme();
  const next = t === 'light' ? 'dark' : t === 'dark' ? 'system' : 'light';
  const Ico = t === 'light' ? Sun : t === 'dark' ? Moon : Monitor;
  return <IconButton label={`Theme: ${t}. Switch to ${next}`} onClick={() => applyTheme(next)}><Ico size={18} /></IconButton>;
}

/** Light, dark or follow the phone. */
function ThemePicker() {
  const t = useTheme();
  const opts: [Theme, typeof Sun, string][] = [['light', Sun, 'Light'], ['dark', Moon, 'Dark'], ['system', Monitor, 'Auto']];
  return (
    <div className="rounded-2xl bg-surface-2 p-1 flex" role="radiogroup" aria-label="Appearance">
      {opts.map(([v, I, l]) => (
        <button key={v} role="radio" aria-checked={t === v} aria-label={l} onClick={() => applyTheme(v)} className={cx('flex-1 rounded-xl grid place-items-center gap-0.5 py-1.5 text-[10.5px] font-medium', t === v ? 'bg-surface shadow-card text-brand' : 'text-muted')}><I size={16} />{l}</button>
      ))}
    </div>
  );
}

function PrivacyToggle() {
  const on = usePrivate();
  return <IconButton label={on ? 'Show amounts' : 'Hide amounts'} onClick={() => setPrivate(!on)}>{on ? <EyeOff size={18} /> : <Eye size={18} />}</IconButton>;
}

function useLogout() {
  const qc = useQueryClient();
  const nav = useNavigate();
  return async () => { await api.post('/auth/logout'); qc.clear(); nav('/'); await qc.invalidateQueries(); };
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { data } = useSession();
  const user = data?.user;
  const logout = useLogout();
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-5 h-[72px] shrink-0">
        <div className="flex items-center gap-2.5"><Logo /><span className="text-[17px] font-semibold tracking-tight">Ledger</span></div>
        <IconButton label="Search (Ctrl K)" onClick={() => { openPalette(); onNavigate?.(); }}><Search size={17} /></IconButton>
      </div>
      <div className="px-4 pb-3">
        <button onClick={() => { openQuickAdd(); onNavigate?.(); }} className="press w-full h-11 rounded-full bg-pill text-on-pill text-sm font-medium inline-flex items-center justify-center gap-2 shadow-sm hover:opacity-90"><Plus size={16} />Add transaction</button>
      </div>
      <nav className="flex-1 px-3 pb-2 overflow-y-auto" aria-label="Main">
        {NAV.map((g) => (
          <div key={g.group} className="mb-3">
            <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">{g.group}</p>
            {g.items.map(({ to, label, icon: I, ...r }) => (
              <NavLink key={to} to={to} end={'end' in r} onClick={onNavigate}
                className={({ isActive }) => cx('flex items-center gap-3 rounded-2xl px-3 h-10 text-sm font-medium transition-all', isActive ? 'bg-brand-soft text-brand' : 'text-muted hover:bg-surface-2 hover:text-ink')}>
                <I size={18} strokeWidth={2} />{label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="p-3 border-t border-line">
        <div className="flex items-center gap-2.5 rounded-2xl p-2">
          <div className="size-9 rounded-full bg-brand-soft text-brand grid place-items-center font-semibold text-sm">{(user?.name || 'U')[0]}</div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium truncate">{user?.name}</p>
            <p className="text-xs text-muted">{user?.is_demo ? 'Demo data' : 'Private to you'}</p>
          </div>
          <PrivacyToggle /><ThemeToggle />
        </div>
        <div className="flex gap-1 mt-1">
          <NavLink to="/settings" onClick={onNavigate} className={({ isActive }) => cx('flex-1 flex items-center gap-2 rounded-xl px-3 h-9 text-sm', isActive ? 'bg-brand-soft text-brand' : 'text-muted hover:bg-surface-2 hover:text-ink')}><Settings size={16} />Settings</NavLink>
          <button onClick={logout} className="flex-1 flex items-center gap-2 rounded-xl px-3 h-9 text-sm text-muted hover:bg-surface-2 hover:text-ink"><LogOut size={16} />Lock</button>
        </div>
      </div>
    </div>
  );
}

const TABS = [
  { to: '/', label: 'Plan', icon: CalendarCheck, end: true },
  { to: '/transactions', label: 'Activity', icon: ArrowLeftRight },
  { to: '/budgets', label: 'Budgets', icon: PiggyBank },
] as const;

function MoreSheet({ onClose }: { onClose: () => void }) {
  const { data } = useSession();
  const logout = useLogout();
  return (
    <div className="lg:hidden fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40 anim-fade" onClick={onClose} />
      <div className="absolute inset-x-0 bottom-0 bg-surface rounded-t-[28px] border-t border-line anim-sheet max-h-[86dvh] overflow-y-auto safe-bottom">
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-line" />
        <div className="flex items-center justify-between px-5 pt-3 pb-1">
          <div><p className="text-lg font-semibold tracking-tight">More</p><p className="text-xs text-muted">{data?.user?.name}{data?.user?.is_demo ? ' · demo data' : ''}</p></div>
          <IconButton label="Close" onClick={onClose}><X size={18} /></IconButton>
        </div>
        <div className="px-4 pb-4">
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button onClick={() => { onClose(); openScan(); }} className="press rounded-2xl bg-brand-soft p-3 flex items-center gap-3 text-left text-[13px] font-semibold"><span className="size-9 rounded-xl bg-surface grid place-items-center text-brand"><ScanText size={17} /></span>Scan a screenshot</button>
            <ThemePicker />
          </div>
          {NAV.map((g) => (
            <div key={g.group} className="mt-3">
              <p className="px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle">{g.group}</p>
              <div className="grid grid-cols-3 gap-2">
                {g.items.map(({ to, label, icon: I }) => (
                  <NavLink key={to} to={to} onClick={onClose} className={({ isActive }) => cx('press rounded-2xl p-3 flex flex-col items-start gap-2 text-[13px] font-medium leading-tight', isActive ? 'bg-brand-soft text-brand' : 'bg-surface-2 text-ink')}>
                    <span className="size-8 rounded-xl bg-surface grid place-items-center text-brand"><I size={16} /></span>{label}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
          <div className="mt-4 flex gap-2">
            <NavLink to="/settings" onClick={onClose} className="press flex-1 h-11 rounded-full bg-surface-2 inline-flex items-center justify-center gap-2 text-sm font-medium"><Settings size={16} />Settings</NavLink>
            <button onClick={() => { onClose(); logout(); }} className="press flex-1 h-11 rounded-full bg-surface-2 inline-flex items-center justify-center gap-2 text-sm font-medium"><LogOut size={16} />Lock</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function BottomBar({ onMore }: { onMore: () => void }) {
  const loc = useLocation();
  const moreActive = !TABS.some((t) => (t.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(t.to)));
  const tab = (t: (typeof TABS)[number]) => (
    <NavLink key={t.to} to={t.to} end={'end' in t} className={({ isActive }) => cx('flex-1 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium h-full transition-colors', isActive ? 'text-brand' : 'text-subtle')}>
      <t.icon size={22} strokeWidth={2} />{t.label}
    </NavLink>
  );
  return (
    <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-surface/92 backdrop-blur-xl border-t border-line safe-bottom" aria-label="Tabs">
      <div className="flex items-stretch h-[58px] max-w-lg mx-auto relative">
        {tab(TABS[0])}{tab(TABS[1])}
        <div className="flex-1 relative">
          <button onClick={() => openQuickAdd()} aria-label="Add transaction" className="press absolute left-1/2 -translate-x-1/2 -top-5 size-14 rounded-full bg-pill text-on-pill grid place-items-center shadow-lg shadow-black/20 ring-4 ring-bg"><Plus size={26} strokeWidth={2.4} /></button>
        </div>
        {tab(TABS[2])}
        <button onClick={onMore} className={cx('flex-1 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium h-full', moreActive ? 'text-brand' : 'text-subtle')}><MoreHorizontal size={22} />More</button>
      </div>
    </nav>
  );
}

export function Shell() {
  const [more, setMore] = useState(false);
  const loc = useLocation();
  useEffect(() => { setMore(false); window.scrollTo({ top: 0 }); }, [loc.pathname]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const typing = /^(input|textarea|select)$/i.test((e.target as HTMLElement)?.tagName) || (e.target as HTMLElement)?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
      else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === 'n') { e.preventDefault(); openQuickAdd(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  return (
    <div className="min-h-dvh">
      <aside className="hidden lg:block fixed inset-y-0 left-0 w-64 bg-surface border-r border-line z-30"><Sidebar /></aside>

      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between h-14 px-4 bg-bg/85 backdrop-blur-xl">
        <div className="flex items-center gap-2"><Logo size={28} /><span className="font-semibold tracking-tight">Ledger</span></div>
        <div className="flex items-center gap-0.5"><PrivacyToggle /><IconButton label="Search" onClick={openPalette}><Search size={19} /></IconButton></div>
      </header>

      <main className="lg:pl-64 pb-28 lg:pb-0">
        <div className="mx-auto max-w-[1180px] px-4 sm:px-6 lg:px-10 pt-2 pb-6 lg:py-9">
          <Outlet />
        </div>
      </main>

      <BottomBar onMore={() => setMore(true)} />
      {more && <MoreSheet onClose={() => setMore(false)} />}
      <QuickAdd />
      <ScanSheet />
      <CommandPalette />
    </div>
  );
}
