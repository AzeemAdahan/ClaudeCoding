import { useEffect, useMemo, useState } from 'react';
import { useShowIncome } from '../lib/store';
import { Search } from 'lucide-react';
import { useAccounts, useCategories } from '../lib/hooks';
import type { Category, Kind } from '../lib/types';
import { Icon } from '../lib/icons';
import { Input, Modal, Select, cx } from './ui';

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

const KIND_LABEL: Record<Kind, string> = { expense: 'Spending', income: 'Income', transfer: 'Transfers' };

/** Native select grouped by kind. Used where a compact control is enough. */
export function CategorySelect({ value, onChange, allowNone = true, noneLabel = 'Uncategorized', kinds, compact, ...rest }: { value: number | null | ''; onChange: (v: number | null) => void; allowNone?: boolean; noneLabel?: string; kinds?: Kind[]; compact?: boolean } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>) {
  const { data } = useCategories();
  const showIncome = useShowIncome();
  const groups = (['expense', 'income', 'transfer'] as Kind[]).filter((k) => (!kinds || kinds.includes(k)) && (showIncome || k !== 'income'));
  return (
    <Select compact={compact} value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} {...rest}>
      {allowNone && <option value="">{noneLabel}</option>}
      {groups.map((k) => <optgroup key={k} label={KIND_LABEL[k]}>{(data ?? []).filter((c) => c.kind === k).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
    </Select>
  );
}

export function AccountSelect({ value, onChange, allowAll, allLabel = 'All accounts', compact, manualOnly, ...rest }: { value: number | ''; onChange: (v: number | '') => void; allowAll?: boolean; allLabel?: string; compact?: boolean; manualOnly?: boolean } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>) {
  const { data } = useAccounts();
  return (
    <Select compact={compact} value={value} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : '')} {...rest}>
      {allowAll && <option value="">{allLabel}</option>}
      {(data?.accounts ?? []).filter((a) => !manualOnly || !a.item_id).map((a) => <option key={a.id} value={a.id}>{a.name}{a.mask ? ` ··${a.mask}` : ''}</option>)}
    </Select>
  );
}

/** Searchable category chooser for quick recategorising. */
export function CategoryPicker({ open, onClose, onPick, title = 'Choose a category', allowNone }: { open: boolean; onClose: () => void; onPick: (c: Category | null) => void; title?: string; allowNone?: boolean }) {
  const { data } = useCategories();
  const [q, setQ] = useState('');
  useEffect(() => { if (open) setQ(''); }, [open]);
  const showIncome = useShowIncome();
  const list = useMemo(() => (data ?? []).filter((c) => c.name.toLowerCase().includes(q.toLowerCase()) && (showIncome || c.kind !== 'income')), [data, q, showIncome]);
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      <div className="relative mb-3"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" /><Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search categories" className="pl-9" /></div>
      <div className="max-h-[50vh] overflow-y-auto -mx-1 px-1">
        {allowNone && !q && <button onClick={() => onPick(null)} className="w-full text-left rounded-lg px-2.5 py-2 text-sm text-muted hover:bg-surface-2">Uncategorized</button>}
        {(['expense', 'income', 'transfer'] as Kind[]).map((k) => {
          const items = list.filter((c) => c.kind === k);
          if (!items.length) return null;
          return (
            <div key={k} className="mb-2">
              <p className="text-[11px] uppercase tracking-wide font-semibold text-subtle px-2.5 py-1.5">{KIND_LABEL[k]}</p>
              {items.map((c) => (
                <button key={c.id} onClick={() => onPick(c)} className="w-full flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm hover:bg-surface-2 text-left">
                  <span className="size-7 rounded-lg grid place-items-center text-white shrink-0" style={{ background: c.color }}><Icon name={c.icon} size={14} /></span>{c.name}
                </button>
              ))}
            </div>
          );
        })}
        {!list.length && <p className="text-sm text-muted text-center py-6">No match.</p>}
      </div>
    </Modal>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: string; count?: number }[] }) {
  return (
    <div className="flex gap-1 border-b border-line mb-5 overflow-x-auto" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)}
          className={cx('relative px-3.5 h-10 text-sm font-medium whitespace-nowrap transition-colors', value === t.value ? 'text-brand' : 'text-muted hover:text-ink')}>
          {t.label}{t.count != null && <span className="ml-1.5 text-xs text-subtle num">{t.count}</span>}
          {value === t.value && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand" />}
        </button>
      ))}
    </div>
  );
}
