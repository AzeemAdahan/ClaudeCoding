import { all, get, run, type DB } from './db.js';

export interface DefaultCategory { name: string; kind: 'income' | 'expense' | 'transfer'; color: string; icon: string }

// First eight expense colors are the validated categorical palette (colorblind-safe in fixed order).
export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  { name: 'Housing', kind: 'expense', color: '#257de0', icon: 'home' },
  { name: 'Dining Out', kind: 'expense', color: '#f47230', icon: 'utensils' },
  { name: 'Groceries', kind: 'expense', color: '#00b894', icon: 'shopping-basket' },
  { name: 'Transportation', kind: 'expense', color: '#f2a600', icon: 'car' },
  { name: 'Shopping', kind: 'expense', color: '#ee7fac', icon: 'shopping-bag' },
  { name: 'Utilities', kind: 'expense', color: '#008a17', icon: 'zap' },
  { name: 'Entertainment', kind: 'expense', color: '#6a4ce2', icon: 'clapperboard' },
  { name: 'Health', kind: 'expense', color: '#ec4647', icon: 'heart-pulse' },
  { name: 'Subscriptions', kind: 'expense', color: '#7c6bd6', icon: 'repeat' },
  { name: 'Travel', kind: 'expense', color: '#2aa7c9', icon: 'plane' },
  { name: 'Insurance', kind: 'expense', color: '#5b7a99', icon: 'shield' },
  { name: 'Personal Care', kind: 'expense', color: '#d96cb0', icon: 'sparkles' },
  { name: 'Education', kind: 'expense', color: '#3d8f7a', icon: 'graduation-cap' },
  { name: 'Gifts & Donations', kind: 'expense', color: '#c4572b', icon: 'gift' },
  { name: 'Home & Garden', kind: 'expense', color: '#8a9a2b', icon: 'hammer' },
  { name: 'Loan Payments', kind: 'expense', color: '#8b6f5a', icon: 'landmark' },
  { name: 'Fees & Charges', kind: 'expense', color: '#a0522d', icon: 'receipt' },
  { name: 'Taxes', kind: 'expense', color: '#6b7280', icon: 'file-text' },
  { name: 'Business', kind: 'expense', color: '#4b6cb7', icon: 'briefcase' },
  { name: 'Other', kind: 'expense', color: '#8b95a7', icon: 'circle-help' },
  { name: 'Paycheck', kind: 'income', color: '#12a150', icon: 'banknote' },
  { name: 'Freelance & Side Income', kind: 'income', color: '#1d9e75', icon: 'briefcase' },
  { name: 'Interest & Dividends', kind: 'income', color: '#38a169', icon: 'percent' },
  { name: 'Other Income', kind: 'income', color: '#5aa469', icon: 'plus-circle' },
  { name: 'Transfers', kind: 'transfer', color: '#94a3b8', icon: 'arrow-left-right' },
  { name: 'Credit Card Payment', kind: 'transfer', color: '#9aa5b5', icon: 'credit-card' },
];

export function seedCategories(db: DB, userId: number) {
  DEFAULT_CATEGORIES.forEach((c, i) => {
    run(db, 'insert or ignore into categories (user_id, name, kind, color, icon, sort) values (?,?,?,?,?,?)', userId, c.name, c.kind, c.color, c.icon, i);
  });
}

export function categoryIdByName(db: DB, userId: number, name: string): number | null {
  return get<{ id: number }>(db, 'select id from categories where user_id=? and name=?', userId, name)?.id ?? null;
}

