/**
 * Reading bank, card and budgeting app exports. Every export is a little different, so this does three things:
 * find the header row, guess which column is which (and which app made the file), then turn rows into
 * clean transactions. Everything it guesses is shown to you before anything is imported.
 */

/** Small CSV reader: quotes, escaped quotes, CRLF, a byte order mark, and comma, semicolon or tab separators. */
export function parseCSV(input: string): string[][] {
  const text = input.replace(/^﻿/, '');
  const firstLine = text.slice(0, text.search(/\r|\n|$/));
  const count = (ch: string) => (firstLine.match(new RegExp(ch === '\t' ? '\\t' : '\\' + ch, 'g')) ?? []).length;
  const sep = [',', ';', '\t'].map((c) => ({ c, n: count(c) })).sort((a, b) => b.n - a.n)[0].c;
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

// ---------- dates ----------
export type DateOrder = 'mdy' | 'dmy';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const p2 = (n: number) => String(n).padStart(2, '0');
const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
const valid = (y: number, m: number, d: number) => y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;

/** Understands 2026-03-05, 3/5/2026, 05.03.2026, 20260305, "Mar 5, 2026", "5 March 2026", "5-Mar-26", with or without a time. */
export function parseDateLoose(raw: string, order: DateOrder = 'mdy'): string | null {
  const s = raw.trim().replace(/\s+\d{1,2}:\d{2}.*$/, '').replace(/T\d{2}:.*$/, '');
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m && valid(+m[1], +m[2], +m[3])) return `${m[1]}-${p2(+m[2])}-${p2(+m[3])}`;
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m && valid(+m[1], +m[2], +m[3])) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})$/);
  if (m) {
    const [a, b] = [+m[1], +m[2]];
    const mo = order === 'mdy' ? a : b, d = order === 'mdy' ? b : a, y = year(m[3]);
    if (valid(y, mo, d)) return `${y}-${p2(mo)}-${p2(d)}`;
    return null;
  }
  m = s.match(/^([a-zA-Z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2}|\d{4})$/);
  if (m) { const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1; if (mo && valid(year(m[3]), mo, +m[2])) return `${year(m[3])}-${p2(mo)}-${p2(+m[2])}`; }
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-]([a-zA-Z]{3,9})\.?,?[\s\-](\d{2}|\d{4})$/);
  if (m) { const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1; if (mo && valid(year(m[3]), mo, +m[1])) return `${year(m[3])}-${p2(mo)}-${p2(+m[1])}`; }
  return null;
}

/** Look at a whole column of slash dates: a first number above 12 means day first, a second above 12 means month first. */
export function guessDateOrder(samples: string[]): DateOrder {
  let dmy = 0, mdy = 0;
  for (const s of samples) {
    const m = s.trim().match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-]\d{2,4}/);
    if (!m) continue;
    if (+m[1] > 12) dmy++;
    else if (+m[2] > 12) mdy++;
  }
  return dmy > mdy ? 'dmy' : 'mdy';
}

// ---------- amounts ----------
/** "$1,234.56", "(12.00)", "12.00-", "-$5", "1.234,56", "12.00 DR" all become a number. NaN when it is not a number. */
export function parseAmount(raw: string): number {
  let s = String(raw ?? '').trim();
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/(\bDR\b|\bdebit\b)\s*$/i.test(s)) { neg = true; s = s.replace(/\s*(DR|debit)\s*$/i, ''); }
  if (/(\bCR\b|\bcredit\b)\s*$/i.test(s)) s = s.replace(/\s*(CR|credit)\s*$/i, '');
  s = s.replace(/[^0-9.,\-+]/g, '');
  if (!/\d/.test(s)) return NaN;
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  s = s.replace(/^\+/, '');
  // 1.234,56 (comma for decimals) versus 1,234.56
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
  if (lastComma > lastDot && s.length - lastComma - 1 <= 2) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const v = Number(s);
  return Number.isFinite(v) ? (neg ? -v : v) : NaN;
}

// ---------- columns ----------
export type Field = 'date' | 'description' | 'amount' | 'debit' | 'credit' | 'type' | 'category' | 'account' | 'notes' | 'tags';
export type Mapping = Record<Field, number>; // column index, or -1 for none
export const FIELD_LABEL: Record<Field, string> = {
  date: 'Date', description: 'Description or merchant', amount: 'Amount', debit: 'Money out column', credit: 'Money in column', type: 'Debit or credit marker',
  category: 'Category', account: 'Account', notes: 'Notes', tags: 'Tags',
};

