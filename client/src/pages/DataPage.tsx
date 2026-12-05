import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDownToLine, Check, ChevronDown, FileUp, FileSpreadsheet, Sparkles } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useAccounts, useAction } from '../lib/hooks';
import { downloadApi } from '../lib/files';
import { fmtDate, money, rangeDates, todayISO } from '../lib/format';
import { buildRows, detectSource, FIELD_LABEL, findHeaderRow, guessDateOrder, guessMapping, guessSpendingPositive, parseCSV, type DateOrder, type Field, type Mapping } from '../lib/csv';
import { useShowIncome } from '../lib/store';
import { Badge, Button, Callout, Card, Checkbox, Field as Labeled, Input, PageHeader, Segmented, SectionTitle, Select, cx } from '../components/ui';
import { Tabs } from '../components/shared';

interface Result { imported: number; duplicates: number; skipped: number; skipped_income: number; categories_created: number; accounts_created: number; categorized: number; needs_account: number }
const NEW = -2; // select value for "make a new account"

export function DataPage() {
  const [tab, setTab] = useState<'import' | 'export'>('import');
  return (
    <div className="max-w-3xl mx-auto">
      <PageHeader title="Import and export" sub="Bring your history in from a bank or another app, or take your data out as a spreadsheet." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'import', label: 'Import a file' }, { value: 'export', label: 'Export' }]} />
      {tab === 'import' ? <ImportFlow /> : <ExportPanel />}
    </div>
  );
}

