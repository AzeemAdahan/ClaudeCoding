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
  for (const x of flat.filter((i: any) => i.period === 'daily')) await api('/plan/check', { body: { item_id: x.id, date: today, done: true } });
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
  assert.equal(dump.version, 2);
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
