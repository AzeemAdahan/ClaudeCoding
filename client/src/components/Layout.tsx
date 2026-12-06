import { Component, Suspense, useEffect, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, BarChart3, CalendarCheck, Calculator, Eye, EyeOff, Landmark, LayoutGrid, LineChart, LogOut, Monitor, Moon, ChevronLeft, MoreHorizontal, PiggyBank, Plus, Search, Settings, Sparkles, Sun } from 'lucide-react';
import { api } from '../lib/api';
import { applyTheme, openAgent, openPalette, openQuickAdd, openScan, setPrivate, useTheme, usePrivate, useShowIncome, type Theme } from '../lib/store';
import { useSession } from '../lib/hooks';
import { BackupHandoffHost, BackupWherePrompt } from './BackupWhere';
import { cx, IconButton, Skeleton } from './ui';
import { NAV } from './nav';
import { QuickAdd } from './QuickAdd';
import { ScanSheet } from './ScanSheet';
import { CommandPalette } from './CommandPalette';
import { AgentSheet } from './AgentSheet';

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
export function ThemePicker() {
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

export function useLogout() {
  const qc = useQueryClient();
  const nav = useNavigate();
  return async () => { await api.post('/auth/logout'); qc.clear(); nav('/'); await qc.invalidateQueries(); };
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { data } = useSession();
  const user = data?.user;
  const logout = useLogout();
  const showIncome = useShowIncome();
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-5 h-[72px] shrink-0">
        <div className="flex items-center gap-2.5"><Logo /><span className="text-[17px] font-semibold tracking-tight">Finance Pro</span></div>
        <IconButton label="Search (Ctrl K)" onClick={() => { openPalette(); onNavigate?.(); }}><Search size={17} /></IconButton>
      </div>
      <div className="px-4 pb-3">
        <button onClick={() => { openQuickAdd(); onNavigate?.(); }} className="press w-full h-11 rounded-full bg-pill text-on-pill text-sm font-medium inline-flex items-center justify-center gap-2 shadow-sm hover:opacity-90"><Plus size={16} />Add transaction</button>
        <button onClick={() => { openAgent(); onNavigate?.(); }} className="press w-full h-11 mt-2 rounded-full bg-brand-soft text-brand text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90"><Sparkles size={16} />Ask Claude</button>
      </div>
      <nav className="flex-1 px-3 pb-2 overflow-y-auto" aria-label="Main">
        {NAV.map((g) => (
          <div key={g.group} className="mb-3">
            <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">{g.group}</p>
            {g.items.filter((i) => showIncome || !i.needsIncome).map(({ to, label, icon: I, end }) => (
              <NavLink key={to} to={to} end={end} onClick={onNavigate}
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
  { to: '/', label: 'Plan', icon: CalendarCheck, end: true, roots: ['/'] },
  { to: '/calendar', label: 'Activity', icon: ArrowLeftRight, roots: ['/calendar', '/transactions'] },
  { to: '/budgets', label: 'Budgets', icon: PiggyBank, roots: ['/budgets'] },
  { to: '/more', label: 'More', icon: MoreHorizontal, roots: ['/more'] },
] as const;
const TAB_ROOTS: string[] = TABS.flatMap((t) => [...t.roots]);

/** A floating glass tab bar with the add button beside it, the way iOS 26 lays out its own apps. */
function BottomBar() {
  const loc = useLocation();
  // Anything opened from More still lights up the More tab.
  const firstThree = TABS.slice(0, 3).flatMap((t) => [...t.roots]);
  const inFirst = (p: string) => firstThree.some((r) => (r === '/' ? p === '/' : p.startsWith(r)));
  const current = (t: (typeof TABS)[number]) => (t.to === '/more' ? !inFirst(loc.pathname) : t.roots.some((r) => (r === '/' ? loc.pathname === '/' : loc.pathname.startsWith(r))));
  return (
    <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 px-4 pointer-events-none" style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 14px)' }} aria-label="Tabs">
      <div className="pointer-events-auto mx-auto max-w-md flex items-center gap-3">
        <div className="glass flex-1 h-16 rounded-full flex items-stretch p-1.5 gap-1">
          {TABS.map((t) => {
            const on = current(t);
            return (
              <NavLink key={t.to} to={t.to} end={'end' in t} aria-current={on ? 'page' : undefined}
                className={cx('flex-1 rounded-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors', on ? 'bg-brand-soft text-brand' : 'text-muted')}>
                <t.icon size={22} strokeWidth={on ? 2.4 : 2} />{t.label}
              </NavLink>
            );
          })}
        </div>
        <button onClick={() => openQuickAdd()} aria-label="Add expense" className="press size-16 shrink-0 rounded-full bg-pill text-on-pill grid place-items-center shadow-lg shadow-black/25"><Plus size={28} strokeWidth={2.4} /></button>
      </div>
    </nav>
  );
}

function BackButton() {
  const nav = useNavigate();
  return <button onClick={() => (window.history.length > 1 ? nav(-1) : nav('/more'))} className="press -ml-2 h-11 pl-1.5 pr-3 rounded-full inline-flex items-center gap-0.5 text-brand font-medium"><ChevronLeft size={26} />Back</button>;
}

export function Shell() {
  const loc = useLocation();
  const isRoot = TAB_ROOTS.includes(loc.pathname);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [loc.pathname]);
  // Opening the app on a new day adds the repeating payments that came due while it was closed.
  const qcDue = useQueryClient();
  useEffect(() => {
    let day = new Date().toDateString();
    const h = () => {
      if (document.visibilityState !== 'visible' || day === new Date().toDateString()) return;
      day = new Date().toDateString();
      api.post<{ posted: number }>('/recurring/post-due').then((r) => { if (r.posted) qcDue.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' }); }).catch(() => {});
    };
    document.addEventListener('visibilitychange', h);
    return () => document.removeEventListener('visibilitychange', h);
  }, [qcDue]);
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

      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between h-14 px-4 bg-bg/80 backdrop-blur-xl" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        {isRoot ? <div className="flex items-center gap-2"><Logo size={28} /><span className="font-semibold tracking-tight">Finance Pro</span></div> : <BackButton />}
        <div className="flex items-center gap-0.5"><button onClick={openAgent} aria-label="Ask Claude" className="press h-9 px-3 mr-1 rounded-full bg-brand-soft text-brand text-sm font-semibold inline-flex items-center gap-1.5"><Sparkles size={15} />Claude</button><PrivacyToggle /><IconButton label="Search" onClick={openPalette}><Search size={19} /></IconButton></div>
      </header>

      <main className="lg:pl-64 pb-36 lg:pb-0">
        <div className="mx-auto max-w-[1180px] px-4 sm:px-6 lg:px-10 pt-2 pb-6 lg:py-9">
          <PageGuard key={loc.pathname}><Suspense fallback={<PageLoading />}><Outlet /></Suspense></PageGuard>
          <BackupWherePrompt />
          <BackupHandoffHost />
        </div>
      </main>

      <BottomBar />
      <QuickAdd />
      <ScanSheet />
      <CommandPalette />
      <AgentSheet />
    </div>
  );
}

function PageLoading() {
  return <div className="space-y-4 pt-2" aria-busy="true"><Skeleton className="h-9 w-44" /><Skeleton className="h-36" /><Skeleton className="h-56" /></div>;
}

/** If a screen fails to load or crashes, say so and offer a way out instead of a blank page. */
class PageGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="py-16 text-center">
        <p className="font-semibold">This screen did not open</p>
        <p className="text-sm text-muted mt-1">Your data is safe. Reloading usually fixes it.</p>
        <button onClick={() => location.reload()} className="press mt-4 h-11 px-5 rounded-2xl bg-pill text-on-pill font-semibold">Reload</button>
      </div>
    );
  }
}
