import { all, get, run, tx, type DB } from './db.js';
import type { Config } from './config.js';
import { decrypt, encrypt, sha256 } from './crypto.js';
import { PlaidError, type PlaidAccount, type PlaidClient, type PlaidTransaction } from './plaid.js';
import { categoryIdByName, cleanMerchant, loadRules, mapPlaidCategory, matchRule } from './categories.js';
import { detectRecurring, refreshRecurring } from './recurring.js';
import { today } from './util.js';

export interface Ctx { db: DB; config: Config; plaid: PlaidClient }

export interface ItemRow {
  id: number; user_id: number; item_id: string; institution_id: string | null; institution_name: string | null;
  access_token_enc: string; cursor: string | null; status: string;
}

const cents = (n: number | null | undefined) => Math.round((n ?? 0) * 100);

export function mapAccountType(a: PlaidAccount): { type: string; subtype: string | null } {
  const sub = (a.subtype || '').toLowerCase();
  switch (a.type) {
    case 'depository': return { type: ['savings', 'money market', 'cd', 'cash management', 'hsa'].includes(sub) ? 'savings' : 'checking', subtype: a.subtype ?? null };
    case 'credit': return { type: 'credit', subtype: a.subtype ?? null };
    case 'loan': return { type: 'loan', subtype: a.subtype ?? null };
    case 'investment':
    case 'brokerage': return { type: 'investment', subtype: a.subtype ?? null };
    default: return { type: 'other', subtype: a.subtype ?? null };
  }
}

/**
 * Identifies an account across Items. Plaid's persistent_account_id is stable when the institution supports it;
 * otherwise fall back to institution + mask + type, which is stable for the same real account.
 */
export function accountFingerprint(a: PlaidAccount, institutionId: string | null | undefined): string {
  if (a.persistent_account_id) return 'p:' + a.persistent_account_id;
  return 'm:' + sha256([institutionId ?? '', a.mask ?? '', a.type, a.subtype ?? ''].join('|')).slice(0, 32);
}

export function signedBalance(a: PlaidAccount, type: string): number {
  const cur = cents(a.balances.current ?? a.balances.available);
  return type === 'credit' || type === 'loan' ? -cur : cur;
}

