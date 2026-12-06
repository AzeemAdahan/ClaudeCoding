import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, CalendarDays, ChevronDown, Delete, Landmark, LayoutGrid, NotebookPen, Plane, Repeat as RepeatIcon, ScanText, Store } from 'lucide-react';
import { api } from '../lib/api';
import { buzz, closeQuickAdd, openScan, useShowIncome, useUi } from '../lib/store';
import { addDaysISO, currencySymbol, fmtDate, money, todayISO, toCents } from '../lib/format';
import { useAccounts, useAction, useApi, useCategories } from '../lib/hooks';
import type { Frequency, TxList, Trip } from '../lib/types';
import { RepeatSelect } from './Repeat';
import { Icon } from '../lib/icons';
import { CategoryPicker, CategoryTile, useDebounced } from './shared';
import { Button, cx, Modal, Segmented } from './ui';

type Kind = 'expense' | 'income' | 'transfer';
type Key = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | '0' | 'del';
const KEYS: Key[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'];

/** What a key does to the amount being typed. Two decimals at most, seven digits before the point. */
export function typeKey(a: string, k: Key): string {
  if (k === 'del') return a.slice(0, -1);
  if (k === '.') return a.includes('.') ? a : (a || '0') + '.';
  const [int, dec] = a.split('.');
  if (dec !== undefined) return dec.length >= 2 ? a : a + k;
  if (int.length >= 7) return a;
  return a === '0' ? k : a + k;
}
const doneKey = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } };
const grouped = (a: string) => {
  const [int, dec] = a.split('.');
  const i = (int || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return dec === undefined ? i : `${i}.${dec}`;
};

/**
 * Adding a purchase, built for one thumb: a big amount with its own keypad, your usual
 * categories in a row under it, and everything else optional. Opens from + or the N key.
 */
export function QuickAdd() {
  const { quickAdd } = useUi();
  const showIncome = useShowIncome();
  const open = quickAdd !== null;
  const { data: accts } = useAccounts();
  const { data: cats } = useCategories();
  const recent = useApi<TxList>('/transactions', { limit: 120 }, open);

  const [kind, setKind] = useState<Kind>('expense');
  const [amount, setAmount] = useState('');
  const [pad, setPad] = useState(true);
  const [name, setName] = useState('');
  const [cat, setCat] = useState<number | null>(null);
  const [touchedCat, setTouchedCat] = useState(false);
  const [hint, setHint] = useState('');
  const dname = useDebounced(name, 350);
  const [account, setAccount] = useState<number | ''>('');
  const [to, setTo] = useState<number | ''>('');
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [picker, setPicker] = useState(false);
  const [tripId, setTripId] = useState<number | ''>('');
  const [shake, setShake] = useState(0);
  const [repeat, setRepeat] = useState<Frequency | ''>('');
  const trips = useApi<{ trips: Trip[] }>('/trips', {}, open);
  const tripList = (trips.data?.trips ?? []).filter((t) => t.status !== 'past' || (t.end_date >= addDaysISO(todayISO(), -14)));
  // Default to the trip you are on right now
  useEffect(() => { if (open) setTripId(quickAdd?.tripId ?? trips.data?.trips.find((t) => t.start_date <= todayISO() && t.end_date >= todayISO())?.id ?? ''); }, [open, trips.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    setKind(quickAdd?.kind === 'income' && !showIncome ? 'expense' : quickAdd?.kind ?? 'expense'); setAmount(''); setPad(true); setName(''); setCat(null); setTouchedCat(false); setDate(quickAdd?.date ?? todayISO()); setNotes(''); setRepeat(''); setTo(quickAdd?.to ?? '');
    const last = Number(localStorage.getItem('ledger-last-account'));
    const list = (accts?.accounts ?? []).filter((a) => a.id !== quickAdd?.to);
    // Moving money into a savings account? Take it from the account you use most, not from itself.
    setAccount(list.find((a) => a.id === last)?.id ?? (quickAdd?.to ? list.find((a) => a.type === 'checking')?.id : undefined) ?? list.find((a) => a.type === 'credit')?.id ?? list.find((a) => a.type === 'checking')?.id ?? list[0]?.id ?? '');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && account === '' && accts?.accounts.length) setAccount(accts.accounts[0].id); }, [open, account, accts]);

  const items = recent.data?.items ?? [];
  const merchants = useMemo(() => [...new Set(items.map((t) => t.merchant))].slice(0, 40), [items]);
  const usage = useMemo(() => {
    const m = new Map<number, number>();
    for (const t of items) if (t.category_id) m.set(t.category_id, (m.get(t.category_id) ?? 0) + 1);
    return m;
  }, [items]);
  const wanted = kind === 'income' ? 'income' : 'expense';
  const chips = useMemo(() => {
    const list = (cats ?? []).filter((c) => c.kind === wanted).sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0)).slice(0, 7);
    // A category picked from the full list goes to the front so you can see it is chosen.
    const picked = cat != null && !list.some((c) => c.id === cat) ? cats?.find((c) => c.id === cat) : undefined;
    return picked ? [picked, ...list.slice(0, 6)] : list;
  }, [cats, usage, wanted, cat]);

  const popular = useMemo(() => (cats ?? []).filter((c) => c.kind === wanted && usage.has(c.id)).sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0)).slice(0, 8).map((c) => c.id), [cats, usage, wanted]);

  // Typing a merchant you've used before picks its usual category, unless you've chosen one yourself.
  useEffect(() => {
    if (touchedCat || !name) return;
    const hit = items.find((t) => t.merchant.toLowerCase() === name.trim().toLowerCase() && t.category_id);
    if (hit) { setCat(hit.category_id); setHint('Same as last time'); }
  }, [name, items, touchedCat]);
  // Otherwise ask Finance Pro what it recognises: restaurants, grocery stores, gas, streaming and so on.
  useEffect(() => {
    if (!open || touchedCat || kind !== 'expense' || dname.trim().length < 3) return;
    if (items.some((t) => t.merchant.toLowerCase() === dname.trim().toLowerCase() && t.category_id)) return;
    let live = true;
    api.get<{ category_id: number | null; source: string | null }>('/transactions/suggest?merchant=' + encodeURIComponent(dname.trim())).then((r) => {
      if (!live) return;
      if (r.category_id) { setCat(r.category_id); setHint(r.source === 'rule' ? 'From your rule' : r.source === 'learned' ? 'Same as last time' : 'Recognized from the name'); }
    }).catch(() => {});
    return () => { live = false; };
  }, [dname, touchedCat, kind, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!name.trim()) setHint(''); }, [name]);
  useEffect(() => { if (!touchedCat) setCat(null); setHint(''); }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const cents = Math.abs(toCents(amount || '0'));
  const valid = cents > 0 && account !== '' && (kind !== 'transfer' || (to !== '' && to !== account));

  const save = useAction(async (again: boolean) => {
    if (kind === 'transfer') await api.post('/transactions/transfer', { from_account_id: account, to_account_id: to, amount: cents, date, note: notes || undefined });
    else await api.post('/transactions', { account_id: account, date, amount: kind === 'income' ? cents : -cents, name: name.trim() || (cats?.find((c) => c.id === cat)?.name ?? (kind === 'income' ? 'Income' : 'Expense')), category_id: cat, notes: notes || undefined, trip_id: tripId === '' ? undefined : tripId, repeat: repeat || undefined });
    localStorage.setItem('ledger-last-account', String(account));
    return again;
  }, {
    success: 'Saved',
    onSuccess: (again) => { if (again) { setAmount(''); setName(''); setNotes(''); setCat(null); setTouchedCat(false); setPad(true); setRepeat(''); } else closeQuickAdd(); },
  });

  const submit = (again = false) => {
    if (save.isPending) return;
    if (!valid) { setShake((n) => n + 1); buzz('error'); if (cents === 0) showPad(); return; }
    save.mutate(again);
  };
  const press = (k: Key) => { buzz(); setAmount((a) => typeKey(a, k)); };
  const showPad = () => { (document.activeElement as HTMLElement | null)?.blur?.(); setPad(true); };

  // A computer keyboard works too while the keypad is showing.
  const live = useRef({ press, submit });
  live.current = { press, submit };
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      const el = document.activeElement, from = e.target as HTMLElement | null;
      const field = (x: Element | null) => Boolean(x && /^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName));
      if (picker || e.defaultPrevented || e.metaKey || e.ctrlKey || field(el) || field(from)) return;
      if (pad && /^[0-9.]$/.test(e.key)) { e.preventDefault(); live.current.press(e.key as Key); }
      else if (pad && e.key === 'Backspace') { e.preventDefault(); live.current.press('del'); }
      else if (e.key === 'Enter' && !(el instanceof HTMLButtonElement)) { e.preventDefault(); live.current.submit(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, pad, picker]);

  const shown = grouped(amount);
  const size = shown.length <= 6 ? 'text-[58px]' : shown.length <= 9 ? 'text-[48px]' : 'text-[40px]';
  const yesterday = addDaysISO(todayISO(), -1);
  const otherDate = date !== todayISO() && date !== yesterday;
  const accounts = accts?.accounts ?? [];
  const saveLabel = kind === 'transfer' ? 'Move money' : kind === 'income' ? 'Add income' : 'Add expense';

  return (
    <Modal open={open} onClose={closeQuickAdd} title={kind === 'transfer' ? 'New transfer' : kind === 'income' ? 'New income' : 'New expense'} size="sm"
      footer={
        <div className="w-full">
          {pad && <Keypad onKey={press} onClear={() => { buzz(); setAmount(''); }} />}
          <div className={cx('flex gap-2', pad && 'mt-2.5')}>
            <Button type="button" size="lg" className="shrink-0 !px-4" disabled={save.isPending} onClick={() => submit(true)} aria-label="Save and add another">Save + new</Button>
            <Button type="button" variant="primary" size="lg" className="flex-1 min-w-0 truncate" loading={save.isPending} onClick={() => submit()}>
              {cents > 0 ? `${saveLabel} · ${money(cents)}` : saveLabel}
            </Button>
          </div>
        </div>
      }>
      <div>
        <div className="flex items-center justify-between gap-2">
          <Segmented value={kind} onChange={setKind} options={[{ value: 'expense', label: 'Expense' }, ...(showIncome ? [{ value: 'income' as const, label: 'Income' }] : []), { value: 'transfer', label: 'Transfer' }]} />
          <button type="button" onClick={openScan} className="press h-9 shrink-0 rounded-xl bg-brand-soft text-brand px-3 inline-flex items-center gap-1.5 text-[13px] font-semibold" aria-label="Scan a screenshot or receipt">
            <ScanText size={15} />Scan
          </button>
        </div>

        {/* The amount: big enough to read at arm's length. Tap it to bring the keypad back. */}
        <button type="button" onClick={showPad} aria-label={`Amount ${currencySymbol()}${shown}. Tap to change`}
          key={shake} className={cx('w-full pt-2 pb-0.5 text-center select-none', shake > 0 && 'anim-shake')}>
          <span className={cx('inline-flex items-start justify-center num font-semibold tracking-tight leading-none transition-[font-size] duration-150', size,
            !amount ? 'text-line' : kind === 'income' ? 'text-pos' : 'text-ink')}>
            <span className="text-[0.5em] mt-[0.14em] mr-1 font-medium text-subtle">{currencySymbol()}</span>
            {shown}
            {pad && <i className="caret ml-1 self-stretch w-[3px] my-[0.08em] rounded-full bg-brand" aria-hidden />}
          </span>
          <span className="block text-[12.5px] text-muted mt-1 h-[18px]">
            {date !== todayISO() && <span className="font-semibold text-ink">{fmtDate(date, { weekday: true })}</span>}
            {date !== todayISO() && (!pad || (hint && cat && !touchedCat)) && <span className="text-subtle"> · </span>}
            {!pad ? 'Tap the amount to change it' : hint && cat && !touchedCat ? <span className="text-brand font-medium">{hint}: {cats?.find((c) => c.id === cat)?.name}</span> : ''}
          </span>
        </button>

        {kind !== 'transfer' && (
          <div className="mb-3.5 grid grid-cols-4 gap-1.5" role="listbox" aria-label="Category">
            {chips.map((c) => <CategoryTile compact key={c.id} c={c} on={c.id === cat} onClick={() => { buzz(); setCat(c.id === cat ? null : c.id); setTouchedCat(true); }} />)}
            <button type="button" onClick={() => { buzz(); setPicker(true); }} aria-label="More categories"
              className="press rounded-2xl pt-2 pb-1.5 px-0.5 flex flex-col items-center gap-1 border border-dashed border-subtle/60 text-muted">
              <span className="size-9 rounded-full grid place-items-center bg-surface-2"><LayoutGrid size={17} /></span>
              <span className="text-[12px] font-medium min-h-[2.3em] grid place-items-center leading-[1.15]">More</span>
            </button>
          </div>
        )}

        <div className="rounded-2xl border border-line bg-surface divide-y divide-line overflow-hidden">
          {kind !== 'transfer' ? (
            <>
              <Row icon={<Store size={17} />} label={kind === 'income' ? 'From' : 'Where'}>
                <input list="qa-merchants" value={name} onChange={(e) => setName(e.target.value)} onFocus={() => setPad(false)} onKeyDown={doneKey} maxLength={80} enterKeyHint="done" aria-label={kind === 'income' ? 'From' : 'Where'}
                  placeholder={kind === 'income' ? 'Paycheck, refund, gift…' : 'Coffee shop, groceries…'} className="w-full h-12 bg-transparent outline-none placeholder:text-subtle" />
                <datalist id="qa-merchants">{merchants.map((m) => <option key={m} value={m} />)}</datalist>
              </Row>
              <Row icon={<Landmark size={17} />} label="Account">
                <AccountPick value={account} onChange={setAccount} accounts={accounts} />
              </Row>
            </>
          ) : (
            <>
              <Row icon={<Landmark size={17} />} label="From" show><AccountPick value={account} onChange={setAccount} accounts={accounts} /></Row>
              <Row icon={<ArrowDown size={17} />} label="To" show><AccountPick value={to} onChange={setTo} accounts={accounts.filter((a) => a.id !== account)} placeholder="Choose an account" /></Row>
            </>
          )}
          <Row icon={<CalendarDays size={17} />} label="Date">
            <div className="flex items-center gap-1.5 py-2.5 overflow-x-auto no-scrollbar">
              <DateChip on={date === todayISO()} onClick={() => setDate(todayISO())}>Today</DateChip>
              <DateChip on={date === yesterday} onClick={() => setDate(yesterday)}>Yesterday</DateChip>
              <label className={cx('press relative shrink-0 h-8 rounded-full px-3 text-[13px] font-medium inline-flex items-center gap-1.5 border', otherDate ? 'bg-pill text-on-pill border-transparent' : 'border-line')}>
                {otherDate ? fmtDate(date, { weekday: true }) : 'Other…'}
                <input type="date" value={date} max={addDaysISO(todayISO(), 366)} onChange={(e) => setDate(e.target.value || todayISO())} onFocus={() => setPad(false)} aria-label="Pick a date" className="absolute inset-0 opacity-0 w-full" />
              </label>
            </div>
          </Row>
          {kind === 'expense' && tripList.length > 0 && (
            <Row icon={<Plane size={17} />} label="Trip">
              <select value={tripId} onChange={(e) => setTripId(e.target.value ? Number(e.target.value) : '')} className="w-full h-12 bg-transparent outline-none appearance-none">
                <option value="">Not on a trip</option>{tripList.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Row>
          )}
          {kind !== 'transfer' && accounts.find((a) => a.id === account)?.item_id == null && (
            <Row icon={<RepeatIcon size={17} />} label="Repeat">
              <div className="relative">
                <RepeatSelect value={repeat} onChange={setRepeat} onFocus={() => setPad(false)} aria-label="Repeat" className="!h-12 !border-0 !bg-transparent !px-0 !shadow-none appearance-none pr-6" />
                <ChevronDown size={16} className="absolute right-0 top-1/2 -translate-y-1/2 text-subtle pointer-events-none" />
              </div>
            </Row>
          )}
          <Row icon={<NotebookPen size={17} />} label="Note">
            <input value={notes} onChange={(e) => setNotes(e.target.value)} onFocus={() => setPad(false)} onKeyDown={doneKey} placeholder="Add a note" maxLength={200} enterKeyHint="done" aria-label="Note" className="w-full h-12 bg-transparent outline-none placeholder:text-subtle" />
          </Row>
        </div>
      </div>
      <CategoryPicker open={picker} onClose={() => setPicker(false)} value={cat} first={wanted} suggested={popular} onPick={(c) => { setCat(c?.id ?? null); setTouchedCat(true); setPicker(false); }} />
    </Modal>
  );
}

