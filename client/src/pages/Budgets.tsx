import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, PiggyBank, Plus, X } from 'lucide-react';
import { api } from '../lib/api';
import { useAction, useBudgets } from '../lib/hooks';
import { fmtMonth, fromCents, money, toCents } from '../lib/format';
import { CategorySelect } from '../components/shared';
import { Button, Card, EmptyState, Field, IconButton, Modal, MoneyInput, PageHeader, Progress, SectionTitle, Skeleton, cx } from '../components/ui';
import { Icon } from '../lib/icons';
import { budgetTone } from '../widgets/widgets';

const shift = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

export function Budgets() {
  const [month, setMonth] = useState(thisMonth());
  const { data } = useBudgets(month);
  const [modal, setModal] = useState<{ category_id: number | null; amount: string; locked: boolean } | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const save = useAction((v: { category_id: number; amount: number }) => api.put('/budgets', v), { success: 'Budget saved', onSuccess: () => { setModal(null); setEditing(null); } });
  const del = useAction((id: number) => api.del(`/budgets/${id}`), { success: 'Budget removed' });
  const current = month === thisMonth();
  const pctUsed = data && data.totals.budgeted ? data.totals.spent / data.totals.budgeted : 0;
  const daysInMonth = (() => { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); })();
  const dayOfMonth = current ? new Date().getDate() : daysInMonth;
  useEffect(() => { setEditing(null); }, [month]);

  const hasBudget = new Set(data?.items.map((i) => i.category_id));
  return (
    <div>
      <PageHeader title="Budgets" sub="Monthly limits for the categories you care about."
        actions={<>
          <div className="inline-flex items-center rounded-xl border border-line bg-surface shadow-card">
            <IconButton label="Previous month" onClick={() => setMonth(shift(month, -1))}><ChevronLeft size={18} /></IconButton>
            <span className="px-2 text-sm font-medium w-32 text-center">{fmtMonth(month, true)}</span>
            <IconButton label="Next month" onClick={() => setMonth(shift(month, 1))} disabled={current}><ChevronRight size={18} /></IconButton>
          </div>
          <Button variant="primary" size="sm" icon={<Plus size={15} />} onClick={() => setModal({ category_id: null, amount: '', locked: false })}>Add budget</Button>
        </>} />

      {!data ? <Skeleton className="h-96" /> : (
        <>
          {data.items.length > 0 && (
            <Card className="mb-6 anim-up">
              <div className="grid sm:grid-cols-3 gap-6">
                <div><p className="text-[13px] text-muted">Spent</p><p className="text-3xl font-semibold tracking-tight num mt-1">{money(data.totals.spent, { whole: true })}</p><p className="text-[13px] text-muted mt-0.5">of {money(data.totals.budgeted, { whole: true })} budgeted</p></div>
                <div><p className="text-[13px] text-muted">{data.totals.budgeted - data.totals.spent >= 0 ? 'Left to spend' : 'Over budget'}</p>
                  <p className={cx('text-3xl font-semibold tracking-tight num mt-1', data.totals.budgeted - data.totals.spent < 0 && 'text-neg')}>{money(Math.abs(data.totals.budgeted - data.totals.spent), { whole: true })}</p>
                  {current && <p className="text-[13px] text-muted mt-0.5">{daysInMonth - dayOfMonth} days remaining</p>}</div>
                <div><p className="text-[13px] text-muted">Income this month</p><p className="text-3xl font-semibold tracking-tight num mt-1 text-pos">{money(data.income, { whole: true })}</p>
                  <p className="text-[13px] text-muted mt-0.5">{money(data.income - data.totals.budgeted, { whole: true, sign: true })} unallocated</p></div>
              </div>
              <div className="mt-5">
                <div className="relative">
                  <Progress value={pctUsed} tone={budgetTone(data.totals.spent, data.totals.budgeted)} height={10} />
                  {current && <span className="absolute -top-1 bottom-[-4px] w-0.5 bg-ink/40 rounded-full" style={{ left: `${(dayOfMonth / daysInMonth) * 100}%` }} title="Today" />}
                </div>
                {current && <p className="text-xs text-subtle mt-2">The marker shows how far through the month you are.</p>}
              </div>
            </Card>
          )}

          {data.items.length === 0 ? (
            <Card><EmptyState icon={<PiggyBank />} title="No budgets for you yet" body="Pick a category, set a limit, and watch your progress as the month goes on."
              action={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setModal({ category_id: null, amount: '', locked: false })}>Create your first budget</Button>} /></Card>
          ) : (
            <Card pad={false} className="anim-up">
              <div className="divide-y divide-line">
                {data.items.map((b) => {
                  const tone = budgetTone(b.spent, b.amount);
                  const left = b.amount - b.spent;
                  return (
                    <div key={b.id} className="px-5 py-4 group">
                      <div className="flex items-center gap-3">
                        <span className="size-9 rounded-xl grid place-items-center text-white shrink-0" style={{ background: b.color }}><Icon name={b.icon} size={17} /></span>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-sm">{b.name}</p>
                          <p className={cx('text-xs', tone === 'neg' ? 'text-neg font-medium' : 'text-muted')}>{left >= 0 ? `${money(left, { whole: true })} left` : `${money(-left, { whole: true })} over budget`}</p>
                        </div>
                        <div className="text-right">
                          <p className="num text-sm"><span className="font-semibold">{money(b.spent, { whole: true })}</span> <span className="text-muted">of</span>{' '}
                            {editing === b.id ? (
                              <input autoFocus inputMode="decimal" value={draft} onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ''))}
                                onBlur={() => { const c = toCents(draft); if (c > 0 && c !== b.amount) save.mutate({ category_id: b.category_id, amount: c }); else setEditing(null); }}
                                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(null); }}
                                className="w-20 h-7 rounded-md border border-brand bg-surface px-1.5 text-right text-sm num focus:outline-none" aria-label={`Budget for ${b.name}`} />
                            ) : (
                              <button onClick={() => { setEditing(b.id); setDraft(fromCents(b.amount).replace(/\.00$/, '')); }} className="underline decoration-dotted underline-offset-4 decoration-subtle hover:text-brand" title="Click to edit">{money(b.amount, { whole: true })}</button>
                            )}</p>
                        </div>
                        <IconButton label={`Remove ${b.name} budget`} size="sm" onClick={() => del.mutate(b.id)} className="opacity-0 group-hover:opacity-100 focus:opacity-100"><X size={16} /></IconButton>
                      </div>
                      <Progress value={b.spent / b.amount} tone={tone} className="mt-3" />
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {data.unbudgeted.length > 0 && (
            <section className="mt-8">
              <SectionTitle title="Spending without a budget" sub={`${money(data.totals.unbudgetedSpent, { whole: true })} this month in categories you haven't budgeted`} />
              <Card pad={false} className="divide-y divide-line">
                {data.unbudgeted.slice(0, 8).map((c) => (
                  <div key={c.category_id} className="flex items-center gap-3 px-5 py-3">
                    <span className="size-8 rounded-lg grid place-items-center text-white" style={{ background: c.color }}><Icon name={c.icon} size={15} /></span>
                    <span className="flex-1 text-sm font-medium">{c.name}</span>
                    <span className="num text-sm text-muted">{money(c.spent, { whole: true })}</span>
                    <Button size="sm" onClick={() => setModal({ category_id: c.category_id, amount: String(Math.max(10, Math.ceil(c.spent / 100 / 25) * 25)), locked: true })}>Set budget</Button>
                  </div>
                ))}
              </Card>
            </section>
          )}
        </>
      )}

      <Modal open={Boolean(modal)} onClose={() => setModal(null)} title="Set a monthly budget" size="sm"
        footer={<><Button onClick={() => setModal(null)}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!modal?.category_id || toCents(modal?.amount || '0') <= 0} onClick={() => save.mutate({ category_id: modal!.category_id!, amount: toCents(modal!.amount) })}>Save budget</Button></>}>
        {modal && (
          <div className="space-y-4">
            <Field label="Category"><CategorySelect kinds={['expense']} value={modal.category_id} onChange={(v) => setModal({ ...modal, category_id: v })} noneLabel="Choose a category…" disabled={modal.locked} /></Field>
            <Field label="Monthly limit" hint={modal.category_id && hasBudget.has(modal.category_id) ? 'This will replace the existing budget.' : undefined}><MoneyInput autoFocus value={modal.amount} onChange={(v) => setModal({ ...modal, amount: v })} placeholder="0" /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