export function upsertAccounts(db: DB, userId: number, itemRowId: number, institutionId: string | null, accounts: PlaidAccount[]) {
  const map = new Map<string, number>();
  const now = today();
  const inst = get<{ n: string | null }>(db, 'select institution_name n from plaid_items where id=?', itemRowId)?.n ?? null;
  tx(db, () => {
    accounts.forEach((a, i) => {
      const { type, subtype } = mapAccountType(a);
      const bal = signedBalance(a, type);
      const avail = a.balances.available != null ? cents(a.balances.available) : null;
      const fp = accountFingerprint(a, institutionId);
      const ex = get<{ id: number }>(db, 'select id from accounts where user_id=? and plaid_account_id=?', userId, a.account_id);
      let id: number;
      if (ex) {
        run(db, 'update accounts set item_id=?, balance=?, available=?, official_name=?, mask=?, type=?, subtype=?, fingerprint=?, institution=coalesce(?, institution) where id=?',
          itemRowId, bal, avail, a.official_name ?? null, a.mask ?? null, type, subtype, fp, inst, ex.id);
        id = ex.id;
      } else {
        id = run(db, `insert into accounts (user_id, item_id, plaid_account_id, name, official_name, institution, type, subtype, mask, balance, available, currency, fingerprint, sort)
                      values (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          userId, itemRowId, a.account_id, a.name, a.official_name ?? null, inst, type, subtype, a.mask ?? null, bal, avail, a.balances.iso_currency_code || 'USD', fp, i).id;
      }
      run(db, 'insert into account_snapshots (account_id, date, balance) values (?,?,?) on conflict(account_id, date) do update set balance=excluded.balance', id, now, bal);
      map.set(a.account_id, id);
    });
  });
  return map;
}

function upsertTransactions(db: DB, userId: number, acctMap: Map<string, number>, list: PlaidTransaction[]) {
  const rules = loadRules(db, userId);
  const catCache = new Map<string, number | null>();
  const cat = (name: string) => {
    if (!catCache.has(name)) catCache.set(name, categoryIdByName(db, userId, name));
    return catCache.get(name)!;
  };
  for (const t of list) {
    const accountId = acctMap.get(t.account_id) ?? get<{ id: number }>(db, 'select id from accounts where user_id=? and plaid_account_id=?', userId, t.account_id)?.id;
    if (!accountId) continue;
    let merchant = t.merchant_name || cleanMerchant(t.name);
    let categoryId = cat(mapPlaidCategory(t.personal_finance_category?.primary, t.personal_finance_category?.detailed));
    const r = matchRule(rules, { name: t.name, merchant });
    if (r) { merchant = r.rename_to || merchant; categoryId = r.category_id ?? categoryId; }
    // Plaid: positive = money out. Ledger: positive = money in.
    run(db, `insert into transactions (user_id, account_id, plaid_id, date, amount, name, merchant, category_id, pending)
             values (?,?,?,?,?,?,?,?,?)
             on conflict(user_id, plaid_id) do update set
               account_id=excluded.account_id, date=excluded.date, amount=excluded.amount, name=excluded.name, pending=excluded.pending,
               merchant=case when category_locked=1 then merchant else excluded.merchant end,
               category_id=case when category_locked=1 then category_id else excluded.category_id end`,
      userId, accountId, t.transaction_id, t.authorized_date && t.pending ? t.authorized_date : t.date, -cents(t.amount), t.name, merchant, categoryId, t.pending ? 1 : 0);
  }
}

export interface SyncResult { added: number; modified: number; removed: number }

export async function syncItem(ctx: Ctx, item: ItemRow): Promise<SyncResult> {
  const { db, plaid, config } = ctx;
  const token = decrypt(item.access_token_enc, config.secret);
  try {
    const { accounts, item: info } = await plaid.getAccounts(token);

    // Pull every page first, then apply atomically. Restart on pagination mutation as Plaid recommends.
    let pages: Awaited<ReturnType<PlaidClient['syncTransactions']>>[] = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      pages = [];
      let cursor = item.cursor;
      try {
        for (;;) {
          const page = await plaid.syncTransactions(token, cursor);
          pages.push(page);
          cursor = page.next_cursor;
          if (!page.has_more) break;
        }
        break;
      } catch (e) {
        if (e instanceof PlaidError && e.code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' && attempt < 2) continue;
        throw e;
      }
    }

    const result: SyncResult = { added: 0, modified: 0, removed: 0 };
    tx(db, () => {
      const acctMap = upsertAccounts(db, item.user_id, item.id, info.institution_id ?? item.institution_id, accounts);
      for (const p of pages) {
        upsertTransactions(db, item.user_id, acctMap, [...p.added, ...p.modified]);
        for (const r of p.removed) run(db, 'delete from transactions where user_id=? and plaid_id=?', item.user_id, r.transaction_id);
        result.added += p.added.length; result.modified += p.modified.length; result.removed += p.removed.length;
      }
      const next = pages.length ? pages[pages.length - 1].next_cursor : item.cursor;
      run(db, `update plaid_items set cursor=?, status='ok', error=null, last_synced_at=datetime('now') where id=?`, next, item.id);
    });
    detectRecurring(db, item.user_id);
    refreshRecurring(db, item.user_id);
    return result;
  } catch (e) {
    const err = e as Error;
    const code = e instanceof PlaidError ? e.code : '';
    const status = code === 'ITEM_LOGIN_REQUIRED' ? 'login_required' : code === 'PRODUCT_NOT_READY' ? 'pending' : 'error';
    run(db, 'update plaid_items set status=?, error=? where id=?', status, err.message.slice(0, 300), item.id);
    throw e;
  }
}

export async function syncUser(ctx: Ctx, userId: number) {
  const items = all<ItemRow>(ctx.db, 'select * from plaid_items where user_id=?', userId);
  const out: { itemId: number; ok: boolean; error?: string; result?: SyncResult }[] = [];
  for (const it of items) {
    try { out.push({ itemId: it.id, ok: true, result: await syncItem(ctx, it) }); }
    catch (e) { out.push({ itemId: it.id, ok: false, error: (e as Error).message }); }
  }
  return out;
}

export async function syncAllUsers(ctx: Ctx) {
  const users = all<{ user_id: number }>(ctx.db, 'select distinct user_id from plaid_items');
  for (const u of users) await syncUser(ctx, u.user_id);
}

export interface Exchanged { access_token: string; item_id: string; accounts: PlaidAccount[]; institutionId: string | null }

/** Trade a Link public_token for an access token and look at what was linked, without storing anything yet. */
export async function exchange(ctx: Ctx, publicToken: string): Promise<Exchanged> {
  const ex = await ctx.plaid.exchangePublicToken(publicToken);
  const { accounts, item } = await ctx.plaid.getAccounts(ex.access_token);
  return { access_token: ex.access_token, item_id: ex.item_id, accounts, institutionId: item.institution_id ?? null };
}

export async function storeItem(ctx: Ctx, userId: number, ex: Exchanged): Promise<ItemRow> {
  const instName = ex.institutionId ? await ctx.plaid.getInstitutionName(ex.institutionId) : null;
  const rowId = run(ctx.db, `insert into plaid_items (user_id, item_id, institution_id, institution_name, access_token_enc) values (?,?,?,?,?)`,
    userId, ex.item_id, ex.institutionId, instName, encrypt(ex.access_token, ctx.config.secret)).id;
  return get<ItemRow>(ctx.db, 'select * from plaid_items where id=?', rowId)!;
}

/** Plaid can return an empty first sync while it pulls history; check back shortly after linking. */
export function scheduleFollowUpSyncs(ctx: Ctx, item: ItemRow) {
  for (const ms of [20_000, 90_000]) {
    setTimeout(() => {
      const row = get<ItemRow>(ctx.db, 'select * from plaid_items where id=?', item.id);
      if (row) syncItem(ctx, row).catch(() => {});
    }, ms).unref();
  }
}