/* ------------------------------------------------------------------ import */
function ImportFlow() {
  const nav = useNavigate();
  const showIncome = useShowIncome();
  const { data: accts } = useAccounts();
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [table, setTable] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Mapping | null>(null);
  const [flip, setFlip] = useState<boolean | null>(null); // null = use the guess
  const [order, setOrder] = useState<DateOrder | null>(null);
  const [target, setTarget] = useState<number | null>(null); // account id, NEW, or null = file's account column
  const [newName, setNewName] = useState('');
  const [createAccounts, setCreateAccounts] = useState(true);
  const [createCats, setCreateCats] = useState(true);
  const [skipIncome, setSkipIncome] = useState(!showIncome);
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');

  const parsed = useMemo(() => {
    if (!table) return null;
    const hi = findHeaderRow(table);
    // No header at all: treat the first row as data and let the user name the columns.
    const headers = hi >= 0 ? table[hi] : table[0].map((_, i) => `Column ${i + 1}`);
    const body = hi >= 0 ? table.slice(hi + 1) : table;
    return { headers, body, found: hi >= 0, source: detectSource(headers), guess: guessMapping(headers) };
  }, [table]);

  const mapping = map ?? parsed?.guess ?? null;
  const spendingPositive = useMemo(() => (parsed && mapping ? flip ?? guessSpendingPositive(parsed.body, mapping, parsed.source?.spendingPositive) : false), [parsed, mapping, flip]);
  const dateOrder = useMemo<DateOrder>(() => order ?? (parsed && mapping ? guessDateOrder(parsed.body.slice(0, 400).map((r) => r[mapping.date] ?? '')) : 'mdy'), [order, parsed, mapping]);
  const built = useMemo(() => (parsed && mapping && mapping.date >= 0 && mapping.description >= 0 && (mapping.amount >= 0 || mapping.debit >= 0 || mapping.credit >= 0) ? buildRows(parsed.body, mapping, { spendingPositive, dateOrder }) : null), [parsed, mapping, spendingPositive, dateOrder]);

  const fileHasAccounts = Boolean(mapping && mapping.account >= 0 && built?.rows.some((r) => r.account));
  // Where rows go: the file's own accounts, a chosen account, or a brand new one.
  const effTarget: number | null = target ?? (fileHasAccounts ? null : (accts?.accounts[0]?.id ?? NEW));
  const usingFileAccounts = effTarget === null;
  const accountOk = usingFileAccounts || effTarget !== NEW || newName.trim().length > 0;

  const pickFile = async (f?: File) => {
    if (!f) return;
    setError(''); setResult(null);
    try {
      const t = parseCSV(await f.text());
      if (t.length < 2) throw new Error('That file has no rows in it');
      setFileName(f.name); setTable(t); setMap(null); setFlip(null); setOrder(null); setTarget(null); setNewName(f.name.replace(/\.[^.]+$/, '').slice(0, 40));
      const g = guessMapping(findHeaderRow(t) >= 0 ? t[findHeaderRow(t)] : t[0]);
      setCreateCats(g.category >= 0); setCreateAccounts(g.account >= 0); setSkipIncome(!showIncome);
      setOpen(g.date < 0 || g.description < 0 || (g.amount < 0 && g.debit < 0 && g.credit < 0));
    } catch (e) { setError((e as Error).message); setTable(null); }
    if (input.current) input.current.value = '';
  };

  const run = useAction(async () => {
    const rows = built!.rows.map((r) => ({ ...r, account: usingFileAccounts ? r.account : effTarget === NEW ? newName.trim() : undefined }));
    return api.post<Result>('/transactions/import', {
      account_id: effTarget !== null && effTarget !== NEW ? effTarget : undefined, rows,
      create_accounts: usingFileAccounts ? createAccounts : effTarget === NEW, create_categories: createCats && mapping!.category >= 0, skip_income: skipIncome,
    });
  }, { onSuccess: (r) => { setResult(r); setTable(null); } });

  const setField = (f: Field, i: number) => setMap({ ...(mapping as Mapping), [f]: i });
  const headerOpts = parsed?.headers ?? [];

  if (result) {
    return (
      <Card className="anim-up text-center py-8">
        <span className="mx-auto size-14 rounded-full bg-brand-soft text-brand grid place-items-center"><Check size={28} /></span>
        <p className="text-xl font-semibold mt-4">{result.imported.toLocaleString()} {result.imported === 1 ? 'transaction' : 'transactions'} imported</p>
        <ul className="text-sm text-muted mt-3 space-y-1">
          {result.duplicates > 0 && <li>{result.duplicates} already in Finance Pro, so they were skipped</li>}
          {result.categorized > 0 && <li>{result.categorized} sorted into categories automatically</li>}
          {result.accounts_created > 0 && <li>{result.accounts_created} new {result.accounts_created === 1 ? 'account' : 'accounts'} created</li>}
          {result.categories_created > 0 && <li>{result.categories_created} new {result.categories_created === 1 ? 'category' : 'categories'} created</li>}
          {result.skipped_income > 0 && <li>{result.skipped_income} income rows left out</li>}
          {result.skipped > 0 && <li>{result.skipped} rows could not be used</li>}
        </ul>
        <div className="mt-6 flex justify-center gap-2 flex-wrap">
          <Button variant="primary" onClick={() => nav('/transactions')}>See them in Activity</Button>
          <Button onClick={() => { setResult(null); setFileName(''); }}>Import another file</Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <input ref={input} type="file" accept=".csv,text/csv,text/plain,.txt,.tsv" className="sr-only" onChange={(e) => pickFile(e.target.files?.[0])} />
      {!table && (
        <Card className="anim-up text-center py-9">
          <span className="mx-auto size-14 rounded-full bg-brand-soft text-brand grid place-items-center"><FileSpreadsheet size={26} /></span>
          <p className="font-semibold text-lg mt-4">Choose a CSV file</p>
          <p className="text-sm text-muted mt-1 max-w-sm mx-auto">From your bank, a credit card, or an app like Rocket Money, Copilot, Monarch, Mint or YNAB. You will see exactly what will be added before anything is saved.</p>
          <Button variant="primary" className="mt-5" icon={<FileUp size={16} />} onClick={() => input.current?.click()}>Choose a file</Button>
          {error && <p className="text-sm text-neg mt-4">{error}</p>}
          <p className="text-xs text-subtle mt-5 max-w-sm mx-auto leading-relaxed">The file is read on this device. Rows that are already in Finance Pro (same account, date, amount and description) are skipped, so importing the same file twice is safe.</p>
        </Card>
      )}

      {table && parsed && mapping && (
        <>
          <Card className="anim-up">
            <div className="flex items-start gap-3">
              <span className="size-10 rounded-xl bg-brand-soft text-brand grid place-items-center shrink-0"><FileSpreadsheet size={19} /></span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold truncate">{fileName}</p>
                <p className="text-[13px] text-muted">{parsed.body.length.toLocaleString()} rows{parsed.source ? ` · looks like a ${parsed.source.name} export` : ' · could not tell which app made this, so check the columns below'}</p>
              </div>
              <Button size="sm" onClick={() => input.current?.click()}>Change</Button>
            </div>
          </Card>

          <Card className="anim-up">
            <button className="w-full flex items-center justify-between text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
              <span><span className="block font-semibold text-[15px]">Which column is which</span><span className="block text-[13px] text-muted">{built ? 'Finance Pro guessed these. Change any that look wrong.' : 'Pick at least a date, a description and an amount.'}</span></span>
              <ChevronDown size={18} className={cx('text-muted transition-transform', open && 'rotate-180')} />
            </button>
            {open && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                {(['date', 'description', 'amount', 'debit', 'credit', 'category', 'account', 'notes', 'tags'] as Field[]).map((f) => (
                  <Labeled key={f} label={FIELD_LABEL[f]} hint={f === 'debit' ? 'Only if money out and in are separate columns.' : undefined}>
                    <Select value={mapping[f]} onChange={(e) => setField(f, Number(e.target.value))}>
                      <option value={-1}>Not in this file</option>
                      {headerOpts.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                    </Select>
                  </Labeled>
                ))}
              </div>
            )}
          </Card>

          {built && (
            <>
              <Card className="anim-up space-y-4">
                <SectionTitle title="How to read the numbers" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <p className="text-[13px] font-medium mb-1.5">Spending shows up as</p>
                    <Segmented value={spendingPositive ? 'pos' : 'neg'} onChange={(v) => setFlip(v === 'pos')} options={[{ value: 'neg', label: 'Negative numbers' }, { value: 'pos', label: 'Positive numbers' }]} />
                  </div>
                  <div>
                    <p className="text-[13px] font-medium mb-1.5">Dates like 3/5/2026 mean</p>
                    <Segmented value={dateOrder} onChange={setOrder} options={[{ value: 'mdy', label: 'March 5' }, { value: 'dmy', label: '3 May' }]} />
                  </div>
                </div>
                {built.spending > 0 && built.income > built.spending * 1.5 && <Callout tone="warn">Most of this file looks like money coming in. If these are really purchases, switch to the other number style above.</Callout>}
              </Card>

              <Card className="anim-up space-y-4">
                <SectionTitle title="Where it goes" />
                {fileHasAccounts && (
                  <Segmented value={usingFileAccounts ? 'file' : 'pick'} onChange={(v) => setTarget(v === 'file' ? null : (accts?.accounts[0]?.id ?? NEW))} options={[{ value: 'file', label: 'Use the file’s accounts' }, { value: 'pick', label: 'One account' }]} />
                )}
                {usingFileAccounts ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted">The file names {new Set(built.rows.map((r) => r.account).filter(Boolean)).size} accounts: {[...new Set(built.rows.map((r) => r.account).filter(Boolean))].slice(0, 4).join(', ')}{new Set(built.rows.map((r) => r.account)).size > 4 ? '…' : ''}</p>
                    <Checkbox checked={createAccounts} onChange={setCreateAccounts} label="Create the ones Finance Pro does not have yet" />
                  </div>
                ) : (
                  <Labeled label="Put every row into">
                    <Select value={effTarget ?? NEW} onChange={(e) => setTarget(Number(e.target.value))}>
                      {(accts?.accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}{a.mask ? ` ··${a.mask}` : ''}</option>)}
                      <option value={NEW}>A new account…</option>
                    </Select>
                  </Labeled>
                )}
                {effTarget === NEW && <Labeled label="New account name"><Input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} /></Labeled>}
                {mapping.category >= 0 && <Checkbox checked={createCats} onChange={setCreateCats} label="Create categories from the file that do not exist yet" />}
                {!showIncome && built.income > 0 && <Checkbox checked={skipIncome} onChange={setSkipIncome} label="Leave out income (you have it hidden)" />}
                <p className="text-xs text-muted flex items-start gap-1.5"><Sparkles size={14} className="mt-0.5 shrink-0 text-brand" />Rows with no category are sorted for you: your rules first, then what you chose before, then restaurants, stores and subscriptions Finance Pro recognises.</p>
              </Card>

              <Card pad={false} className="anim-up">
                <div className="p-5 pb-3"><SectionTitle title="Preview" sub={`${built.rows.length.toLocaleString()} ready${built.skipped.length ? `, ${built.skipped.length} cannot be used` : ''}`} /></div>
                <div className="grid grid-cols-3 gap-px bg-line border-y border-line text-center">
                  {[['Dates', built.from ? `${fmtDate(built.from, { year: true })} to ${fmtDate(built.to!, { year: true })}` : '—'], ['Spending', money(built.spending, { whole: true })], ['Money in', money(built.income, { whole: true })]].map(([k, v]) => (
                    <div key={k} className="bg-surface py-3 px-2"><p className="text-[11px] text-muted">{k}</p><p className="text-[13px] font-semibold num mt-0.5 leading-tight">{v}</p></div>
                  ))}
                </div>
                <div className="divide-y divide-line">
                  {built.rows.slice(0, 8).map((r, i) => (
                    <div key={i} className="flex items-center gap-3 px-5 py-2.5">
                      <div className="min-w-0 flex-1"><p className="text-sm font-medium truncate">{r.name}</p><p className="text-xs text-muted truncate">{fmtDate(r.date, { year: true })}{r.category ? ` · ${r.category}` : ''}{r.account ? ` · ${r.account}` : ''}</p></div>
                      <span className={cx('num text-sm font-semibold', r.amount > 0 && 'text-pos')}>{money(r.amount, { sign: true })}</span>
                    </div>
                  ))}
                </div>
                {built.skipped.length > 0 && <p className="px-5 py-3 text-xs text-muted border-t border-line">Left out: {[...new Set(built.skipped.map((s) => s.why))].join(', ')}. First one is on row {built.skipped[0].line}.</p>}
              </Card>

              {error && <p className="text-sm text-neg">{error}</p>}
              <div className="sticky bottom-28 lg:bottom-4 z-10">
                <Button variant="primary" size="lg" className="w-full shadow-lg" disabled={!built.rows.length || !accountOk} loading={run.isPending} onClick={() => run.mutate()}>
                  Import {built.rows.length.toLocaleString()} {built.rows.length === 1 ? 'transaction' : 'transactions'}
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ export */
function ExportPanel() {
  const showIncome = useShowIncome();
  const { data: accts } = useAccounts();
  const [range, setRange] = useState('all');
  const [from, setFrom] = useState(`${todayISO().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(todayISO());
  const [account, setAccount] = useState<number | ''>('');
  const [spendingOnly, setSpendingOnly] = useState(!showIncome);
  const dates = range === 'custom' ? { from, to } : range === 'all' ? {} : rangeDates(range);
  const path = '/transactions/export.csv' + qs({ ...dates, account_id: account || undefined, no_income: spendingOnly ? '1' : undefined });
  const name = `finance-pro-${range === 'all' ? 'all' : range === 'custom' ? `${from}-to-${to}` : range}.csv`;
  return (
    <div className="space-y-5">
      <Card className="anim-up space-y-4">
        <SectionTitle title="Transactions as a spreadsheet" sub="One CSV that opens in Numbers, Excel and Google Sheets." />
        <Labeled label="Which dates">
          <Select value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="all">Everything</option><option value="this_month">This month</option><option value="last_month">Last month</option><option value="last_90">Last 90 days</option>
            <option value="ytd">This year so far</option><option value="last_12m">Last 12 months</option><option value="custom">Pick dates…</option>
          </Select>
        </Labeled>
        {range === 'custom' && <div className="grid grid-cols-2 gap-3"><Labeled label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Labeled><Labeled label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Labeled></div>}
        <Labeled label="Which account">
          <Select value={account} onChange={(e) => setAccount(e.target.value ? Number(e.target.value) : '')}>
            <option value="">All accounts</option>
            {(accts?.accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </Labeled>
        {!showIncome && <Checkbox checked={spendingOnly} onChange={setSpendingOnly} label="Spending only (leave out income)" />}
        <Button variant="primary" icon={<ArrowDownToLine size={15} />} onClick={() => downloadApi(path, name)}>Export CSV</Button>
        <p className="text-xs text-muted">Columns: Date, Merchant, Description, Amount, Category, Account, Type, Trip, Notes, Tags. On iPhone this opens the share sheet, so you can pick Save to Files.</p>
      </Card>

      <Card className="anim-up space-y-3">
        <SectionTitle title="Everything, to restore later" sub="Accounts, categories, rules, budgets, trips with their splits, goals and receipt pictures." />
        <div className="flex gap-2 flex-wrap">
          <Button icon={<ArrowDownToLine size={15} />} onClick={() => downloadApi('/settings/export', `finance-pro-backup-${todayISO()}.json`)}>Full backup (JSON)</Button>
          <Badge tone="brand">Restore it from Settings</Badge>
        </div>
      </Card>
    </div>
  );
}
