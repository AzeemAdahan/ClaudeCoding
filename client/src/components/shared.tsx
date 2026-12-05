import { useEffect, useMemo, useState } from 'react';
import { useShowIncome } from '../lib/store';
import { Search } from 'lucide-react';
import { api } from '../lib/api';
import { useAccounts, useAction, useCategories } from '../lib/hooks';
import type { Category, Kind } from '../lib/types';
import { EMOJI_SETS, ICONS, ICON_CHOICES, ICON_GROUPS, Icon, isEmoji } from '../lib/icons';
import { Button, Field, Input, Modal, Segmented, Select, cx, finePointer } from './ui';

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}


const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#6a4ce2', '#ec4647', '#2aa7c9', '#7c6bd6', '#d96cb0', '#3d8f7a', '#c4572b'];

/** Make a category without leaving what you were doing. It is picked for you afterwards. */
export function NewCategory({ open, initialName = '', onClose, onCreated }: { open: boolean; initialName?: string; onClose: () => void; onCreated: (c: Category) => void }) {
  const { data } = useCategories();
  const showIncome = useShowIncome();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind>('expense');
  useEffect(() => { if (open) { setName(initialName); setKind('expense'); } }, [open, initialName]);
  const make = useAction(() => api.post<Category>('/categories', { name: name.trim(), kind, color: PALETTE[(data?.length ?? 0) % PALETTE.length], icon: 'tag' }), { success: 'Category added', onSuccess: (c) => { onCreated(c); onClose(); } });
  return (
    <Modal open={open} onClose={onClose} title="New category" size="sm" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!name.trim()} loading={make.isPending} onClick={() => make.mutate()}>Add category</Button></>}>
      <div className="space-y-4">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pets, Coffee, Kids" maxLength={40} autoFocus onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) make.mutate(); }} /></Field>
        <div><span className="block text-[13px] font-medium mb-1.5">Counts as</span><Segmented value={kind} onChange={setKind} options={[{ value: 'expense', label: 'Spending' }, ...(showIncome ? [{ value: 'income' as const, label: 'Income' }] : []), { value: 'transfer', label: 'Transfer' }]} /></div>
        <p className="text-xs text-muted">You can change the color and icon later in Categories. Merchants with the same word in the name will land here automatically.</p>
      </div>
    </Modal>
  );
}

const KIND_LABEL: Record<Kind, string> = { expense: 'Spending', income: 'Income', transfer: 'Transfers' };

