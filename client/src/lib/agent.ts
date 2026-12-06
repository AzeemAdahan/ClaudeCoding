import { useSyncExternalStore } from 'react';
import { api, qs } from './api';
import { money, todayISO, toCents } from './format';
import type { Account, Category, Frequency, TxList } from './types';

// ---- settings: the key and model live on this phone only (never in backups) ----
const KEY = 'ledger-claude-key', MODEL = 'ledger-claude-model';
export const MODELS = [
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', note: 'Balanced. Recommended.' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', note: 'Fastest and cheapest' },
  { id: 'claude-opus-5-5', label: 'Opus 5.5', note: 'Most careful, slower' },
];
const setSubs = new Set<() => void>();
export const getKey = () => localStorage.getItem(KEY) ?? '';
export const getModel = () => localStorage.getItem(MODEL) || MODELS[0].id;
export function saveKey(k: string) { k.trim() ? localStorage.setItem(KEY, k.trim()) : localStorage.removeItem(KEY); setSubs.forEach((f) => f()); }
export function saveModel(m: string) { localStorage.setItem(MODEL, m); setSubs.forEach((f) => f()); }
export const useAgentSettings = () => {
  useSyncExternalStore((cb) => (setSubs.add(cb), () => setSubs.delete(cb)), () => getKey() + getModel());
  return { key: getKey(), model: getModel() };
};

// ---- chat state, kept while the app is open ----
export type Item =
  | { id: number; kind: 'user' | 'assistant'; text: string }
  | { id: number; kind: 'action'; text: string; undo?: () => Promise<void>; undone?: boolean }
  | { id: number; kind: 'error'; text: string };
interface Confirm { text: string; resolve: (ok: boolean) => void }
interface State { items: Item[]; busy: boolean; step: string; confirm: Confirm | null }
let state: State = { items: [], busy: false, step: '', confirm: null };
let history: any[] = [];
let nid = 0;
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
type NewItem = Item extends infer T ? (T extends { id: number } ? Omit<T, 'id'> : never) : never;
const add = (i: NewItem) => set({ items: [...state.items, { ...i, id: ++nid } as Item] });
export const useAgent = () => useSyncExternalStore((cb) => (subs.add(cb), () => subs.delete(cb)), () => state);
export const newChat = () => { abort?.abort(); history = []; set({ items: [], busy: false, step: '', confirm: null }); };
export const answerConfirm = (ok: boolean) => { state.confirm?.resolve(ok); set({ confirm: null }); };
export async function undoAction(id: number, onWrite: () => void) {
  const it = state.items.find((i) => i.id === id);
  if (!it || it.kind !== 'action' || !it.undo || it.undone) return;
  try { await it.undo(); set({ items: state.items.map((i) => (i.id === id ? { ...(i as any), undone: true } : i)) }); onWrite(); } catch (e: any) { add({ kind: 'error', text: e.message }); }
}