const norm = (h: string) => h.trim().toLowerCase().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ');

/** Index of the header that best matches one of the words. Exact matches beat partial ones, earlier words beat later ones. */
function pick(headers: string[], words: string[], not: RegExp = /$^/, used = new Set<number>()): number {
  for (const w of words) {
    const exact = headers.findIndex((h, i) => !used.has(i) && h === w && !not.test(h));
    if (exact >= 0) return exact;
  }
  for (const w of words) {
    const part = headers.findIndex((h, i) => !used.has(i) && h.includes(w) && !not.test(h));
    if (part >= 0) return part;
  }
  return -1;
}

export function guessMapping(headers: string[]): Mapping {
  const h = headers.map(norm);
  const used = new Set<number>();
  const take = (i: number) => { if (i >= 0) used.add(i); return i; };
  const date = take(pick(h, ['date', 'transaction date', 'posted date', 'posting date', 'post date'], /original|clearing|due|expir/));
  const debit = take(pick(h, ['debit', 'outflow', 'withdrawal', 'withdrawals', 'money out', 'paid out'], /card|type/, used));
  const credit = take(pick(h, ['credit', 'inflow', 'deposit', 'deposits', 'money in', 'paid in'], /card|limit|type|score/, used));
  const amount = take(debit >= 0 && credit >= 0 ? -1 : pick(h, ['amount', 'amount usd', 'transaction amount', 'value'], /balance|original/, used));
  const description = take(pick(h, ['merchant', 'payee', 'name', 'description', 'details', 'memo', 'narrative', 'transaction'], /account|category|type|original|custom|date|parent|group/, used));
  const category = take(pick(h, ['category', 'categories'], /parent|group|type/, used));
  const type = take(pick(h, ['transaction type', 'debit credit', 'dr cr', 'type'], /account|card/, used));
  const account = take(pick(h, ['account name', 'account', 'card'], /number|type|mask|no$|last/, used));
  const notes = take(pick(h, ['notes', 'note', 'memo'], /^$/, used));
  const tags = take(pick(h, ['tags', 'labels'], /^$/, used));
  return { date, description, amount, debit, credit, type, category, account, notes, tags };
}

/** Which app or bank made this file, from its headers. Only used to say "this looks like…" and to pick a sign convention. */
export function detectSource(headers: string[]): { name: string; spendingPositive?: boolean } | null {
  const h = new Set(headers.map(norm));
  const has = (...k: string[]) => k.every((x) => h.has(x));
  if (has('original date', 'account type', 'institution name')) return { name: 'Rocket Money' };
  if (has('date', 'name', 'amount', 'status', 'category', 'parent category')) return { name: 'Copilot', spendingPositive: true };
  if (has('date', 'merchant', 'category', 'account', 'original statement')) return { name: 'Monarch' };
  if (has('payee', 'outflow', 'inflow')) return { name: 'YNAB' };
  if (has('description', 'original description', 'transaction type', 'account name')) return { name: 'Mint', spendingPositive: true };
  if (has('transaction date', 'clearing date', 'merchant', 'purchased by')) return { name: 'Apple Card', spendingPositive: true };
  if (has('transaction date', 'post date', 'description', 'category', 'type', 'amount')) return { name: 'Chase card', spendingPositive: false };
  if (has('details', 'posting date', 'description', 'amount', 'type', 'balance')) return { name: 'Chase checking', spendingPositive: false };
  if (has('transaction date', 'posted date', 'card no', 'description', 'category', 'debit', 'credit')) return { name: 'Capital One' };
  if (has('date', 'description', 'amount') && [...h].some((x) => x.includes('card member') || x.includes('account #'))) return { name: 'American Express', spendingPositive: true };
  return null;
}

/** Skip any intro lines some banks put above the real header. */
export function findHeaderRow(table: string[][]): number {
  for (let i = 0; i < Math.min(table.length, 20); i++) {
    const r = table[i].map(norm);
    if (r.length >= 3 && r.some((c) => c.includes('date')) && r.some((c) => /amount|debit|credit|outflow|inflow|withdraw|deposit|payment/.test(c))) return i;
  }
  return -1;
}

