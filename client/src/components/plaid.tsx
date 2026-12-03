import { useEffect, useState, type ReactNode } from 'react';
import { usePlaidLink } from 'react-plaid-link';
import { toast } from '../lib/store';

/** Mounts only while a Link session is active, and opens Plaid as soon as the script is ready. */
function LinkOpener({ token, received, onSuccess, onExit }: { token: string; received?: string; onSuccess: (publicToken: string) => void; onExit: () => void }) {
  const { open, ready } = usePlaidLink({ token, receivedRedirectUri: received, onSuccess: (pt) => onSuccess(pt), onExit: () => onExit() });
  useEffect(() => { if (ready) open(); }, [ready, open]);
  return null;
}

export type PlaidPurpose = 'signin' | 'connect';
const STORE = 'ledger-plaid-link';

export function usePlaid({ purpose, fetchToken, onSuccess }: { purpose: PlaidPurpose; fetchToken: () => Promise<string>; onSuccess: (publicToken: string) => Promise<void> | void }): { start: () => void; busy: boolean; node: ReactNode } {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);

  const start = async () => {
    setLoading(true);
    try {
      const t = await fetchToken();
      // OAuth banks bounce through the bank's site and back; we need the token again on return.
      sessionStorage.setItem(STORE, JSON.stringify({ token: t, purpose }));
      setToken(t);
    } catch (e) { toast.error((e as Error).message); }
    finally { setLoading(false); }
  };

  const node = token ? (
    <LinkOpener key={token} token={token} onExit={() => setToken(null)}
      onSuccess={async (pt) => {
        setToken(null); setWorking(true);
        try { await onSuccess(pt); sessionStorage.removeItem(STORE); } catch (e) { toast.error((e as Error).message); } finally { setWorking(false); }
      }} />
  ) : null;

  return { start, busy: loading || working || !!token, node };
}

export function pendingOAuth(): { token: string; purpose: PlaidPurpose } | null {
  try { return JSON.parse(sessionStorage.getItem(STORE) || 'null'); } catch { return null; }
}

/** Reopens Link after an OAuth redirect (the URL carries oauth_state_id). */
export function OAuthResume({ onSuccess, onDone }: { onSuccess: (purpose: PlaidPurpose, publicToken: string) => Promise<void>; onDone: () => void }) {
  const saved = pendingOAuth();
  useEffect(() => { if (!saved) onDone(); }, [saved, onDone]);
  if (!saved) return null;
  return (
    <div className="min-h-dvh grid place-items-center text-muted text-sm">
      Finishing connection with your bank…
      <LinkOpener token={saved.token} received={window.location.href} onExit={onDone}
        onSuccess={async (pt) => { try { await onSuccess(saved.purpose, pt); sessionStorage.removeItem(STORE); } catch (e) { toast.error((e as Error).message); } onDone(); }} />
    </div>
  );
}
