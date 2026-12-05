import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, Check, ChevronRight, ClipboardPaste, Loader2, Pencil, RotateCcw, ScanText, Undo2, X } from 'lucide-react';
import { api, LOCAL } from '../lib/api';
import { closeScan, toast, useShowIncome, useUi } from '../lib/store';
import { fmtDate, money, toCents } from '../lib/format';
import { useAccounts, useAction, useCategories } from '../lib/hooks';
import { Icon } from '../lib/icons';
import { AccountSelect, CategoryPicker } from './shared';
import { readScreenshot } from '../lib/ocr';
import { prepareReceipt } from '../lib/images';
import { Button, Checkbox, Field, Input, Modal, MoneyInput, Textarea, cx } from './ui';

interface Result { ok: boolean; id: number; merchant: string; amount: number; date: string; account: string; account_id?: number; category_id?: number | null; duplicate?: boolean; trip?: number | null; categorized?: boolean; category?: string | null }
interface Job {
  key: number; name: string; thumb?: string; file?: File; state: 'reading' | 'sending' | 'done' | 'failed'; progress: number; label: string;
  text?: string; takenAt?: string; results?: Result[]; skipped?: number; removed?: number[]; error?: string; retrying?: boolean;
}
let seq = 0;
const filesRef = { current: new Map<number, File>() };

