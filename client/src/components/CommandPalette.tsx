import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftRight, CornerDownLeft, ScanText, EyeOff, Inbox, Moon, Plus, Search, Settings, Sparkles, Target } from 'lucide-react';
import { applyTheme, closePalette, getPrivate, getTheme, openAgent, openQuickAdd, openScan, setPrivate, useShowIncome, useUi } from '../lib/store';
import { useApi } from '../lib/hooks';
import { fmtDate, money } from '../lib/format';
import type { TxList } from '../lib/types';
import { useDebounced } from './shared';
import { NAV } from './nav';
import { cx } from './ui';

interface Cmd { id: string; label: string; hint?: string; icon: React.ReactNode; run: () => void; keywords?: string }

/** Ctrl or Cmd K: jump anywhere, run an action, or find a transaction. */
export function CommandPalette() {
  const { palette } = useUi();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const dq = useDebounced(q.trim(), 200);
  const tx = useApi<TxList>('/transactions', { q: dq, limit: 6 }, palette && dq.length >= 2);

  useEffect(() => { if (palette) { setQ(''); setIdx(0); setTimeout(() => input.current?.focus(), 10); } }, [palette]);

  const go = (to: string) => () => nav(to);
  const showIncome = useShowIncome();
  const commands = useMemo<Cmd[]>(() => [
    { id: 'a-ai', label: 'Ask Claude', icon: <Sparkles size={16} />, run: openAgent, keywords: 'ai assistant agent chat claude help' },
    { id: 'a-exp', label: 'Add an expense', icon: <Plus size={16} />, run: () => openQuickAdd('expense'), keywords: 'new spend purchase' },
    { id: 'a-scan', label: 'Scan a screenshot', icon: <ScanText size={16} />, run: openScan, keywords: 'upload photo receipt notification banner ocr' },
    ...(showIncome ? [{ id: 'a-inc', label: 'Add income', icon: <Plus size={16} />, run: () => openQuickAdd('income'), keywords: 'new paycheck' }] : []),
    { id: 'a-tr', label: 'Transfer between accounts', icon: <ArrowLeftRight size={16} />, run: () => openQuickAdd('transfer'), keywords: 'move money' },
    { id: 'a-goal', label: 'New savings goal', icon: <Target size={16} />, run: go('/goals?new=1') },
    { id: 'a-bill', label: 'New bill or subscription', icon: <Plus size={16} />, run: go('/recurring?new=1') },
    { id: 'a-acct', label: 'New account', icon: <Plus size={16} />, run: go('/accounts?new=1') },
    { id: 'a-rev', label: 'Review captured transactions', icon: <Inbox size={16} />, run: go('/transactions?review=1'), keywords: 'inbox iphone' },
    { id: 'a-dark', label: 'Switch theme', icon: <Moon size={16} />, run: () => applyTheme(getTheme() === 'dark' ? 'light' : 'dark'), keywords: 'dark light mode' },
    { id: 'a-priv', label: 'Hide or show amounts', icon: <EyeOff size={16} />, run: () => setPrivate(!getPrivate()), keywords: 'privacy blur' },
    ...NAV.flatMap((g) => g.items.map((i) => ({ id: 'n-' + i.to, label: i.label, hint: 'Go to', icon: <i.icon size={16} />, run: go(i.to) }))),
    { id: 'n-set', label: 'Settings', hint: 'Go to', icon: <Settings size={16} />, run: go('/settings'), keywords: 'passcode capture backup' },
  ], [showIncome]); // eslint-disable-line react-hooks/exhaustive-deps

  const needle = q.trim().toLowerCase();
  const shown = needle ? commands.filter((c) => (c.label + ' ' + (c.keywords ?? '')).toLowerCase().includes(needle)) : commands.slice(0, 12);
  const txRows = (tx.data?.items ?? []).map<Cmd>((t) => ({
    id: 't-' + t.id, label: t.merchant, hint: `${fmtDate(t.date)} · ${money(t.amount)}`, icon: <ArrowLeftRight size={16} />, run: go('/transactions?q=' + encodeURIComponent(t.merchant)),
  }));
  const list = [...shown, ...txRows];
  useEffect(() => setIdx(0), [q]);

  if (!palette) return null;
  const choose = (c?: Cmd) => { if (!c) return; closePalette(); c.run(); };
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-4 pt-[10vh]" onKeyDown={(e) => {
      if (e.key === 'Escape') closePalette();
      else if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(list.length - 1, i + 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(list[idx]); }
    }}>
      <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px] anim-fade" onClick={closePalette} />
      <div role="dialog" aria-modal="true" aria-label="Command palette" className="relative w-full max-w-xl rounded-3xl border border-line bg-surface shadow-2xl anim-pop overflow-hidden">
        <div className="flex items-center gap-3 px-5 h-14 border-b border-line">
          <Search size={18} className="text-subtle" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search or jump to…" className="flex-1 bg-transparent outline-none text-[15px] placeholder:text-subtle" />
          <kbd className="hidden sm:block text-[11px] text-subtle border border-line rounded-md px-1.5 py-0.5">esc</kbd>
        </div>
        <ul className="max-h-[56vh] overflow-y-auto p-2" role="listbox">
          {list.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === idx}>
              <button onMouseEnter={() => setIdx(i)} onClick={() => choose(c)} className={cx('w-full flex items-center gap-3 rounded-2xl px-3 h-11 text-sm text-left', i === idx ? 'bg-brand-soft text-brand' : 'text-ink')}>
                <span className="size-7 rounded-xl bg-surface-2 grid place-items-center text-muted shrink-0">{c.icon}</span>
                <span className="flex-1 truncate">{c.label}</span>
                {c.hint && <span className="text-xs text-subtle num">{c.hint}</span>}
                {i === idx && <CornerDownLeft size={14} className="text-subtle" />}
              </button>
            </li>
          ))}
          {!list.length && <li className="text-sm text-muted text-center py-8">Nothing matches “{q}”.</li>}
        </ul>
      </div>
    </div>, document.body);
}
