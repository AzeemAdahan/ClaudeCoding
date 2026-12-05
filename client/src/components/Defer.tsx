import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Holds off building something heavy (a chart, mostly) until it is about to scroll into view.
 * Phones then only pay for what is on screen, and the rest is built as you scroll toward it.
 */
export function Defer({ children, eager, minHeight = 180 }: { children: ReactNode; eager?: boolean; minHeight?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(Boolean(eager) || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (show || !ref.current) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setShow(true); io.disconnect(); } }, { rootMargin: '500px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [show]);
  if (show) return <>{children}</>;
  return <div ref={ref} style={{ minHeight }} aria-busy="true" />;
}