/** Map Plaid's personal_finance_category to one of our default category names. */
export function mapPlaidCategory(primary?: string | null, detailed?: string | null): string {
  const d = detailed || '';
  const p = primary || '';
  if (d === 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT') return 'Credit Card Payment';
  if (d === 'INCOME_WAGES') return 'Paycheck';
  if (d === 'INCOME_INTEREST_EARNED' || d === 'INCOME_DIVIDENDS') return 'Interest & Dividends';
  if (d === 'FOOD_AND_DRINK_GROCERIES') return 'Groceries';
  if (d === 'RENT_AND_UTILITIES_RENT') return 'Housing';
  if (d === 'GENERAL_SERVICES_INSURANCE') return 'Insurance';
  if (d === 'GENERAL_SERVICES_EDUCATION') return 'Education';
  if (d === 'GOVERNMENT_AND_NON_PROFIT_DONATIONS') return 'Gifts & Donations';
  if (d === 'GOVERNMENT_AND_NON_PROFIT_TAX_PAYMENT') return 'Taxes';
  if (d === 'ENTERTAINMENT_TV_AND_MOVIES' || d === 'GENERAL_SERVICES_SUBSCRIPTION') return 'Subscriptions';
  switch (p) {
    case 'INCOME': return 'Other Income';
    case 'TRANSFER_IN':
    case 'TRANSFER_OUT': return 'Transfers';
    case 'LOAN_PAYMENTS': return 'Loan Payments';
    case 'BANK_FEES': return 'Fees & Charges';
    case 'ENTERTAINMENT': return 'Entertainment';
    case 'FOOD_AND_DRINK': return 'Dining Out';
    case 'GENERAL_MERCHANDISE': return 'Shopping';
    case 'HOME_IMPROVEMENT': return 'Home & Garden';
    case 'MEDICAL': return 'Health';
    case 'PERSONAL_CARE': return 'Personal Care';
    case 'GENERAL_SERVICES': return 'Other';
    case 'GOVERNMENT_AND_NON_PROFIT': return 'Other';
    case 'TRANSPORTATION': return 'Transportation';
    case 'TRAVEL': return 'Travel';
    case 'RENT_AND_UTILITIES': return 'Utilities';
    default: return 'Other';
  }
}

const NOISE = [
  /^(pos|ach|debit|credit|purchase|recurring|payment|checkcard|check card|visa|mc)\b[\s:*-]*/i,
  /\b(sq|tst|sp|pp|paypal|pos)\s?\*\s*/i,
  /\s+#?\d{3,}.*$/,
  /\s+\d{2}\/\d{2}.*$/,
  /\s{2,}.*$/,
  /[*]+.*$/,
];

/** Turn a raw bank description into something presentable: "SQ *BLUE BOTTLE 1234 SF" -> "Blue Bottle". */
export function cleanMerchant(raw: string): string {
  let s = (raw || '').trim();
  for (const re of NOISE) s = s.replace(re, '').trim();
  if (!s) s = (raw || 'Unknown').trim();
  if (s === s.toUpperCase() || s === s.toLowerCase()) {
    s = s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
  }
  return s.slice(0, 60);
}

/** Stable key for grouping transactions of the same merchant. */
export const merchantKey = (m: string) => m.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

interface Rule { field: 'merchant' | 'name'; op: 'contains' | 'equals' | 'starts'; pattern: string; category_id: number | null; rename_to: string | null }

export function loadRules(db: DB, userId: number): Rule[] {
  return all<Rule>(db, 'select field, op, pattern, category_id, rename_to from rules where user_id=? order by sort, id', userId);
}

export function matchRule(rules: Rule[], t: { name: string; merchant: string }): Rule | undefined {
  for (const r of rules) {
    const v = (r.field === 'name' ? t.name : t.merchant).toLowerCase();
    const p = r.pattern.toLowerCase();
    if ((r.op === 'contains' && v.includes(p)) || (r.op === 'equals' && v === p) || (r.op === 'starts' && v.startsWith(p))) return r;
  }
  return undefined;
}

/** Re-apply rules to every transaction the user has not manually categorized. Returns rows changed. */
export function applyRulesToAll(db: DB, userId: number): number {
  const rules = loadRules(db, userId);
  if (!rules.length) return 0;
  const txs = all<{ id: number; name: string; merchant: string; category_id: number | null }>(
    db, 'select id, name, merchant, category_id from transactions where user_id=? and category_locked=0', userId);
  let n = 0;
  for (const t of txs) {
    const r = matchRule(rules, t);
    if (!r) continue;
    const newMerchant = r.rename_to || t.merchant;
    const newCat = r.category_id ?? t.category_id;
    if (newMerchant !== t.merchant || newCat !== t.category_id) {
      run(db, 'update transactions set merchant=?, category_id=? where id=?', newMerchant, newCat, t.id);
      n++;
    }
  }
  return n;
}
