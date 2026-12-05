let currency = 'USD';
export const setCurrency = (c: string) => { currency = c || 'USD'; };

const symCache = new Map<string, string>();
export const currencySymbol = () => {
  if (!symCache.has(currency)) symCache.set(currency, new Intl.NumberFormat('en-US', { style: 'currency', currency }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? '$');
  return symCache.get(currency)!;
};

/** Building an Intl formatter is slow on phones, and dates are drawn hundreds of times a screen. Build each kind once. */
const dtfCache = new Map<string, Intl.DateTimeFormat>();
export const dtf = (opts: Intl.DateTimeFormatOptions) => {
  const k = JSON.stringify(opts);
  let f = dtfCache.get(k);
  if (!f) { f = new Intl.DateTimeFormat('en-US', opts); dtfCache.set(k, f); }
  return f;
};
/** Format a date (Date or YYYY-MM-DD) with a cached formatter. */
export const fmtD = (d: Date | string, opts: Intl.DateTimeFormatOptions) => dtf(opts).format(typeof d === 'string' ? parseISO(d) : d);

const cache = new Map<string, Intl.NumberFormat>();
const nf = (key: string, opts: Intl.NumberFormatOptions) => {
  const k = currency + key;
  if (!cache.has(k)) cache.set(k, new Intl.NumberFormat('en-US', { style: 'currency', currency, ...opts }));
  return cache.get(k)!;
};

/** cents -> "$1,234.56" */
export function money(cents: number, o: { sign?: boolean; whole?: boolean; compact?: boolean } = {}): string {
  const v = cents / 100;
  const abs = Math.abs(v);
  let s: string;
  if (o.compact && abs >= 10000) s = nf('c', { notation: 'compact', maximumFractionDigits: 1 }).format(abs);
  else if (o.whole) s = nf('w', { maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(abs);
  else s = nf('d', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(abs);
  if (v < 0 && Math.round(abs * 100) > 0) return '−' + s;
  if (o.sign && v > 0) return '+' + s;
  return s;
}
export const moneyWhole = (cents: number, sign = false) => money(cents, { whole: true, sign });

export const pct = (n: number, digits = 0) => `${(n * 100).toFixed(digits)}%`;
export const toCents = (dollars: string | number): number => Math.round(Number(String(dollars).replace(/[^0-9.\-]/g, '')) * 100);
export const fromCents = (c: number) => (c / 100).toFixed(2);

export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const parseISO = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDaysISO = (s: string, n: number) => { const d = parseISO(s); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const daysBetween = (a: string, b: string) => Math.round((parseISO(a).getTime() - parseISO(b).getTime()) / 86400000);

export function fmtDate(s: string, o: { year?: boolean; weekday?: boolean } = {}): string {
  return dtf({ month: 'short', day: 'numeric', ...(o.year ? { year: 'numeric' } : {}), ...(o.weekday ? { weekday: 'short' } : {}) }).format(parseISO(s));
}
export function fmtMonth(m: string, long = false): string {
  const [y, mo] = m.split('-').map(Number);
  return dtf(long ? { month: 'long', year: 'numeric' } : { month: 'short' }).format(new Date(y, mo - 1, 1));
}
export function relDay(s: string): string {
  const diff = daysBetween(s, todayISO());
  if (diff === 0) return 'Today';
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  if (diff > 1 && diff < 7) return dtf({ weekday: 'long' }).format(parseISO(s));
  return fmtDate(s, { weekday: true, year: parseISO(s).getFullYear() !== new Date().getFullYear() });
}
export function dueIn(s: string): string {
  const d = daysBetween(s, todayISO());
  if (d < 0) return `${-d}d overdue`;
  if (d === 0) return 'Due today';
  if (d === 1) return 'Tomorrow';
  return `in ${d} days`;
}
export function timeAgo(iso: string | null): string {
  if (!iso) return 'never';
  const t = new Date(iso.replace(' ', 'T') + 'Z').getTime();
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
}

export const FREQ_LABEL: Record<string, string> = { weekly: 'Weekly', biweekly: 'Every 2 weeks', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' };
export const RANGES: { key: string; label: string }[] = [
  { key: 'this_month', label: 'This month' }, { key: 'last_month', label: 'Last month' }, { key: 'last_30', label: 'Last 30 days' },
  { key: 'last_90', label: 'Last 90 days' }, { key: 'last_6m', label: 'Last 6 months' }, { key: 'ytd', label: 'Year to date' },
  { key: 'last_12m', label: 'Last 12 months' }, { key: 'all', label: 'All time' },
];
export const rangeLabel = (k: string) => RANGES.find((r) => r.key === k)?.label ?? k;
export const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';

/** Client-side mirror of the server's range presets, for screens that filter by explicit dates. */
export function rangeDates(key: string): { from?: string; to?: string } {
  const now = todayISO();
  const d = parseISO(now);
  const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const mStart = (off: number) => new Date(d.getFullYear(), d.getMonth() + off, 1);
  const mEnd = (off: number) => new Date(d.getFullYear(), d.getMonth() + off + 1, 0);
  switch (key) {
    case 'this_month': return { from: iso(mStart(0)), to: iso(mEnd(0)) };
    case 'last_month': return { from: iso(mStart(-1)), to: iso(mEnd(-1)) };
    case 'last_30': return { from: addDaysISO(now, -29), to: now };
    case 'last_90': return { from: addDaysISO(now, -89), to: now };
    case 'last_6m': return { from: iso(mStart(-5)), to: iso(mEnd(0)) };
    case 'ytd': return { from: `${d.getFullYear()}-01-01`, to: now };
    case 'last_12m': return { from: iso(mStart(-11)), to: iso(mEnd(0)) };
    default: return {};
  }
}

/** How worried a budget bar should look. */
export function budgetTone(spent: number, amount: number): 'neg' | 'warn' | 'brand' {
  const r = amount ? spent / amount : 0;
  return r >= 1 ? 'neg' : r >= 0.85 ? 'warn' : 'brand';
}