// ---- tools ----
const FREQS = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'];
const str = (description: string) => ({ type: 'string', description });
const num = (description: string) => ({ type: 'number', description });
const TOOLS = [
  { name: 'search_transactions', description: 'Find transactions. All filters are optional. Returns the newest matches first with their ids. Amounts are dollars, negative for money out.',
    input_schema: { type: 'object', properties: { query: str('Words in the merchant, name, notes or tags'), category: str('Category name'), account: str('Account name or last 4 digits'), from: str('YYYY-MM-DD'), to: str('YYYY-MM-DD'), kind: { type: 'string', enum: ['expense', 'income', 'transfer'] }, min_amount: num('Smallest amount in dollars, ignoring sign'), max_amount: num('Largest amount in dollars, ignoring sign'), limit: num('Default 15, max 40') } } },
  { name: 'add_transaction', description: 'Add one transaction. Set repeat to make it repeat; the next one is then added automatically on its due date.',
    input_schema: { type: 'object', properties: { amount: num('Positive dollars'), kind: { type: 'string', enum: ['expense', 'income'] }, merchant: str('Who it was paid to or from, or a short description'), category: str('Name of an existing category. Leave out to let the app pick.'), account: str('Account name or last 4 digits. Leave out for the default account.'), date: str('YYYY-MM-DD, default today'), notes: str('Optional'), repeat: { type: 'string', enum: FREQS, description: 'Optional. How often it repeats.' } }, required: ['amount', 'merchant'] } },
  { name: 'add_transfer', description: 'Move money between two of the user\'s accounts, for example into savings.',
    input_schema: { type: 'object', properties: { amount: num('Positive dollars'), from_account: str('Account name or last 4 digits'), to_account: str('Account name or last 4 digits'), date: str('YYYY-MM-DD, default today') }, required: ['amount', 'from_account', 'to_account'] } },
  { name: 'update_transaction', description: 'Change a transaction found with search_transactions. Only send the fields that change. If it belongs to a repeating series, scope says which ones change.',
    input_schema: { type: 'object', properties: { id: num('Transaction id'), amount: num('Positive dollars. The money in or out direction stays as it is.'), merchant: str(''), category: str('Name of an existing category'), account: str('Account name or last 4 digits'), date: str('YYYY-MM-DD'), notes: str(''), scope: { type: 'string', enum: ['this', 'previous', 'future', 'all'], description: 'Default this. previous = this and earlier ones, future = this and later ones, all = the whole series.' } }, required: ['id'] } },
  { name: 'set_repeat', description: 'Make an existing transaction repeat, or stop it repeating.',
    input_schema: { type: 'object', properties: { id: num('Transaction id'), frequency: { type: 'string', enum: [...FREQS, 'none'] } }, required: ['id', 'frequency'] } },
  { name: 'delete_transaction', description: 'Delete a transaction. The user is asked to confirm in the app.',
    input_schema: { type: 'object', properties: { id: num('Transaction id') }, required: ['id'] } },
  { name: 'spending_summary', description: 'Totals for a period: income, spending, and spending by category or merchant. Amounts in dollars.',
    input_schema: { type: 'object', properties: { period: { type: 'string', enum: ['this_month', 'last_month', 'last_30', 'last_90', 'last_6m', 'ytd', 'last_12m'], description: 'Use this unless exact dates are needed' }, from: str('YYYY-MM-DD'), to: str('YYYY-MM-DD'), group_by: { type: 'string', enum: ['category', 'merchant'] } } } },
  { name: 'get_budgets', description: 'Monthly budgets with spent and left amounts, in dollars.', input_schema: { type: 'object', properties: { month: str('YYYY-MM, default this month') } } },
  { name: 'set_budget', description: 'Set the monthly budget for a category.', input_schema: { type: 'object', properties: { category: str('Category name'), amount: num('Dollars per month') }, required: ['category', 'amount'] } },
  { name: 'get_accounts', description: 'Accounts and cards with current balances, in dollars.', input_schema: { type: 'object', properties: {} } },
  { name: 'get_upcoming_bills', description: 'Bills, subscriptions and repeating items coming up.', input_schema: { type: 'object', properties: { days: num('Default 30') } } },
  { name: 'create_category', description: 'Create a new category. Only when the user asks for one.', input_schema: { type: 'object', properties: { name: str(''), kind: { type: 'string', enum: ['expense', 'income'] } }, required: ['name'] } },
];

const dollars = (c: number) => Math.round(c) / 100;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const isDate = (s?: string) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Match what the user said to one of their categories: exact, then starts with, then contains. */
export function findCategory(cats: Category[], ref: string): Category | undefined {
  const n = norm(ref);
  if (!n) return undefined;
  return cats.find((c) => norm(c.name) === n) ?? cats.find((c) => norm(c.name).startsWith(n)) ?? cats.find((c) => norm(c.name).includes(n))
    ?? cats.find((c) => norm(c.name).split(' ').some((w) => w.length > 3 && n.includes(w)));
}
export function findAccount(accts: Account[], ref: string): Account | undefined {
  const n = norm(ref);
  const list = accts.filter((a) => !a.is_hidden);
  if (!n) return undefined;
  return list.find((a) => norm(a.name) === n) ?? list.find((a) => a.mask && n.endsWith(String(a.mask))) ?? list.find((a) => norm(a.name).includes(n)) ?? list.find((a) => n.includes(norm(a.name)));
}

