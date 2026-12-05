/**
 * Turn the text of a bank alert (SMS, email, notification) into a transaction.
 * iOS apps can't read other apps' notifications, so this is fed by Apple Shortcuts automations
 * (Wallet "Transaction" trigger, or "Message contains") that POST the text to /api/capture.
 */
export interface Parsed { merchant: string | null; amount: number | null; income: boolean; card: string | null }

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

export function parseAlert(text: string): Parsed {
  const t = text.replace(/\s+/g, ' ').trim();
  const a = t.match(AMOUNT);
  const amount = a ? toCents(a[1] ?? a[2]) : null;
  const m = t.match(MERCHANT);
  const merchant = m ? m[1].trim().replace(/[.\s]+$/, '') : null;
  const c = t.match(CARD);
  return { merchant, amount, income: INCOME.test(t), card: c ? c[1] : null };
}
