import { useEffect, useState } from 'react';
import { useShowIncome } from '../lib/store';
import { ChevronLeft, ChevronRight, PiggyBank, Plus, Repeat, Wand2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { BudgetsResponse } from '../lib/types';
import { api } from '../lib/api';
import { useAction, useApi, useBudgets } from '../lib/hooks';
import { fmtMonth, fromCents, money, toCents } from '../lib/format';
import { CategorySelect } from '../components/shared';
import { Button, Card, EmptyState, Field, IconButton, Modal, MoneyInput, PageHeader, Progress, SectionTitle, Skeleton, Switch, cx } from '../components/ui';

type BudgetItem = BudgetsResponse['items'][number];
import { Icon } from '../lib/icons';
import { budgetTone } from '../widgets/widgets';

const shift = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

interface Suggestion { category_id: number; name: string; color: string; icon: string; total: number; suggested: number }

export function Budgets() {
  const showIncome = useShowIncome();
  const [month, setMonth] = useState(thisMonth());
  const { data } = useBudgets(month);
  const [modal, setModal] = useState<{ category_id: number | null; amount: string; locked: boolean } | null>(null);
  const [openB, setOpenB] = useState<BudgetItem | null>(null);
  const [fill, setFill] = useState(false);
  const save = useAction((v: { category_id: number; amount: number; rollover?: boolean }) => api.put('/budgets', v), { success: 'Budget saved', onSuccess: () => setModal(null) });
  const current = month === thisMonth();
  const daysInMonth = (() => { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); })();
  const dayOfMonth = current ? new Date().getDate() : daysInMonth;
  useEffect(() => { setOpenB(null); }, [month]);

  const hasBudget = new Set(data?.items.map((i) => i.category_id));
  const planIncome = data ? Math.max(data.expected_income, data.income) : 0;
  const unallocated = data ? planIncome - data.totals.budgeted : 0;
  const pctUsed = data && data.totals.available ? data.totals.spent / data.totals.available : 0;
  const leftAll = data ? data.totals.available - data.totals.spent : 0;

  return (
    <div className="max-w-3xl mx-auto">
      <PageHeader title="Budgets" sub="Set a limit for each category. No bank connection needed."
        actions={<>
          <div className="inline-flex items-center rounded-full border border-line bg-surface shadow-card">
            <IconButton label="Previous month" onClick={() => setMonth(shift(month, -1))}><ChevronLeft size={18} /></IconButton>
            <span className="px-2 text-sm font-medium w-32 text-center">{fmtMonth(month, true)}</span>
            <IconButton label="Next month" onClick={() => setMonth(shift(month, 1))} disabled={current}><ChevronRight size={18} /></IconButton>
          </div>
          <Button size="sm" icon={<Wand2 size={15} />} onClick={() => setFill(true)}>Fill from history</Button>
          <Button variant="primary" size="sm" icon={<Plus size={15} />} onClick={() => setModal({ category_id: null, amount: '', locked: false })}>Add</Button>
        </>} />

      {!data ? <Skeleton className="h-96" /> : (
        <>
          {data.items.length > 0 && (
            <div className="rounded-[26px] bg-pill text-on-pill p-6 mb-5 shadow-card anim-up">
              <p className="text-[11px] font-semibold tracking-[0.12em] opacity-70">{leftAll >= 0 ? 'LEFT TO SPEND' : 'OVER BUDGET'}</p>
              <p className="text-[40px] leading-none font-semibold tracking-tight num mt-2">{money(Math.abs(leftAll), { whole: true })}</p>
              <p className="text-sm opacity-80 mt-2 num">{money(data.totals.spent, { whole: true })} spent of {money(data.totals.available, { whole: true })}{current ? ` · ${daysInMonth - dayOfMonth} days left` : ''}</p>
              <div className="relative mt-4">
                <div className="h-2.5 rounded-full bg-on-pill/20 overflow-hidden"><div className="h-full rounded-full bg-on-pill transition-[width] duration-700" style={{ width: `${Math.min(1, pctUsed) * 100}%` }} /></div>
                {current && <span className="absolute -top-1 -bottom-1 w-0.5 bg-on-pill/60 rounded-full" style={{ left: `${(dayOfMonth / daysInMonth) * 100}%` }} title="Today" />}
              </div>
              {showIncome && planIncome > 0 && <p className="text-xs opacity-75 mt-3 num">{unallocated >= 0 ? `${money(unallocated, { whole: true })} of your ${money(planIncome, { whole: true })} income is not budgeted yet.` : `You budgeted ${money(-unallocated, { whole: true })} more than your income.`}</p>}
            </div>
          )}

          {data.items.length === 0 ? (
            <Card><EmptyState icon={<PiggyBank />} title="No budgets yet" body="Fill them in from your last three months of spending, or add them one at a time."
              action={<div className="flex gap-2 justify-center"><Button icon={<Wand2 size={15} />} onClick={() => setFill(true)}>Fill from history</Button><Button variant="primary" icon={<Plus size={16} />} onClick={() => setModal({ category_id: null, amount: '', locked: false })}>Add a budget</Button></div>} /></Card>
          ) : (
            <Card pad={false} className="anim-up overflow-hidden">
              <div className="divide-y divide-line">
                {data.items.map((b) => {
                  const tone = budgetTone(b.spent, b.available);
                  const left = b.available - b.spent;
                  const pace = current ? dayOfMonth / daysInMonth : 1;
                  return (
                    <button key={b.id} onClick={() => setOpenB(b)} className="press w-full text-left px-5 py-4 block hover:bg-surface-2/50 transition-colors">
                      <div className="flex items-center gap-3">
                        <span className="size-10 rounded-full grid place-items-center text-white shrink-0" style={{ background: b.color }}><Icon name={b.icon} size={18} /></span>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium truncate">{b.name}{b.rollover ? <Repeat size={12} className="inline ml-1.5 -mt-0.5 text-brand" aria-label="Rolls over" /> : null}</p>
                          <p className={cx('text-[13px] num truncate', tone === 'neg' ? 'text-neg font-medium' : 'text-muted')}>
                            {left >= 0 ? `${money(left, { whole: true })} left` : `${money(-left, { whole: true })} over`}
                            {b.rollover && b.carry !== 0 && <span className="text-subtle"> · {b.carry > 0 ? '+' : '−'}{money(Math.abs(b.carry), { whole: true })} carried</span>}
                          </p>
                        </div>
                        <p className="num text-[14px] text-right shrink-0 whitespace-nowrap"><span className="font-semibold">{money(b.spent, { whole: true })}</span><span className="text-muted"> / {money(b.available, { whole: true })}</span></p>
                        <ChevronRight size={16} className="text-subtle shrink-0 -mr-1" />
                      </div>
                      <div className="relative mt-3">
                        <Progress value={b.available > 0 ? b.spent / b.available : 1} tone={tone} height={6} />
                        {current && <span className="absolute -top-[3px] -bottom-[3px] w-0.5 rounded-full bg-ink/25" style={{ left: `${pace * 100}%` }} aria-hidden />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>
          )}
          {data.items.length > 0 && <p className="text-xs text-subtle mt-3 px-1">Tap a budget to change it, roll unused money forward, or see what you bought.{current ? ' The thin line on each bar is where you would be at an even pace.' : ''}</p>}

          {data.unbudgeted.length > 0 && (
            <section className="mt-8">
              <SectionTitle title="Spending without a budget" sub={`${money(data.totals.unbudgetedSpent, { whole: true })} this month in categories you have not budgeted`} />
              <Card pad={false} className="divide-y divide-line">
                {data.unbudgeted.slice(0, 8).map((c) => (
                  <div key={c.category_id} className="flex items-center gap-3 px-5 py-3">
                    <span className="size-9 rounded-full grid place-items-center text-white" style={{ background: c.color }}><Icon name={c.icon} size={15} /></span>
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
      {openB && <BudgetSheet b={openB} month={month} current={current} day={dayOfMonth} days={daysInMonth} onClose={() => setOpenB(null)} />}
      {fill && <FillModal onClose={() => setFill(false)} existing={hasBudget} />}
    </div>
  );
}

function BudgetSheet({ b, month, current, day, days, onClose }: { b: BudgetItem; month: string; current: boolean; day: number; days: number; onClose: () => void }) {
  const nav = useNavigate();
  const [amount, setAmount] = useState(fromCents(b.amount).replace(/\.00$/, ''));
  const [rollover, setRollover] = useState(Boolean(b.rollover));
  const save = useAction(() => api.put('/budgets', { category_id: b.category_id, amount: toCents(amount), rollover }), { success: 'Budget saved', onSuccess: onClose });
  const del = useAction(() => api.del(`/budgets/${b.id}`), { success: 'Budget removed', onSuccess: onClose });
  const left = b.available - b.spent;
  const projected = current && day > 2 ? Math.round((b.spent / day) * days) : null;
  const perDay = current && left > 0 ? Math.floor(left / Math.max(1, days - day + 1)) : null;
  const tone = budgetTone(b.spent, b.available);
  return (
    <Modal open onClose={onClose} title={b.name} size="sm"
      footer={<><Button variant="ghost" className="text-neg hover:bg-neg-soft hover:text-neg mr-auto" loading={del.isPending} onClick={() => del.mutate()}>Remove</Button><Button variant="primary" loading={save.isPending} disabled={toCents(amount) <= 0} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-5">
        <div className="flex items-center gap-4">
          <span className="size-12 rounded-full grid place-items-center text-white shrink-0" style={{ background: b.color }}><Icon name={b.icon} size={22} /></span>
          <div className="min-w-0">
            <p className={cx('text-[26px] leading-none font-semibold tracking-tight num', tone === 'neg' && 'text-neg')}>{money(Math.abs(left), { whole: true })} <span className="text-[15px] font-medium text-muted">{left >= 0 ? 'left' : 'over'}</span></p>
            <p className="text-[13px] text-muted mt-1 num">{money(b.spent, { whole: true })} spent of {money(b.available, { whole: true })} in {fmtMonth(month, true)}</p>
          </div>
        </div>
        <Progress value={b.available > 0 ? b.spent / b.available : 1} tone={tone} height={8} />
        {(perDay != null || projected != null) && (
          <div className="grid grid-cols-2 gap-2.5">
            {perDay != null && <div className="rounded-2xl bg-surface-2 p-3"><p className="text-[11.5px] text-muted">Per day from here</p><p className="num font-semibold mt-0.5">{money(perDay, { whole: true })}</p></div>}
            {projected != null && <div className="rounded-2xl bg-surface-2 p-3"><p className="text-[11.5px] text-muted">At this pace</p><p className={cx('num font-semibold mt-0.5', projected > b.available ? 'text-neg' : 'text-pos')}>{money(projected, { whole: true })}</p></div>}
          </div>
        )}
        <Field label="Monthly limit"><MoneyInput value={amount} onChange={setAmount} placeholder="0" /></Field>
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-line p-3.5">
          <div><p className="text-sm font-medium">Roll over</p><p className="text-xs text-muted">Unused money adds to next month. Overspending comes off it.</p></div>
          <Switch checked={rollover} onChange={setRollover} label="Roll over" />
        </div>
        <button onClick={() => nav(`/transactions?category=${b.category_id}`)} className="press w-full flex items-center justify-between rounded-2xl border border-line px-4 h-12 text-[15px] font-medium">See what you bought<ChevronRight size={17} className="text-subtle" /></button>
      </div>
    </Modal>
  );
}

function FillModal({ onClose, existing }: { onClose: () => void; existing: Set<number> }) {
  const { data } = useApi<Suggestion[]>('/budgets/suggest');
  const [vals, setVals] = useState<Record<number, string>>({});
  const [off, setOff] = useState<Set<number>>(new Set());
  const rows = (data ?? []).filter((s) => !existing.has(s.category_id));
  const apply = useAction(async () => {
    for (const s of rows) {
      if (off.has(s.category_id)) continue;
      const c = toCents(vals[s.category_id] ?? fromCents(s.suggested));
      if (c > 0) await api.put('/budgets', { category_id: s.category_id, amount: c });
    }
  }, { success: 'Budgets added', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Fill from your history" description="Based on your average spending over the last three full months. Adjust or untick anything."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={apply.isPending} disabled={rows.length === 0 || rows.every((r) => off.has(r.category_id))} onClick={() => apply.mutate()}>Add budgets</Button></>}>
      {!data ? <Skeleton className="h-40" /> : rows.length === 0 ? <p className="text-sm text-muted py-6 text-center">{data.length === 0 ? 'Not enough spending history yet. Add transactions for a month or two, then come back.' : 'Everything with history already has a budget.'}</p> : (
        <div className="space-y-2">
          {rows.map((s) => (
            <div key={s.category_id} className="flex items-center gap-3">
              <input type="checkbox" checked={!off.has(s.category_id)} onChange={() => setOff((o) => { const n = new Set(o); if (n.has(s.category_id)) n.delete(s.category_id); else n.add(s.category_id); return n; })} className="size-5 accent-[var(--brand)]" aria-label={`Include ${s.name}`} />
              <span className="size-8 rounded-full grid place-items-center text-white shrink-0" style={{ background: s.color }}><Icon name={s.icon} size={14} /></span>
              <span className="flex-1 text-sm font-medium">{s.name}</span>
              <div className="w-28"><MoneyInput value={vals[s.category_id] ?? fromCents(s.suggested).replace(/\.00$/, '')} onChange={(v) => setVals((x) => ({ ...x, [s.category_id]: v }))} aria-label={`${s.name} budget`} /></div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