function Row({ icon, label, show, children }: { icon: ReactNode; label: string; show?: boolean; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 pl-3.5 pr-3 min-h-12" role="group" aria-label={label}>
      <span className="size-8 rounded-full bg-surface-2 grid place-items-center text-muted shrink-0" aria-hidden>{icon}</span>
      {show && <span className="w-10 shrink-0 text-[13px] text-muted">{label}</span>}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function DateChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" onClick={onClick} className={cx('press shrink-0 h-8 rounded-full px-3 text-[13px] font-medium border', on ? 'bg-pill text-on-pill border-transparent' : 'border-line')}>{children}</button>;
}

function AccountPick({ value, onChange, accounts, placeholder }: { value: number | ''; onChange: (v: number | '') => void; accounts: { id: number; name: string; mask?: string | null }[]; placeholder?: string }) {
  return (
    <div className="relative">
      <select value={value} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : '')} className={cx('w-full h-12 bg-transparent outline-none appearance-none pr-6', value === '' && 'text-subtle')}>
        {(placeholder || value === '') && <option value="">{placeholder ?? 'Choose an account'}</option>}
        {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.mask ? ` ··${a.mask}` : ''}</option>)}
      </select>
      <ChevronDown size={16} className="absolute right-0 top-1/2 -translate-y-1/2 text-subtle pointer-events-none" />
    </div>
  );
}