interface Ctx { accts: Account[]; cats: Category[]; defaultAccount: Account | undefined; confirm: (t: string) => Promise<boolean> }
interface Out { result: unknown; note?: string; undo?: () => Promise<void>; wrote?: boolean; error?: boolean }
const fail = (m: string): Out => ({ result: { error: m }, error: true });

async function loadCtx(confirm: Ctx['confirm']): Promise<Ctx> {
  const [a, cats, last] = await Promise.all([api.get<{ accounts: Account[] }>('/accounts'), api.get<Category[]>('/categories'), api.get<TxList>('/transactions' + qs({ limit: 1 }))]);
  const accts = a.accounts;
  const lastAcct = last.items[0] ? accts.find((x) => x.id === last.items[0].account_id && !x.is_hidden) : undefined;
  return { accts, cats, defaultAccount: lastAcct ?? accts.find((x) => !x.is_hidden), confirm };
}

function pickAccount(ctx: Ctx, ref?: string): Account | string {
  if (!ref) return ctx.defaultAccount ?? 'There are no accounts yet';
  return findAccount(ctx.accts, ref) ?? `No account matches "${ref}". Accounts: ${ctx.accts.filter((a) => !a.is_hidden).map((a) => a.name + (a.mask ? ' ··' + a.mask : '')).join(', ')}`;
}
function pickCategory(ctx: Ctx, ref?: string): Category | string {
  const c = ref ? findCategory(ctx.cats, ref) : undefined;
  return c ?? `No category matches "${ref}". Categories: ${ctx.cats.map((x) => x.name).join(', ')}`;
}

const txLine = (t: any) => ({ id: t.id, date: t.date, amount: dollars(t.amount), merchant: t.merchant, category: t.category_name, account: t.account_name, repeats: t.repeat_status === 'active' ? t.repeat_freq : undefined, notes: t.notes || undefined });

