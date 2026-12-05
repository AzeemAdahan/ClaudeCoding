import { downloadApi } from '../lib/files';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDownToLine, ChevronLeft, ChevronRight, EyeOff, FileUp, Plus, Search, Tag, Trash2, X, ArrowLeftRight, ScanText } from 'lucide-react';
import { api } from '../lib/api';
import { useAccounts, useAction, useApi, useCategories } from '../lib/hooks';
import { fmtDate, fromCents, money, rangeDates, RANGES, relDay, todayISO, toCents } from '../lib/format';
import { parseCSV, toImportRows } from '../lib/csv';
import type { Category, Tx, TxList } from '../lib/types';
import { AccountSelect, CategoryPicker, CategorySelect, useDebounced } from '../components/shared';
import { Avatar, Badge, Button, Card, CategoryPill, Checkbox, Drawer, EmptyState, Field, Input, Modal, MoneyInput, PageHeader, Segmented, Select, Skeleton, Switch, Textarea, ConfirmModal, cx, Callout } from '../components/ui';
import { qs } from '../lib/api';
import { openQuickAdd, openScan, useShowIncome } from '../lib/store';

const PAGE = 50;
type KindFilter = '' | 'expense' | 'income' | 'transfer';

export function Transactions() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [review, setReview] = useState(sp.get('review') === '1');
  const dq = useDebounced(q);
  const [account, setAccount] = useState<number | ''>('');
  const [category, setCategory] = useState<string>('');
  const [kind, setKind] = useState<KindFilter>('');
  const [range, setRange] = useState(sp.get('review') === '1' ? 'all' : 'last_90');
  const [sort, setSort] = useState<'date' | 'amount'>('date');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<Tx | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pickBulk, setPickBulk] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { data: cats } = useCategories();

  useEffect(() => { if (sp.get('new')) { openQuickAdd(); sp.delete('new'); setSp(sp, { replace: true }); } }, [sp, setSp]);
  useEffect(() => { const r = sp.get('review') === '1'; setReview(r); if (r) setRange('all'); if (sp.get('q') != null) setQ(sp.get('q') ?? ''); }, [sp]);
  useEffect(() => { setPage(0); setSelected(new Set()); }, [dq, account, category, kind, range, sort, dir, review]);

  const showIncome = useShowIncome();
  const filters = { q: dq, account_id: account, category_id: category, kind, ...rangeDates(range), sort, dir, review: review ? '1' : '', no_income: showIncome ? '' : '1' };
  const { data, isFetching } = useApi<TxList>('/transactions', { ...filters, limit: PAGE, offset: page * PAGE });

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

  const bulk = useAction((v: { action: string; category_id?: number | null }) => api.post('/transactions/bulk', { ids: [...selected], ...v }), { onSuccess: () => { setSelected(new Set()); setPickBulk(false); setConfirmDelete(false); }, success: 'Updated' });
  const confirmAll = useAction(() => api.post('/transactions/bulk', { ids: (data?.items ?? []).map((t) => t.id), action: 'confirm' }), { success: 'Confirmed' });
  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allOnPage = data?.items.length ? data.items.every((t) => selected.has(t.id)) : false;
  const filtered = Boolean(dq || account || category || kind || review);
  const exportPath = '/transactions/export.csv' + qs({ ...filters, q: dq });

  return (
    <div className="pb-24">
      <PageHeader title="Transactions" sub={data ? `${data.total.toLocaleString()} ${filtered ? 'matching' : 'in this period'}` : ' '}
        actions={<>
          <Button size="sm" icon={<ScanText size={15} />} onClick={openScan}>Scan</Button>
          <Button size="sm" icon={<FileUp size={15} />} onClick={() => setImporting(true)}>Import CSV</Button>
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
          <div className="relative flex-1 min-w-52"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search merchants, notes, tags…" className="pl-9 h-9 text-[13px] rounded-lg" aria-label="Search transactions" /></div>
          <Select compact className="w-auto min-w-36" value={range} onChange={(e) => setRange(e.target.value)} aria-label="Date range">{RANGES.filter((r) => r.key !== 'last_6m').map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</Select>
          <AccountSelect compact allowAll value={account} onChange={setAccount} className="w-auto min-w-36" aria-label="Account" />
          <Select compact className="w-auto min-w-36" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
            <option value="">All categories</option><option value="none">Uncategorized</option>
            {(cats ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Segmented size="sm" value={kind} onChange={setKind} options={[{ value: '', label: 'All' }, { value: 'expense', label: 'Spending' }, ...(showIncome ? [{ value: 'income' as const, label: 'Income' }] : []), { value: 'transfer', label: 'Transfers' }]} />
          {filtered && <button onClick={() => { setQ(''); setAccount(''); setCategory(''); setKind(''); if (review) { sp.delete('review'); sp.delete('q'); setSp(sp, { replace: true }); setReview(false); } }} className="text-[13px] text-brand font-medium hover:underline">Clear</button>}
        </div>
        {data && (
          <div className="px-4 py-2.5 border-t border-line bg-surface-2/50 flex flex-wrap items-center gap-x-6 gap-y-1 text-[13px] text-muted rounded-b-card">
            {showIncome && <span>Income <b className="num text-pos font-semibold">{money(data.income, { whole: true })}</b></span>}
            <span>Spending <b className="num text-ink font-semibold">{money(data.spending, { whole: true })}</b></span>
            {showIncome && <span>Net <b className={cx('num font-semibold', data.income - data.spending >= 0 ? 'text-pos' : 'text-neg')}>{money(data.income - data.spending, { sign: true, whole: true })}</b></span>}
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
                {g.items.map((t) => (
                  <div key={t.id} onClick={() => setOpen(t)} className={cx('flex items-center gap-3 px-4 py-2.5 border-b border-line last:border-0 cursor-pointer hover:bg-surface-2/60 transition-colors', selected.has(t.id) && 'bg-brand-soft/40', t.excluded ? 'opacity-55' : '')}>
                    <span onClick={(e) => e.stopPropagation()} className="hidden sm:block"><Checkbox checked={selected.has(t.id)} onChange={() => toggle(t.id)} /></span>
                    <Avatar name={t.merchant} color={t.category_color} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{t.merchant}{t.pending ? <Badge className="ml-2">Pending</Badge> : null}{t.needs_review ? <Badge tone="warn" className="ml-2">Review</Badge> : null}{t.excluded ? <Badge className="ml-2">Hidden</Badge> : null}</p>
                      <p className="text-xs text-muted truncate">{t.account_name}{t.account_mask ? ` ··${t.account_mask}` : ''}{g.date ? '' : ` · ${fmtDate(t.date)}`}{t.tags ? ' · ' : ''}{t.tags && t.tags.split(',').map((x) => <span key={x} className="text-brand">#{x} </span>)}</p>
                    </div>
                    <div className="hidden sm:block w-44"><CategoryPill name={t.category_name} color={t.category_color} icon={t.category_icon} /></div>
                    <span className={cx('num text-sm font-medium w-28 text-right shrink-0', t.kind === 'transfer' ? 'text-muted' : t.amount > 0 && 'text-pos')}>{money(t.amount, { sign: true })}</span>
                  </div>
                ))}
              </section>
            ))}
            <div className="flex items-center justify-between px-4 py-3 border-t border-line text-[13px] text-muted">
              <span>{page * PAGE + 1}–{Math.min((page + 1) * PAGE, data.total)} of {data.total.toLocaleString()}</span>
              <div className="flex gap-1"><Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)} icon={<ChevronLeft size={15} />}>Prev</Button><Button size="sm" disabled={(page + 1) * PAGE >= data.total} onClick={() => setPage(page + 1)}>Next<ChevronRight size={15} /></Button></div>
            </div>
          </div>
        )}
      </Card>

      {selected.size > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 lg:translate-x-[calc(-50%+8rem)] z-40 anim-pop">
          <div className="flex items-center gap-2 rounded-2xl bg-ink text-bg shadow-2xl px-4 py-2.5 text-sm">
            <span className="font-medium pr-2">{selected.size} selected</span>
            <button onClick={() => setPickBulk(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 h-8 hover:bg-white/15"><Tag size={14} />Categorize</button>
            <button onClick={() => bulk.mutate({ action: 'exclude' })} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 h-8 hover:bg-white/15"><EyeOff size={14} />Hide</button>
            <button onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 h-8 hover:bg-white/15"><Trash2 size={14} />Delete</button>
            <button onClick={() => setSelected(new Set())} aria-label="Clear selection" className="size-8 grid place-items-center rounded-lg hover:bg-white/15"><X size={15} /></button>
          </div>
        </div>
      )}

      <CategoryPicker open={pickBulk} onClose={() => setPickBulk(false)} title={`Categorize ${selected.size} transactions`} allowNone onPick={(c) => bulk.mutate({ action: 'category', category_id: c?.id ?? null })} />
      <ConfirmModal open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => bulk.mutate({ action: 'delete' })} loading={bulk.isPending} danger confirmLabel="Delete" title={`Delete ${selected.size} transactions?`} body="This can't be undone. To keep a transaction but remove it from reports, use Hide instead." />
      <TxDrawer tx={open} onClose={() => setOpen(null)} />
      <TxForm open={adding} onClose={() => setAdding(false)} />
      <ImportModal open={importing} onClose={() => setImporting(false)} />
    </div>
  );
}