/** A calculator style keypad. Keys react on touch down, like the real one; hold ⌫ to clear. */
function Keypad({ onKey, onClear }: { onKey: (k: Key) => void; onClear: () => void }) {
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const stop = () => { if (hold.current) clearTimeout(hold.current); hold.current = null; };
  return (
    <div className="grid grid-cols-3 gap-1.5 select-none touch-manipulation" role="group" aria-label="Keypad">
      {KEYS.map((k) => (
        <button key={k} type="button" aria-label={k === 'del' ? 'Delete. Hold to clear' : k === '.' ? 'Decimal point' : k}
          className="keypad-key h-[44px] rounded-2xl bg-surface-2 text-[24px] font-medium num grid place-items-center text-ink"
          onPointerDown={(e) => {
            e.preventDefault();
            if (k === 'del') { held.current = false; stop(); hold.current = setTimeout(() => { held.current = true; onClear(); }, 450); return; }
            onKey(k);
          }}
          onPointerUp={() => { if (k === 'del') { stop(); if (!held.current) onKey('del'); } }}
          onPointerLeave={() => { if (k === 'del') stop(); }}
          onPointerCancel={() => { if (k === 'del') stop(); }}
          onClick={(e) => { if (e.detail === 0) onKey(k); }}>
          {k === 'del' ? <Delete size={24} strokeWidth={1.8} /> : k}
        </button>
      ))}
    </div>
  );
}
