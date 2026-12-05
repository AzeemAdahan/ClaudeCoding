import { useEffect, useRef, useState } from 'react';
import { Check, Pencil, Tag, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAction } from '../lib/hooks';
import type { Category, Tx } from '../lib/types';
import { CategoryPicker } from './shared';
import { cx } from './ui';
import { useDeleteTx } from '../lib/undo';
import { buzz } from '../lib/store';

export interface SwipeAction { label: string; icon: React.ReactNode; tone: 'brand' | 'neg' | 'pos'; onClick: () => void }
const W = 76;
const TONE = { brand: 'bg-brand text-white', neg: 'bg-neg text-white', pos: 'bg-pos text-white' } as const;

let closeOthers: (() => void) | null = null;

/** iOS style swipe row: drag left to reveal actions, right for a quick confirm. Vertical scrolling is left alone. */
export function SwipeRow({ children, right = [], left, className }: { children: React.ReactNode; right?: SwipeAction[]; left?: SwipeAction; className?: string }) {
  const [x, setX] = useState(0);
  const [drag, setDrag] = useState(false);
  const cur = useRef(0), rest = useRef(0), start = useRef<{ x: number; y: number } | null>(null), locked = useRef<'h' | 'v' | null>(null), moved = useRef(false), box = useRef<HTMLDivElement>(null);
  const rW = right.length * W, lW = left ? W : 0;
  const settle = (to: number) => { rest.current = to; cur.current = to; setX(to); if (to !== 0) { closeOthers?.(); closeOthers = () => settle(0); } else if (closeOthers) closeOthers = null; };

  useEffect(() => {
    if (x === 0) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) settle(0); };
    document.addEventListener('touchstart', away, { passive: true });
    return () => document.removeEventListener('touchstart', away);
  }, [x]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!right.length && !left) return <div className={className}>{children}</div>;
  return (
    <div ref={box} className={cx('relative overflow-hidden', className)}>
      {left && <div className="absolute inset-y-0 left-0 flex" style={{ width: lW }}><button onClick={() => { settle(0); left.onClick(); }} className={cx('flex-1 flex flex-col items-center justify-center gap-1 text-[12px] font-semibold', TONE[left.tone])}>{left.icon}{left.label}</button></div>}
      {right.length > 0 && <div className="absolute inset-y-0 right-0 flex" style={{ width: rW }}>{right.map((a) => <button key={a.label} onClick={() => { settle(0); a.onClick(); }} className={cx('flex-1 flex flex-col items-center justify-center gap-1 text-[12px] font-semibold', TONE[a.tone])}>{a.icon}{a.label}</button>)}</div>}
      <div className="relative bg-surface" style={{ transform: `translateX(${x}px)`, transition: drag ? 'none' : 'transform .28s cubic-bezier(.2,.7,.2,1)', touchAction: 'pan-y' }}
        onTouchStart={(e) => { e.stopPropagation(); const t = e.touches[0]; start.current = { x: t.clientX, y: t.clientY }; locked.current = null; moved.current = false; }}
        onTouchMove={(e) => {
          e.stopPropagation();
          const s = start.current; if (!s) return;
          const t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
          if (!locked.current) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; locked.current = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'h' : 'v'; if (locked.current === 'h') setDrag(true); }
          if (locked.current !== 'h') return;
          moved.current = true;
          const next = rest.current + dx;
          const full = (box.current?.offsetWidth ?? 360) * 0.92;
          cur.current = Math.max(right.length ? -full : -rW - 18, Math.min(lW + 18, next));
          setX(cur.current);
        }}
        onTouchEnd={(e) => {
          e.stopPropagation();
          start.current = null;
          if (locked.current === 'h') {
            setDrag(false);
            const at = cur.current, w = box.current?.offsetWidth ?? 360;
            const last = right[right.length - 1];
            if (last && at < -w * 0.6) { buzz(); settle(0); last.onClick(); }
            else { const to = at < -rW / 3 && rW ? -rW : at > lW / 2 && lW ? lW : 0; if (to !== 0 && rest.current === 0) buzz(); settle(to); }
            setTimeout(() => { moved.current = false; }, 60);
          }
          locked.current = null;
        }}
        onClickCapture={(e) => { if (moved.current || rest.current !== 0) { e.preventDefault(); e.stopPropagation(); if (rest.current !== 0) settle(0); } }}>
        {children}
      </div>
    </div>
  );
}

/** The actions behind a swiped purchase, with the sheets they open. Shared by the calendar and the list. */
export function useTxSwipe(onEdit?: (t: Tx) => void) {
  const [pick, setPick] = useState<Tx | null>(null);
  const recat = useAction((v: { tx: Tx; cat: Category | null }) => api.patch(`/transactions/${v.tx.id}`, { category_id: v.cat?.id ?? null, apply_to_similar: true }), { success: 'Category updated', onSuccess: () => setPick(null) });
  const remove = useDeleteTx();
  const confirm = useAction((id: number) => api.post('/transactions/bulk', { ids: [id], action: 'confirm' }), { success: 'Confirmed' });
  const props = (t: Tx) => ({
    right: [
      ...(onEdit ? [{ label: 'Edit', icon: <Pencil size={19} />, tone: 'pos' as const, onClick: () => onEdit(t) }] : []),
      { label: 'Category', icon: <Tag size={19} />, tone: 'brand' as const, onClick: () => setPick(t) },
      { label: 'Delete', icon: <Trash2 size={19} />, tone: 'neg' as const, onClick: () => remove.mutate([t.id]) },
    ],
    left: t.needs_review ? { label: 'Confirm', icon: <Check size={19} />, tone: 'pos' as const, onClick: () => confirm.mutate(t.id) } : undefined,
  });
  const modals = (
    <>
      <CategoryPicker open={Boolean(pick)} onClose={() => setPick(null)} title={pick ? `Category for ${pick.merchant}` : ''} allowNone onPick={(c) => pick && recat.mutate({ tx: pick, cat: c })} />
    </>
  );
  return { props, modals };
}
