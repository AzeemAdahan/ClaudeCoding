import type { ReactNode } from 'react';
import { money, moneyWhole } from '../lib/format';

export const AXIS = { tick: { fill: 'var(--subtle)', fontSize: 12 }, tickLine: false, axisLine: false } as const;
export const GRID = { stroke: 'var(--grid)', vertical: false, strokeDasharray: '3 4' } as const;
export const moneyTick = (v: number) => moneyWhole(v * 100).replace('.00', '').replace(/(\d)(,000)$/, '$1k');
export const compactTick = (cents: number) => (Math.abs(cents) >= 100000 ? `${cents < 0 ? '−' : ''}$${(Math.abs(cents) / 100000).toFixed(Math.abs(cents) >= 1000000 ? 0 : 1).replace('.0', '')}k` : money(cents, { whole: true }));

interface Row { label: ReactNode; value: ReactNode; color?: string }
export function TipBox({ title, rows }: { title?: ReactNode; rows: Row[] }) {
  return (
    <div className="rounded-xl border border-line bg-surface shadow-xl px-3 py-2.5 text-[13px] min-w-36 pointer-events-none">
      {title && <p className="font-medium mb-1.5">{title}</p>}
      <div className="space-y-1">
        {rows.map((r, i) => (
          <div key={i} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-2 text-muted">{r.color && <i className="size-2.5 rounded-[3px]" style={{ background: r.color }} />}{r.label}</span>
            <span className="num font-medium">{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: i.dashed ? 'transparent' : i.color, border: i.dashed ? `2px dashed ${i.color}` : undefined }} />{i.label}
        </span>
      ))}
    </div>
  );
}

/** Horizontal bar rows with direct value labels: for merchants, income sources, etc. */
export function BarList({ items, color = 'var(--s1)', empty = 'Nothing to show for this period.' }: { items: { label: string; value: number; sub?: string; color?: string }[]; color?: string; empty?: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="text-sm text-muted py-6 text-center">{empty}</p>;
  return (
    <ul className="space-y-3">
      {items.map((i) => (
        <li key={i.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm mb-1.5">
            <span className="truncate font-medium">{i.label}{i.sub && <span className="text-muted font-normal"> · {i.sub}</span>}</span>
            <span className="num shrink-0">{money(i.value, { whole: true })}</span>
          </div>
          <div className="h-2 rounded-full bg-surface-2 overflow-hidden"><div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${(i.value / max) * 100}%`, background: i.color ?? color }} /></div>
        </li>
      ))}
    </ul>
  );
}
