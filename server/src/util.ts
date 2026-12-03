import type { Request, Response, NextFunction } from 'express';
import { z, type ZodType } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export function parse<T extends ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const issue = r.error.issues[0];
    const where = issue?.path?.length ? `${issue.path.join('.')}: ` : '';
    throw new HttpError(400, `${where}${issue?.message ?? 'Invalid input'}`);
  }
  return r.data;
}

export const id = (v: unknown): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Invalid id');
  return n;
};

// ---------- dates (all dates are local calendar dates, "YYYY-MM-DD") ----------
const pad = (n: number) => String(n).padStart(2, '0');
export const fmtDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const today = () => fmtDate(new Date());
export const addDays = (s: string, n: number) => {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return fmtDate(d);
};
export function addMonths(s: string, n: number, anchorDay?: number): string {
  const d = parseDate(s);
  const day = anchorDay ?? d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(day, last));
  return fmtDate(t);
}
export const monthKey = (s: string) => s.slice(0, 7);
export const monthStart = (s: string) => s.slice(0, 7) + '-01';
export const monthEnd = (s: string) => {
  const d = parseDate(monthStart(s));
  return fmtDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
};
export const diffDays = (a: string, b: string) => Math.round((parseDate(a).getTime() - parseDate(b).getTime()) / 86400000);

export type RangeKey = 'this_month' | 'last_month' | 'last_30' | 'last_90' | 'last_6m' | 'ytd' | 'last_12m' | 'all';
export const RANGE_KEYS: RangeKey[] = ['this_month', 'last_month', 'last_30', 'last_90', 'last_6m', 'ytd', 'last_12m', 'all'];

export function resolveRange(key: string | undefined, now = today(), from?: string, to?: string): { from: string; to: string; key: string } {
  if (from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to)) return { from, to, key: 'custom' };
  const k = (RANGE_KEYS as string[]).includes(key || '') ? (key as RangeKey) : 'this_month';
  switch (k) {
    case 'this_month': return { from: monthStart(now), to: monthEnd(now), key: k };
    case 'last_month': { const p = addMonths(monthStart(now), -1); return { from: p, to: monthEnd(p), key: k }; }
    case 'last_30': return { from: addDays(now, -29), to: now, key: k };
    case 'last_90': return { from: addDays(now, -89), to: now, key: k };
    case 'last_6m': return { from: addMonths(monthStart(now), -5), to: monthEnd(now), key: k };
    case 'ytd': return { from: `${now.slice(0, 4)}-01-01`, to: now, key: k };
    case 'last_12m': return { from: addMonths(monthStart(now), -11), to: monthEnd(now), key: k };
    case 'all': return { from: '1970-01-01', to: monthEnd(now), key: k };
  }
}

/** Same-length window immediately before [from, to]. */
export function previousRange(from: string, to: string) {
  const len = diffDays(to, from) + 1;
  return { from: addDays(from, -len), to: addDays(from, -1) };
}

export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let cur = monthStart(from);
  const end = monthStart(to);
  while (cur <= end) {
    out.push(monthKey(cur));
    cur = addMonths(cur, 1, 1);
  }
  return out;
}

export const asyncRoute = (fn: (req: Request, res: Response, next: NextFunction) => unknown) => fn;

export const dollarsToCents = (n: number) => Math.round(n * 100);