/** Upload a screenshot of a bank alert or Wallet banner. The text is read on this device, then the transaction is filed for review. */
export function ScanSheet() {
  const { scan } = useUi();
  const showIncome = useShowIncome();
  const qc = useQueryClient();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [editing, setEditing] = useState<string | null>(null); // `${job}:${id}` of the row being fixed
  const [paste, setPaste] = useState(false);
  const [pasted, setPasted] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [keep, setKeep] = useState(() => localStorage.getItem('ledger-scan-keep') === '1');
  const keepRef = useRef(keep);
  keepRef.current = keep;

  const patch = useCallback((key: number, p: Partial<Job>) => setJobs((l) => l.map((j) => (j.key === key ? { ...j, ...p } : j))), []);
  const refresh = () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' });

  const submit = useCallback(async (key: number, text: string, takenAt?: string) => {
    patch(key, { state: 'sending', label: 'Filing it', error: undefined });
    try {
      const r = await api.post<{ items: Result[]; skipped_income: number }>('/transactions/capture-many', { text, taken_at: takenAt, skip_income: !showIncome });
      patch(key, { state: 'done', results: r.items, skipped: r.skipped_income, removed: [] });
      // One purchase in the picture: keep the picture as its receipt, if you asked for that.
      const fresh = r.items.filter((x) => !x.duplicate);
      const file = filesRef.current.get(key);
      if (keepRef.current && file && fresh.length === 1) {
        try { await api.post(`/receipts/tx/${fresh[0].id}`, await prepareReceipt(file)); } catch { /* the purchase is filed either way */ }
      }
      refresh();
    } catch (e) { patch(key, { state: 'failed', error: (e as Error).message, text }); }
  }, [patch, showIncome]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = useCallback((file: File) => {
    const key = ++seq;
    filesRef.current.set(key, file);
    const takenAt = file.lastModified ? new Date(file.lastModified).toISOString() : undefined;
    setJobs((l) => [{ key, name: file.name || 'Screenshot', thumb: URL.createObjectURL(file), state: 'reading', progress: 0, label: 'Reading the screenshot', takenAt }, ...l]);
    // One at a time keeps a phone responsive
    queue.current = queue.current.then(async () => {
      try {
        const text = await readScreenshot(file, (p, label) => patch(key, { progress: p, label: label === 'recognizing text' ? 'Reading the screenshot' : 'Getting ready' }));
        if (text.length < 4) throw new Error('No readable text. Try a sharper screenshot.');
        await submit(key, text, takenAt);
      } catch (e) { patch(key, { state: 'failed', error: (e as Error).message, text: '' }); }
    });
  }, [patch, submit]);

  const add = (files: FileList | File[] | null) => { if (!files) return; [...files].filter((f) => f.type.startsWith('image/')).slice(0, 12).forEach(run); };

  // Paste an image straight from the clipboard on desktop
  useEffect(() => {
    if (!scan) return;
    const h = (e: ClipboardEvent) => { const fs = [...(e.clipboardData?.files ?? [])]; if (fs.length) { e.preventDefault(); add(fs); } };
    window.addEventListener('paste', h);
    return () => window.removeEventListener('paste', h);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const undo = async (j: Job, ids: number[]) => {
    try { await api.post('/transactions/bulk', { ids, action: 'delete' }); patch(j.key, { removed: [...(j.removed ?? []), ...ids] }); refresh(); } catch (e) { toast.error((e as Error).message); }
  };

  const saved = (j: Job, id: number, p: Partial<Result>) => { patch(j.key, { results: (j.results ?? []).map((r) => (r.id === id ? { ...r, ...p } : r)) }); setEditing(null); refresh(); };
  const close = () => { setEditing(null); jobs.forEach((j) => j.thumb && URL.revokeObjectURL(j.thumb)); setJobs([]); setPaste(false); setPasted(''); closeScan(); };
  const done = jobs.reduce((n, j) => n + (j.results ?? []).filter((r) => !r.duplicate && !j.removed?.includes(r.id)).length, 0);

  return (
    <Modal open={scan} onClose={close} title="Scan a screenshot" description={jobs.length ? undefined : 'Drop in a bank alert, a Wallet banner, or any receipt screenshot. Finance Pro reads every card, amount and date it finds and files them for review.'}
      footer={jobs.length ? <><Button onClick={() => input.current?.click()} icon={<Camera size={15} />}>Add more</Button><Button variant="primary" onClick={close}>{done ? `Done (${done} added)` : 'Close'}</Button></> : undefined}>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      {jobs.length === 0 && (
        <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}
          className="rounded-3xl border-2 border-dashed border-line bg-surface-2/50 p-8 text-center">
          <span className="mx-auto size-14 rounded-full bg-brand-soft text-brand grid place-items-center"><ScanText size={26} /></span>
          <p className="font-semibold mt-4">Choose screenshots</p>
          <p className="text-sm text-muted mt-1">You can pick several at once, or paste one with Ctrl or Cmd V.</p>
          <div className="flex flex-wrap gap-2 justify-center mt-5">
            <Button variant="primary" icon={<Camera size={16} />} onClick={() => input.current?.click()}>Choose from photos</Button>
            <Button icon={<ClipboardPaste size={16} />} onClick={() => setPaste(true)}>Paste text instead</Button>
          </div>
          <div className="mt-5 text-left max-w-xs mx-auto"><Checkbox checked={keep} onChange={(v) => { setKeep(v); localStorage.setItem('ledger-scan-keep', v ? '1' : '0'); }} label={<span className="text-[13px]">Keep the screenshot as the receipt <span className="text-muted">(when it holds one purchase)</span></span>} /></div>
          <p className="text-xs text-subtle mt-4 leading-relaxed">The reading happens on this device. Your screenshot is never uploaded.{LOCAL ? ' Even the text it contains stays on this iPhone.' : ' Only the text it contains goes to your own Finance Pro server.'}</p>
        </div>
      )}

      {paste && jobs.length === 0 && (
        <div className="mt-4 space-y-3">
          <Textarea value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Chase: You made a $12.34 transaction with STARBUCKS" rows={4} autoFocus />
          <Button variant="primary" disabled={pasted.trim().length < 4} onClick={() => { const key = ++seq; setJobs([{ key, name: 'Pasted text', state: 'sending', progress: 1, label: 'Filing it' }]); submit(key, pasted); }}>Add it</Button>
        </div>
      )}

      {jobs.length > 0 && (
        <ul className="space-y-2.5">
          {jobs.map((j) => (
            <li key={j.key} className="rounded-2xl border border-line p-3">
              <div className="flex items-center gap-3">
                {j.thumb ? <img src={j.thumb} alt="" className="size-12 rounded-xl object-cover bg-surface-2 shrink-0" /> : <span className="size-12 rounded-xl bg-surface-2 shrink-0 grid place-items-center text-muted"><ClipboardPaste size={18} /></span>}
                <div className="min-w-0 flex-1">
                  {j.state === 'done' ? (
                    <>
                      <p className="font-medium flex items-center gap-1.5"><Check size={15} className="text-pos shrink-0" />{(j.results?.length ?? 0) === 1 ? 'Found 1 transaction' : `Found ${j.results?.length ?? 0} transactions`}</p>
                      <p className="text-[13px] text-muted">{[j.skipped ? `${j.skipped} deposit${j.skipped === 1 ? '' : 's'} skipped` : '', 'In your review inbox'].filter(Boolean).join(' · ')}</p>
                    </>
                  ) : j.state === 'failed' ? (
                    <><p className="font-medium text-neg flex items-center gap-1.5"><X size={15} />Could not file it</p><p className="text-[13px] text-muted">{j.error}</p></>
                  ) : (
                    <>
                      <p className="font-medium flex items-center gap-2"><Loader2 size={15} className="animate-spin text-muted" />{j.label}</p>
                      <div className="mt-1.5 h-1.5 rounded-full bg-surface-2 overflow-hidden"><div className="h-full bg-brand transition-[width]" style={{ width: `${Math.round((j.state === 'sending' ? 1 : j.progress) * 100)}%` }} /></div>
                    </>
                  )}
                </div>
                {j.state === 'done' && (j.results ?? []).some((r) => !r.duplicate && !j.removed?.includes(r.id)) && (j.results?.length ?? 0) > 1 && (
                  <button onClick={() => undo(j, (j.results ?? []).filter((r) => !r.duplicate && !j.removed?.includes(r.id)).map((r) => r.id))} className="text-[13px] text-muted hover:text-ink px-2 py-1 font-medium">Undo all</button>
                )}
              </div>
              {j.state === 'done' && (j.results?.length ?? 0) > 0 && (
                <ul className="mt-3 divide-y divide-line rounded-xl bg-surface-2/60 overflow-hidden">
                  {(j.results ?? []).map((r, i) => {
                    const gone = j.removed?.includes(r.id);
                    const open = editing === `${j.key}:${r.id}`;
                    const can = !gone && !r.duplicate;
                    return (
                      <li key={r.id + '-' + i} className={cx(gone && 'opacity-45')}>
                        <div className="flex items-center gap-2 px-3 py-2.5">
                          <button type="button" disabled={!can} onClick={() => setEditing(open ? null : `${j.key}:${r.id}`)} className="min-w-0 flex-1 text-left press" aria-label={can ? `Edit ${r.merchant}` : undefined} aria-expanded={can ? open : undefined}>
                            <p className="text-sm font-medium truncate">{r.merchant}</p>
                            <p className="text-xs text-muted truncate">{gone ? 'Removed' : r.duplicate ? 'Already added, skipped' : <><span className="text-ink font-medium">{r.account}</span>{` · ${fmtDate(r.date)} · ${r.category ?? 'No category yet'}${r.trip ? ' · on your trip' : ''}`}</>}</p>
                          </button>
                          <span className="num text-sm font-semibold shrink-0">{money(Math.round(r.amount * 100), { sign: true })}</span>
                          {can && <button type="button" onClick={() => setEditing(open ? null : `${j.key}:${r.id}`)} className={cx('size-8 rounded-full grid place-items-center shrink-0 press', open ? 'bg-pill text-on-pill' : 'bg-surface text-muted')} aria-label={`Edit ${r.merchant}`}><Pencil size={14} /></button>}
                          {can && <button type="button" onClick={() => undo(j, [r.id])} className="text-muted hover:text-ink p-1.5 -mr-1" aria-label={`Remove ${r.merchant}`}><Undo2 size={15} /></button>}
                        </div>
                        {open && <ResultEditor r={r} onClose={() => setEditing(null)} onSaved={(p) => saved(j, r.id, p)} />}
                      </li>
                    );
                  })}
                </ul>
              )}
              {j.state === 'failed' && (
                <div className="mt-3 space-y-2">
                  <Textarea value={j.text ?? ''} onChange={(e) => patch(j.key, { text: e.target.value })} rows={3} placeholder="Type or paste the alert text, for example: $12.34 at Starbucks" />
                  <Button size="sm" icon={<RotateCcw size={14} />} loading={j.retrying} disabled={(j.text ?? '').trim().length < 4} onClick={() => submit(j.key, j.text ?? '', j.takenAt)}>Try again with this text</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/** Fix what the scan got wrong: the card, merchant, amount, date or category. */
function ResultEditor({ r, onClose, onSaved }: { r: Result; onClose: () => void; onSaved: (p: Partial<Result>) => void }) {
  const { data: accts } = useAccounts();
  const { data: cats } = useCategories();
  const [merchant, setMerchant] = useState(r.merchant);
  const [amount, setAmount] = useState(Math.abs(r.amount).toFixed(2));
  const [date, setDate] = useState(r.date);
  const [account, setAccount] = useState<number | ''>(r.account_id ?? '');
  const [cat, setCat] = useState<number | null>(r.category_id ?? null);
  const [picker, setPicker] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = setTimeout(() => box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60); return () => clearTimeout(t); }, []);
  const income = r.amount > 0;
  const cents = Math.abs(toCents(amount || '0'));
  const chosen = cats?.find((c) => c.id === cat);
  const save = useAction(async () => {
    const body: Record<string, unknown> = { merchant: merchant.trim(), name: merchant.trim(), amount: income ? cents : -cents, date, account_id: account };
    if (cat !== (r.category_id ?? null)) body.category_id = cat;
    await api.patch(`/transactions/${r.id}`, body);
  }, {
    success: 'Updated',
    onSuccess: () => onSaved({
      merchant: merchant.trim(), amount: (income ? cents : -cents) / 100, date,
      account: accts?.accounts.find((a) => a.id === account)?.name ?? r.account, account_id: account === '' ? r.account_id : account,
      category_id: cat, category: chosen?.name ?? null, categorized: cat != null,
    }),
  });
  const ok = merchant.trim().length > 0 && cents > 0 && account !== '' && /^\d{4}-\d{2}-\d{2}$/.test(date);
  return (
    <div ref={box} className="px-3 pb-3 pt-2 space-y-2.5 bg-surface border-t border-line">
      <Field label="Card or account"><AccountSelect value={account} onChange={setAccount} manualOnly /></Field>
      <Field label="Where"><Input value={merchant} onChange={(e) => setMerchant(e.target.value)} maxLength={80} /></Field>
      <div className="grid grid-cols-[5fr_6fr] gap-3">
        <Field label="Amount"><MoneyInput value={amount} onChange={setAmount} /></Field>
        <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <Field label="Category">
        <button type="button" onClick={() => setPicker(true)} className="press w-full h-11 rounded-xl border border-line bg-surface px-3 flex items-center gap-2.5 text-left text-sm">
          {chosen ? <><span className="size-7 rounded-full grid place-items-center text-white shrink-0" style={{ background: chosen.color }}><Icon name={chosen.icon} size={14} /></span><span className="font-medium flex-1 truncate">{chosen.name}</span></> : <span className="text-subtle flex-1">No category yet</span>}
          <ChevronRight size={16} className="text-subtle shrink-0" />
        </button>
      </Field>
      <div className="flex justify-end gap-2 pt-1">
        <Button size="sm" onClick={onClose}>Cancel</Button>
        <Button size="sm" variant="primary" icon={<Check size={14} />} loading={save.isPending} disabled={!ok} onClick={() => save.mutate()}>Save changes</Button>
      </div>
      <CategoryPicker open={picker} onClose={() => setPicker(false)} value={cat} allowNone first={income ? 'income' : 'expense'} onPick={(c) => { setCat(c?.id ?? null); setPicker(false); }} />
    </div>
  );
}
