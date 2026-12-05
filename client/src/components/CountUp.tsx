import { useLayoutEffect, useRef } from 'react';

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A number that counts to its new value. The ticking writes straight into the text node,
 * so the page around it never re-renders while it animates.
 */
export function CountUp({ value, format, ms = 600, className }: { value: number; format: (n: number) => string; ms?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const from = useRef<number | null>(null);
  const fmt = useRef(format);
  fmt.current = format;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const a = from.current;
    if (a == null || a === value || reduced()) { el.textContent = fmt.current(value); from.current = value; return; }
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms), e = 1 - Math.pow(1 - p, 3);
      const v = Math.round(a + (value - a) * e);
      el.textContent = fmt.current(v);
      from.current = v;
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);

  // Keep the text right if only the format changes (say, the currency).
  useLayoutEffect(() => { if (ref.current && from.current === value) ref.current.textContent = format(value); });

  return <span ref={ref} className={className} />;
}