// ---------- turning rows into transactions ----------
export interface ImportRow { date: string; name: string; amount: number; category?: string; account?: string; notes?: string; tags?: string }
export interface BuildOptions { spendingPositive: boolean; dateOrder: DateOrder }
export interface Built {
  rows: ImportRow[]; skipped: { line: number; why: string }[]; from: string | null; to: string | null; spending: number; income: number; positive: number; negative: number;
}

const typeSign = (v: string): -1 | 1 | 0 => (/debit|withdraw|purchase|sale|payment to|charge|expense|dr\b/i.test(v) ? -1 : /credit|deposit|refund|return|payment received|income|cr\b/i.test(v) ? 1 : 0);

export function buildRows(body: string[][], m: Mapping, o: BuildOptions): Built {
  const out: Built = { rows: [], skipped: [], from: null, to: null, spending: 0, income: 0, positive: 0, negative: 0 };
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
  body.forEach((r, idx) => {
    const line = idx + 1;
    const date = parseDateLoose(cell(r, m.date), o.dateOrder);
    const name = cell(r, m.description).replace(/\s+/g, ' ').slice(0, 160);
    if (!date) { out.skipped.push({ line, why: 'No readable date' }); return; }
    if (!name) { out.skipped.push({ line, why: 'No description' }); return; }
    let amt = NaN;
    if (m.debit >= 0 || m.credit >= 0) {
      const d = parseAmount(cell(r, m.debit)), c = parseAmount(cell(r, m.credit));
      const dv = Number.isNaN(d) ? 0 : Math.abs(d), cv = Number.isNaN(c) ? 0 : Math.abs(c);
      amt = cv - dv;
    } else if (m.amount >= 0) {
      amt = parseAmount(cell(r, m.amount));
      if (!Number.isNaN(amt)) {
        const t = m.type >= 0 ? typeSign(cell(r, m.type)) : 0;
        if (t !== 0 && /^[\d$.,\s]+$/.test(cell(r, m.amount).replace(/^\(|\)$/g, ''))) amt = t * Math.abs(amt); // marker column decides the direction
        else if (o.spendingPositive) amt = -amt;
      }
    }
    if (!Number.isFinite(amt) || Math.round(amt * 100) === 0) { out.skipped.push({ line, why: 'No amount' }); return; }
    const cents = Math.round(amt * 100);
    out.rows.push({ date, name, amount: cents, category: cell(r, m.category) || undefined, account: cell(r, m.account) || undefined, notes: cell(r, m.notes) || undefined, tags: cell(r, m.tags) || undefined });
    if (cents < 0) { out.spending += -cents; out.negative++; } else { out.income += cents; out.positive++; }
    if (!out.from || date < out.from) out.from = date;
    if (!out.to || date > out.to) out.to = date;
  });
  return out;
}

/**
 * Do expenses come as positive numbers? Banks usually write purchases as negatives, but card issuers and budgeting apps often
 * do the opposite. The category column helps when there is one: paychecks should be money in.
 */
export function guessSpendingPositive(body: string[][], m: Mapping, hint?: boolean): boolean {
  if (hint !== undefined) return hint;
  if (m.debit >= 0 || m.credit >= 0 || m.amount < 0) return false;
  if (m.type >= 0) {
    const typed = body.slice(0, 200).filter((r) => typeSign(r[m.type] ?? '') !== 0).length;
    if (typed > body.slice(0, 200).length / 2) return false; // the marker column carries the direction
  }
  let incomePos = 0, incomeNeg = 0, pos = 0, neg = 0;
  for (const r of body.slice(0, 500)) {
    const a = parseAmount(r[m.amount] ?? '');
    if (Number.isNaN(a) || a === 0) continue;
    if (a > 0) pos++; else neg++;
    if (m.category >= 0 && /income|paycheck|salary|payroll|deposit|interest|dividend/i.test(r[m.category] ?? '')) { if (a > 0) incomePos++; else incomeNeg++; }
  }
  if (incomePos + incomeNeg >= 2) return incomeNeg > incomePos;
  return pos > neg * 1.6; // mostly positive numbers: those are purchases
}