/** Native select grouped by kind. Used where a compact control is enough. */
export function CategorySelect({ value, onChange, allowNone = true, noneLabel = 'Uncategorized', kinds, compact, ...rest }: { value: number | null | ''; onChange: (v: number | null) => void; allowNone?: boolean; noneLabel?: string; kinds?: Kind[]; compact?: boolean } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>) {
  const { data } = useCategories();
  const showIncome = useShowIncome();
  const groups = (['expense', 'income', 'transfer'] as Kind[]).filter((k) => (!kinds || kinds.includes(k)) && (showIncome || k !== 'income'));
  const [making, setMaking] = useState(false);
  return (
    <>
      <Select compact={compact} value={value ?? ''} onChange={(e) => { if (e.target.value === '__new') setMaking(true); else onChange(e.target.value ? Number(e.target.value) : null); }} {...rest}>
        {allowNone && <option value="">{noneLabel}</option>}
        {groups.map((k) => <optgroup key={k} label={KIND_LABEL[k]}>{(data ?? []).filter((c) => c.kind === k).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
        <option value="__new">＋ New category…</option>
      </Select>
      <NewCategory open={making} onClose={() => setMaking(false)} onCreated={(c) => onChange(c.id)} />
    </>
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
  const [making, setMaking] = useState<string | null>(null);
  const exact = (data ?? []).some((c) => c.name.toLowerCase() === q.trim().toLowerCase());
  return (
    <>
    <Modal open={open && making === null} onClose={onClose} title={title} size="sm">
      <div className="sticky top-0 z-10 bg-surface pb-3 -mx-1 px-1"><div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" /><Input autoFocus={finePointer()} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search categories" className="pl-9" enterKeyHint="search" /></div></div>
      <div className="-mx-1 px-1">
        {allowNone && !q && <button onClick={() => onPick(null)} className="w-full text-left rounded-lg px-2.5 py-2 text-sm text-muted hover:bg-surface-2">Uncategorized</button>}
        {(['expense', 'income', 'transfer'] as Kind[]).map((k) => {
          const items = list.filter((c) => c.kind === k);
          if (!items.length) return null;
          return (
            <div key={k} className="mb-2">
              <p className="text-[11px] uppercase tracking-wide font-semibold text-subtle px-2.5 py-1.5">{KIND_LABEL[k]}</p>
              {items.map((c) => (
                <button key={c.id} onClick={() => onPick(c)} className="press w-full flex items-center gap-3 rounded-xl px-2.5 py-2.5 text-[15px] hover:bg-surface-2 active:bg-surface-2 text-left">
                  <span className="size-7 rounded-lg grid place-items-center text-white shrink-0" style={{ background: c.color }}><Icon name={c.icon} size={14} /></span>{c.name}
                </button>
              ))}
            </div>
          );
        })}
        {!list.length && <p className="text-sm text-muted text-center py-6">No match.</p>}
        <button onClick={() => setMaking(q.trim())} className="w-full flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-brand font-medium hover:bg-surface-2 text-left mt-1">
          <span className="size-7 rounded-lg grid place-items-center bg-brand-soft shrink-0">＋</span>{q.trim() && !exact ? `Create “${q.trim()}”` : 'New category'}
        </button>
      </div>
    </Modal>
    <NewCategory open={making !== null} initialName={making ?? ''} onClose={() => setMaking(null)} onCreated={(c) => { setMaking(null); onPick(c); }} />
    </>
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

/** Pick a drawn icon from grouped sets, or any emoji. Search finds icons by name. */
export function IconPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [tab, setTab] = useState<'icons' | 'emoji'>(isEmoji(value) ? 'emoji' : 'icons');
  const [q, setQ] = useState('');
  const [typed, setTyped] = useState('');
  const groups = useMemo(() => {
    const listed = new Set(ICON_GROUPS.flatMap((g) => g.names));
    const rest = ICON_CHOICES.filter((n) => !listed.has(n));
    const all = [...ICON_GROUPS.map((g) => ({ label: g.label, names: g.names.filter((n) => n in ICONS) })), { label: 'More', names: rest }];
    const needle = q.trim().toLowerCase();
    return all.map((g) => ({ ...g, names: needle ? g.names.filter((n) => n.includes(needle) || g.label.toLowerCase().includes(needle)) : g.names })).filter((g) => g.names.length);
  }, [q]);
  const first = (s: string) => { const seg = (Intl as any).Segmenter ? [...new (Intl as any).Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((x: any) => x.segment) : [...s]; return seg[0] ?? ''; };
  const btn = (on: boolean) => cx('size-10 rounded-xl grid place-items-center border transition-colors shrink-0', on ? 'border-brand bg-brand-soft text-brand' : 'border-line text-muted hover:bg-surface-2');
  return (
    <div>
      <Segmented size="sm" value={tab} onChange={setTab} options={[{ value: 'icons', label: 'Icons' }, { value: 'emoji', label: 'Emoji' }]} />
      {tab === 'icons' ? (
        <>
          <div className="relative mt-3"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search icons, like pizza or car" className="pl-9 h-9 text-[13px]" aria-label="Search icons" /></div>
          <div className="mt-2 max-h-56 overflow-y-auto pr-1 space-y-3">
            {groups.map((g) => (
              <div key={g.label}>
                <p className="text-[11px] uppercase tracking-wide font-semibold text-subtle mb-1.5">{g.label}</p>
                <div className="flex flex-wrap gap-1.5">{g.names.map((n) => <button key={n} type="button" onClick={() => onChange(n)} aria-label={n} title={n} className={btn(value === n)}><Icon name={n} size={18} /></button>)}</div>
              </div>
            ))}
            {!groups.length && <p className="text-sm text-muted py-4 text-center">No icon with that name. Try an emoji.</p>}
          </div>
        </>
      ) : (
        <>
          <div className="flex gap-2 mt-3">
            <Input value={typed} onChange={(e) => { const g = first(e.target.value.trim()); setTyped(g); if (g) onChange(`e:${g}`); }} placeholder="Type or paste any emoji" className="h-9 text-[15px]" aria-label="Any emoji" />
            <span className="size-9 rounded-xl bg-surface-2 grid place-items-center shrink-0 text-xl">{isEmoji(value) ? value.slice(2) : '·'}</span>
          </div>
          <div className="mt-2 max-h-56 overflow-y-auto flex flex-wrap gap-1.5">{EMOJI_SETS.map((e) => <button key={e} type="button" onClick={() => { onChange(`e:${e}`); setTyped(''); }} aria-label={e} className={cx(btn(value === `e:${e}`), 'text-xl')}>{e}</button>)}</div>
        </>
      )}
    </div>
  );
}

/** A category's icon on its colour, the round badge used beside purchases. */
export function CatBadge({ icon, color, size = 40 }: { icon?: string | null; color?: string | null; size?: number }) {
  return <span className="rounded-full grid place-items-center text-white shrink-0" style={{ width: size, height: size, background: color ?? 'var(--subtle)' }}><Icon name={icon ?? 'circle-help'} size={Math.round(size * 0.43)} /></span>;
}
