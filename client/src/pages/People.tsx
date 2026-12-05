import { useState } from 'react';
import { Check, Plus, Trash2, Users } from 'lucide-react';
import { useApi, useAction } from '../lib/hooks';
import { api } from '../lib/api';
import { fmtDate, fromCents, money, todayISO, toCents } from '../lib/format';
import type { Iou } from '../lib/types';
import { Avatar, Button, Card, ConfirmModal, EmptyState, Field, Input, Modal, MoneyInput, PageHeader, SectionTitle, Segmented, Skeleton } from '../components/ui';

interface IousData { items: Iou[]; summary: { person: string; net: number }[]; owed_to_you: number; you_owe: number }

export function People() {
  const { data, isLoading } = useApi<IousData>('/ious');
  const [edit, setEdit] = useState<Iou | 'new' | null>(null);
  const [del, setDel] = useState<Iou | null>(null);
  const settle = useAction((person: string) => api.post('/ious/settle-person', { person }), { success: 'Settled up' });
  const toggle = useAction((i: Iou) => api.patch(`/ious/${i.id}`, { settled: !i.settled }));
  const remove = useAction((i: Iou) => api.del(`/ious/${i.id}`), { success: 'Deleted', onSuccess: () => setDel(null) });

  return (
    <div className="space-y-5">
      <PageHeader title="Shared and IOUs" sub="Who owes you, and who you owe." actions={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setEdit('new')}>Add IOU</Button>} />
      {isLoading || !data ? <Skeleton className="h-64" /> : data.items.length === 0 ? (
        <EmptyState icon={<Users />} title="Nobody owes anybody" body="Split a dinner or lend a few dollars? Track it here so it does not get awkward." action={<Button variant="primary" onClick={() => setEdit('new')}>Add the first one</Button>} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4">
            <Card><p className="text-[13px] text-muted font-medium">Owed to you</p><p className="text-[26px] font-semibold tracking-tight num mt-1 text-pos">{money(data.owed_to_you, { whole: true })}</p></Card>
            <Card><p className="text-[13px] text-muted font-medium">You owe</p><p className="text-[26px] font-semibold tracking-tight num mt-1">{money(data.you_owe, { whole: true })}</p></Card>
          </div>
          {data.summary.length > 0 && (
            <Card pad={false}>
              <div className="p-5 pb-2"><SectionTitle title="By person" /></div>
              <div className="divide-y divide-line">
                {data.summary.map((p) => (
                  <div key={p.person} className="flex items-center gap-3 px-5 py-3">
                    <Avatar name={p.person} size={40} />
                    <div className="flex-1 min-w-0"><p className="font-medium truncate">{p.person}</p><p className="text-[13px] text-muted">{p.net > 0 ? 'owes you' : 'you owe them'}</p></div>
                    <p className={`font-semibold num ${p.net > 0 ? 'text-pos' : ''}`}>{money(Math.abs(p.net), { whole: false })}</p>
                    <Button size="sm" loading={settle.isPending && settle.variables === p.person} onClick={() => settle.mutate(p.person)}>Settle</Button>
                  </div>
                ))}
              </div>
            </Card>
          )}
          <Card pad={false}>
            <div className="p-5 pb-2"><SectionTitle title="All entries" /></div>
            <div className="divide-y divide-line">
              {data.items.map((i) => (
                <div key={i.id} className={`flex items-center gap-3 px-5 py-3 ${i.settled ? 'opacity-55' : ''}`}>
                  <button onClick={() => toggle.mutate(i)} aria-label={i.settled ? 'Mark unsettled' : 'Mark settled'} className={`size-7 rounded-full border-2 grid place-items-center shrink-0 ${i.settled ? 'bg-brand border-brand text-on-brand' : 'border-line hover:border-brand'}`}>{i.settled ? <Check size={15} strokeWidth={3} /> : null}</button>
                  <button onClick={() => setEdit(i)} className="flex-1 min-w-0 text-left"><p className="font-medium truncate">{i.person}{i.note ? <span className="text-muted font-normal"> · {i.note}</span> : null}</p><p className="text-[13px] text-muted">{fmtDate(i.date, { year: true })}</p></button>
                  <p className={`font-semibold num ${i.amount > 0 ? 'text-pos' : ''}`}>{money(i.amount, { sign: true })}</p>
                  <button onClick={() => setDel(i)} aria-label="Delete" className="text-subtle hover:text-neg p-1"><Trash2 size={16} /></button>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
      {edit && <IouForm iou={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      <ConfirmModal open={!!del} onClose={() => setDel(null)} onConfirm={() => del && remove.mutate(del)} title="Delete this entry?" confirmLabel="Delete" danger loading={remove.isPending} />
    </div>
  );
}

function IouForm({ iou, onClose }: { iou: Iou | null; onClose: () => void }) {
  const [person, setPerson] = useState(iou?.person ?? '');
  const [dir, setDir] = useState<'owes' | 'owe'>(iou && iou.amount < 0 ? 'owe' : 'owes');
  const [amount, setAmount] = useState(iou ? fromCents(Math.abs(iou.amount)) : '');
  const [note, setNote] = useState(iou?.note ?? '');
  const [date, setDate] = useState(iou?.date ?? todayISO());
  const save = useAction(() => {
    const a = Math.abs(toCents(amount || '0'));
    const body = { person: person.trim(), amount: dir === 'owes' ? a : -a, note: note.trim(), date };
    return iou ? api.patch(`/ious/${iou.id}`, body) : api.post('/ious', body);
  }, { success: 'Saved', onSuccess: onClose });
  const ok = person.trim() && toCents(amount || '0') !== 0;
  return (
    <Modal open onClose={onClose} title={iou ? 'Edit IOU' : 'Add IOU'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!ok} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-4">
        <Segmented value={dir} onChange={setDir} options={[{ value: 'owes', label: 'They owe me' }, { value: 'owe', label: 'I owe them' }]} />
        <Field label="Who"><Input value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Alex" maxLength={60} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Amount"><MoneyInput value={amount} onChange={setAmount} placeholder="0.00" /></Field><Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field></div>
        <Field label="What for (optional)"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Dinner split" maxLength={200} /></Field>
      </div>
    </Modal>
  );
}
