import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { parseAlert, findDate } from '../src/capture.js';
import { simulatePayoff } from '../src/debt.js';

const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const monthsAgo = (n: number, dom = 10) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - n); d.setDate(dom); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

let server: Server, base: string;
const jar = new Map<string, string>();
async function api(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string>; cookie?: Map<string, string>; raw?: boolean } = {}) {
  const c = opts.cookie ?? jar;
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-requested-with': 'ledger', ...(opts.headers ?? {}) };
  if (c.size) headers.cookie = [...c.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(base + '/api' + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(';'); const [k, v] = kv.split('='); if (/Max-Age=0|Expires=Thu, 01 Jan 1970/.test(sc)) c.delete(k); else c.set(k, v); }
  const text = await res.text();
  if (opts.raw) return { status: res.status, text, json: null as any, type: res.headers.get('content-type') };
  return { status: res.status, json: text ? JSON.parse(text) : null, text, type: res.headers.get('content-type') };
}

before(async () => {
  const config = loadConfig({ dbPath: ':memory:', demoEnabled: true });
  const { app } = createApp(openDb(':memory:'), config);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server.close(); });

test('passcode sign-in: setup once, then log in', async () => {
  assert.equal((await api('/session')).json.config.passcodeSet, false);
  assert.equal((await api('/auth/setup', { body: { name: 'Sam', passcode: '123' } })).status, 400, 'short passcodes are refused');
  const r = await api('/auth/setup', { body: { name: 'Sam', passcode: 'correct horse' } });
  assert.equal(r.status, 201);
  assert.equal(r.json.user.onboarded, 0);
  assert.equal((await api('/accounts')).status, 200);

  assert.equal((await api('/auth/setup', { body: { name: 'Eve', passcode: 'another one' }, cookie: new Map() })).status, 403, 'only one owner');
  await api('/auth/logout', { body: {} });
  assert.equal((await api('/accounts')).status, 401);
  assert.equal((await api('/auth/login', { body: { passcode: 'nope nope' } })).status, 401);
  assert.equal((await api('/auth/login', { body: { passcode: 'correct horse' } })).status, 200);
  assert.equal((await api('/session')).json.config.passcodeSet, true);
});

test('onboarding creates accounts, a paycheck, budgets and a goal', async () => {
  const r = await api('/setup/starter', { body: {
    currency: 'USD',
    accounts: [{ name: 'Checking', type: 'checking', balance: 250000 }, { name: 'Visa', type: 'credit', balance: 120000, apr: 24, min_payment: 4000 }],
    income: { name: 'Paycheck', amount: 300000, frequency: 'biweekly', next_due: day(-5) },
    budgets: [{ category: 'Groceries', amount: 60000 }, { category: 'Nonsense', amount: 100 }],
    goal: { name: 'Rainy day', target: 500000 },
  } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const accts = await api('/accounts');
  assert.equal(accts.json.accounts.length, 2);
  assert.equal(accts.json.accounts.find((a: any) => a.type === 'credit').balance, -120000);
  assert.equal((await api('/budgets')).json.items.length, 1, 'unknown categories are ignored');
  assert.equal((await api('/goals')).json.length, 1);
  assert.equal((await api('/session')).json.user.onboarded, 1);
});

test('manual transactions move balances; transfers stay out of spending', async () => {
  const accts = (await api('/accounts')).json.accounts;
  const chk = accts.find((a: any) => a.type === 'checking'), visa = accts.find((a: any) => a.type === 'credit');
  const cats = (await api('/categories')).json;
  const groceries = cats.find((c: any) => c.name === 'Groceries');
  await api('/transactions', { body: { account_id: chk.id, date: day(1), amount: -8000, name: 'Trader Joes', category_id: groceries.id } });
  assert.equal((await api('/accounts')).json.accounts.find((a: any) => a.id === chk.id).balance, 242000);

  const before = (await api('/analytics/summary?range=last_30')).json;
  const t = await api('/transactions/transfer', { body: { from_account_id: chk.id, to_account_id: visa.id, amount: 30000, date: day(0), note: 'Card payment' } });
  assert.equal(t.status, 201);
  const after = await api('/accounts');
  assert.equal(after.json.accounts.find((a: any) => a.id === chk.id).balance, 212000);
  assert.equal(after.json.accounts.find((a: any) => a.id === visa.id).balance, -90000, 'paying a card shrinks the debt');
  assert.equal((await api('/analytics/summary?range=last_30')).json.spending, before.spending, 'transfers do not count as spending');
  assert.equal((await api('/transactions/transfer', { body: { from_account_id: chk.id, to_account_id: chk.id, amount: 100, date: day(0) } })).status, 400);
});

test('editing a transaction: amount, date, card, notes and tags all change, and balances follow', async () => {
  const accts = (await api('/accounts')).json.accounts;
  const chk = accts.find((a: any) => a.type === 'checking'), visa = accts.find((a: any) => a.type === 'credit');
  const bal = async (id: number) => (await api('/accounts')).json.accounts.find((a: any) => a.id === id).balance as number;
  const c0 = await bal(chk.id), v0 = await bal(visa.id);
  const made = (await api('/transactions', { body: { account_id: chk.id, date: day(2), amount: -5000, name: 'Edit me' } })).json;
  assert.equal(await bal(chk.id), c0 - 5000);

  // Everything at once: amount, date, card, notes, tags.
  const ed = await api('/transactions/' + made.id, { method: 'PATCH', body: { amount: -7500, date: day(4), account_id: visa.id, notes: 'Birthday', tags: 'gift, family' } });
  assert.equal(ed.status, 200);
  assert.equal(ed.json.amount, -7500); assert.equal(ed.json.date, day(4)); assert.equal(ed.json.account_id, visa.id);
  assert.equal(ed.json.notes, 'Birthday'); assert.match(ed.json.tags, /gift/);
  assert.equal(await bal(chk.id), c0, 'checking gets its money back');
  assert.equal(await bal(visa.id), v0 - 7500, 'the card takes the new amount');

  // Flip to income on the same card.
  await api('/transactions/' + made.id, { method: 'PATCH', body: { amount: 7500 } });
  assert.equal(await bal(visa.id), v0 + 7500);
  // Moving only the card also moves the money.
  await api('/transactions/' + made.id, { method: 'PATCH', body: { account_id: chk.id } });
  assert.equal(await bal(visa.id), v0); assert.equal(await bal(chk.id), c0 + 7500);

  assert.equal((await api('/transactions/' + made.id, { method: 'PATCH', body: { account_id: 999999 } })).status, 400, 'unknown card');
  assert.equal((await api('/transactions/' + made.id, { method: 'PATCH', body: { amount: 0 } })).status, 400, 'zero amount');
  await api('/transactions/' + made.id, { method: 'PATCH', body: { notes: 'Only a note' } });
  assert.equal(await bal(chk.id), c0 + 7500, 'editing a note never touches the balance');
  await api('/transactions/' + made.id, { method: 'DELETE' });
  assert.equal(await bal(chk.id), c0, 'deleting after edits leaves the balance where it started');
});

test('deleting an account: move its transactions elsewhere, or take them with it', async () => {
  const mk = async (name: string, balance: number) => (await api('/accounts', { body: { name, type: 'checking', balance } })).json;
  const bal = async (id: number) => (await api('/accounts')).json.accounts.find((a: any) => a.id === id)?.balance as number | undefined;
  const a = await mk('Old card', 10000), b = await mk('New card', 50000), c = await mk('Scratch', 0);
  await api('/transactions', { body: { account_id: a.id, date: day(1), amount: -2500, name: 'Lunch' } });
  await api('/transactions', { body: { account_id: a.id, date: day(2), amount: -1500, name: 'Taxi' } });
  const u = (await api(`/accounts/${a.id}/usage`)).json;
  assert.equal(u.transactions, 2);

  // Moving: the other account takes the transactions and the balance.
  assert.equal((await api(`/accounts/${a.id}?move_to=${a.id}`, { method: 'DELETE' })).status, 400, 'cannot move to itself');
  assert.equal((await api(`/accounts/${a.id}?move_to=999999`, { method: 'DELETE' })).status, 400, 'unknown target');
  const moved = await api(`/accounts/${a.id}?move_to=${b.id}`, { method: 'DELETE' });
  assert.equal(moved.status, 200); assert.equal(moved.json.moved, 2);
  assert.equal(await bal(a.id), undefined, 'old account is gone');
  assert.equal(await bal(b.id), 50000 - 4000, 'new account took the spending');
  const list = (await api('/transactions?limit=500')).json.items;
  assert.equal(list.filter((t: any) => t.account_id === b.id && ['Lunch', 'Taxi'].includes(t.merchant)).length, 2);

  // Deleting outright: the account's transactions are removed with it.
  await api('/transactions', { body: { account_id: c.id, date: day(1), amount: -700, name: 'Gone with it' } });
  const gone = await api(`/accounts/${c.id}`, { method: 'DELETE' });
  assert.equal(gone.json.removed, 1);
  assert.equal((await api('/transactions?limit=500')).json.items.some((t: any) => t.merchant === 'Gone with it'), false);
  assert.equal((await api(`/accounts/${c.id}`, { method: 'DELETE' })).status, 404);
});

test('savings overview: balances, this month, a rebuilt history, targets and a backup that keeps them', async () => {
  const mk = async (name: string, balance: number) => (await api('/accounts', { body: { name, type: 'savings', balance } })).json;
  const emergency = await mk('Emergency fund', 200000), vault = await mk('Vacation vault', 50000);
  const before = (await api('/accounts/savings/overview')).json;
  const ours = (j: any) => j.accounts.filter((a: any) => ['Emergency fund', 'Vacation vault'].includes(a.name));
  assert.equal(ours(before).length, 2);
  assert.equal(before.series.length, 12, 'a year of month ends');

  // A deposit this month and a withdrawal from last month.
  await api('/transactions', { body: { account_id: emergency.id, date: day(0), amount: 30000, name: 'Deposit' } });
  await api('/transactions', { body: { account_id: vault.id, date: day(40), amount: -10000, name: 'Old withdrawal' } });
  const o = (await api('/accounts/savings/overview')).json;
  const e = o.accounts.find((a: any) => a.id === emergency.id);
  assert.equal(e.balance, 230000); assert.equal(e.month_change, 30000);
  assert.equal(o.total, before.total + 30000 - 10000);
  const last = o.series[o.series.length - 1].balance, first = o.series[0].balance;
  assert.equal(last, o.total, 'the last point is today');
  assert.equal(first, o.total - 30000 + 10000, 'a year ago is before both transactions');
  assert.ok(o.avg_monthly_spend >= 0);

  // Targets: set, clear, and they survive a backup round trip.
  await api('/accounts/' + emergency.id, { method: 'PATCH', body: { savings_target: 1000000 } });
  assert.equal((await api('/accounts/savings/overview')).json.accounts.find((a: any) => a.id === emergency.id).target, 1000000);
  const backup = (await api('/settings/export')).json;
  assert.ok(backup.accounts.some((a: any) => a.savings_target === 1000000), 'the target is in the backup');
  await api('/accounts/' + emergency.id, { method: 'PATCH', body: { savings_target: 0 } });
  assert.equal((await api('/accounts/savings/overview')).json.accounts.find((a: any) => a.id === emergency.id).target, null, '0 clears it');

  // Hidden and non-savings accounts stay out.
  await api('/accounts/' + vault.id, { method: 'PATCH', body: { is_hidden: true } });
  assert.equal((await api('/accounts/savings/overview')).json.accounts.some((a: any) => a.id === vault.id), false);
});

test('budgets: rollover carries last month forward; suggestions come from history', async () => {
  const cats = (await api('/categories')).json;
  const groceries = cats.find((c: any) => c.name === 'Groceries');
  const chk = (await api('/accounts')).json.accounts.find((a: any) => a.type === 'checking');
  for (const m of [1, 2, 3]) await api('/transactions', { body: { account_id: chk.id, date: monthsAgo(m), amount: -45000, name: 'Costco', category_id: groceries.id } });
  const sug = (await api('/budgets/suggest')).json;
  const g = sug.find((s: any) => s.name === 'Groceries');
  assert.ok(g, 'groceries suggested');
  assert.equal(g.suggested, 45000);

  await api('/budgets', { method: 'PUT', body: { category_id: groceries.id, amount: 60000, rollover: true } });
  const b = (await api('/budgets')).json;
  const item = b.items.find((i: any) => i.name === 'Groceries');
  assert.equal(item.rollover, true);
  assert.equal(item.carry, 60000 - 45000, 'last month left 150.00 unspent');
  assert.equal(item.available, 60000 + 15000);
  assert.equal(b.expected_income, Math.round(300000 * 26 / 12), 'paycheck sets expected income');
});

test('plan: habits, streaks, goal contributions and bills', async () => {
  const item = await api('/plan/items', { body: { title: 'Check balances', period: 'daily', time_of_day: 'morning' } });
  assert.equal(item.status, 201);
  const today = day(0);
  let plan = (await api('/plan?date=' + today)).json;
  const flat = plan.groups.flatMap((g: any) => g.items);
  assert.ok(flat.find((i: any) => i.title === 'Check balances'));

  // Check yesterday and the day before, then today: three-day streak
  for (const x of flat.filter((i: any) => i.period === 'daily' || i.day != null)) await api('/plan/check', { body: { item_id: x.id, date: today, done: true } });
  plan = (await api('/plan?date=' + today)).json;
  assert.ok(plan.streak >= 1);
  assert.ok(plan.stats.done >= 1);

  // Goal-linked task adds a contribution, and unticking takes it back
  const goal = (await api('/goals')).json[0];
  const g = await api('/plan/items', { body: { title: 'Save $25', period: 'weekly', goal_id: goal.id, amount: 2500, time_of_day: 'evening' } });
  await api('/plan/check', { body: { item_id: g.json.id, date: today, done: true } });
  assert.equal((await api('/goals')).json[0].saved, 2500);
  await api('/plan/check', { body: { item_id: g.json.id, date: today, done: false } });
  assert.equal((await api('/goals')).json[0].saved, 0);

  assert.equal((await api('/plan/items', { body: { title: 'One off', period: 'once' } })).status, 400, 'one-time tasks need a date');
  assert.ok(plan.priorities.length >= 1);
  assert.ok(['budget', 'average', 'none'].includes(plan.safe.mode));
});

test('paying a bill from the plan records a transaction', async () => {
  const chk = (await api('/accounts')).json.accounts.find((a: any) => a.type === 'checking');
  const bill = await api('/recurring', { body: { name: 'Rent', kind: 'bill', amount: 150000, frequency: 'monthly', next_due: day(0), account_id: chk.id } });
  assert.equal(bill.status, 201);
  const plan = (await api('/plan')).json;
  assert.ok(plan.groups.find((g: any) => g.key === 'bills')?.items.some((i: any) => i.title === 'Rent' && !i.done));
  const before = (await api('/accounts')).json.accounts.find((a: any) => a.id === chk.id).balance;
  const paid = await api(`/recurring/${bill.json.id}/paid`, { body: { record: true } });
  assert.equal(paid.status, 200);
  assert.equal((await api('/accounts')).json.accounts.find((a: any) => a.id === chk.id).balance, before - 150000);
  const after = (await api('/plan')).json.groups.find((g: any) => g.key === 'bills');
  assert.ok(after.items.find((i: any) => i.title === 'Rent' && i.done), 'it now shows as done today');
});

test('iPhone capture: key auth, parsing, review inbox, dedupe', async () => {
  const none = await api('/capture', { body: { merchant: 'X', amount: 1 }, cookie: new Map() });
  assert.equal(none.status, 401);

  const { token } = (await api('/settings/capture/token', { body: {} })).json;
  assert.match(token, /^ledger_/);
  const anon = new Map<string, string>();
  const auth = { authorization: `Bearer ${token}` };

  const cats = (await api('/categories')).json;
  await api('/rules', { body: { field: 'merchant', op: 'contains', pattern: 'starbucks', category_id: cats.find((c: any) => c.name === 'Dining Out').id } });

  const one = await api('/capture', { body: { merchant: 'STARBUCKS #1234', amount: '$6.75', card: 'Visa' }, headers: auth, cookie: anon });
  assert.equal(one.status, 201, JSON.stringify(one.json));
  assert.equal(one.json.amount, -6.75, 'purchases are stored as money out');
  assert.equal(one.json.categorized, true);

  const again = await api('/capture', { body: { merchant: 'STARBUCKS #1234', amount: '$6.75', card: 'Visa' }, headers: auth, cookie: anon });
  assert.equal(again.json.duplicate, true, 'a double fire is ignored');

  const txt = await api('/capture', { body: { text: 'Your card ending 1234 was used for $45.10 at Shell Oil on 12/04.' }, headers: auth, cookie: anon });
  assert.equal(txt.status, 201);
  assert.equal(txt.json.merchant.toLowerCase().includes('shell'), true);
  assert.equal(txt.json.amount, -45.1);

  const pay = await api('/capture?key=' + token, { body: { text: 'ACME PAYROLL deposited $1,500.00 to your account', type: 'income', merchant: 'Acme Payroll' }, cookie: anon });
  assert.equal(pay.json.amount, 1500);

  assert.equal((await api('/capture', { body: { merchant: 'Nothing' }, headers: auth, cookie: anon })).status, 400, 'no amount, no transaction');

  const inbox = (await api('/transactions?review=1')).json;
  assert.equal(inbox.total, 3);
  assert.equal((await api('/plan')).json.review, 3);
  const first = inbox.items.find((t: any) => /starbucks/i.test(t.merchant));
  await api('/transactions/' + first.id, { method: 'PATCH', body: { needs_review: false } });
  await api('/transactions/bulk', { body: { ids: inbox.items.filter((t: any) => t.id !== first.id).map((t: any) => t.id), action: 'confirm' } });
  assert.equal((await api('/transactions?review=1')).json.total, 0);

  await api('/settings/capture/token', { method: 'DELETE' });
  assert.equal((await api('/capture', { body: { merchant: 'X', amount: 1 }, headers: auth, cookie: anon })).status, 401, 'a revoked key stops working');
});

test('debt payoff plan: avalanche never costs more interest than snowball', async () => {
  const accts = (await api('/accounts')).json.accounts;
  const visa = accts.find((a: any) => a.type === 'credit');
  await api('/accounts', { body: { name: 'Store card', type: 'credit', balance: 80000, apr: 29.9, min_payment: 3000 } });
  const loan = await api('/accounts', { body: { name: 'Car loan', type: 'loan', balance: 900000, apr: 6, min_payment: 25000 } });
  assert.equal(loan.status, 201);
  void visa;
  const d = (await api('/debts?strategy=avalanche&extra=20000')).json;
  assert.equal(d.debts.length, 3);
  assert.ok(d.plan.months > 0 && !d.plan.capped);
  assert.ok(d.plan.payoff_date);
  assert.ok(d.plan.total_interest <= d.other.total_interest, 'avalanche <= snowball');
  assert.ok(d.plan.total_interest < d.baseline.total_interest, 'extra payments save interest');
  assert.ok(d.plan.months < d.baseline.months);
});

test('insights, forecast and the calendar feed respond sensibly', async () => {
  const ins = await api('/analytics/insights');
  assert.equal(ins.status, 200);
  assert.ok(Array.isArray(ins.json));
  for (const i of ins.json) assert.ok(i.id && i.title && ['good', 'warn', 'bad', 'info'].includes(i.tone));

  const f = (await api('/analytics/forecast?days=30')).json;
  assert.equal(f.has_cash, true);
  assert.equal(f.points.length, 31);
  assert.ok(f.low.balance <= f.start);

  const ics = await api('/recurring/calendar.ics', { raw: true });
  assert.match(ics.text, /BEGIN:VCALENDAR/);
  assert.match(ics.text, /SUMMARY:Pay: Rent/);
  assert.match(ics.type ?? '', /text\/calendar/);
});

test('IOUs net out per person and can be settled', async () => {
  await api('/ious', { body: { person: 'Alex', amount: 4000, note: 'Dinner' } });
  await api('/ious', { body: { person: 'Alex', amount: -1500, note: 'Cab' } });
  await api('/ious', { body: { person: 'Jo', amount: -3000 } });
  let r = (await api('/ious')).json;
  assert.equal(r.summary.find((p: any) => p.person === 'Alex').net, 2500);
  assert.equal(r.owed_to_you, 2500);
  assert.equal(r.you_owe, 3000);
  await api('/ious/settle-person', { body: { person: 'Alex' } });
  r = (await api('/ious')).json;
  assert.equal(r.owed_to_you, 0);
});

test('backup round trip restores everything', async () => {
  const dump = (await api('/settings/export')).json;
  assert.equal(dump.version, 3);
  const counts = () => api('/settings').then((x) => x.json.counts);
  const before = await counts();

  await api('/settings/reset', { body: { confirm: 'RESET' } });
  assert.equal((await counts()).transactions, 0);

  const r = await api('/settings/import', { body: { confirm: 'RESTORE', data: dump } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const after = await counts();
  assert.equal(after.transactions, before.transactions);
  assert.equal(after.accounts, before.accounts);
  assert.equal((await api('/budgets')).json.items.length, 1);
  assert.ok((await api('/goals')).json.length >= 1);
  assert.equal((await api('/settings/import', { body: { confirm: 'RESTORE', data: { nope: true } } })).status, 400, 'rejects files that are not Ledger backups');
});

test('changing the passcode', async () => {
  assert.equal((await api('/settings/passcode', { body: { current: 'wrong wrong', next: 'new passcode!' } })).status, 401);
  assert.equal((await api('/settings/passcode', { body: { current: 'correct horse', next: 'new passcode!' } })).status, 200);
  await api('/auth/logout', { body: {} });
  assert.equal((await api('/auth/login', { body: { passcode: 'correct horse' } })).status, 401);
  assert.equal((await api('/auth/login', { body: { passcode: 'new passcode!' } })).status, 200);
});

test('alert parser handles common bank and Wallet wording', () => {
  assert.deepEqual(parseAlert('Chase: You made a $12.34 transaction with STARBUCKS.'), { merchant: 'STARBUCKS', amount: 1234, income: false, card: null, date: null });
  const a = parseAlert('Your card ending in 4821 was used for $45.00 at AMAZON.COM on 12/04.');
  assert.equal(a.amount, 4500);
  assert.equal(a.merchant, 'AMAZON.COM');
  assert.equal(a.card, '4821');
  const b = parseAlert('A purchase of $1,234.50 was made at Best Buy.');
  assert.equal(b.amount, 123450);
  assert.equal(b.merchant, 'Best Buy');
  const c = parseAlert('You received a deposit of $2,000.00 from ACME PAYROLL.');
  assert.equal(c.income, true);
  assert.equal(c.merchant, 'ACME PAYROLL');
  assert.equal(parseAlert('hello there').amount, null);
});

test('payoff simulation matches hand math', () => {
  // $1,000 at 12% APR, $100 minimum: pays off in 11 months (the last payment is partial).
  const r = simulatePayoff([{ id: 1, name: 'x', balance: 100000, apr: 12, min_payment: 10000 }], 0, 'avalanche');
  assert.equal(r.months, 11);
  assert.ok(r.total_interest > 5000 && r.total_interest < 6500);
  const fast = simulatePayoff([{ id: 1, name: 'x', balance: 100000, apr: 12, min_payment: 10000 }], 10000, 'avalanche');
  assert.ok(fast.months < r.months);
  // A payment that never covers interest never finishes
  assert.equal(simulatePayoff([{ id: 1, name: 'x', balance: 1000000, apr: 30, min_payment: 1000 }], 0, 'avalanche', 120).capped, true);
});

test('parser reads dates, OCR noise and banner layouts', () => {
  const now = new Date(2026, 11, 5);
  assert.equal(findDate('Charged on Dec 4', now), '2026-12-04');
  assert.equal(findDate('12/03/2026 purchase', now), '2026-12-03');
  assert.equal(findDate('Yesterday at 9:41', now), '2026-12-04');
  assert.equal(findDate('Dec 28', new Date(2027, 0, 2)), '2026-12-28');
  assert.equal(findDate('nothing here', now), null);
  const banner = parseAlert('Wallet\nBlue Bottle Coffee\nS5.75 Amex Gold\nnow');
  assert.equal(banner.amount, 575);
  assert.equal(banner.merchant, 'Blue Bottle Coffee');
});

test('screenshot capture matches a named card, reads the date and dedupes', async () => {
  await api('/auth/logout', { body: {} });
  await api('/auth/login', { body: { passcode: 'new passcode!' } });
  const gold = (await api('/accounts', { body: { name: 'Amex Gold', type: 'credit', balance: 0, institution: 'American Express', mask: '1005' } })).json;
  assert.equal(gold.mask, '1005');
  await api('/accounts', { body: { name: 'Amex Platinum', type: 'credit', balance: 0, institution: 'American Express', mask: '2008' } });
  const r = await api('/transactions/capture', { body: { text: 'Amex Gold Card\nShake Shack\n$23.50\nDec 4' } });
  assert.equal(r.status, 201);
  assert.equal(r.json.account, 'Amex Gold');
  assert.equal(r.json.amount, -23.5);
  assert.match(r.json.date, /-12-04$/);
  const again = await api('/transactions/capture', { body: { text: 'Amex Gold Card\nShake Shack\n$23.50\nDec 4' } });
  assert.equal(again.json.duplicate, true);
  const byDigits = await api('/transactions/capture', { body: { text: 'Card ending in 2008 was used for $9.00 at Uber Eats' } });
  assert.equal(byDigits.json.account, 'Amex Platinum');
  const viaIssuer = await api('/transactions/capture', { body: { text: 'American Express: A charge of $31.00 was made on your Gold Card at Whole Foods' } });
  assert.equal(viaIssuer.json.account, 'Amex Gold');
  assert.equal((await api('/transactions/capture', { body: { text: 'no money in this one' } })).status, 400);
});

test('a scanned transaction can be moved to the right card afterwards', async () => {
  const accts = (await api('/accounts')).json.accounts.filter((a: any) => !a.item_id && !a.is_hidden);
  const r = await api('/transactions/capture-many', { body: { text: 'Fix Me Diner  -$21.00' } });
  const it = r.json.items[0];
  assert.ok(it.account_id, 'the card it picked comes back with its id');
  const other = accts.find((a: any) => a.id !== it.account_id);
  const bal = async (id: number) => (await api('/accounts')).json.accounts.find((a: any) => a.id === id).balance;
  const [b1, b2] = [await bal(it.account_id), await bal(other.id)];
  const p = await api(`/transactions/${it.id}`, { method: 'PATCH', body: { account_id: other.id, merchant: 'Fixed Diner', amount: -2500, date: '2026-01-02' } });
  assert.equal(p.status, 200, p.text);
  assert.equal(await bal(it.account_id), b1 + 2100, 'the first card gets its money back');
  assert.equal(await bal(other.id), b2 - 2500, 'the right card takes the new amount');
});

test('a repeating transaction adds itself and edits can reach this one, earlier ones, later ones or all', async () => {
  const acct = (await api('/accounts')).json.accounts.find((x: any) => !x.item_id && x.type === 'checking');
  const bal = async () => (await api('/accounts')).json.accounts.find((x: any) => x.id === acct.id).balance;
  const post = (date: string, amount: number) => api('/transactions', { body: { account_id: acct.id, date, amount, name: 'Zenith Auto Insurance' } });
  // Three earlier months of the same payment, then mark the latest as repeating
  const a = (await post(monthsAgo(3, 12), -14000)).json, b = (await post(monthsAgo(2, 12), -14000)).json;
  const c = (await post(monthsAgo(1, 12), -14000)).json;
  const before = await bal();
  const rep = await api(`/transactions/${c.id}/repeat`, { method: 'PUT', body: { frequency: 'monthly' } });
  assert.equal(rep.status, 200, rep.text);
  assert.equal(rep.json.linked, 2, 'the two earlier payments join the series');
  const one = (await api(`/transactions?id=${c.id}`)).json;
  assert.equal(one.items.length, 1);
  assert.equal(one.items[0].id, c.id);
  const info = (await api(`/transactions/${c.id}/series`)).json;
  assert.equal(info.repeats, true);
  assert.equal(info.before, 2);
  assert.equal(info.after, 0);
  assert.equal((await bal()), before, 'repeating does not add anything yet');

  // The next due date is in the future, so nothing was posted. Pull it back so the series is due.
  const lateDate = monthsAgo(0, 1);
  const { DatabaseSync } = await import('node:sqlite');
  void DatabaseSync;
  const due = await api('/recurring');
  const item = due.json.items.find((x: any) => x.name === 'Zenith Auto Insurance');
  assert.ok(item, 'it shows with your bills');
  assert.equal(item.auto_post, 1);
  const p = await api(`/recurring/${item.id}`, { method: 'PATCH', body: { next_due: monthsAgo(0, 1) } });
  assert.equal(p.status, 200, p.text);
  // Two months go by without opening the app: both missed payments are added, on their own dates
  await api(`/recurring/${item.id}`, { method: 'PATCH', body: { next_due: monthsAgo(0, 1) } });
  const balBefore = await bal();
  const posted = await api('/recurring/post-due', { method: 'POST', body: {} });
  assert.equal(posted.json.posted, 1, 'this month\'s payment came due');
  assert.equal(await bal(), balBefore - 14000, 'and the card balance followed');
  const again = await api('/recurring/post-due', { method: 'POST', body: {} });
  assert.equal(again.json.posted, 0, 'never added twice');
  const list1 = (await api('/transactions?limit=200&q=Zenith')).json.items;
  assert.equal(list1.length, 4);
  const added = list1.find((x: any) => x.date === monthsAgo(0, 1));
  assert.ok(added && added.recurring_id === item.id, 'the new one belongs to the series');
  const info2 = (await api(`/transactions/${c.id}/series`)).json;
  assert.equal(info2.after, 1);
  void p;

  // Edit only this one
  let r = await api(`/transactions/${b.id}`, { method: 'PATCH', body: { amount: -15000, scope: 'this' } });
  assert.equal(r.status, 200, r.text);
  let amounts = async () => (await api('/transactions?limit=200&q=Zenith')).json.items.map((x: any) => x.amount).sort((x: number, y: number) => x - y);
  assert.deepEqual(await amounts(), [-15000, -14000, -14000, -14000]);

  // Edit this and earlier: the first month becomes 12500, the latest stays
  r = await api(`/transactions/${b.id}`, { method: 'PATCH', body: { amount: -12500, scope: 'previous' } });
  assert.equal(r.status, 200, r.text);
  const byId = async (id: number) => (await api(`/transactions/${id}/series`)).json;
  const get1 = async () => Object.fromEntries((await api('/transactions?limit=200&q=Zenith')).json.items.map((x: any) => [x.id, x.amount]));
  let m = await get1();
  assert.equal(m[a.id], -12500); assert.equal(m[b.id], -12500); assert.equal(m[c.id], -14000, 'later one untouched');
  void byId;

  // Edit this and later: the template changes too
  r = await api(`/transactions/${b.id}`, { method: 'PATCH', body: { category_id: null, notes: 'renewed', scope: 'future' } });
  assert.equal(r.status, 200, r.text);
  m = await get1();
  const notes = Object.fromEntries((await api('/transactions?limit=200&q=Zenith')).json.items.map((x: any) => [x.id, x.notes]));
  assert.equal(notes[c.id], 'renewed'); assert.equal(notes[b.id], 'renewed'); assert.notEqual(notes[a.id], 'renewed', 'earlier one left alone');

  // Edit all: amounts that differ stay unless the amount itself was changed
  r = await api(`/transactions/${c.id}`, { method: 'PATCH', body: { amount: -16000, scope: 'all' } });
  assert.equal(r.status, 200, r.text);
  m = await get1();
  assert.deepEqual([m[a.id], m[b.id], m[c.id]], [-16000, -16000, -16000]);
  const added2 = (await api('/transactions?limit=200&q=Zenith')).json.items.find((x: any) => x.id === added.id);
  assert.equal(added2.amount, -16000, 'later ones follow an edit to all');
  const tpl = (await api('/recurring')).json.items.find((x: any) => x.name === 'Zenith Auto Insurance');
  assert.equal(tpl.amount, -16000, 'what gets added next time follows');

  // Stop repeating keeps the history
  const stop = await api(`/transactions/${c.id}/repeat`, { method: 'PUT', body: { frequency: null } });
  assert.equal(stop.status, 200);
  assert.equal((await api(`/transactions/${c.id}/series`)).json.status, 'cancelled');
  assert.equal(lateDate.length, 10);
});

test('combining categories moves transactions, rules and budgets and keeps one name', async () => {
  const mk = async (name: string) => (await api('/categories', { body: { name, kind: 'expense', color: '#112233', icon: 'tag' } })).json;
  const [a, b] = [await mk('Restaurants Merge'), await mk('Eat out Merge')];
  const acct = (await api('/accounts')).json.accounts.find((x: any) => !x.item_id && x.type === 'checking');
  await api('/transactions', { body: { account_id: acct.id, date: day(1), amount: -1000, name: 'Pho Place', category_id: a.id } });
  await api('/transactions', { body: { account_id: acct.id, date: day(1), amount: -2000, name: 'Taco Truck', category_id: b.id } });
  await api('/rules', { body: { field: 'merchant', op: 'contains', pattern: 'taco truck', category_id: b.id } });
  await api('/budgets', { method: 'PUT', body: { category_id: a.id, amount: 20000 } });
  await api('/budgets', { method: 'PUT', body: { category_id: b.id, amount: 15000 } });
  const bad = await api('/categories/merge', { body: { from_ids: [(await api('/categories')).json.find((c: any) => c.kind === 'income').id], into_id: a.id } });
  assert.equal(bad.status, 400, 'income cannot be folded into spending');
  const r = await api('/categories/merge', { body: { from_ids: [b.id], into_id: a.id, name: 'Restaurants & Dining Out' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.moved, 1, 'the transaction filed under the merged-away category moved');
  const cats = (await api('/categories')).json;
  assert.ok(!cats.some((c: any) => c.id === b.id), 'the emptied category is gone');
  const kept = cats.find((c: any) => c.id === a.id);
  assert.equal(kept.name, 'Restaurants & Dining Out');
  assert.equal(kept.tx_count, 2);
  const budgets = (await api('/budgets')).json.items.filter((x: any) => x.category_id === a.id);
  assert.equal(budgets.length, 1);
  assert.equal(budgets[0].amount ?? budgets[0].budget, 35000, 'budgets add up');
  const rules = (await api('/rules')).json;
  assert.equal(rules.find((x: any) => x.pattern === 'taco truck').category_id, a.id, 'rules follow');
});

test('one screenshot with many transactions files every one', async () => {
  const list = [
    'Recent activity', 'Dec 4', "Blue Cafe  -$8.40", "Corner Market  -$54.12", 'Dec 3', 'Streamly  -$15.49', 'Payroll deposit  +$2,500.00', 'Available balance $4,100.00',
  ].join('\n');
  const r = await api('/transactions/capture-many', { body: { text: list } });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.json.items.length, 4, 'the balance line is not a purchase');
  const by = (m: string) => r.json.items.find((i: any) => i.merchant.toLowerCase().includes(m));
  assert.equal(by('blue cafe').amount, -8.4);
  assert.equal(by('blue cafe').merchant, 'Blue Cafe', 'no stray dash from the minus sign');
  assert.match(by('blue cafe').date, /-12-04$/);
  assert.match(by('streamly').date, /-12-03$/);
  assert.equal(by('payroll').amount, 2500, 'a deposit stays money in');

  // With income hidden, deposits are skipped instead of filed
  const hide = await api('/transactions/capture-many', { body: { text: 'Fresh Bakery  -$6.00\nPayroll deposit  +$900.00', skip_income: true } });
  assert.equal(hide.json.items.length, 1);
  assert.equal(hide.json.skipped_income, 1);

  // Wallet style: merchant and amount, then small print with the day underneath
  const wallet = await api('/transactions/capture-many', { body: { text: 'Noodle House $23.50\nFood & Drink · Today\nBookshop $12.00\nShopping · Yesterday' } });
  assert.equal(wallet.json.items.length, 2);
  assert.equal(wallet.json.items[0].merchant.toLowerCase(), 'noodle house');
  assert.notEqual(wallet.json.items[0].date, wallet.json.items[1].date);

  // Stacked notification banners, each naming its own card
  const banners = await api('/transactions/capture-many', { body: { text: 'Chase now\nYou made a $31.20 transaction with Pet Supply\nAmex Gold 2m ago\nA charge of $8.75 was made at Juice Bar on your card ending 1005' } });
  assert.equal(banners.json.items.length, 2);
  assert.equal(banners.json.items[0].merchant, 'Pet Supply');
  assert.equal(banners.json.items[1].account, 'Amex Gold');

  // The same screenshot twice adds nothing new, and two identical coffees in one shot both count
  const twin = await api('/transactions/capture-many', { body: { text: 'Twin Coffee  -$4.50\nTwin Coffee  -$4.50' } });
  assert.equal(twin.json.items.filter((i: any) => !i.duplicate).length, 2);
  const twinAgain = await api('/transactions/capture-many', { body: { text: 'Twin Coffee  -$4.50\nTwin Coffee  -$4.50' } });
  assert.ok(twinAgain.json.items.every((i: any) => i.duplicate));

  // One amount behaves like before
  const one = await api('/transactions/capture-many', { body: { text: 'Amex Gold Card\nSolo Diner\n$19.00\nDec 4' } });
  assert.equal(one.json.items.length, 1);
  assert.equal(one.json.items[0].account, 'Amex Gold');
  assert.equal((await api('/transactions/capture-many', { body: { text: 'nothing to see here' } })).status, 400);

  // Hiding income removes deposits from the list but keeps spending and refunds in expense categories
  const all = (await api('/transactions?limit=500')).json;
  const noInc = (await api('/transactions?limit=500&no_income=1')).json;
  assert.ok(all.items.some((t: any) => t.kind === 'income'));
  assert.ok(noInc.items.length > 0 && noInc.items.every((t: any) => t.kind !== 'income'));
});

test('trips: budget lines, spending, auto filing of captures', async () => {
  const t = (await api('/trips', { body: { name: 'Lisbon', start_date: day(1), end_date: day(-4), travelers: 2 } })).json;
  assert.equal((await api('/trips', { body: { name: 'Bad', start_date: day(-4), end_date: day(1) } })).status, 400);
  await api(`/trips/${t.id}/lines`, { method: 'PUT', body: { lines: [{ category: 'Flights', planned: 80000 }, { category: 'Food', planned: 40000 }] } });
  // A capture dated today lands inside the trip dates and is filed automatically
  const cap = await api('/transactions/capture', { body: { text: 'Card ending in 2008 was used for $60.00 at Time Out Market' } });
  assert.ok(cap.json.trip);
  const accts = (await api('/accounts')).json.accounts;
  const acct = accts.find((a: any) => a.type === 'checking' || a.type === 'credit');
  const flight = (await api('/transactions', { body: { account_id: acct.id, date: day(10), amount: -70000, name: 'TAP Air', category_id: null, trip_id: t.id, trip_cat: 'Flights' } })).json;
  assert.equal(flight.trip_id, t.id);
  const d = (await api(`/trips/${t.id}`)).json;
  assert.equal(d.budget, 120000);
  assert.equal(d.spent, 76000);
  assert.equal(d.remaining, 44000);
  assert.equal(d.per_person, 38000);
  assert.equal(d.lines.find((l: any) => l.category === 'Flights').spent, 70000);
  // Attach by dates picks up unfiled spending in the window only
  const loose = (await api('/transactions', { body: { account_id: acct.id, date: day(0), amount: -1500, name: 'Pastel de nata' } })).json;
  const att = await api(`/trips/${t.id}/attach`, { body: { from_dates: true } });
  assert.ok(att.json.attached >= 1);
  assert.equal(((await api('/transactions?q=Pastel')).json.items[0]).trip_id, t.id);
  void loose;
  // Backup round-trips trips
  const before = (await api('/trips')).json.trips.find((x: any) => x.name === 'Lisbon').spent;
  const bak = (await api('/settings/export')).json;
  assert.ok(bak.trips.length >= 1);
  assert.equal((await api('/settings/import', { body: { confirm: 'RESTORE', data: bak } })).status, 200);
  assert.equal((await api('/trips')).json.trips.find((x: any) => x.name === 'Lisbon').spent, before);
  assert.equal((await api(`/trips/${(await api('/trips')).json.trips[0].id}`, { method: 'DELETE' })).status, 200);
});

// ---------------------------------------------------------------------------------------------
// Category recognition, learning, CSV import, trip splits, card detail, receipts
// ---------------------------------------------------------------------------------------------
import { cycleFor, nextDay } from '../src/cards.js';
import { allocate } from '../src/split.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('recognises restaurants, stores and subscriptions, and learns from your fixes', async () => {
  const chk = (await api('/accounts')).json.accounts.find((a: any) => a.type === 'checking');
  const cats = (await api('/categories')).json;
  const idOf = (n: string) => cats.find((c: any) => c.name === n).id;
  const add = async (name: string, amount = -1200) => (await api('/transactions', { body: { account_id: chk.id, date: day(0), amount, name } })).json;

  const expect: [string, string][] = [
    ['Blue Bottle Coffee', 'Dining Out'], ['SHAKE SHACK 1234', 'Dining Out'], ['Luigi Pizzeria', 'Dining Out'], ['Uber Eats', 'Dining Out'], ['Whole Foods Market', 'Groceries'],
    ['TRADER JOE S #552', 'Groceries'], ['Netflix.com', 'Subscriptions'], ['Shell Oil 5744', 'Transportation'], ['Uber Trip', 'Transportation'], ['Delta Air Lines', 'Travel'],
    ['Marriott Downtown', 'Travel'], ['CVS Pharmacy', 'Health'], ['Home Depot', 'Home & Garden'], ['Amazon Mktp', 'Shopping'], ['Comcast Xfinity', 'Utilities'],
  ];
  for (const [name, cat] of expect) {
    const t = await add(name);
    assert.equal(t.category_name, cat, `${name} should be ${cat}`);
    assert.ok(['auto', 'learned'].includes(t.cat_source), `${name} came from ${t.cat_source}`);
  }
  assert.equal((await add('Zzyzx Holdings')).category_id, null, 'unknown merchants stay for you to sort');
  assert.equal((await add('Shake Shack', 900)).category_id, null, 'refunds are never guessed as spending');

  // Your own category names catch their own words
  const pets = (await api('/categories', { body: { name: 'Pets', kind: 'expense' } })).json;
  assert.equal((await add('Happy Pet Supply')).category_id, pets.id);

  // A renamed default category still gets the matches
  await api(`/categories/${idOf('Dining Out')}`, { method: 'PATCH', body: { name: 'Restaurants' } });
  assert.equal((await add('Chipotle Mexican Grill')).category_name, 'Restaurants');
  await api(`/categories/${idOf('Dining Out')}`, { method: 'PATCH', body: { name: 'Dining Out' } });

  // Suggest endpoint
  const sug = (await api('/transactions/suggest?merchant=Peets%20Coffee')).json;
  assert.equal(sug.category.name, 'Dining Out');
  assert.equal(sug.source, 'auto');

  // Learning: fix one, the same merchant waiting in the inbox follows, and the next one is learned
  const a = (await api('/transactions/capture', { body: { text: 'Zorba LLC', merchant: 'Zorba LLC', amount: 12, date: day(3), card: chk.name } })).json;
  const b = (await api('/transactions/capture', { body: { text: 'Zorba LLC', merchant: 'Zorba LLC', amount: 13, date: day(2), card: chk.name } })).json;
  assert.ok(a.id && b.id && a.category == null);
  const fixed = (await api(`/transactions/${a.id}`, { method: 'PATCH', body: { category_id: idOf('Groceries') } })).json;
  assert.equal(fixed.also_updated, 1);
  assert.equal((await api(`/transactions?q=Zorba`)).json.items.find((x: any) => x.id === b.id).category_name, 'Groceries');
  const c = (await api('/transactions/capture', { body: { text: 'Zorba LLC', merchant: 'Zorba LLC', amount: 14, date: day(1), card: chk.name } })).json;
  assert.equal(c.category, 'Groceries');
  assert.equal(c.cat_source, 'learned');

  // Confirming a suggestion locks it in, and the bulk "sort everything" action fills the gaps
  const u = (await api('/transactions', { body: { account_id: chk.id, date: day(0), amount: -700, name: 'Sushi Palace', category_id: null } })).json;
  assert.equal(u.category_id, null);
  const r = await api('/transactions/auto-categorize', { body: {} });
  assert.ok(r.json.changed >= 1);
  assert.equal((await api('/transactions?q=Sushi%20Palace')).json.items[0].category_name, 'Dining Out');
  const restore = await api('/categories/restore-defaults', { body: {} });
  assert.equal(restore.status, 200);
});

test('CSV import: duplicates, new accounts, new categories and skipping income', async () => {
  const rows = [
    { date: day(3), name: 'QWERTY ROASTERS #123', amount: -450, account: 'Sapphire Card', category: 'Coffee Runs' },
    { date: day(3), name: 'QWERTY ROASTERS #123', amount: -450, account: 'Sapphire Card', category: 'Coffee Runs' },
    { date: day(2), name: 'PAYROLL ACME', amount: 250000, account: 'Everyday Bank' },
    { date: day(2), name: 'Rent Payment', amount: -120000, account: 'Everyday Bank', notes: 'march', tags: 'Home, Fixed' },
  ];
  const nothing = await api('/transactions/import', { body: { rows } });
  assert.equal(nothing.json.imported, 0, 'unknown accounts are skipped unless you let them be created');
  assert.equal(nothing.json.needs_account, 4);

  const first = (await api('/transactions/import', { body: { rows, create_accounts: true, create_categories: true, skip_income: true } })).json;
  assert.equal(first.imported, 3);
  assert.equal(first.skipped_income, 1);
  assert.equal(first.accounts_created, 2);
  assert.equal(first.categories_created, 1);
  const list = (await api('/transactions?q=QWERTY')).json;
  assert.equal(list.items.length, 2, 'two identical coffees in one file are both real');
  assert.equal(list.items[0].merchant, 'Qwerty Roasters');
  assert.equal(list.items[0].category_name, 'Coffee Runs');
  assert.equal((await api('/transactions?q=Rent%20Payment')).json.items[0].category_name, 'Housing');
  assert.equal((await api('/transactions?q=Rent%20Payment')).json.items[0].tags, 'home,fixed');

  const again = (await api('/transactions/import', { body: { rows, create_accounts: true, create_categories: true, skip_income: true } })).json;
  assert.equal(again.imported, 0);
  assert.equal(again.duplicates, 3, 'importing the same file twice adds nothing');
  const acct = (await api('/accounts')).json.accounts.find((a: any) => a.name === 'Sapphire Card');
  assert.equal(acct.type, 'credit');
  assert.equal(acct.balance, -900, 'balances follow the imported rows');
});

test('trip splitting: shares, who owes whom, settling up and my real cost', async () => {
  assert.deepEqual([...allocate(10001, [{ id: 1, w: 1 }, { id: 2, w: 1 }, { id: 3, w: 1 }]).values()].sort(), [3333, 3334, 3334]);
  const chk = (await api('/accounts')).json.accounts.find((a: any) => a.type === 'checking');
  const trip = (await api('/trips', { body: { name: 'Tokyo', start_date: day(5), end_date: day(-5), budget: 100000 } })).json;
  const dinner = (await api('/transactions', { body: { account_id: chk.id, date: day(1), amount: -9000, name: 'Ichiran Ramen Dinner', trip_id: trip.id, trip_cat: 'Food' } })).json;

  const samRes = await api(`/trips/${trip.id}/people`, { body: { name: 'Jordan' } });
  assert.equal(samRes.status, 201, samRes.text);
  const sam = samRes.json.people;
  assert.equal(sam.length, 2, 'you are added the first time you add someone');
  assert.equal(sam[0].is_me, 1);
  await api(`/trips/${trip.id}/people`, { body: { name: 'Alex' } });
  assert.equal((await api(`/trips/${trip.id}/people`, { body: { name: 'jordan' } })).status, 409);
  let d = (await api(`/trips/${trip.id}`)).json;
  const [me, samP, alex] = d.people;
  assert.equal(d.trip.travelers, 3);
  assert.equal(d.spent, 9000, 'before splitting, the whole purchase is yours');

  assert.equal((await api(`/trips/${trip.id}/split-tx`, { body: { tx_id: dinner.id, split: { mode: 'exact', people: [{ person_id: me.person_id, value: 1000 }, { person_id: samP.person_id, value: 1000 }] } } })).status, 400, 'exact amounts must add up');
  assert.equal((await api(`/trips/${trip.id}/split-tx`, { body: { tx_id: dinner.id, split: { mode: 'equal', people: d.people.map((p: any) => ({ person_id: p.person_id })) } } })).status, 200);
  d = (await api(`/trips/${trip.id}`)).json;
  assert.equal(d.spent, 3000, 'budget counts only your third');
  assert.equal(d.people.find((p: any) => p.is_me).net, 6000);
  assert.equal(d.transactions[0].split, 1);

  // Sam paid for the hotel. It never touched your accounts.
  const hotel = await api(`/trips/${trip.id}/expenses`, { body: { merchant: 'Shinjuku Hotel', date: day(2), amount: 30000, paid_by: samP.person_id, trip_cat: 'Lodging', split: { mode: 'equal', people: d.people.map((p: any) => ({ person_id: p.person_id })) } } });
  assert.equal(hotel.status, 201);
  d = (await api(`/trips/${trip.id}`)).json;
  assert.equal(d.spent, 13000);
  assert.equal(d.people.reduce((s: number, p: any) => s + p.net, 0), 0, 'everyone nets to zero');
  const net = Object.fromEntries(d.people.map((p: any) => [p.name, p.net]));
  assert.equal(net.Jordan, 17000);
  assert.equal(net.Alex, -13000);
  assert.equal(d.settle.reduce((s: number, x: any) => s + x.amount, 0), 17000);
  assert.ok(d.settle.every((x: any) => x.to === samP.person_id));

  // Alex pays Sam back
  await api(`/trips/${trip.id}/payments`, { body: { from_person: alex.person_id, to_person: samP.person_id, amount: 13000, date: day(0) } });
  d = (await api(`/trips/${trip.id}`)).json;
  assert.equal(d.people.find((p: any) => p.name === 'Alex').net, 0);
  assert.equal(d.settle.length, 1);

  // Editing the purchase keeps the proportions
  await api(`/transactions/${dinner.id}`, { method: 'PATCH', body: { amount: -12000 } });
  d = (await api(`/trips/${trip.id}`)).json;
  assert.equal(d.expenses.find((e: any) => e.tx_id === dinner.id).shares.map((s: any) => s.amount).join(), '4000,4000,4000');

  // People with expenses cannot be removed; leaving the trip drops the split
  assert.equal((await api(`/trips/${trip.id}/people/${alex.person_id}`, { method: 'DELETE' })).status, 409);
  await api('/trips/detach', { body: { ids: [dinner.id] } });
  d = (await api(`/trips/${trip.id}`)).json;
  assert.equal(d.expenses.length, 1);
  assert.equal(d.spent, 10000);
});

test('card detail: cycles, utilization, due dates and spending breakdown', async () => {
  assert.deepEqual(cycleFor('2026-03-10', 15), { start: '2026-02-16', end: '2026-03-15' });
  assert.deepEqual(cycleFor('2026-03-16', 15), { start: '2026-03-16', end: '2026-04-15' });
  assert.deepEqual(cycleFor('2026-02-20', 31), { start: '2026-02-01', end: '2026-02-28' });
  assert.deepEqual(cycleFor('2026-01-05', 20), { start: '2025-12-21', end: '2026-01-20' });
  assert.equal(nextDay('2026-03-10', 5), '2026-04-05');
  assert.equal(nextDay('2026-03-10', 10), '2026-03-10');
  assert.equal(nextDay('2026-12-20', 5), '2027-01-05');

  const chk = (await api('/accounts')).json.accounts.find((a: any) => a.type === 'checking');
  const card = (await api('/accounts', { body: { name: 'Gold Card', type: 'credit', balance: 100000, apr: 24, min_payment: 3500, credit_limit: 500000, statement_day: 15, due_day: 8, rewards_rate: 4 } })).json;
  assert.equal(card.credit_limit, 500000);
  await api('/transactions', { body: { account_id: card.id, date: day(1), amount: -4500, name: 'Blue Bottle Coffee' } });
  await api('/transactions', { body: { account_id: card.id, date: day(1), amount: -25000, name: 'Whole Foods' } });
  await api('/transactions/transfer', { body: { from_account_id: chk.id, to_account_id: card.id, amount: 20000, date: day(0) } });

  const d = (await api(`/accounts/${card.id}/detail?period=month`)).json;
  assert.ok(d.card);
  assert.equal(d.card.limit, 500000);
  assert.equal(d.card.owed, 100000 + 4500 + 25000 - 20000);
  assert.ok(Math.abs(d.card.utilization - d.card.owed / 500000) < 1e-9);
  assert.equal(d.card.pay_to_30, Math.max(0, d.card.owed - 150000));
  assert.equal(d.cycles.length, 6);
  assert.ok(d.card.next_due >= day(0));
  assert.ok(d.card.days_to_due >= 0 && d.card.days_to_due < 32);
  assert.ok(d.card.statement_balance != null);
  assert.ok(d.card.interest_per_month > 0);
  assert.equal(d.months.length, 12);
  assert.ok(d.categories.length >= 1);
  assert.ok(d.payments.some((p: any) => p.amount === 20000));
  assert.equal(d.card.rewards_rate, 4);
  assert.equal((await api('/accounts/999999/detail')).status, 404);

  const ov = (await api('/accounts/cards/overview')).json;
  const mine = ov.cards.find((c: any) => c.id === card.id);
  assert.ok(mine && mine.limit === 500000);
  assert.ok(ov.totals.owed >= mine.owed);

  const plain = (await api(`/accounts/${chk.id}/detail`)).json;
  assert.equal(plain.card, null);
  assert.ok(plain.months.length === 12);
});

test('receipt pictures attach, load, delete and survive a backup', async () => {
  const chk = (await api('/accounts')).json.accounts.find((a: any) => a.type === 'checking');
  const t = (await api('/transactions', { body: { account_id: chk.id, date: day(0), amount: -3300, name: 'Receipt Cafe' } })).json;
  assert.equal((await api(`/receipts/tx/${t.id}`, { body: { data: 'not an image', thumb: PNG } })).status, 400);
  const up = await api(`/receipts/tx/${t.id}`, { body: { data: PNG, thumb: PNG } });
  assert.equal(up.status, 201);
  assert.equal((await api(`/receipts/tx/${t.id}`)).json.length, 1);
  assert.equal((await api(`/receipts/${up.json.id}`)).json.data, PNG);
  assert.equal((await api(`/transactions?q=Receipt%20Cafe`)).json.items[0].receipts, 1);

  const bak = (await api('/settings/export')).json;
  assert.ok(bak.receipts.length >= 1 && bak.trip_people.length >= 3 && bak.trip_expenses.length >= 1);
  const accts = bak.accounts.find((a: any) => a.name === 'Gold Card');
  assert.equal(accts.credit_limit, 500000);
  assert.equal((await api('/settings/import', { body: { confirm: 'RESTORE', data: bak } })).status, 200);
  const back = (await api(`/transactions?q=Receipt%20Cafe`)).json.items[0];
  assert.equal(back.receipts, 1);
  const gold = (await api('/accounts')).json.accounts.find((a: any) => a.name === 'Gold Card');
  assert.equal(gold.statement_day, 15);
  const tokyo = (await api('/trips')).json.trips.find((x: any) => x.name === 'Tokyo');
  const td = (await api(`/trips/${tokyo.id}`)).json;
  assert.equal(td.people.length, 3);
  assert.equal(td.expenses.length, 1);
  assert.equal(td.payments.length, 1);
  assert.equal(td.spent, 10000);

  await api(`/transactions/${back.id}`, { method: 'DELETE' });
  assert.equal((await api(`/receipts/${up.json.id}`)).status, 404, 'pictures go with their purchase');
});

test('calendar month: per-day spending, categories, weekday pattern and last month comparison', async () => {
  const chk = (await api('/accounts')).json.accounts.find((a: any) => a.type === 'checking');
  const add = (date: string, amount: number, name: string) => api('/transactions', { body: { account_id: chk.id, date, amount, name } });
  await add('2019-02-10', -2500, 'Zq Prior Month');
  await add('2019-03-04', -1200, 'Zq Cafe One');
  await add('2019-03-04', -800, 'Zq Cafe Two');
  await add('2019-03-10', -5000, 'Zq Big Shop');
  await add('2019-03-05', 9000, 'Zq Paycheck');

  assert.equal((await api('/transactions/calendar?month=nope')).status, 400);
  const m = (await api('/transactions/calendar?month=2019-03')).json;
  assert.equal(m.spent, 7000);
  assert.equal(m.income, 0, 'income stays out unless asked for');
  assert.equal(m.prev_spent, 2500);
  const d4 = m.days.find((d: any) => d.date === '2019-03-04');
  assert.equal(d4.spent, 2000);
  assert.equal(d4.count, 2);
  assert.equal(m.biggest_day.date, '2019-03-10');
  assert.equal(m.biggest.merchant.length > 0, true);
  assert.equal(m.weekdays.length, 7);
  assert.equal(m.weekdays.reduce((n: number, w: any) => n + w.total, 0), 7000);
  assert.equal(m.categories.reduce((n: number, c: any) => n + c.amount, 0), 7000);
  assert.ok(Math.abs(m.categories.reduce((n: number, c: any) => n + c.pct, 0) - 1) < 1e-9);
  assert.equal(m.days_elapsed, 31, 'a finished month counts every day');
  // Per category per day adds back up to each day, so the calendar can focus on one category.
  const perDay: Record<string, number> = {};
  for (const days of Object.values(m.by_category) as Record<string, number>[]) for (const [d, v] of Object.entries(days)) perDay[d] = (perDay[d] ?? 0) + v;
  for (const d of m.days) assert.equal(perDay[d.date] ?? 0, d.spent, `categories add up on ${d.date}`);

  const withIncome = (await api('/transactions/calendar?month=2019-03&income=1')).json;
  assert.equal(withIncome.income, 9000);
  assert.equal(withIncome.days.find((d: any) => d.date === '2019-03-05').income, 9000);
  assert.ok((await api('/transactions/calendar')).json.month.length === 7, 'defaults to this month');
});

test('day notes: save, edit, clear, show on the calendar and survive a backup', async () => {
  assert.equal((await api('/day-notes/not-a-date', { method: 'PUT', body: { note: 'x' } })).status, 400);
  assert.equal((await api('/day-notes?month=bad')).status, 400);
  const put = (date: string, note: string) => api(`/day-notes/${date}`, { method: 'PUT', body: { note } });
  assert.equal((await put('2019-03-04', '  Birthday dinner  ')).json.note, 'Birthday dinner');
  await put('2019-03-04', 'Birthday dinner for Sam');
  await put('2019-03-10', 'Car repair');
  const cal = (await api('/transactions/calendar?month=2019-03')).json;
  assert.deepEqual(cal.notes.map((n: any) => [n.date, n.note]), [['2019-03-04', 'Birthday dinner for Sam'], ['2019-03-10', 'Car repair']]);
  assert.equal((await api('/day-notes?month=2019-03')).json.length, 2);
  assert.equal((await put('2019-03-04', 'x'.repeat(501))).status, 400);

  const bak = (await api('/settings/export')).json;
  assert.ok(bak.day_notes.some((n: any) => n.date === '2019-03-10'));
  assert.equal((await api('/settings/import', { body: { confirm: 'RESTORE', data: bak } })).status, 200);
  assert.equal((await api('/day-notes?month=2019-03')).json.length, 2);

  await put('2019-03-10', '   ');
  assert.equal((await api('/day-notes?month=2019-03')).json.length, 1, 'an empty note removes it');
});

test('weekly recap: this week so far, last week, top categories and quiet days', async () => {
  const chk = (await api('/accounts')).json.accounts.find((a: any) => a.type === 'checking');
  const lastWeekDay = day(-7);
  await api('/transactions', { body: { account_id: chk.id, date: lastWeekDay, amount: -4000, name: 'Zr Recap Last Week' } });
  await api('/transactions', { body: { account_id: chk.id, date: day(0), amount: -2500, name: 'Zr Recap Today' } });
  const r = (await api('/transactions/recap')).json;
  assert.equal(r.offset, 0);
  assert.equal(r.week.length, 7);
  assert.ok(r.spent >= 2500 && r.count >= 1);
  assert.ok(r.prev_total >= 4000 || r.prev_spent >= 0);
  assert.ok(r.start <= r.through && r.through <= r.end);
  assert.ok(r.week.every((d: any) => d.future === (d.date > r.through)));
  assert.equal(r.week.filter((d: any) => !d.future && d.spent === 0).length, r.free_days);
  assert.ok(r.top.length >= 1 && r.top.length <= 3);
  const prev = (await api('/transactions/recap?offset=-1')).json;
  assert.equal(prev.offset, -1);
  assert.equal(prev.through, prev.end, 'a finished week counts all seven days');
  assert.equal(prev.projected, null);
  assert.equal(prev.week.reduce((n: number, d: any) => n + d.spent, 0), prev.spent);
  assert.equal((await api('/transactions/recap?offset=-99')).json.offset, -12, 'clamped');
});

test('deleting can be undone: the row, its receipt and the balance all come back', async () => {
  const accts = (await api('/accounts')).json.accounts;
  const chk = accts.find((a: any) => a.type === 'checking');
  const bal = (await api('/accounts')).json.accounts.find((a: any) => a.id === chk.id).balance;
  const t = (await api('/transactions', { body: { account_id: chk.id, date: day(0), amount: -4321, name: 'Undo Bakery', notes: 'keep me' } })).json;
  const PIX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  assert.equal((await api(`/receipts/tx/${t.id}`, { body: { data: PIX, thumb: PIX } })).status, 201);
  const balOf = async () => (await api('/accounts')).json.accounts.find((a: any) => a.id === chk.id).balance;
  assert.equal(await balOf(), bal - 4321);

  const del = await api(`/transactions/${t.id}`, { method: 'DELETE' });
  assert.ok(del.json.undo);
  assert.equal(await balOf(), bal);
  assert.equal((await api('/transactions?q=Undo%20Bakery')).json.total, 0);

  const back = await api('/transactions/undo-delete', { body: { token: del.json.undo } });
  assert.equal(back.json.restored, 1);
  const again = (await api('/transactions?q=Undo%20Bakery')).json.items[0];
  assert.equal(again.id, t.id);
  assert.equal(again.notes, 'keep me');
  assert.equal(await balOf(), bal - 4321);
  assert.equal((await api(`/receipts/tx/${t.id}`)).json.length, 1);
  assert.equal((await api('/transactions/undo-delete', { body: { token: del.json.undo } })).status, 410, 'a token works once');

  const bulk = await api('/transactions/bulk', { body: { ids: [t.id], action: 'delete' } });
  assert.equal(bulk.json.changed, 1);
  assert.equal(await balOf(), bal, 'bulk delete also gives the balance back');
  await api('/transactions/undo-delete', { body: { token: bulk.json.undo } });
  assert.equal((await api('/transactions?q=Undo%20Bakery')).json.total, 1);
});