export async function runTool(name: string, i: any, ctx: Ctx): Promise<Out> {
  switch (name) {
    case 'search_transactions': {
      const p: Record<string, any> = { q: i.query, kind: i.kind, from: i.from, to: i.to, limit: Math.min(40, Math.max(1, Number(i.limit) || 15)) };
      if (i.category) { const c = pickCategory(ctx, i.category); if (typeof c === 'string') return fail(c); p.category_id = c.id; }
      if (i.account) { const a = pickAccount(ctx, i.account); if (typeof a === 'string') return fail(a); p.account_id = a.id; }
      if (i.min_amount != null) p.min = toCents(i.min_amount);
      if (i.max_amount != null) p.max = toCents(i.max_amount);
      const r = await api.get<TxList>('/transactions' + qs(p));
      return { result: { total_matches: r.total, spending: dollars(r.spending), income: dollars(r.income), transactions: r.items.map(txLine) } };
    }
    case 'add_transaction': {
      const cents = toCents(i.amount);
      if (!(cents > 0)) return fail('Amount must be more than zero');
      if (!isDate(i.date)) return fail('Date must look like 2026-03-14');
      const acct = pickAccount(ctx, i.account); if (typeof acct === 'string') return fail(acct);
      let category_id: number | undefined;
      if (i.category) { const c = pickCategory(ctx, i.category); if (typeof c === 'string') return fail(c); category_id = c.id; }
      const income = i.kind === 'income';
      if (i.repeat && !FREQS.includes(i.repeat)) return fail('repeat must be one of ' + FREQS.join(', '));
      const t = await api.post<any>('/transactions', { account_id: acct.id, date: i.date || todayISO(), amount: income ? cents : -cents, name: String(i.merchant).slice(0, 120), category_id, notes: i.notes || undefined, repeat: i.repeat || undefined });
      return {
        result: { added: txLine(t), account: acct.name, next_due: i.repeat ? 'scheduled' : undefined }, wrote: true,
        note: `Added ${money(Math.abs(t.amount))} ${t.merchant}${t.category_name ? ' · ' + t.category_name : ''} · ${acct.name}${i.repeat ? ' · repeats ' + (i.repeat === 'biweekly' ? 'every 2 weeks' : i.repeat === 'quarterly' ? 'every 3 months' : i.repeat) : ''}`,
        undo: async () => { if (i.repeat) await api.put(`/transactions/${t.id}/repeat`, { frequency: null }); await api.del(`/transactions/${t.id}`); },
      };
    }
    case 'add_transfer': {
      const cents = toCents(i.amount);
      if (!(cents > 0)) return fail('Amount must be more than zero');
      const from = pickAccount(ctx, i.from_account), to = pickAccount(ctx, i.to_account);
      if (typeof from === 'string') return fail(from);
      if (typeof to === 'string') return fail(to);
      await api.post('/transactions/transfer', { from_account_id: from.id, to_account_id: to.id, amount: cents, date: i.date || todayISO() });
      return { result: { moved: dollars(cents), from: from.name, to: to.name }, wrote: true, note: `Moved ${money(cents)} from ${from.name} to ${to.name}` };
    }
    case 'update_transaction': {
      const cur = (await api.get<TxList>('/transactions' + qs({ id: i.id }))).items[0];
      if (!cur) return fail('No transaction with that id');
      const body: Record<string, any> = {};
      if (i.amount != null) { const c = toCents(i.amount); if (!(c > 0)) return fail('Amount must be more than zero'); body.amount = cur.amount < 0 ? -c : c; }
      if (i.merchant) body.merchant = i.merchant;
      if (i.notes != null) body.notes = i.notes;
      if (i.date) { if (!isDate(i.date)) return fail('Date must look like 2026-03-14'); body.date = i.date; }
      if (i.category) { const c = pickCategory(ctx, i.category); if (typeof c === 'string') return fail(c); body.category_id = c.id; }
      if (i.account) { const a = pickAccount(ctx, i.account); if (typeof a === 'string') return fail(a); body.account_id = a.id; }
      if (!Object.keys(body).length) return fail('Nothing to change');
      if (i.scope && cur.recurring_id) body.scope = i.scope;
      const t = await api.patch<any>(`/transactions/${i.id}`, body);
      const scoped = body.scope && body.scope !== 'this' ? ` (${{ previous: 'this and earlier ones', future: 'this and later ones', all: 'the whole series' }[body.scope as string]})` : '';
      return { result: { updated: txLine(t), scope: body.scope ?? 'this' }, wrote: true, note: `Updated ${t.merchant}: ${money(t.amount)} · ${t.category_name ?? 'No category'}${scoped}` };
    }
    case 'set_repeat': {
      const cur = (await api.get<TxList>('/transactions' + qs({ id: i.id }))).items[0];
      if (!cur) return fail('No transaction with that id');
      const frequency = i.frequency === 'none' ? null : i.frequency;
      if (frequency && !FREQS.includes(frequency)) return fail('frequency must be one of ' + FREQS.join(', ') + ' or none');
      await api.put(`/transactions/${i.id}/repeat`, { frequency });
      return { result: { ok: true, merchant: cur.merchant, repeats: frequency ?? 'no longer' }, wrote: true, note: frequency ? `${cur.merchant} now repeats ${frequency === 'biweekly' ? 'every 2 weeks' : frequency === 'quarterly' ? 'every 3 months' : frequency}` : `${cur.merchant} no longer repeats` };
    }
    case 'delete_transaction': {
      const cur = (await api.get<TxList>('/transactions' + qs({ id: i.id }))).items[0];
      if (!cur) return fail('No transaction with that id');
      const ok = await ctx.confirm(`Delete ${cur.merchant}, ${money(cur.amount)} on ${cur.date}?`);
      if (!ok) return { result: { deleted: false, reason: 'The user chose not to delete it' } };
      const r = await api.del<{ undo: string }>(`/transactions/${i.id}`);
      return { result: { deleted: true }, wrote: true, note: `Deleted ${cur.merchant} ${money(cur.amount)}`, undo: async () => { await api.post('/transactions/undo-delete', { token: r.undo }); } };
    }
    case 'spending_summary': {
      const q: Record<string, any> = i.from && i.to ? { from: i.from, to: i.to } : { range: i.period || 'this_month' };
      const s = await api.get<any>('/analytics/summary' + qs(q));
      const out: any = { from: s.range.from, to: s.range.to, income: dollars(s.income), spending: dollars(s.spending), transactions: s.count };
      if (i.group_by === 'merchant') out.top_merchants = (await api.get<any>('/analytics/merchants' + qs({ ...q, limit: 10 }))).items.map((m: any) => ({ merchant: m.merchant, spent: dollars(m.amount), count: m.count }));
      else if (i.group_by === 'category') out.by_category = (await api.get<any>('/analytics/categories' + qs(q))).items.map((c: any) => ({ category: c.name, spent: dollars(c.amount), count: c.count }));
      return { result: out };
    }
    case 'get_budgets': {
      const b = await api.get<any>('/budgets' + qs({ month: i.month }));
      return { result: { month: b.month, budgets: b.items.map((x: any) => ({ category: x.name, budget: dollars(x.amount), available: dollars(x.available), spent: dollars(x.spent), left: dollars(x.available - x.spent) })), totals: { budgeted: dollars(b.totals.budgeted), spent: dollars(b.totals.spent) } } };
    }
    case 'set_budget': {
      const c = pickCategory(ctx, i.category); if (typeof c === 'string') return fail(c);
      const cents = toCents(i.amount);
      if (!(cents > 0)) return fail('Budget must be more than zero');
      await api.put('/budgets', { category_id: c.id, amount: cents });
      return { result: { ok: true, category: c.name, budget: dollars(cents) }, wrote: true, note: `${c.name} budget is now ${money(cents)} a month` };
    }
    case 'get_accounts': {
      const a = await api.get<{ accounts: Account[] }>('/accounts');
      return { result: a.accounts.filter((x) => !x.is_hidden).map((x) => ({ name: x.name, last4: x.mask || undefined, type: x.type, balance: dollars(x.balance) })) };
    }
    case 'get_upcoming_bills': {
      const u = await api.get<any[]>('/recurring/upcoming' + qs({ days: i.days || 30 }));
      return { result: u.slice(0, 30).map((x) => ({ name: x.name, due: x.date, amount: dollars(x.amount), kind: x.kind, repeats: x.frequency })) };
    }
    case 'create_category': {
      if (findCategory(ctx.cats, i.name) && norm(findCategory(ctx.cats, i.name)!.name) === norm(i.name)) return fail('A category with that name already exists');
      const c = await api.post<Category>('/categories', { name: i.name, kind: i.kind || 'expense' });
      ctx.cats.push(c);
      return { result: { created: c.name }, wrote: true, note: `Created the category ${c.name}` };
    }
  }
  return fail('Unknown tool ' + name);
}

