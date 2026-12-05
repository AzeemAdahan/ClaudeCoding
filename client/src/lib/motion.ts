import { useEffect, useRef, useState } from 'react';

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** False for one frame after mount (or after `key` changes), so CSS transitions have something to grow from. */
export function useGrow(key: unknown = 0): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(false);
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setOn(true)));
    return () => cancelAnimationFrame(r);
  }, [key]);
  return on;
}

/** Horizontal swipe, ignoring mostly vertical drags so scrolling still works. */
export function useSwipe(onLeft: () => void, onRight: () => void) {
  const s = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => { const t = e.touches[0]; s.current = { x: t.clientX, y: t.clientY }; },
    onTouchEnd: (e: React.TouchEvent) => {
      const a = s.current; s.current = null;
      if (!a) return;
      const t = e.changedTouches[0], dx = t.clientX - a.x, dy = t.clientY - a.y;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.6) (dx < 0 ? onLeft : onRight)();
    },
  };
}
