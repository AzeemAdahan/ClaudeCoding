import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Inbox, Undo2 } from 'lucide-react';
import { api } from '../lib/api';
import { fmtDate, money } from '../lib/format';
import { Button, Card } from '../components/ui';

interface Result { id: number; duplicate?: boolean; merchant: string; amount: number; date: string; account: string; trip?: number | null }

/**
 * Opened by a Shortcut after Apple Pay, like  #/capture?merchant=Blue Bottle&amount=4.50&card=Amex Gold
 * It files the purchase into the review inbox, then the page can be closed.
 */
export function CaptureLink() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [state, setState] = useState<'working' | 'done' | 'error' | 'undone'>('working');
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState('');
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const merchant = sp.get('merchant')?.trim() || undefined;
    const amount = sp.get('amount')?.replace(/[^0-9.\-]/g, '') || undefined;
    const card = sp.get('card')?.trim() || undefined;
    const date = sp.get('date') || undefined;
    const text = sp.get('text') || [merchant, amount && `$${amount}`, card].filter(Boolean).join(' ');
    // A refresh must not file the same purchase twice.
    const key = 'ledger-capture:' + sp.toString();
    if (sessionStorage.getItem(key)) { setState('done'); setErr('This link was already used.'); return; }
    if (!text || text.length < 3) { setState('error'); setErr('The link had no purchase details in it.'); return; }
    api.post<Result>('/transactions/capture', { text, merchant, amount, card, date })
      .then((r) => { sessionStorage.setItem(key, '1'); setRes(r); setState('done'); qc.invalidateQueries(); })
      .catch((e) => { setErr(e.message); setState('error'); });
  }, [sp, qc]);

  const undo = async () => {
    if (!res) return;
    await api.post('/transactions/bulk', { ids: [res.id], action: 'delete' });
    setState('undone'); qc.invalidateQueries();
  };

  return (
    <div className="max-w-md mx-auto pt-10">
      <Card className="text-center py-8">
        {state === 'working' && <p className="text-muted">Saving…</p>}
        {state === 'error' && <><p className="font-semibold">That did not work</p><p className="text-sm text-muted mt-1">{err}</p></>}
        {state === 'undone' && <p className="text-muted">Taken back out.</p>}
        {state === 'done' && (
          <>
            <span className="mx-auto size-12 rounded-full bg-brand-soft text-brand grid place-items-center"><Check size={24} /></span>
            {res ? (
              <>
                <p className="mt-3 text-lg font-semibold">{res.duplicate ? 'Already added' : 'Added'}</p>
                <p className="num text-3xl font-semibold mt-1">{money(Math.abs(res.amount) * 100)}</p>
                <p className="text-muted mt-1">{res.merchant} · {res.account} · {fmtDate(res.date)}</p>
                <p className="text-xs text-subtle mt-1">Waiting in your review inbox.</p>
              </>
            ) : <p className="mt-3 text-muted">{err}</p>}
          </>
        )}
        <div className="mt-6 flex justify-center gap-2">
          {state === 'done' && res && !res.duplicate && <Button icon={<Undo2 size={15} />} onClick={undo}>Undo</Button>}
          <Button variant="primary" icon={<Inbox size={15} />} onClick={() => nav('/transactions?review=1', { replace: true })}>Open review inbox</Button>
        </div>
      </Card>
    </div>
  );
}