// ---- talking to Claude ----
const stepLabel: Record<string, string> = { search_transactions: 'Looking through your transactions', add_transaction: 'Adding it', add_transfer: 'Moving the money', update_transaction: 'Making the change', set_repeat: 'Setting it to repeat', delete_transaction: 'Waiting for your OK', spending_summary: 'Adding things up', get_budgets: 'Checking your budgets', set_budget: 'Setting the budget', get_accounts: 'Checking your accounts', get_upcoming_bills: 'Checking your bills', create_category: 'Creating the category' };

function systemPrompt(ctx: Ctx) {
  const d = new Date();
  const acct = (a: Account) => `- ${a.name}${a.mask ? ' ··' + a.mask : ''} (${a.type}${a.item_id != null ? ', linked to a bank, no repeating items' : ''})${a === ctx.defaultAccount ? ' [default]' : ''}`;
  return `You are Claude, the assistant inside Finance Pro, a personal finance app on the user's phone. You read and change their data with tools.

Today is ${todayISO()}, a ${d.toLocaleDateString('en-US', { weekday: 'long' })}.

Accounts:
${ctx.accts.filter((a) => !a.is_hidden).map(acct).join('\n')}

Categories: ${ctx.cats.map((c) => c.name).join(', ')}

How to work:
- Do what was asked right away. Adding and editing needs no confirmation. Only ask a question when something essential is missing or unclear, like the amount, or two cards fit.
- Money in tools is dollars. A normal purchase is an expense. Use income only when the user says they got paid or received money.
- If no card is named, use the default account and say which one you used.
- Pick the closest existing category by name. If nothing fits, say so and offer to create one. Do not create categories on your own.
- "Repeat", "recurring" or "every month" means set repeat. Use monthly when no frequency is given.
- To change or delete something the user described, find it first with search_transactions. If several match, ask which one.
- When a transaction is part of a repeating series, use scope this by default. Use future when they say going forward or from now on, previous for earlier ones, and all for every one.
- Deleting asks the user to confirm in the app, so just call the tool.
- Never guess numbers. Read them with tools.
- Reply in plain text, one to three short sentences, no markdown, no emoji. Write money like $25.00.`;
}

