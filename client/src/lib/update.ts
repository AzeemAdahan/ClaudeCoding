import { flushEngine } from './api';
import { toast } from './store';

const FLAG = 'ledger-just-updated';

/**
 * Keeps the Home Screen app current. iOS can keep an installed web app alive for days, so we
 * look for a new version every time it comes to the front, and switch over at a quiet moment:
 * never while a sheet is open, and only after everything is saved.
 */
export function keepUpdated(swUrl: string) {
  if (sessionStorage.getItem(FLAG)) { sessionStorage.removeItem(FLAG); setTimeout(() => toast.success('Finance Pro is up to date'), 800); }
  let hadController = Boolean(navigator.serviceWorker.controller);
  let pending = false;

  const busy = () => Boolean(document.querySelector('[role=dialog]')) || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName ?? '');
  const apply = async () => {
    if (!pending || busy()) return;
    pending = false;
    try { await flushEngine(); } catch { /* saving retries on its own */ }
    sessionStorage.setItem(FLAG, '1');
    location.reload();
  };

  let waiter: ReturnType<typeof setInterval> | null = null;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; } // first install, nothing old to replace
    pending = true;
    if (document.visibilityState === 'hidden') apply();
    // iOS can freeze the app before a reload on the way out finishes, so also swap in as soon as
    // nothing is open and no field is being typed in. Until then, keep checking.
    if (!waiter) waiter = setInterval(() => { if (!pending) { clearInterval(waiter!); waiter = null; } else apply(); }, 2000);
    apply();
  });

  navigator.serviceWorker.register(swUrl).then((reg) => {
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check();
      else apply(); // switching away is the least noticeable moment
    });
    setInterval(() => { check(); apply(); }, 30 * 60_000);
  }).catch(() => {});
}
