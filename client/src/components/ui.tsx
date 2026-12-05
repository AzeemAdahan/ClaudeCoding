import { createPortal } from 'react-dom';
import { forwardRef, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import clsx from 'clsx';
import { Check, ChevronDown, Info, Loader2, X, AlertTriangle } from 'lucide-react';
import { Icon } from '../lib/icons';
import { dismiss, useToasts } from '../lib/store';
import { currencySymbol, initials, money } from '../lib/format';

export const cx = clsx;

/* ---------- Buttons ---------- */
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-pill text-on-pill hover:opacity-90 shadow-sm',
  secondary: 'bg-surface text-ink border border-line hover:bg-surface-2 shadow-card',
  ghost: 'text-muted hover:bg-surface-2 hover:text-ink',
  danger: 'bg-neg text-white hover:opacity-90 dark:text-[#1a0b08]',
  soft: 'bg-brand-soft text-brand hover:brightness-95',
};
const SIZE = { sm: 'h-8 px-3.5 text-[13px] gap-1.5 rounded-full', md: 'h-10 px-5 text-sm gap-2 rounded-full', lg: 'h-12 px-6 text-[15px] gap-2.5 rounded-2xl' };

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof SIZE; loading?: boolean; icon?: ReactNode }>(
  ({ variant = 'secondary', size = 'md', loading, icon, className, children, disabled, ...p }, ref) => (
    <button ref={ref} disabled={disabled || loading}
      className={cx('inline-flex items-center justify-center font-medium whitespace-nowrap transition-all duration-150 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none select-none', SIZE[size], VARIANT[variant], className)} {...p}>
      {loading ? <Loader2 className="animate-spin" size={16} /> : icon}
      {children}
    </button>
  ),
);

export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: 'sm' | 'md' }>(
  ({ label, size = 'md', className, children, ...p }, ref) => (
    <button ref={ref} aria-label={label} title={label}
      className={cx('inline-flex items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink transition-colors active:scale-95 disabled:opacity-40', size === 'sm' ? 'size-8' : 'size-9', className)} {...p}>
      {children}
    </button>
  ),
);

/* ---------- Surfaces ---------- */
export function Card({ className, children, pad = true, ...p }: { className?: string; children: ReactNode; pad?: boolean } & React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cx('bg-surface border border-line rounded-card shadow-card', pad && 'p-5', className)} {...p}>{children}</div>;
}