let abort: AbortController | null = null;

async function call(messages: any[], system: string, signal: AbortSignal) {
  let res: Response;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-api-key': getKey(), 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: getModel(), max_tokens: 2048, system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }], tools: TOOLS, messages }),
    });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    throw new Error('Could not reach Claude. Check your connection and try again.');
  }
  if (res.ok) return res.json();
  let detail = '';
  try { detail = (await res.json())?.error?.message ?? ''; } catch { /* ignore */ }
  if (res.status === 401) throw new Error('Claude did not accept that key. Check it in Settings.');
  if (res.status === 403) throw new Error('This key is not allowed to use that model. ' + detail);
  if (res.status === 429) throw new Error('Too many requests right now. Wait a moment and try again.');
  if (res.status === 400 && /credit|billing/i.test(detail)) throw new Error('Your Anthropic account is out of credit. Add some at console.anthropic.com.');
  if (res.status === 404) throw new Error('That model is not available to this key. Pick another in Settings.');
  throw new Error(detail || `Claude had a problem (${res.status}). Try again.`);
}

/** Send one message and let Claude use tools until it has an answer. */
export async function send(text: string, onWrite: () => void) {
  if (state.busy || !text.trim()) return;
  abort = new AbortController();
  const signal = abort.signal;
  const keep = history.length;
  add({ kind: 'user', text: text.trim() });
  set({ busy: true, step: 'Thinking' });
  try {
    const ctx = await loadCtx((t) => new Promise<boolean>((resolve) => set({ confirm: { text: t, resolve } })));
    const system = systemPrompt(ctx);
    history.push({ role: 'user', content: text.trim() });
    for (let n = 0; n < 10; n++) {
      const r = await call(history, system, signal);
      history.push({ role: 'assistant', content: r.content });
      const say = r.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
      if (say) add({ kind: 'assistant', text: say });
      const uses = r.content.filter((b: any) => b.type === 'tool_use');
      if (r.stop_reason !== 'tool_use' || !uses.length) {
        if (!say) add({ kind: 'assistant', text: r.stop_reason === 'max_tokens' ? 'That got too long for me to finish. Try asking in smaller pieces.' : 'Done.' });
        break;
      }
      const results: any[] = [];
      for (const u of uses) {
        set({ step: stepLabel[u.name] ?? 'Working' });
        let out: Out;
        try { out = await runTool(u.name, u.input ?? {}, ctx); } catch (e: any) { out = fail(e?.message || 'That did not work'); }
        if (out.note) add({ kind: 'action', text: out.note, undo: out.undo });
        if (out.wrote) onWrite();
        results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out.result), is_error: out.error || undefined });
      }
      history.push({ role: 'user', content: results });
      set({ step: 'Thinking' });
      if (n === 9) add({ kind: 'assistant', text: 'I stopped there because that took a lot of steps. Check what was done above.' });
    }
  } catch (e: any) {
    history.length = keep;
    if (e?.name !== 'AbortError') add({ kind: 'error', text: e?.message || 'Something went wrong' });
  } finally {
    set({ busy: false, step: '', confirm: null });
  }
}

export const stop = () => { abort?.abort(); state.confirm?.resolve(false); };
export type { Frequency };
