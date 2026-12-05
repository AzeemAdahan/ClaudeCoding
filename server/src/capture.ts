/**
 * Turn the text of a bank alert (SMS, email, notification) into a transaction.
 * iOS apps can't read other apps' notifications, so this is fed by Apple Shortcuts automations
 * (Wallet "Transaction" trigger, or "Message contains") that POST the text to /api/capture.
 */
export interface Parsed { merchant: string | null; amount: number | null; income: boolean; card: string | null; date: string | null }

const AMOUNT = /(?:USD|US\$|\$)\s?(-?[0-9][0-9,]*(?:\.[0-9]{1,2})?)|(-?[0-9][0-9,]*\.[0-9]{2})\s?(?:USD|dollars)/i;
const CARD = /(?:ending(?:\s+in)?|ends(?:\s+in)?|card\s+x{0,4}|x{2,}|\*{2,}|…)\s*(\d{4})\b/i;
const INCOME = /\b(deposit(?:ed)?|received|credited|paid you|payment from|direct dep|refund(?:ed)?|sent you)\b/i;
// "at STARBUCKS", "with STARBUCKS", "to Joe's Pizza", "from ACME PAYROLL" up to a natural stopper.
const MERCHANT = /\b(?:at|with|to|from|@)\s+([A-Za-z0-9][A-Za-z0-9&'’.*#\- /]{1,40}?)(?=\s+(?:on|for|using|via|was|has|is|ending|card|approved|declined|charged|today)\b|\.(?=\s|$)|[,;!\n]|$)/;

export function toCents(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : null;
  if (typeof v !== 'string') return null;
  const m = v.replace(/[,\s]/g, '').match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const ymd = (d: Date) => iso(d.getFullYear(), d.getMonth() + 1, d.getDate());

/** Find a date in alert text. Understands 2026-12-04, 12/04/2026, 12/04, "Dec 4", "December 4, 2026", Today, Yesterday. `now` is injectable for tests. */
export function findDate(text: string, now = new Date()): string | null {
  const t = text.toLowerCase();
  let m = t.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) {
    const y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : now.getFullYear();
    return iso(y, +m[1], +m[2]);
  }
  m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b/);
  if (m) {
    const mo = MONTHS.indexOf(m[1]) + 1, d = +m[2];
    let y = m[3] ? +m[3] : now.getFullYear();
    // "Dec 28" seen in early January means last year
    if (!m[3] && iso(y, mo, d) > ymd(new Date(now.getTime() + 2 * 86400_000))) y -= 1;
    if (d >= 1 && d <= 31) return iso(y, mo, d);
  }
  if (/\byesterday\b/.test(t)) return ymd(new Date(now.getTime() - 86400_000));
  if (/\b(today|just now|now|\d+\s?(?:m|min|mins|h|hr|hrs)\s+ago)\b/.test(t)) return ymd(now);
  return null;
}

// Words that show up on a notification but are never the merchant.
const NOT_MERCHANT = /^(wallet|apple pay|apple card|notification|notifications|transaction|alert|alerts|now|today|yesterday|messages?|mail|purchase|payment|approved|declined|chase|amex|american express|capital one|citi|discover|bank of america|wells fargo|visa|mastercard|debit|credit|card)$/i;

/** When the wording has no "at MERCHANT", fall back to the most merchant-looking line (banner text is usually "Merchant / $amount / Card"). */
function lineMerchant(raw: string): string | null {
  const lines = raw.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (const l of lines) {
    if (AMOUNT.test(l) || /^\d/.test(l) || l.length < 2 || l.length > 40) continue;
    const cleaned = l.replace(/[^A-Za-z0-9&'’.*#\- /]/g, '').trim();
    if (cleaned.length < 2 || !/[A-Za-z]{2}/.test(cleaned) || NOT_MERCHANT.test(cleaned) || findDate(cleaned) && cleaned.length < 12) continue;
    return cleaned;
  }
  return null;
}

export function parseAlert(text: string, now = new Date()): Parsed {
  const t = text.replace(/\s+/g, ' ').trim();
  let a = t.match(AMOUNT);
  // OCR often reads the dollar sign as an S
  if (!a) a = t.match(/\bS(\d{1,3}(?:,\d{3})*\.\d{2})\b/);
  const amount = a ? toCents(a[1] ?? a[2]) : null;
  const m = t.match(MERCHANT);
  const merchant = m ? m[1].trim().replace(/[.\s]+$/, '') : lineMerchant(text);
  const c = t.match(CARD);
  return { merchant, amount, income: INCOME.test(t), card: c ? c[1] : null, date: findDate(t, now) };
}

// ---------- screenshots with more than one transaction ----------

export interface Segment { text: string; merchant: string | null; date: string | null; income: boolean }

const MONEY = /(?:USD|US\$|\$)\s?-?[0-9][0-9,]*(?:\.[0-9]{1,2})?|\bS\d{1,3}(?:,\d{3})*\.\d{2}\b|-?\b[0-9][0-9,]*\.[0-9]{2}\b/;
const NOT_A_PURCHASE = /\b(balance|available|total|credit limit|statement|minimum|due|apr|rewards?|points|cash back|savings)\b/i;
const DATE_ONLY = /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+)?(?:today|yesterday|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+20\d{2})?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|20\d{2}-\d{2}-\d{2})$/i;
const CARD_WORDS = /\b(amex|american express|chase|visa|mastercard|discover|citi|capital one|apple card|wallet|debit|credit card|card ending|ending in|checking|savings)\b/i;

const residue = (line: string) => line
  .replace(new RegExp(MONEY.source, 'gi'), ' ')
  .replace(/[+•·|>›»]+/g, ' ')
  .replace(/(?:ending(?:\s+in)?|ends(?:\s+in)?|card\s+x{0,4}|x{2,}|\*{2,}|…|•+)\s*\d{4}\b/gi, ' ')
  .replace(/\b(?:today|yesterday|just now|now|\d+\s?(?:m|min|mins|h|hr|hrs)\s+ago)\b/gi, ' ')
  .replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+20\d{2})?\b/gi, ' ')
  .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
  .replace(/[^A-Za-z0-9&'’.*#\- /]/g, ' ')
  .replace(/\s+/g, ' ').replace(/^[\s\-–]+|[\s\-–]+$/g, '');

/** A short name beside the amount ("Blue Cafe  -$8.40"), as opposed to a sentence ("You made a $31 transaction with X"). */
const nameOnly = (r: string) => r.length <= 34 && r.split(' ').length <= 5 && !/\b(made|charged?|was|were|used|purchase|transaction|payment|spent|you|your)\b/i.test(r);

function merchantLike(s: string, known: string[]) {
  if (s.length < 2 || !/[A-Za-z]{2}/.test(s) || NOT_MERCHANT.test(s) || NOT_A_PURCHASE.test(s)) return false;
  const n = s.toLowerCase();
  if (known.some((k) => k.length >= 3 && (n === k || n.includes(k)))) return false;
  return !(CARD_WORDS.test(s) && s.split(' ').length <= 4);
}

/**
 * Split the text of one screenshot into its separate transactions. A bank's activity list, a Wallet
 * "Latest Transactions" list and a stack of notification banners all work. One amount means one
 * transaction, which is the same as the old behaviour. `known` holds lowercase names of the user's
 * cards so a line like "Amex Gold" is never mistaken for a merchant.
 */
export function splitTransactions(text: string, now = new Date(), known: string[] = []): Segment[] {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
  const isAnchor = (l: string) => MONEY.test(l) && !NOT_A_PURCHASE.test(l);
  const anchors = lines.map((l, i) => (isAnchor(l) ? i : -1)).filter((i) => i >= 0);
  if (anchors.length <= 1) return [{ text, merchant: null, date: null, income: false }];

  // "Merchant  -$12.00" rows carry the merchant on the amount line. Banners put it on an earlier line.
  const rowLayout = anchors.filter((i) => { const r = residue(lines[i]); return merchantLike(r, known) && nameOnly(r); }).length >= Math.ceil(anchors.length * 0.6);
  const out: Segment[] = [];
  let header: string | null = null;
  let start = 0;
  const bounds = anchors.map((a, k) => ({ a, next: anchors[k + 1] ?? lines.length }));

  for (const { a, next } of bounds) {
    let block: string[];
    if (rowLayout) {
      // The amount line plus the small print under it, up to the next date heading or amount.
      block = [lines[a]];
      for (let j = a + 1; j < next; j++) {
        if (DATE_ONLY.test(lines[j])) break;
        block.push(lines[j]);
      }
      // A pure date heading above the row sets the date for it and the rows after it.
      for (let j = start; j < a; j++) if (DATE_ONLY.test(lines[j])) header = findDate(lines[j], now);
      start = a + 1;
    } else {
      block = lines.slice(start, a + 1).filter((l) => !DATE_ONLY.test(l) || (header = findDate(l, now), false));
      start = a + 1;
    }
    const joined = block.join(' ');
    const own = rowLayout ? lines[a] : block.join(' ');
    let merchant: string | null = null;
    if (rowLayout) {
      merchant = residue(lines[a]);
    } else {
      const m = joined.replace(/\s+/g, ' ').match(MERCHANT);
      if (m) merchant = m[1].trim().replace(/[.\s]+$/, '');
      else for (let j = block.length - 1; j >= 0 && !merchant; j--) { const r = residue(block[j]); if (merchantLike(r, known)) merchant = r; }
    }
    if (merchant && !merchantLike(merchant, known)) merchant = null;
    out.push({
      text: joined + (/\+\s?\$/.test(own) ? ' deposit' : ''),
      merchant,
      date: findDate(own, now) ?? findDate(joined, now) ?? header,
      income: /\+\s?\$/.test(own) || INCOME.test(joined),
    });
  }
  return out;
}
