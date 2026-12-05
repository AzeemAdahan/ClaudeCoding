import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ScanText } from 'lucide-react';
import { api } from '../lib/api';
import { closeQuickAdd, openScan, useShowIncome, useUi } from '../lib/store';
import { addDaysISO, currencySymbol, todayISO, toCents } from '../lib/format';
import { useAccounts, useAction, useApi, useCategories } from '../lib/hooks';
import type { TxList, Trip } from '../lib/types';
import { Icon } from '../lib/icons';
import { AccountSelect, CategoryPicker, useDebounced } from './shared';
import { Button, cx, Field, Input, Modal, Segmented } from './ui';

type Kind = 'expense' | 'income' | 'transfer';

/** The fast path: big amount, a merchant, a category chip, done. Opens from the + button or the N key. */
export function QuickAdd() {
  const { quickAdd } = useUi();
  const showIncome = useShowIncome();
  const open = quickAdd !== null;
  const { data: accts } = useAccounts();
  const { data: cats } = useCategories();
  const recent = useApi<TxList>('/transactions', { limit: 120 }, open);

  const [kind, setKind] = useState<Kind>('expense');
  const [amount, setAmount] = useState('');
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
  const trips = useApi<{ trips: Trip[] }>('/trips', {}, open);
  const tripList = (trips.data?.trips ?? []).filter((t) => t.status !== 'past' || (t.end_date >= addDaysISO(todayISO(), -14)));
  // Default to the trip you are on right now
  useEffect(() => { if (open) setTripId(quickAdd?.tripId ?? trips.data?.trips.find((t) => t.start_date <= todayISO() && t.end_date >= todayISO())?.id ?? ''); }, [open, trips.data]);

  useEffect(() => {
    if (!open) return;
    setKind(quickAdd?.kind === 'income' && !showIncome ? 'expense' : quickAdd?.kind ?? 'expense'); setAmount(''); setName(''); setCat(null); setTouchedCat(false); setDate(todayISO()); setNotes(''); setTo('');
    const last = Number(localStorage.getItem('ledger-last-account'));
    const list = accts?.accounts ?? [];
    setAccount(list.find((a) => a.id === last)?.id ?? list.find((a) => a.type === 'credit')?.id ?? list.find((a) => a.type === 'checking')?.id ?? list[0]?.id ?? '');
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
  const chips = useMemo(() => (cats ?? []).filter((c) => c.kind === wanted).sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0)).slice(0, 8), [cats, usage, wanted]);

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
    else await api.post('/transactions', { account_id: account, date, amount: kind === 'income' ? cents : -cents, name: name.trim() || (cats?.find((c) => c.id === cat)?.name ?? (kind === 'income' ? 'Income' : 'Expense')), category_id: cat, notes: notes || undefined, trip_id: tripId === '' ? undefined : tripId });
    localStorage.setItem('ledger-last-account', String(account));
    return again;
  }, {
    success: 'Saved',
    onSuccess: (again) => { if (again) { setAmount(''); setName(''); setNotes(''); setCat(null); setTouchedCat(false); } else closeQuickAdd(); },
  });

  const submit = (again = false) => { if (valid && !save.isPending) save.mutate(again); };
  const accountName = (id: number | '') => accts?.accounts.find((a) => a.id === id)?.name ?? '';
  void accountName;

  return (
    <Modal open={open} onClose={closeQuickAdd} title="New transaction" size="sm">
      <button type="button" onClick={openScan} className="press w-full mb-4 flex items-center gap-3 rounded-2xl bg-brand-soft px-4 py-3 text-left"><span className="size-9 rounded-full bg-surface grid place-items-center text-brand"><ScanText size={17} /></span><span className="flex-1"><span className="block text-sm font-semibold">Scan a screenshot</span><span className="block text-xs text-muted">Bank alert, Wallet banner or receipt</span></span><ArrowRight size={16} className="text-subtle" /></button>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-4">
        <Segmented value={kind} onChange={setKind} options={[{ value: 'expense', label: 'Expense' }, ...(showIncome ? [{ value: 'income' as const, label: 'Income' }] : []), { value: 'transfer', label: 'Transfer' }]} />
        <div className="text-center py-1">
          <div className="inline-flex items-baseline gap-1">
            <span className="text-3xl text-subtle font-medium">{currencySymbol()}</span>
            <input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" aria-label="Amount"
              className="num w-44 bg-transparent text-center text-5xl font-semibold tracking-tight outline-none placeholder:text-line" />
          </div>
        </div>

        {kind !== 'transfer' && (
          <>
            <Field label={kind === 'income' ? 'From' : 'Where'}>
              <Input list="qa-merchants" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'income' ? 'Paycheck, refund, gift…' : 'Coffee shop, groceries, rent…'} maxLength={80} />
              <datalist id="qa-merchants">{merchants.map((m) => <option key={m} value={m} />)}</datalist>
            </Field>
            <div>
              <p className="text-[13px] font-medium mb-1.5">Category{hint && cat && !touchedCat && <span className="ml-2 text-xs font-normal text-brand">{hint}</span>}</p>
              <div className="flex flex-wrap gap-1.5">
                {chips.map((c) => (
                  <button type="button" key={c.id} onClick={() => { setCat(c.id === cat ? null : c.id); setTouchedCat(true); }}
                    className={cx('press inline-flex items-center gap-1.5 h-8 rounded-full pl-1.5 pr-3 text-[13px] font-medium border transition-colors', c.id === cat ? 'bg-pill text-on-pill border-transparent' : 'bg-surface border-line text-ink hover:bg-surface-2')}>
                    <span className="size-5 rounded-full grid place-items-center text-white" style={{ background: c.color }}><Icon name={c.icon} size={11} /></span>{c.name}
                  </button>
                ))}
                <button type="button" onClick={() => setPicker(true)} className="press h-8 rounded-full px-3 text-[13px] font-medium border border-dashed border-subtle/60 text-muted hover:text-ink">
                  {cat && !chips.some((c) => c.id === cat) ? cats?.find((c) => c.id === cat)?.name : 'More…'}
                </button>
              </div>
            </div>
          </>
        )}

        {kind === 'transfer' ? (
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <Field label="From"><AccountSelect value={account} onChange={setAccount} /></Field>
            <ArrowRight size={18} className="text-subtle mb-3" />
            <Field label="To"><AccountSelect value={to} onChange={setTo} allowAll allLabel="Choose…" /></Field>
          </div>
        ) : (
          <Field label="Account"><AccountSelect value={account} onChange={setAccount} /></Field>
        )}

        <div>
          <p className="text-[13px] font-medium mb-1.5">Date</p>
          <div className="flex items-center gap-1.5 flex-wrap">
            {[['Today', todayISO()], ['Yesterday', addDaysISO(todayISO(), -1)]].map(([l, d]) => (
              <button type="button" key={l} onClick={() => setDate(d)} className={cx('press h-8 rounded-full px-3 text-[13px] font-medium border', date === d ? 'bg-pill text-on-pill border-transparent' : 'bg-surface border-line hover:bg-surface-2')}>{l}</button>
            ))}
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value || todayISO())} className="h-8 w-auto text-[13px] rounded-full" aria-label="Date" />
          </div>
        </div>

        {kind === 'expense' && tripList.length > 0 && (
          <Field label="Trip"><select value={tripId} onChange={(e) => setTripId(e.target.value ? Number(e.target.value) : '')} className="w-full h-11 rounded-2xl border border-line bg-surface px-3.5 text-sm"><option value="">Not on a trip</option>{tripList.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
        )}

        <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Add a note (optional)" maxLength={200} />

        <div className="flex gap-2 pt-1">
          <Button type="submit" variant="primary" size="lg" className="flex-1" disabled={!valid} loading={save.isPending}>Save</Button>
          <Button type="button" size="lg" disabled={!valid || save.isPending} onClick={() => submit(true)}>Save + another</Button>
        </div>
      </form>
      <CategoryPicker open={picker} onClose={() => setPicker(false)} onPick={(c) => { setCat(c?.id ?? null); setTouchedCat(true); setPicker(false); }} />
    </Modal>
  );
}