/* ---------- Detail drawer ---------- */
function TxDrawer({ tx, onClose }: { tx: Tx | null; onClose: () => void }) {
  const [merchant, setMerchant] = useState('');
  const [notes, setNotes] = useState('');
  const [tags, setTags] = useState('');
  const [excluded, setExcluded] = useState(false);
  const [cat, setCat] = useState<Category | null | undefined>(undefined); // undefined = unchanged
  const [similar, setSimilar] = useState(true);
  const [rule, setRule] = useState(false);
  const [picking, setPicking] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [tripId, setTripId] = useState<number | ''>('');
  const [tripCat, setTripCat] = useState('Other');
  const trips = useApi<{ trips: { id: number; name: string }[] }>('/trips', {}, Boolean(tx));
  const last = useRef<number | null>(null);

  useEffect(() => {
    if (tx && last.current !== tx.id) {
      last.current = tx.id;
      setMerchant(tx.merchant); setNotes(tx.notes); setTags(tx.tags); setExcluded(Boolean(tx.excluded)); setCat(undefined); setSimilar(true); setRule(false); setTripId(tx.trip_id ?? ''); setTripCat(tx.trip_cat ?? 'Other');
    }
    if (!tx) last.current = null;
  }, [tx]);

  const save = useAction(() => api.patch(`/transactions/${tx!.id}`, {
    merchant: merchant.trim() || tx!.merchant, notes, tags, excluded,
    ...((tripId === '' ? null : tripId) !== tx!.trip_id || (tripId !== '' && tripCat !== (tx!.trip_cat ?? 'Other')) ? { trip_id: tripId === '' ? null : tripId, trip_cat: tripId === '' ? null : tripCat } : {}),
    ...(cat !== undefined ? { category_id: cat?.id ?? null, apply_to_similar: similar, create_rule: rule } : {}),
  }), { success: 'Saved', onSuccess: onClose });
  const del = useAction(() => api.del(`/transactions/${tx!.id}`), { success: 'Deleted', onSuccess: () => { setConfirm(false); onClose(); } });

  if (!tx) return null;
  const shown = cat === undefined ? { name: tx.category_name, color: tx.category_color, icon: tx.category_icon } : cat ? cat : { name: null, color: null, icon: null };
  return (
    <>
      <Drawer open onClose={onClose} title="Transaction"
        footer={<><Button variant="ghost" className="text-neg hover:bg-neg-soft hover:text-neg" icon={<Trash2 size={15} />} onClick={() => setConfirm(true)}>Delete</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save changes</Button></>}>
        <div className="text-center pb-5 border-b border-line mb-5">
          <Avatar name={tx.merchant} color={tx.category_color} size={52} />
          <p className={cx('text-3xl font-semibold tracking-tight num mt-3', tx.amount > 0 && 'text-pos')}>{money(tx.amount, { sign: true })}</p>
          <p className="text-sm text-muted mt-1">{fmtDate(tx.date, { year: true, weekday: true })} · {tx.account_name}{tx.account_mask ? ` ··${tx.account_mask}` : ''}</p>
          {tx.pending ? <Badge className="mt-2" tone="warn">Pending</Badge> : null}
        </div>
        <div className="space-y-4">
          <Field label="Merchant"><Input value={merchant} onChange={(e) => setMerchant(e.target.value)} maxLength={80} /></Field>
          <div>
            <span className="block text-[13px] font-medium mb-1.5">Category</span>
            <button onClick={() => setPicking(true)} className="w-full flex items-center justify-between rounded-xl border border-line px-3 h-11 hover:bg-surface-2 transition-colors">
              <CategoryPill name={shown.name} color={shown.color} icon={shown.icon} /><span className="text-xs text-brand font-medium">Change</span>
            </button>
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
          <Field label="Notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="Add a note…" /></Field>
          <Field label="Tags" hint="Separate with commas, e.g. vacation, reimbursable"><Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="tax, work" /></Field>
          <div className="flex items-center justify-between rounded-xl border border-line p-3.5">
            <div><p className="text-sm font-medium">Hide from reports</p><p className="text-xs text-muted">Keeps it in your list but out of totals, budgets and charts.</p></div>
            <Switch checked={excluded} onChange={setExcluded} label="Hide from reports" />
          </div>
          <p className="text-xs text-subtle break-words">Bank description: {tx.name}</p>
        </div>
      </Drawer>
      <CategoryPicker open={picking} onClose={() => setPicking(false)} allowNone onPick={(c) => { setCat(c); setPicking(false); }} />
      <ConfirmModal open={confirm} onClose={() => setConfirm(false)} onConfirm={() => del.mutate()} loading={del.isPending} danger confirmLabel="Delete" title="Delete this transaction?" body="This can't be undone." />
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

/* ---------- CSV import ---------- */
function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: accts } = useAccounts();
  const [account, setAccount] = useState<number | ''>('');
  const [table, setTable] = useState<string[][] | null>(null);
  const [fileName, setFileName] = useState('');
  const [flip, setFlip] = useState(false);
  useEffect(() => { if (open) { setTable(null); setFileName(''); setFlip(false); setAccount(''); } }, [open]);
  useEffect(() => { if (open && account === '' && accts?.accounts.length) setAccount(accts.accounts[0].id); }, [open, account, accts]);
  const parsed = useMemo(() => (table && table.length > 1 ? toImportRows(table, flip) : null), [table, flip]);
  const run = useAction(() => api.post<{ imported: number; skipped: number }>('/transactions/import', { account_id: account, rows: parsed!.rows }), { onSuccess: (r) => { onClose(); import('../lib/store').then((m) => m.toast.success(`Imported ${r.imported} transactions${r.skipped ? `, skipped ${r.skipped} duplicates` : ''}`)); } });
  return (
    <Modal open={open} onClose={onClose} title="Import from CSV" description="Works with exports from most banks and cards." size="lg"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!parsed?.rows.length || account === ''} loading={run.isPending} onClick={() => run.mutate()}>Import {parsed?.rows.length ?? 0} transactions</Button></>}>
      <div className="space-y-4">
        <Field label="Into account"><AccountSelect value={account} onChange={setAccount} /></Field>
        <label className="block rounded-xl border-2 border-dashed border-line hover:border-brand/50 hover:bg-brand-soft/30 transition-colors p-6 text-center cursor-pointer">
          <FileUp className="mx-auto text-brand mb-2" size={22} />
          <p className="text-sm font-medium">{fileName || 'Choose a CSV file'}</p>
          <p className="text-xs text-muted mt-0.5">Needs a header row with date, description and amount columns.</p>
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; setFileName(f.name); setTable(parseCSV(await f.text())); }} />
        </label>
        {table && !parsed?.rows.length && <Callout tone="warn">Couldn't find usable rows. Check that the file has a header row with Date, Description and Amount columns.</Callout>}
        {parsed && parsed.rows.length > 0 && (
          <>
            <Checkbox checked={flip} onChange={setFlip} label="Spending shows as positive numbers in this file (flip the sign)" />
            <div className="rounded-xl border border-line overflow-hidden">
              <div className="px-3.5 py-2 text-xs text-muted bg-surface-2 border-b border-line">Using columns: date “{parsed.columns.date}”, description “{parsed.columns.description}”, amount “{parsed.columns.amount}”{parsed.skipped ? ` · ${parsed.skipped} unreadable rows will be skipped` : ''}</div>
              {parsed.rows.slice(0, 5).map((r, i) => (
                <div key={i} className="flex items-center justify-between gap-3 px-3.5 py-2 text-sm border-b border-line last:border-0"><span className="text-muted num w-24 shrink-0">{fmtDate(r.date, { year: true })}</span><span className="truncate flex-1">{r.name}</span><span className={cx('num font-medium', r.amount > 0 && 'text-pos')}>{money(r.amount, { sign: true })}</span></div>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
void fromCents; void RANGES;
