import { downloadApi } from '../lib/files';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ViewSwitch } from '../components/ViewSwitch';
import { SwipeRow, useTxSwipe } from '../components/SwipeRow';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDownToLine, Check, EyeOff, FileUp, Plus, Search, Tag, Trash2, X, ArrowLeftRight, ScanText, Paperclip, SlidersHorizontal } from 'lucide-react';
import { api } from '../lib/api';
import { useAccounts, useAction, useApi, useCategories } from '../lib/hooks';
import { fmtDate, fromCents, money, rangeDates, RANGES, relDay, todayISO, toCents } from '../lib/format';
import type { Category, Frequency, Tx, TxList } from '../lib/types';
import { AccountSelect, CatBadge, CategoryPicker, CategorySelect, useDebounced } from '../components/shared';
import { Receipts } from '../components/Receipts';
import { RepeatBadge, RepeatSelect, ScopeSheet, type Scope, type SeriesInfo } from '../components/Repeat';
import { Badge, Button, Card, CategoryPill, Checkbox, Drawer, EmptyState, Field, Input, Modal, MoneyInput, PageHeader, Segmented, Select, Skeleton, Switch, Textarea, ConfirmModal, cx, Callout } from '../components/ui';
import { qs } from '../lib/api';
import { useDeleteTx } from '../lib/undo';
import { openQuickAdd, openScan, toast, useShowIncome } from '../lib/store';

const PAGE = 50;
const SOURCE_HINT: Record<string, string> = { rule: 'your rule', learned: 'same as last time', auto: 'recognized' };
type KindFilter = '' | 'expense' | 'income' | 'transfer';

