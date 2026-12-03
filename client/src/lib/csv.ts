/** Minimal RFC-4180-ish CSV parser (quotes, escaped quotes, CRLF). */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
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

export function parseDateLoose(s: string): string | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  return null;
}

export interface ImportRow { date: string; name: string; amount: number; category?: string }

/** Guess columns from headers and convert to cents. `expensesPositive` flips the sign for banks that list spending as positive. */
export function toImportRows(table: string[][], expensesPositive: boolean): { rows: ImportRow[]; skipped: number; columns: Record<string, string> } {
  const header = table[0].map((h) => h.trim().toLowerCase());
  const find = (...keys: string[]) => header.findIndex((h) => keys.some((k) => h.includes(k)));
  const iDate = find('date'), iName = find('description', 'name', 'memo', 'payee', 'merchant'), iAmt = header.findIndex((h) => h === 'amount' || h.includes('amount'));
  const iDebit = find('debit', 'withdrawal'), iCredit = find('credit', 'deposit'), iCat = find('category');
  const rows: ImportRow[] = []; let skipped = 0;
  const num = (s: string) => { const v = Number(String(s).replace(/[^0-9.\-()]/g, '').replace(/^\((.*)\)$/, '-$1')); return Number.isFinite(v) ? v : NaN; };
  for (const r of table.slice(1)) {
    const date = iDate >= 0 ? parseDateLoose(r[iDate] ?? '') : null;
    const name = (iName >= 0 ? r[iName] : '')?.trim();
    let amt = NaN;
    if (iAmt >= 0 && (r[iAmt] ?? '').trim() !== '') { amt = num(r[iAmt]); if (expensesPositive) amt = -amt; }
    else if (iDebit >= 0 || iCredit >= 0) {
      const d = iDebit >= 0 ? num(r[iDebit] || '0') : 0, c = iCredit >= 0 ? num(r[iCredit] || '0') : 0;
      amt = (Number.isNaN(c) ? 0 : Math.abs(c)) - (Number.isNaN(d) ? 0 : Math.abs(d));
    }
    if (!date || !name || !Number.isFinite(amt) || Math.round(amt * 100) === 0) { skipped++; continue; }
    rows.push({ date, name: name.slice(0, 160), amount: Math.round(amt * 100), category: iCat >= 0 ? r[iCat]?.trim() || undefined : undefined });
  }
  return { rows, skipped, columns: { date: header[iDate] ?? '—', description: header[iName] ?? '—', amount: header[iAmt] ?? (iDebit >= 0 ? `${header[iDebit]} / ${header[iCredit] ?? ''}` : '—') } };
}
