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
