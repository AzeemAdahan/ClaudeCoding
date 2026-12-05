import { useRef, useState } from 'react';
import { Camera, Loader2, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { prepareReceipt } from '../lib/images';
import { useAction, useApi } from '../lib/hooks';
import { toast } from '../lib/store';
import { Button, Modal } from './ui';

interface Thumb { id: number; mime: string; thumb: string }

/** Pictures of the receipt for one transaction. Choosing a photo shrinks it first, then stores it with the purchase. */
export function Receipts({ txId }: { txId: number }) {
  const { data, refetch } = useApi<Thumb[]>(`/receipts/tx/${txId}`);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<{ id: number; data?: string } | null>(null);
  const list = data ?? [];

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of [...files].slice(0, 6)) {
        const img = await prepareReceipt(f);
        await api.post(`/receipts/tx/${txId}`, img);
      }
      await refetch();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); if (input.current) input.current.value = ''; }
  };
  const open = async (id: number) => {
    setView({ id });
    try { const r = await api.get<{ data: string }>(`/receipts/${id}`); setView({ id, data: r.data }); } catch (e) { toast.error((e as Error).message); setView(null); }
  };
  const del = useAction((id: number) => api.del(`/receipts/${id}`), { success: 'Picture removed', onSuccess: () => { setView(null); refetch(); } });

  return (
    <div>
      <span className="block text-[13px] font-medium mb-1.5">Receipt</span>
      <input ref={input} type="file" accept="image/*" multiple className="sr-only" onChange={(e) => add(e.target.files)} />
      <div className="flex flex-wrap gap-2">
        {list.map((r) => (
          <button key={r.id} onClick={() => open(r.id)} className="press size-16 rounded-xl overflow-hidden border border-line bg-surface-2" aria-label="View receipt"><img src={r.thumb} alt="" className="size-full object-cover" /></button>
        ))}
        {list.length < 6 && (
          <button onClick={() => input.current?.click()} disabled={busy} className="press size-16 rounded-xl border border-dashed border-subtle/60 text-muted grid place-items-center hover:text-ink" aria-label="Add a receipt picture">
            {busy ? <Loader2 size={18} className="animate-spin" /> : <Camera size={20} />}
          </button>
        )}
      </div>
      {list.length === 0 && <p className="text-xs text-muted mt-1.5">Take a photo or pick one from your library. It is shrunk and kept on this device with the purchase.</p>}
      <Modal open={Boolean(view)} onClose={() => setView(null)} title="Receipt" size="lg"
        footer={<><Button variant="ghost" className="text-neg" icon={<Trash2 size={15} />} loading={del.isPending} onClick={() => view && del.mutate(view.id)}>Remove</Button><Button variant="primary" onClick={() => setView(null)} icon={<X size={15} />}>Close</Button></>}>
        {view?.data ? <img src={view.data} alt="Receipt" className="w-full rounded-xl" /> : <div className="grid place-items-center h-48"><Loader2 className="animate-spin text-muted" /></div>}
      </Modal>
    </div>
  );
}
