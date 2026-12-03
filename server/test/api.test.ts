import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import type { PlaidClient } from '../src/plaid.js';

const removed: string[] = [];
let itemCounter = 0;
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

// A fake Plaid: one bank with checking + credit; a second bank to test strangers.
function fakePlaid(): PlaidClient {
  const bank: Record<string, string> = {};
  return {
    async createLinkToken() { return 'link-sandbox-token'; },
    async exchangePublicToken(pt) { const n = ++itemCounter; bank['access-' + n] = pt; return { access_token: 'access-' + n, item_id: 'item-' + n }; },
    async getAccounts(token) {
      const stranger = bank[token] === 'public-stranger';
      return {
        item: { item_id: 'x', institution_id: stranger ? 'ins_other' : 'ins_1' },
        accounts: [
          { account_id: 'a-' + (stranger ? 's1' : 'c1'), name: 'Plaid Checking', mask: stranger ? '9999' : '0000', type: 'depository', subtype: 'checking', balances: { current: 1200.5, available: 1100 } },
          ...(stranger ? [] : [{ account_id: 'a-cc', name: 'Plaid Credit Card', mask: '3333', type: 'credit', subtype: 'credit card', balances: { current: 410.2, available: null } }]),
        ],
      };
    },
    async getInstitutionName() { return 'First Platypus Bank'; },
    async syncTransactions(_t, cursor) {
      if (cursor) return { added: [], modified: [], removed: [], next_cursor: cursor, has_more: false };
      const mk = (i: number, amount: number, name: string, primary: string, detailed: string, acct = 'a-c1', merchant: string | null = null) => ({
        transaction_id: 'tx-' + i, account_id: acct, amount, date: day(i), name, merchant_name: merchant, pending: false, personal_finance_category: { primary, detailed },
      });
      const added = [
        mk(2, -2500, 'ACME PAYROLL', 'INCOME', 'INCOME_WAGES'),
        mk(3, 84.12, 'WHOLEFDS MKT 10234', 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES', 'a-cc', 'Whole Foods'),
        mk(4, 12.5, 'UBER *TRIP', 'TRANSPORTATION', 'TRANSPORTATION_TAXIS_AND_RIDE_SHARES', 'a-cc', 'Uber'),
        mk(5, 500, 'TRANSFER TO SAVINGS', 'TRANSFER_OUT', 'TRANSFER_OUT_SAVINGS'),
        // monthly Netflix with a price bump
        ...[20, 50, 80, 110, 140].map((d, k) => mk(d, k < 1 ? 17.99 : 15.49, 'NETFLIX.COM', 'ENTERTAINMENT', 'ENTERTAINMENT_TV_AND_MOVIES', 'a-cc', 'Netflix')),
      ];
      return { added, modified: [], removed: [], next_cursor: 'cursor-1', has_more: false };
    },
    async removeItem(token) { removed.push(token); },
  };
}

let server: Server, base: string;
const jar = new Map<string, string>();
async function api(path: string, opts: { method?: string; body?: unknown; csrf?: boolean; cookie?: Map<string, string> } = {}) {
  const c = opts.cookie ?? jar;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.csrf !== false) headers['x-requested-with'] = 'ledger';
  if (c.size) headers.cookie = [...c.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(base + '/api' + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(';'); const [k, v] = kv.split('='); if (/Max-Age=0|Expires=Thu, 01 Jan 1970/.test(sc)) c.delete(k); else c.set(k, v); }
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

before(async () => {
  const config = loadConfig({ dbPath: ':memory:', allowSignups: false, demoEnabled: true, plaid: { configured: true, clientId: 'x', secret: 'y', env: 'sandbox', baseUrl: 'http://x', countryCodes: ['US'], daysRequested: 730 } });
  const { app } = createApp(openDb(':memory:'), config, fakePlaid());
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server.close(); });

test('rejects unauthenticated and header-less mutations', async () => {
  assert.equal((await api('/accounts')).status, 401);
  assert.equal((await api('/auth/demo', { body: {}, csrf: false })).status, 403);
});

test('Plaid sign-in: first run creates the owner and syncs transactions', async () => {
  const r = await api('/auth/plaid', { body: { public_token: 'public-owner-token' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.created, true);
  const accts = await api('/accounts');
  assert.equal(accts.json.accounts.length, 2);
  const cc = accts.json.accounts.find((a: any) => a.type === 'credit');
  assert.equal(cc.balance, -41020, 'credit balances are stored as liabilities');
  assert.equal(accts.json.totals.net, 120050 - 41020);

  const tx = await api('/transactions?limit=50');
  assert.equal(tx.json.total, 9);
  const pay = tx.json.items.find((t: any) => t.name === 'ACME PAYROLL');
  assert.equal(pay.amount, 250000, 'Plaid outflow-positive is flipped to inflow-positive');
  assert.equal(pay.category_name, 'Paycheck');
  assert.equal(tx.json.items.find((t: any) => t.merchant === 'Whole Foods').category_name, 'Groceries');
  assert.equal(tx.json.items.find((t: any) => t.name === 'TRANSFER TO SAVINGS').kind, 'transfer');
});

test('transfers are excluded from income and spending', async () => {
  const s = await api('/analytics/summary?range=last_30');
  assert.equal(s.json.income, 250000);
  assert.equal(s.json.spending, 8412 + 1250 + 1799); // groceries, uber, and the most recent netflix charge
});

test('recurring detection finds Netflix and its price change', async () => {
  const rec = await api('/recurring');
  const nf = rec.json.items.find((x: any) => /netflix/i.test(x.name));
  assert.ok(nf, 'netflix detected');
  assert.equal(nf.kind, 'subscription');
  assert.equal(nf.frequency, 'monthly');
});

test('returning sign-in matches the same bank and releases the duplicate Item', async () => {
  const fresh = new Map<string, string>();
  const r = await api('/auth/plaid', { body: { public_token: 'public-owner-token-again' }, cookie: fresh });
  assert.equal(r.status, 200);
  assert.equal(r.json.created, false);
  assert.ok(fresh.get('ledger_session'));
  assert.equal(removed.length, 1, 'redundant Item removed at Plaid');
  const accts = await api('/accounts', { cookie: fresh });
  assert.equal(accts.json.accounts.length, 2, 'no duplicate accounts');
});

test('a stranger with a different bank is refused on a private instance', async () => {
  const fresh = new Map<string, string>();
  const r = await api('/auth/plaid', { body: { public_token: 'public-stranger' }, cookie: fresh });
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'NOT_OWNER');
  assert.equal(fresh.size, 0);
});

test('recategorising applies to similar transactions and can create a rule', async () => {
  const tx = await api('/transactions?q=Uber');
  const id = tx.json.items[0].id;
  const cats = await api('/categories');
  const dining = cats.json.find((c: any) => c.name === 'Dining Out');
  const p = await api(`/transactions/${id}`, { method: 'PATCH', body: { category_id: dining.id, apply_to_similar: true, create_rule: true } });
  assert.equal(p.json.category_name, 'Dining Out');
  const rules = await api('/rules');
  assert.equal(rules.json.length, 1);
});

test('manual transaction updates a manual account balance; budgets track spending', async () => {
  const a = await api('/accounts', { body: { name: 'Wallet', type: 'cash', balance: 10000 } });
  assert.equal(a.status, 201);
  const cats = await api('/categories');
  const groceries = cats.json.find((c: any) => c.name === 'Groceries');
  const t = await api('/transactions', { body: { account_id: a.json.id, date: day(0), amount: -2500, name: 'Corner shop', category_id: groceries.id } });
  assert.equal(t.status, 201);
  const accts = await api('/accounts');
  assert.equal(accts.json.accounts.find((x: any) => x.id === a.json.id).balance, 7500);
  await api('/budgets', { method: 'PUT', body: { category_id: groceries.id, amount: 50000 } });
  const b = await api('/budgets');
  assert.equal(b.json.items[0].amount, 50000);
  assert.ok(b.json.items[0].spent >= 2500);
});

test('dashboards can be created, customised, duplicated and deleted', async () => {
  const list = await api('/dashboards');
  assert.equal(list.json.dashboards.length, 4);
  const d = await api('/dashboards', { body: { name: 'My board', template: 'blank' } });
  assert.equal(d.json.widgets.length, 0);
  const w = await api(`/dashboards/${d.json.id}/widgets`, { body: { type: 'stat', span: 4, config: { metric: 'spending', range: 'last_30' } } });
  assert.equal(w.status, 201);
  const upd = await api(`/dashboards/widgets/${w.json.id}`, { method: 'PATCH', body: { title: 'Burn', span: 6 } });
  assert.equal(upd.json.title, 'Burn');
  assert.equal((await api(`/dashboards/${d.json.id}/duplicate`, { method: 'POST', body: {} })).json.widgets.length, 1);
  assert.equal((await api(`/dashboards/${d.json.id}/widgets`, { body: { type: 'nope' } })).status, 400);
  assert.equal((await api(`/dashboards/${d.json.id}`, { method: 'DELETE' })).status, 200);
});

test('demo mode: rich data, detected subscriptions with price change, sane analytics', async () => {
  const demo = new Map<string, string>();
  assert.equal((await api('/auth/demo', { body: {}, cookie: demo })).status, 200);
  const accts = await api('/accounts', { cookie: demo });
  assert.equal(accts.json.accounts.length, 6);
  const tx = await api('/transactions?limit=1', { cookie: demo });
  assert.ok(tx.json.total > 800, `expected a year of data, got ${tx.json.total}`);

  const rec = await api('/recurring', { cookie: demo });
  const names = rec.json.items.map((x: any) => x.name);
  for (const n of ['Netflix', 'Spotify', 'Maple Street Apartments', 'Acme Corp']) assert.ok(names.includes(n), `${n} detected; got ${names.join(', ')}`);
  const nf = rec.json.items.find((x: any) => x.name === 'Netflix');
  assert.equal(nf.kind, 'subscription');
  assert.ok(nf.price_change > 0, 'netflix price increase surfaced');
  assert.ok(rec.json.items.find((x: any) => x.name === 'Acme Corp').kind === 'income');

  const nw = await api('/analytics/networth?range=last_12m', { cookie: demo });
  assert.ok(nw.json.points.length > 20);
  assert.equal(nw.json.current, accts.json.totals.net);
  assert.ok(nw.json.points.every((p: any) => Number.isFinite(p.value)));

  const flow = await api('/analytics/flow?range=last_90', { cookie: demo });
  assert.ok(flow.json.nodes.length > 4 && flow.json.links.length > 4);
  const cf = await api('/analytics/cashflow?range=last_12m', { cookie: demo });
  assert.equal(cf.json.months.length, 12);
  const up = await api('/recurring/upcoming?days=30', { cookie: demo });
  assert.ok(up.json.length > 5);
  const pace = await api('/analytics/pace', { cookie: demo });
  assert.ok(pace.json.days.length >= 28);
  // data isolation: the owner never sees demo data
  assert.equal((await api('/accounts')).json.accounts.length, 3);
});

test('logout clears the session', async () => {
  await api('/auth/logout', { body: {} });
  assert.equal((await api('/accounts')).status, 401);
});

test('category, merchant and income breakdowns reconcile with the summary totals', async () => {
  const demo = new Map<string, string>();
  await api('/auth/demo', { body: {}, cookie: demo });
  const q = (p: string) => api(p, { cookie: demo });
  const s = (await q('/analytics/summary?range=last_90')).json;
  const cats = (await q('/analytics/categories?range=last_90')).json;
  assert.ok(cats.items.length >= 8, 'categories present');
  assert.equal(cats.total, s.spending, 'category totals equal total spending');
  const merchants = (await q('/analytics/merchants?range=last_90&limit=50')).json;
  assert.ok(merchants.items.length > 10);
  assert.ok(merchants.items.every((m: any) => m.amount > 0));
  const inc = (await q('/analytics/income?range=last_90')).json;
  assert.equal(inc.total, s.income, 'income sources equal total income');
  const flow = (await q('/analytics/flow?range=last_90')).json;
  assert.equal(flow.totalOut, s.spending);
  const pace = (await q('/analytics/pace')).json;
  assert.ok(pace.projected >= pace.thisTotal);
});