export function Transactions() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [review, setReview] = useState(sp.get('review') === '1');
  const dq = useDebounced(q);
  const [account, setAccount] = useState<number | ''>(sp.get('account') ? Number(sp.get('account')) : '');
  const [category, setCategory] = useState<string>(sp.get('category') ?? '');
  const [kind, setKind] = useState<KindFilter>('');
  const [range, setRange] = useState(sp.get('review') === '1' ? 'all' : 'last_90');
  const [sort, setSort] = useState<'date' | 'amount'>('date');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(0);
  const [selecting, setSelecting] = useState(false);
  const [filterSheet, setFilterSheet] = useState(false);
  const more = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<Tx | null>(null);
  const [adding, setAdding] = useState(false);
  const [pickBulk, setPickBulk] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { data: cats } = useCategories();
  const swipe = useTxSwipe((t) => setOpen(t));

  useEffect(() => { if (sp.get('new')) { openQuickAdd(); sp.delete('new'); setSp(sp, { replace: true }); } }, [sp, setSp]);
  useEffect(() => { const r = sp.get('review') === '1'; setReview(r); if (r) setRange('all'); if (sp.get('q') != null) setQ(sp.get('q') ?? ''); const ac = sp.get('account'); if (ac) setAccount(Number(ac)); const ca = sp.get('category'); if (ca) { setCategory(ca); setRange('this_month'); } }, [sp]);
  useEffect(() => { setPage(0); setSelected(new Set()); }, [dq, account, category, kind, range, sort, dir, review]);

  const showIncome = useShowIncome();
  const filters = { q: dq, account_id: account, category_id: category, kind, ...rangeDates(range), sort, dir, review: review ? '1' : '', no_income: showIncome ? '' : '1' };
  const limit = Math.min(500, PAGE * (page + 1));
  const { data, isFetching } = useApi<TxList>('/transactions', { ...filters, limit, offset: 0 });
  const hasMore = Boolean(data && data.items.length < data.total && limit < 500);
  // Keep loading as you reach the bottom, like any phone app.
  useEffect(() => {
    const el = more.current; if (!el || !hasMore) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting && !isFetching) setPage((p) => p + 1); }, { rootMargin: '400px' });
    io.observe(el); return () => io.disconnect();
  }, [hasMore, isFetching]);
  useEffect(() => { if (!selecting) setSelected(new Set()); }, [selecting]);

  const groups = useMemo(() => {
    const out: { date: string; items: Tx[] }[] = [];
    if (!data) return out;
    if (sort !== 'date') return [{ date: '', items: data.items }];
    for (const t of data.items) {
      const last = out[out.length - 1];
      if (last && last.date === t.date) last.items.push(t); else out.push({ date: t.date, items: [t] });
    }
    return out;
  }, [data, sort]);

  const delMany = useDeleteTx(() => { setSelected(new Set()); setConfirmDelete(false); });
  const bulk = useAction((v: { action: string; category_id?: number | null }) => api.post('/transactions/bulk', { ids: [...selected], ...v }), { onSuccess: () => { setSelected(new Set()); setPickBulk(false); setConfirmDelete(false); }, success: 'Updated' });
  const confirmOne = useAction((id: number) => api.post('/transactions/bulk', { ids: [id], action: 'confirm' }), { success: 'Confirmed. Finance Pro will remember this.' });
  const autoSort = useAction(() => api.post<{ checked: number; changed: number }>('/transactions/auto-categorize', {}), { onSuccess: (r) => toast.info(r.changed ? `Sorted ${r.changed} of ${r.checked} transactions` : 'Nothing new to sort. These need a category from you.') });
  const confirmAll = useAction(() => api.post('/transactions/bulk', { ids: (data?.items ?? []).map((t) => t.id), action: 'confirm' }), { success: 'Confirmed' });
  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  // Rows get one stable set of callbacks that always reach the latest state, so they can skip re-rendering.
  const latest = useRef<RowActions>(null!);
  latest.current = { open: setOpen, toggle, confirm: (id) => confirmOne.mutate(id), swipe: swipe.props };
  const act = useMemo<RowActions>(() => ({ open: (t) => latest.current.open(t), toggle: (id) => latest.current.toggle(id), confirm: (id) => latest.current.confirm(id), swipe: (t) => latest.current.swipe(t) }), []);
  const allOnPage = data?.items.length ? data.items.every((t) => selected.has(t.id)) : false;
  const filtered = Boolean(dq || account || category || kind || review);
  const exportPath = '/transactions/export.csv' + qs({ ...filters, q: dq });

  return (
    <div className="pb-24">
      <div className="mb-3"><ViewSwitch current="list" /></div>
      <PageHeader title="Transactions" sub={data ? `${data.total.toLocaleString()} ${filtered ? 'matching' : 'in this period'}` : ' '}
        actions={<>
          <Button size="sm" icon={<ScanText size={15} />} onClick={openScan}>Scan</Button>
          <Button size="sm" icon={<FileUp size={15} />} onClick={() => nav('/data')}>Import CSV</Button>
          <Button size="sm" icon={<ArrowDownToLine size={15} />} onClick={() => downloadApi(exportPath, 'finance-pro-transactions.csv')}>Export</Button>
          <Button size="sm" variant="primary" icon={<Plus size={15} />} onClick={() => openQuickAdd()}>Add</Button>
        </>} />

      {review && (
        <div className="mb-4 rounded-[22px] bg-brand-soft border border-line p-4 flex items-center gap-3 anim-up">
          <div className="flex-1"><p className="font-semibold">Review inbox</p><p className="text-sm text-muted">Transactions captured from your phone. Fix the category if it is off, then confirm.</p></div>
          <Button variant="primary" size="sm" disabled={!data?.items.length} loading={confirmAll.isPending} onClick={() => confirmAll.mutate()}>Confirm all</Button>
        </div>
      )}
      <Card pad={false} className="mb-4 anim-up">
        <div className="p-3 sm:p-4 flex flex-wrap gap-2.5 items-center">
          <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-52"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search merchants, notes, tags…" className="pl-9 pr-9 h-10 sm:h-9 text-[13px] rounded-xl sm:rounded-lg" aria-label="Search transactions" />{q && <button onClick={() => setQ('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 size-7 grid place-items-center rounded-full text-subtle hover:text-ink"><X size={15} /></button>}</div>
          <Select compact className="w-auto min-w-36" value={range} onChange={(e) => setRange(e.target.value)} aria-label="Date range">{RANGES.filter((r) => r.key !== 'last_6m').map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</Select>
          <div className="hidden sm:contents">
            <AccountSelect compact allowAll value={account} onChange={setAccount} className="w-auto min-w-36" aria-label="Account" />
            <Select compact className="w-auto min-w-36" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
              <option value="">All categories</option><option value="none">Uncategorized</option>
              {(cats ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
          <button onClick={() => setFilterSheet(true)} className={cx('sm:hidden press h-9 px-3.5 rounded-xl border text-[13px] font-medium inline-flex items-center gap-1.5', account || category ? 'border-brand text-brand bg-brand-soft' : 'border-line text-ink bg-surface')}>
            <SlidersHorizontal size={14} />Filters{account || category ? ` · ${(account ? 1 : 0) + (category ? 1 : 0)}` : ''}
          </button>
          <Segmented size="sm" value={kind} onChange={setKind} options={[{ value: '', label: 'All' }, { value: 'expense', label: 'Spending' }, ...(showIncome ? [{ value: 'income' as const, label: 'Income' }] : []), { value: 'transfer', label: 'Transfers' }]} />
          {filtered && <button onClick={() => { setQ(''); setAccount(''); setCategory(''); setKind(''); if (review) { sp.delete('review'); sp.delete('q'); setSp(sp, { replace: true }); setReview(false); } }} className="text-[13px] text-brand font-medium hover:underline">Clear</button>}
        </div>
        {data && (
          <div className="px-4 py-2.5 border-t border-line bg-surface-2/50 flex flex-wrap items-center gap-x-6 gap-y-1 text-[13px] text-muted rounded-b-card">
            {showIncome && <span>Income <b className="num text-pos font-semibold">{money(data.income, { whole: true })}</b></span>}
            <span>Spending <b className="num text-ink font-semibold">{money(data.spending, { whole: true })}</b></span>
            {showIncome && <span>Net <b className={cx('num font-semibold', data.income - data.spending >= 0 ? 'text-pos' : 'text-neg')}>{money(data.income - data.spending, { sign: true, whole: true })}</b></span>}
            {category === 'none' && data.total > 0 && <button onClick={() => autoSort.mutate()} className="text-brand font-medium hover:underline disabled:opacity-50" disabled={autoSort.isPending}>{autoSort.isPending ? 'Sorting…' : 'Auto-sort these'}</button>}
            <button onClick={() => setSelecting((v) => !v)} className="sm:hidden font-medium text-brand">{selecting ? 'Done' : 'Select'}</button>
            <span className="ml-auto flex items-center gap-1">Sort
              <button className="font-medium text-ink hover:text-brand" onClick={() => { if (sort === 'date') { setSort('amount'); setDir('asc'); } else { setSort('date'); setDir('desc'); } }}>{sort === 'date' ? 'Date' : 'Amount'}</button>
              <button className="text-ink hover:text-brand" aria-label="Toggle sort direction" onClick={() => setDir(dir === 'asc' ? 'desc' : 'asc')}>{dir === 'asc' ? '↑' : '↓'}</button>
            </span>
          </div>
        )}
      </Card>

      <Card pad={false} className={cx('anim-up overflow-hidden transition-opacity', isFetching && 'opacity-80')} style={{ animationDelay: '.05s' }}>
        {!data ? (
          <div className="p-4 space-y-3">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : data.items.length === 0 ? (
          <EmptyState icon={<ArrowLeftRight />} title={filtered ? 'Nothing matches' : 'No transactions yet'} body={review ? 'Nothing left to review. Nice.' : filtered ? 'Try loosening your filters.' : 'Add one by hand, import a CSV, or set up iPhone capture in Settings.'}
            action={!filtered ? <Button variant="primary" onClick={() => openQuickAdd()} icon={<Plus size={16} />}>Add a transaction</Button> : undefined} />
        ) : (
          <div>
            <div className="hidden sm:flex items-center gap-3 px-4 py-2 border-b border-line text-[11.5px] uppercase tracking-wide font-semibold text-subtle">
              <Checkbox checked={allOnPage} onChange={(v) => setSelected(v ? new Set(data.items.map((t) => t.id)) : new Set())} />
              <span className="flex-1 pl-12">Merchant</span><span className="w-44">Category</span><span className="w-28 text-right">Amount</span>
            </div>
            {groups.map((g) => (
              <section key={g.date || 'all'}>
                {g.date && (
                  <div className="flex items-center justify-between px-4 py-1.5 bg-surface-2/60 text-xs font-medium text-muted sticky top-0 lg:top-0 z-[1]">
                    <span>{relDay(g.date)}</span>
                    <span className="num">{money(g.items.filter((t) => t.kind !== 'transfer' && !t.excluded).reduce((s, t) => s + t.amount, 0), { sign: true })}</span>
                  </div>
                )}
                {g.items.map((t) => <TxRow key={t.id} t={t} act={act} selecting={selecting} checked={selected.has(t.id)} showDate={!g.date} review={review} />)}
              </section>
            ))}
            <div ref={more} className="px-4 py-4 border-t border-line text-[13px] text-muted text-center">
              {hasMore ? <button onClick={() => setPage((p) => p + 1)} className="press font-medium text-brand">{isFetching ? 'Loading…' : `Show more (${(data.total - data.items.length).toLocaleString()} left)`}</button>
                : data.items.length < data.total ? <span>Showing the first {data.items.length.toLocaleString()} of {data.total.toLocaleString()}. Search or filter to find older ones.</span>
                : <span>That's all {data.total.toLocaleString()}.</span>}
            </div>
          </div>
        )}
      </Card>

      {selected.size > 0 && (
        <div className="fixed left-1/2 -translate-x-1/2 lg:translate-x-[calc(-50%+8rem)] z-50 anim-pop bottom-[calc(max(env(safe-area-inset-bottom),14px)+82px)] lg:bottom-4">
          <div className="flex items-center gap-2 rounded-2xl bg-ink text-bg shadow-2xl px-4 py-2.5 text-sm">
            <span className="font-medium pr-1 whitespace-nowrap">{selected.size}</span>
            <button onClick={() => setPickBulk(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 h-8 hover:bg-white/15"><Tag size={14} />Categorize</button>
            <button onClick={() => bulk.mutate({ action: 'exclude' })} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 h-8 hover:bg-white/15"><EyeOff size={14} />Hide</button>
            <button onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 h-8 hover:bg-white/15"><Trash2 size={14} />Delete</button>
            <button onClick={() => setSelected(new Set())} aria-label="Clear selection" className="size-8 grid place-items-center rounded-lg hover:bg-white/15"><X size={15} /></button>
          </div>
        </div>
      )}

      <CategoryPicker open={pickBulk} onClose={() => setPickBulk(false)} title={`Categorize ${selected.size} transactions`} allowNone onPick={(c) => bulk.mutate({ action: 'category', category_id: c?.id ?? null })} />
      <ConfirmModal open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => delMany.mutate([...selected])} loading={delMany.isPending} danger confirmLabel="Delete" title={`Delete ${selected.size} transactions?`} body="You can undo this for a few seconds afterwards. To keep them but leave them out of reports, use Hide instead." />
      <Modal open={filterSheet} onClose={() => setFilterSheet(false)} title="Filters" size="sm"
        footer={<><Button onClick={() => { setAccount(''); setCategory(''); }}>Reset</Button><Button variant="primary" onClick={() => setFilterSheet(false)}>Show {data ? data.total.toLocaleString() : ''} results</Button></>}>
        <div className="space-y-4">
          <Field label="Account"><AccountSelect allowAll value={account} onChange={setAccount} /></Field>
          <Field label="Category"><Select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option><option value="none">Uncategorized</option>
            {(cats ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select></Field>
        </div>
      </Modal>
      <TxDrawer tx={open} onClose={() => setOpen(null)} />
      {swipe.modals}
      <TxForm open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

/* ---------- Detail drawer ---------- */
export function TxDrawer({ tx, onClose }: { tx: Tx | null; onClose: () => void }) {
  const [merchant, setMerchant] = useState('');
  const [notes, setNotes] = useState('');
  const [tags, setTags] = useState('');
  const [excluded, setExcluded] = useState(false);
  const [cat, setCat] = useState<Category | null | undefined>(undefined); // undefined = unchanged
  const [similar, setSimilar] = useState(true);
  const [rule, setRule] = useState(false);
  const [picking, setPicking] = useState(false);
  const [tripId, setTripId] = useState<number | ''>('');
  const [tripCat, setTripCat] = useState('Other');
  const [amount, setAmount] = useState('');
  const [out, setOut] = useState(true);
  const [date, setDate] = useState('');
  const [account, setAccount] = useState<number | ''>('');
  const [repeat, setRepeat] = useState<Frequency | ''>('');
  const [asking, setAsking] = useState(false);
  const { data: accts } = useAccounts();
  const series = useApi<SeriesInfo>(`/transactions/${tx?.id ?? 0}/series`, {}, Boolean(tx?.recurring_id));
  const trips = useApi<{ trips: { id: number; name: string }[] }>('/trips', {}, Boolean(tx));
  const last = useRef<number | null>(null);

  useEffect(() => {
    if (tx && last.current !== tx.id) {
      last.current = tx.id;
      setMerchant(tx.merchant); setNotes(tx.notes); setTags(tx.tags); setExcluded(Boolean(tx.excluded)); setCat(undefined); setSimilar(true); setRule(false); setTripId(tx.trip_id ?? ''); setTripCat(tx.trip_cat ?? 'Other');
      setAmount(String(Math.abs(tx.amount) / 100)); setOut(tx.amount < 0); setDate(tx.date); setAccount(tx.account_id);
      setRepeat(tx.repeat_freq && tx.repeat_status === 'active' ? tx.repeat_freq : ''); setAsking(false);
    }
    if (!tx) last.current = null;
  }, [tx]);

  // The bank owns amount, date and card on synced transactions. Everything you entered yourself can change.
  const own = Boolean(tx?.is_manual);
  const cents = Math.abs(toCents(amount || '0'));
  const newAmount = (out ? -1 : 1) * cents;
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const canSave = !own || (cents > 0 && validDate && account !== '');
  const was: Frequency | '' = tx?.repeat_freq && tx.repeat_status === 'active' ? tx.repeat_freq : '';
  const inSeries = Boolean(series.data?.repeats);
  const accountRow = accts?.accounts.find((a) => a.id === (account === '' ? tx?.account_id : account));
  const canRepeat = Boolean(tx) && accountRow?.item_id == null;
  // What you changed on this payment, in words, for the "which ones?" question.
  const changes = tx ? [
    own && newAmount !== tx.amount ? 'Amount' : '', merchant.trim() && merchant.trim() !== tx.merchant ? 'Merchant' : '', cat !== undefined && (cat?.id ?? null) !== tx.category_id ? 'Category' : '',
    own && account !== '' && account !== tx.account_id ? 'Card' : '', notes !== tx.notes ? 'Notes' : '', tags !== tx.tags ? 'Tags' : '', Boolean(tx.excluded) !== excluded ? 'Hide from reports' : '',
  ].filter(Boolean) : [];
  const dateChanged = own && Boolean(tx) && date !== tx!.date;
  const save = useAction(async (scope: Scope) => {
    const r = await api.patch<any>(`/transactions/${tx!.id}`, {
      merchant: merchant.trim() || tx!.merchant, notes, tags, excluded,
      ...(own && newAmount !== tx!.amount ? { amount: newAmount } : {}),
      ...(own && date !== tx!.date ? { date } : {}),
      ...(own && account !== '' && account !== tx!.account_id ? { account_id: account } : {}),
      ...((tripId === '' ? null : tripId) !== tx!.trip_id || (tripId !== '' && tripCat !== (tx!.trip_cat ?? 'Other')) ? { trip_id: tripId === '' ? null : tripId, trip_cat: tripId === '' ? null : tripCat } : {}),
      ...(cat !== undefined ? { category_id: cat?.id ?? null, apply_to_similar: similar, create_rule: rule } : {}),
      ...(scope !== 'this' ? { scope } : {}),
    });
    let linked = 0;
    if (repeat !== was) linked = (await api.put<any>(`/transactions/${tx!.id}/repeat`, { frequency: repeat || null }))?.linked ?? 0;
    return { ...r, linked, stopped: repeat === '' && was !== '', started: repeat !== '' && was === '', scope };
  }, { success: 'Saved', onSuccess: (r: any) => {
    if (r?.also_updated) toast.info(`Also set ${r.also_updated} more “${r.merchant}” in your review inbox`);
    if (r?.started) toast.info(r.linked ? `Repeats from now on. ${r.linked} earlier ${r.linked === 1 ? 'payment' : 'payments'} joined it.` : 'Repeats from now on. The next one is added for you.');
    else if (r?.stopped) toast.info('Stopped repeating. Past payments stay.');
    else if (r?.scope && r.scope !== 'this') toast.info(r.scope === 'all' ? 'Updated every payment in the series' : r.scope === 'future' ? 'Updated this and all future payments' : 'Updated this and earlier payments');
    onClose();
  } });
  // Editing a payment that repeats? Ask which ones should change before saving.
  const onSave = () => { if (inSeries && (changes.length || dateChanged) && (series.data!.before! + series.data!.after! + series.data!.same_day! > 0 || series.data!.status === 'active')) setAsking(true); else save.mutate('this'); };
  const del = useDeleteTx(() => onClose());

  if (!tx) return null;
  const shown = cat === undefined ? { name: tx.category_name, color: tx.category_color, icon: tx.category_icon } : cat ? cat : { name: null, color: null, icon: null };
  return (
    <>
      <Drawer open onClose={onClose} title="Transaction"
        footer={<><Button variant="ghost" className="text-neg hover:bg-neg-soft hover:text-neg" icon={<Trash2 size={15} />} onClick={() => del.mutate([tx.id])}>Delete</Button><Button variant="primary" loading={save.isPending} disabled={!canSave} onClick={onSave}>Save changes</Button></>}>
        <div className="text-center pb-5 border-b border-line mb-5">
          <span className="inline-block"><CatBadge icon={shown.icon} color={shown.color} size={56} /></span>
          <p className={cx('text-3xl font-semibold tracking-tight num mt-3', (own ? newAmount : tx.amount) > 0 && 'text-pos')}>{money(own ? newAmount || tx.amount : tx.amount, { sign: true })}</p>
          <p className="text-sm text-muted mt-1">{fmtDate(own && validDate ? date : tx.date, { year: true, weekday: true })} · {own && account !== '' ? accts?.accounts.find((a) => a.id === account)?.name ?? tx.account_name : tx.account_name}{tx.account_mask && account === tx.account_id ? ` ··${tx.account_mask}` : ''}</p>
          {tx.pending ? <Badge className="mt-2" tone="warn">Pending</Badge> : null}
        </div>
        <div className="space-y-4">
          {own ? (
            <>
              {tx.kind !== 'transfer' && <Segmented value={out ? 'out' : 'in'} onChange={(v) => setOut(v === 'out')} options={[{ value: 'out', label: 'Money out' }, { value: 'in', label: 'Money in' }]} />}
              <div className="grid grid-cols-2 gap-3">
                <Field label="Amount"><MoneyInput value={amount} onChange={setAmount} placeholder="0.00" /></Field>
                <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
              </div>
              <Field label="Card or account"><AccountSelect value={account} onChange={setAccount} /></Field>
              {tx.kind === 'transfer' && <p className="text-xs text-muted -mt-1">This is one side of a transfer. If you change it, change the other side to match.</p>}
            </>
          ) : <p className="text-xs text-muted rounded-xl bg-surface-2 px-3 py-2.5">Amount, date and card come from your bank, so they can't be edited here.</p>}
          <Field label="Merchant"><Input value={merchant} onChange={(e) => setMerchant(e.target.value)} maxLength={80} /></Field>
          <div>
            <span className="block text-[13px] font-medium mb-1.5">Category</span>
            <button onClick={() => setPicking(true)} className="w-full flex items-center justify-between rounded-xl border border-line px-3 h-11 hover:bg-surface-2 transition-colors">
              <CategoryPill name={shown.name} color={shown.color} icon={shown.icon} /><span className="text-xs text-brand font-medium">Change</span>
            </button>
            {cat === undefined && tx.category_id && tx.cat_source && tx.cat_source !== 'you' && (
              <p className="text-xs text-muted mt-1.5">{tx.cat_source === 'rule' ? 'Picked by one of your rules.' : tx.cat_source === 'learned' ? 'Same category you chose for this merchant before.' : 'Recognized from the name. Change it and Finance Pro learns.'}</p>
            )}
            {cat !== undefined && cat !== null && (
              <div className="mt-3 space-y-2 rounded-xl bg-surface-2 p-3">
                <Checkbox checked={similar} onChange={setSimilar} label={<span>Apply to all “{merchant || tx.merchant}” transactions</span>} />
                <Checkbox checked={rule} onChange={setRule} label={<span>Always categorize “{merchant || tx.merchant}” this way</span>} />
              </div>
            )}
          </div>
          {(trips.data?.trips.length ?? 0) > 0 && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Trip"><Select value={tripId} onChange={(e) => setTripId(e.target.value ? Number(e.target.value) : '')}><option value="">None</option>{trips.data!.trips.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
              {tripId !== '' && <Field label="Part of the trip"><Select value={tripCat} onChange={(e) => setTripCat(e.target.value)}>{['Flights', 'Lodging', 'Food', 'Transport', 'Activities', 'Shopping', 'Other'].map((c) => <option key={c}>{c}</option>)}</Select></Field>}
            </div>
          )}
          {canRepeat && tx.kind !== 'transfer' && (
            <div className="rounded-xl border border-line p-3.5">
              <Field label="Repeats" hint={inSeries && series.data?.status === 'active' && repeat ? `The next one is added for you on ${fmtDate(series.data.next_due!)}.` : repeat && !inSeries ? 'The next one is added for you. Earlier payments to the same place join the series.' : was === '' && inSeries ? 'It stopped repeating. Pick how often to start again.' : 'Car insurance, rent, a subscription. Set it once and stop typing it in.'}>
                <RepeatSelect value={repeat} onChange={setRepeat} />
              </Field>
            </div>
          )}
          <Receipts txId={tx.id} />
          <Field label="Notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="Add a note…" /></Field>
          <Field label="Tags" hint="Separate with commas, e.g. vacation, reimbursable"><Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="tax, work" /></Field>
          <div className="flex items-center justify-between rounded-xl border border-line p-3.5">
            <div><p className="text-sm font-medium">Hide from reports</p><p className="text-xs text-muted">Keeps it in your list but out of totals, budgets and charts.</p></div>
            <Switch checked={excluded} onChange={setExcluded} label="Hide from reports" />
          </div>
          {!own && <p className="text-xs text-subtle break-words">Bank description: {tx.name}</p>}
        </div>
      </Drawer>
      <CategoryPicker open={picking} onClose={() => setPicking(false)} allowNone onPick={(c) => { setCat(c); setPicking(false); }} />
      <ScopeSheet open={asking} onClose={() => setAsking(false)} info={series.data} changed={changes} dateChanged={dateChanged} name={tx.merchant} onPick={(sc) => { setAsking(false); save.mutate(sc); }} />
    </>
  );
}

/* ---------- Manual entry ---------- */
function TxForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: accts } = useAccounts();
  const showIncome = useShowIncome();
  const [type, setType] = useState<'expense' | 'income'>('expense');
  const [date, setDate] = useState(todayISO());
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [account, setAccount] = useState<number | ''>('');
  const [category, setCategory] = useState<number | null>(null);
  const [notes, setNotes] = useState('');
  useEffect(() => { if (open) { setType('expense'); setDate(todayISO()); setName(''); setAmount(''); setCategory(null); setNotes(''); } }, [open]);
  useEffect(() => { if (open && account === '' && accts?.accounts.length) setAccount(accts.accounts[0].id); }, [open, account, accts]);
  const add = useAction(() => api.post('/transactions', { account_id: account, date, name: name.trim(), amount: (type === 'expense' ? -1 : 1) * Math.abs(toCents(amount)), category_id: category ?? undefined, notes }), { success: 'Transaction added', onSuccess: onClose });
  const valid = account !== '' && name.trim() && Math.abs(toCents(amount)) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date);
  return (
    <Modal open={open} onClose={onClose} title="Add transaction" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!valid} loading={add.isPending} onClick={() => add.mutate()}>Add transaction</Button></>}>
      <div className="space-y-4">
        {showIncome && <Segmented value={type} onChange={setType} options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} />}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount"><MoneyInput value={amount} onChange={setAmount} placeholder="0.00" autoFocus /></Field>
          <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <Field label="Merchant or description"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Corner Café" maxLength={120} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Account"><AccountSelect value={account} onChange={setAccount} /></Field>
          <Field label="Category"><CategorySelect value={category} onChange={setCategory} noneLabel="Auto" /></Field>
        </div>
        <Field label="Notes"><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" maxLength={500} /></Field>
      </div>
    </Modal>
  );
}

/** One purchase in the list. Memoized: after a refetch only the rows that changed draw again. */
interface RowActions { open: (t: Tx) => void; toggle: (id: number) => void; confirm: (id: number) => void; swipe: (t: Tx) => ReturnType<ReturnType<typeof useTxSwipe>['props']> }
const TxRow = memo(function TxRow({ t, act, selecting, checked, showDate, review }: { t: Tx; act: RowActions; selecting: boolean; checked: boolean; showDate: boolean; review: boolean }) {
  return (
    <SwipeRow className="border-b border-line last:border-0" {...act.swipe(t)}>
      <div onClick={() => (selecting ? act.toggle(t.id) : act.open(t))} className={cx('flex items-center gap-3 px-4 py-3 sm:py-2.5 cursor-pointer hover:bg-surface-2/60 transition-colors', checked && 'bg-brand-soft/40', t.excluded ? 'opacity-55' : '')}>
        <span onClick={(e) => e.stopPropagation()} className={cx(selecting ? 'block' : 'hidden sm:block')}><Checkbox checked={checked} onChange={() => act.toggle(t.id)} /></span>
        <CatBadge icon={t.category_icon} color={t.category_color} size={38} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] sm:text-sm font-medium truncate">{t.merchant}{t.repeat_status === 'active' && <RepeatBadge freq={t.repeat_freq} />}{t.pending ? <Badge className="ml-2">Pending</Badge> : null}{t.needs_review ? <Badge tone="warn" className="ml-2">Review</Badge> : null}{t.excluded ? <Badge className="ml-2">Hidden</Badge> : null}</p>
          <p className="text-[13px] sm:text-xs text-muted truncate"><span className="sm:hidden">{t.category_name ?? 'No category'} · </span>{t.account_name}<span className="hidden sm:inline">{t.account_mask ? ` ··${t.account_mask}` : ''}</span>{showDate ? ` · ${fmtDate(t.date)}` : ''}{(t.receipts ?? 0) > 0 && <Paperclip size={11} className="inline ml-1.5 -mt-0.5" />}{review && t.category_id && t.cat_source && t.cat_source !== 'you' ? ` · ${SOURCE_HINT[t.cat_source]}` : ''}{t.tags ? ' · ' : ''}{t.tags && t.tags.split(',').map((x) => <span key={x} className="text-brand">#{x} </span>)}</p>
        </div>
        <div className="hidden sm:block w-44"><CategoryPill name={t.category_name} color={t.category_color} icon={t.category_icon} /></div>
        <span className={cx('num text-[15px] sm:text-sm font-semibold sm:font-medium sm:w-28 text-right shrink-0', t.kind === 'transfer' ? 'text-muted' : t.amount > 0 && 'text-pos')}>{money(t.amount, { sign: true })}</span>
        {review && t.needs_review ? <button onClick={(e) => { e.stopPropagation(); act.confirm(t.id); }} className="press size-9 -mr-1 rounded-full bg-brand-soft text-brand grid place-items-center shrink-0" aria-label={`Confirm ${t.merchant}`}><Check size={16} /></button> : null}
      </div>
    </SwipeRow>
  );
});