export function SectionTitle({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
        {sub && <p className="text-[13px] text-muted mt-0.5">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-6 anim-up">
      <div>
        <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight">{title}</h1>
        {sub && <p className="text-sm text-muted mt-1">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const TONES = {
  neutral: 'bg-surface-2 text-muted', brand: 'bg-brand-soft text-brand', pos: 'bg-pos-soft text-pos', neg: 'bg-neg-soft text-neg', warn: 'bg-warn-soft text-warn',
};
export function Badge({ tone = 'neutral', children, className }: { tone?: keyof typeof TONES; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium leading-5 whitespace-nowrap', TONES[tone], className)}>{children}</span>;
}

export function CategoryPill({ name, color, icon, onClick, className }: { name?: string | null; color?: string | null; icon?: string | null; onClick?: () => void; className?: string }) {
  const c = color || '#8b95a7';
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag onClick={onClick} className={cx('inline-flex items-center gap-1.5 rounded-full pl-1.5 pr-2.5 py-0.5 text-[12.5px] font-medium max-w-full transition-colors', onClick && 'hover:brightness-95 cursor-pointer', className)}
      style={{ background: `color-mix(in srgb, ${c} 14%, transparent)`, color: `color-mix(in srgb, ${c} 70%, var(--ink))` }}>
      <span className="grid place-items-center size-4 rounded-full shrink-0" style={{ background: c, color: '#fff' }}><Icon name={icon || 'tag'} size={10} strokeWidth={2.4} /></span>
      <span className="truncate">{name || 'Uncategorized'}</span>
    </Tag>
  );
}

export function Avatar({ name, color, size = 36 }: { name: string; color?: string | null; size?: number }) {
  const c = color || '#8b95a7';
  return (
    <span className="grid place-items-center rounded-xl font-semibold shrink-0 select-none" style={{ width: size, height: size, fontSize: size * 0.36, background: `color-mix(in srgb, ${c} 16%, transparent)`, color: `color-mix(in srgb, ${c} 75%, var(--ink))` }}>
      {initials(name)}
    </span>
  );
}

export function Money({ cents, sign, className, whole, tone = true }: { cents: number; sign?: boolean; className?: string; whole?: boolean; tone?: boolean }) {
  return <span className={cx('num', tone && cents > 0 && sign !== false && 'text-pos', className)}>{money(cents, { sign: sign && cents > 0, whole })}</span>;
}

/** Period-over-period change. `good` says which direction is desirable. */
export function Delta({ now, prev, good = 'up', format = 'money' }: { now: number; prev: number | null | undefined; good?: 'up' | 'down'; format?: 'money' | 'percent' }) {
  if (prev == null) return null;
  const diff = now - prev;
  if (format === 'money' ? Math.abs(diff) < 100 : Math.abs(diff) < 0.005) return <span className="text-xs text-subtle">no change</span>;
  const up = diff > 0;
  const ok = (good === 'up') === up;
  const rel = format === 'money' && prev !== 0 ? Math.abs(diff / prev) : null;
  const label = format === 'percent' ? `${(Math.abs(diff) * 100).toFixed(1)} pts` : rel != null && rel < 5 ? `${(rel * 100).toFixed(rel < 0.1 ? 1 : 0)}%` : money(Math.abs(diff), { whole: true, compact: true });
  return (
    <span className={cx('inline-flex items-center gap-0.5 text-xs font-medium', ok ? 'text-pos' : 'text-neg')}>
      <svg width="10" height="10" viewBox="0 0 10 10" className={up ? '' : 'rotate-180'}><path d="M5 1.5 9 7.5H1z" fill="currentColor" /></svg>{label}
    </span>
  );
}

export function Progress({ value, tone = 'brand', color, className, height = 8 }: { value: number; tone?: 'brand' | 'pos' | 'warn' | 'neg'; color?: string; className?: string; height?: number }) {
  const v = Math.max(0, Math.min(1, value));
  const bg = color ?? { brand: 'var(--brand)', pos: 'var(--pos)', warn: '#f2a600', neg: 'var(--neg)' }[tone];
  return (
    <div className={cx('rounded-full bg-surface-2 overflow-hidden', className)} style={{ height }} role="progressbar" aria-valuenow={Math.round(v * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${v * 100}%`, background: bg }} />
    </div>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <div className={cx('skeleton', className)} />;
export const Spinner = ({ size = 18 }: { size?: number }) => <Loader2 className="animate-spin text-muted" size={size} />;

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center py-10 px-4 anim-fade">
      <div className="size-12 rounded-2xl bg-brand-soft text-brand grid place-items-center mb-3">{icon}</div>
      <p className="font-semibold">{title}</p>
      {body && <p className="text-sm text-muted mt-1 max-w-sm">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Callout({ tone = 'info', children, className }: { tone?: 'info' | 'warn' | 'neg'; children: ReactNode; className?: string }) {
  const t = { info: 'bg-brand-soft text-ink border-brand/20', warn: 'bg-warn-soft text-ink border-warn/25', neg: 'bg-neg-soft text-ink border-neg/25' }[tone];
  const I = tone === 'info' ? Info : AlertTriangle;
  return <div className={cx('flex gap-3 rounded-xl border p-3.5 text-sm', t, className)}><I size={18} className={cx('shrink-0 mt-0.5', tone === 'info' ? 'text-brand' : tone === 'warn' ? 'text-warn' : 'text-neg')} /><div className="min-w-0">{children}</div></div>;
}

/* ---------- Form controls ---------- */
const control = 'w-full h-11 rounded-2xl border border-line bg-surface px-3.5 text-sm text-ink placeholder:text-subtle transition-colors hover:border-subtle/60 focus:border-brand focus:outline-none focus:ring-3 focus:ring-brand/15 disabled:opacity-60';

export function Field({ label, hint, error, children, className }: { label?: string; hint?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="block text-[13px] font-medium mb-1.5">{label}</span>}
      {children}
      {error ? <span className="block text-xs text-neg mt-1">{error}</span> : hint ? <span className="block text-xs text-muted mt-1">{hint}</span> : null}
    </label>
  );
}
// autoFocus only where there is a mouse: on a phone it throws the keyboard over a sheet before you asked for it.
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, autoFocus, ...p }, ref) => <input ref={ref} className={cx(control, className)} autoFocus={autoFocus && finePointer()} {...p} />);
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, autoFocus, ...p }, ref) => <textarea ref={ref} className={cx(control, 'h-auto py-2.5 min-h-20', className)} autoFocus={autoFocus && finePointer()} {...p} />);
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { compact?: boolean }>(({ className, children, compact, ...p }, ref) => (
  <div className="relative">
    <select ref={ref} className={cx(control, 'appearance-none pr-9 cursor-pointer', compact && 'h-9 text-[13px] rounded-xl', className)} {...p}>{children}</select>
    <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-subtle pointer-events-none" />
  </div>
));

export function MoneyInput({ value, onChange, className, ...p }: { value: string; onChange: (v: string) => void; className?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <div className="relative">
      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-subtle text-sm pointer-events-none">{currencySymbol()}</span>
      <input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.\-]/g, ''))} className={cx(control, 'pl-8 num', className)} {...p} />
    </div>
  );
}

export function Checkbox({ checked, onChange, label, className }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; className?: string }) {
  return (
    <label className={cx('inline-flex items-center gap-2.5 cursor-pointer select-none text-sm', className)}>
      <span className={cx('size-[18px] rounded-[6px] border grid place-items-center transition-colors shrink-0', checked ? 'bg-brand border-brand text-on-brand' : 'border-subtle/60 bg-surface')}>
        {checked && <Check size={13} strokeWidth={3.2} />}
      </span>
      <input type="checkbox" className="sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={cx('relative inline-flex h-6 w-10 shrink-0 rounded-full transition-colors', checked ? 'bg-brand' : 'bg-subtle/40')}>
      <span className={cx('absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform', checked && 'translate-x-4')} />
    </button>
  );
}

export function Segmented<T extends string>({ value, onChange, options, size = 'md' }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex rounded-xl bg-surface-2 p-0.5 gap-0.5" role="tablist">
      {options.map((o) => (
        <button type="button" key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className={cx('rounded-[10px] font-medium transition-all', size === 'sm' ? 'px-2.5 h-7 text-[12.5px]' : 'px-3.5 h-8 text-[13px]', value === o.value ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const swatches = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647', '#2aa7c9', '#5b7a99', '#c4572b', '#8b95a7'];
  return (
    <div className="flex flex-wrap items-center gap-2">
      {swatches.map((c) => (
        <button type="button" key={c} onClick={() => onChange(c)} aria-label={`Color ${c}`} className="size-7 rounded-full grid place-items-center transition-transform hover:scale-110" style={{ background: c }}>
          {value.toLowerCase() === c && <Check size={14} className="text-white" strokeWidth={3} />}
        </button>
      ))}
      <label className="size-7 rounded-full border border-dashed border-subtle grid place-items-center cursor-pointer text-[10px] text-muted hover:scale-110 transition-transform" title="Custom color">
        +<input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="sr-only" />
      </label>
    </div>
  );
}

/* ---------- Overlays ---------- */
// One lock shared by every open sheet. iOS ignores overflow:hidden on the body, so the page is pinned in place instead,
// which stops the screen behind a sheet from scrolling and leaves the sheet's own list free to scroll.
let locks = 0, savedY = 0;
function useLockScroll(on: boolean) {
  useEffect(() => {
    if (!on) return;
    if (locks++ === 0) {
      savedY = window.scrollY;
      const b = document.body.style;
      b.position = 'fixed'; b.top = `-${savedY}px`; b.left = '0'; b.right = '0'; b.overflow = 'hidden';
    }
    return () => {
      if (--locks === 0) {
        const b = document.body.style;
        b.position = ''; b.top = ''; b.left = ''; b.right = ''; b.overflow = '';
        window.scrollTo(0, savedY);
      }
    };
  }, [on]);
}

// Keep sheets above the iPhone keyboard: --kb is how much of the screen the keyboard covers, --vvh what is left.
if (typeof window !== 'undefined' && window.visualViewport) {
  const vv = window.visualViewport;
  const set = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb', `${kb > 60 ? kb : 0}px`);
    document.documentElement.style.setProperty('--vvh', `${vv.height}px`);
  };
  vv.addEventListener('resize', set); vv.addEventListener('scroll', set); set();
}

/** Desktop gets focus in the first field; on a phone that would throw the keyboard over half the sheet. */
export const finePointer = () => typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;

function useEsc(on: boolean, fn: () => void) {
  useEffect(() => {
    if (!on) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && fn();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [on, fn]);
}

/** Drag the top of a sheet down to dismiss it, like iOS. */
function useDragDismiss(onClose: () => void) {
  const [dy, setDy] = useState(0);
  const start = useRef<number | null>(null), cur = useRef(0);
  return {
    dy,
    handlers: {
      onTouchStart: (e: React.TouchEvent) => { start.current = e.touches[0].clientY; cur.current = 0; },
      onTouchMove: (e: React.TouchEvent) => { if (start.current == null) return; cur.current = Math.max(0, e.touches[0].clientY - start.current); setDy(cur.current); },
      onTouchEnd: () => { const d = cur.current; start.current = null; cur.current = 0; setDy(0); if (d > 90) onClose(); },
    },
  };
}

export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  useLockScroll(open); useEsc(open, onClose);
  const titleId = useId();
  const drag = useDragDismiss(onClose);
  if (!open) return null;
  const w = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' }[size];
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4" style={{ paddingBottom: 'var(--kb, 0px)' }}>
      <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px] anim-fade" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId}
        className={cx('sheet relative w-full bg-surface border border-line rounded-t-[28px] sm:rounded-3xl shadow-2xl anim-sheet flex flex-col overflow-hidden', w)}
        style={{ transform: drag.dy ? `translateY(${drag.dy}px)` : undefined, transition: drag.dy ? 'none' : 'transform .25s cubic-bezier(.2,.7,.2,1)' }}>
        <div className="shrink-0 touch-none" {...drag.handlers}>
          <div className="sm:hidden flex justify-center pt-2"><span className="h-[5px] w-9 rounded-full bg-line" /></div>
          <div className="flex items-start justify-between gap-4 px-5 pt-3 sm:pt-5 pb-3">
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-semibold tracking-tight">{title}</h2>
              {description && <p className="text-sm text-muted mt-0.5">{description}</p>}
            </div>
            <IconButton label="Close" onClick={onClose} size="sm" className="-mr-1 -mt-1 shrink-0 bg-surface-2 rounded-full"><X size={17} /></IconButton>
          </div>
        </div>
        <div className={cx('sheet-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-5', footer ? 'pb-5' : 'pb-safe')}>{children}</div>
        {footer && <div className="shrink-0 px-5 pt-3.5 pb-safe border-t border-line flex justify-end gap-2 bg-surface-2/40">{footer}</div>}
      </div>
    </div>, document.body);
}

export function Drawer({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  useLockScroll(open); useEsc(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50" style={{ paddingBottom: 'var(--kb, 0px)' }}>
      <div className="absolute inset-0 bg-black/40 anim-fade" onClick={onClose} />
      <aside role="dialog" aria-modal="true" aria-label={title} className="absolute right-0 top-0 bottom-[var(--kb,0px)] w-full sm:w-[440px] bg-surface border-l border-line shadow-2xl anim-slide flex flex-col">
        <div className="flex items-center justify-between px-5 border-b border-line shrink-0" style={{ paddingTop: 'env(safe-area-inset-top)', minHeight: 'calc(4rem + env(safe-area-inset-top))' }}>
          <h2 className="font-semibold">{title}</h2>
          <IconButton label="Close" onClick={onClose} className="bg-surface-2 rounded-full"><X size={18} /></IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">{children}</div>
        {footer && <div className="shrink-0 px-5 pt-3.5 pb-safe border-t border-line flex gap-2 justify-between">{footer}</div>}
      </aside>
    </div>, document.body);
}

export function ConfirmModal({ open, onClose, onConfirm, title, body, confirmLabel = 'Confirm', danger, loading }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; body?: ReactNode; confirmLabel?: string; danger?: boolean; loading?: boolean }) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" footer={<><Button onClick={onClose}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>{confirmLabel}</Button></>}>
      <div className="text-sm text-muted">{body}</div>
    </Modal>
  );
}

export interface MenuItem { label: string; icon?: ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean }
/**
 * Row actions behind a "more" button. On a phone it opens as a sheet from the bottom, so it can never
 * run off the screen or hide behind the tab bar. On a computer it is a popover that flips upward
 * when there is no room below.
 */
export function Menu({ trigger, items, align = 'right', label = 'More actions' }: { trigger: ReactNode; items: (MenuItem | 'divider' | null | false)[]; align?: 'left' | 'right'; label?: string }) {
  const [open, setOpen] = useState(false);
  const [pop, setPop] = useState<{ top?: number; bottom?: number; left?: number; right?: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = items.filter(Boolean) as (MenuItem | 'divider')[];
  const phone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 639px)').matches;
  useLockScroll(open && phone());
  useEsc(open, () => setOpen(false));
  useEffect(() => {
    if (!open || phone()) return;
    const close = () => setOpen(false);
    window.addEventListener('scroll', close, true); window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [open]);
  const toggle = () => {
    if (open) { setOpen(false); return; }
    const r = btn.current?.getBoundingClientRect();
    if (r && !phone()) {
      const need = list.length * 38 + 16, below = innerHeight - r.bottom;
      const side = align === 'right' ? { right: Math.max(8, innerWidth - r.right) } : { left: Math.max(8, r.left) };
      setPop(below < need + 12 && r.top > need ? { bottom: innerHeight - r.top + 6, ...side } : { top: r.bottom + 6, ...side });
    }
    setOpen(true);
  };
  const choose = (it: MenuItem) => { setOpen(false); it.onClick(); };
  const sheet = phone();
  return (
    <div className="relative inline-block">
      <button ref={btn} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={toggle} className="inline-flex">{trigger}</button>
      {open && createPortal(
        <div className="fixed inset-0 z-50" onClick={() => setOpen(false)}>
          {sheet && <div className="absolute inset-0 bg-black/45 anim-fade" />}
          <div role="menu" onClick={(e) => e.stopPropagation()}
            className={cx(sheet ? 'absolute inset-x-0 bottom-0 rounded-t-[28px] bg-surface border-t border-line shadow-2xl px-3 pt-2 anim-sheet' : 'absolute min-w-48 rounded-xl border border-line bg-surface shadow-xl p-1 anim-pop')}
            style={sheet ? { paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' } : pop ?? undefined}>
            {sheet && <div className="flex justify-center pb-2"><span className="h-[5px] w-9 rounded-full bg-line" /></div>}
            {list.map((it, i) => it === 'divider' ? <div key={i} className={cx('h-px bg-line', sheet ? 'my-1.5 mx-2' : 'my-1')} /> : (
              <button key={i} role="menuitem" disabled={it.disabled} onClick={() => choose(it)}
                className={cx('w-full flex items-center gap-3 text-left transition-colors disabled:opacity-40', sheet ? 'press rounded-2xl px-4 h-[52px] text-[16px] font-medium active:bg-surface-2' : 'rounded-lg px-2.5 py-2 text-sm', it.danger ? 'text-neg hover:bg-neg-soft' : 'hover:bg-surface-2')}>
                {it.icon}{it.label}
              </button>
            ))}
            {sheet && <button onClick={() => setOpen(false)} className="press mt-1.5 w-full h-[52px] rounded-2xl bg-surface-2 text-[16px] font-semibold">Cancel</button>}
          </div>
        </div>, document.body)}
    </div>
  );
}

export function ToastHost() {
  const toasts = useToasts();
  return createPortal(
    <div className="fixed z-[60] left-1/2 -translate-x-1/2 sm:left-auto sm:right-4 sm:translate-x-0 sm:bottom-4 flex flex-col gap-2 w-[min(92vw,380px)] pointer-events-none" style={{ top: matchMedia('(min-width: 640px)').matches ? undefined : 'calc(env(safe-area-inset-top) + 8px)' }} aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto anim-pop flex items-start gap-3 rounded-2xl border border-line bg-surface/95 backdrop-blur-xl shadow-xl px-4 py-3 text-sm" onClick={() => dismiss(t.id)}>
          <span className={cx('mt-0.5 size-5 rounded-full grid place-items-center shrink-0 text-on-brand', t.kind === 'error' ? 'bg-neg' : t.kind === 'success' ? 'bg-pos' : 'bg-brand')}>
            {t.kind === 'error' ? <X size={12} strokeWidth={3} /> : <Check size={12} strokeWidth={3} />}
          </span>
          <p className="flex-1 min-w-0">{t.text}</p>
          {t.action && <button onClick={(e) => { e.stopPropagation(); dismiss(t.id); t.action!.run(); }} className="press -my-1 h-7 px-3 rounded-full bg-brand text-on-brand text-[13px] font-semibold shrink-0">{t.action.label}</button>}
          <button onClick={() => dismiss(t.id)} className="text-subtle hover:text-ink" aria-label="Dismiss"><X size={16} /></button>
        </div>
      ))}
    </div>, document.body);
}

export function RangeSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { key: string; label: string }[] }) {
  return <Select compact value={value} onChange={(e) => onChange(e.target.value)} className="w-auto min-w-36" aria-label="Date range">{options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</Select>;
}

export { money };
