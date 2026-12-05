import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRightLeft, Check, ChevronRight, EyeOff, MoreHorizontal, Pencil, PiggyBank, Plus, Shield, Target, Trash2, Vault } from 'lucide-react';
import { api } from '../lib/api';
import { useAccounts, useAction, useApi, useGoals } from '../lib/hooks';
import { fmtD, fromCents, money, pct, toCents } from '../lib/format';
import { openQuickAdd, useShowIncome } from '../lib/store';
import type { Account, Goal, SavingsOverview } from '../lib/types';
import { Icon } from '../lib/icons';
import { CountUp } from '../components/CountUp';
import { Button, Card, EmptyState, Field, Menu, Modal, MoneyInput, PageHeader, SectionTitle, Skeleton, cx } from '../components/ui';
import { AccountModal, DeleteAccountModal } from './Accounts';
import { ContributeModal, GoalModal } from './Goals';

const MONTHS_KEY = 'ledger-cushion-months';
const wholeMoney = (n: number) => money(n, { whole: true });

/** A year of balances as one thin line with a soft fill. Drawn by hand: no chart library needed for this. */
function Trend({ series }: { series: SavingsOverview['series'] }) {
  if (series.length < 2) return null;
  const W = 320, H = 84, padT = 8, padB = 4;
  const vals = series.map((p) => p.balance);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const x = (i: number) => (i / (series.length - 1)) * W;
  const y = (v: number) => padT + (1 - (v - lo) / span) * (H - padT - padB);
  const line = series.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.balance).toFixed(1)}`).join(' ');
  const last = series[series.length - 1];
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[84px] overflow-visible" role="img" aria-label={`Savings over the last year, from ${money(series[0].balance, { whole: true })} to ${money(last.balance, { whole: true })}`}>
        <defs><linearGradient id="sv-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".28" /><stop offset="100%" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
        <path d={`${line} L${W} ${H} L0 ${H} Z`} fill="url(#sv-fill)" />
        <path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <circle cx={x(series.length - 1)} cy={y(last.balance)} r="4" fill="currentColor" stroke="var(--surface)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex justify-between text-[11px] text-subtle num mt-1.5"><span>{fmtD(series[0].date, { month: 'short', year: '2-digit' })}</span><span>{fmtD(last.date, { month: 'short', year: '2-digit' })}</span></div>
    </div>
  );
}

function Bar({ value, tone = 'brand' }: { value: number; tone?: 'brand' | 'pos' }) {
  return <div className="h-2 rounded-full bg-surface-2 overflow-hidden"><div className={cx('h-full rounded-full transition-[width] duration-700', tone === 'pos' ? 'bg-pos' : 'bg-brand')} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>;
}

export function Savings() {
  const showIncome = useShowIncome();
  const { data, isLoading } = useApi<SavingsOverview>('/accounts/savings/overview');
  const { data: goalList } = useGoals();
  const { data: all } = useAccounts();
  const [newAcct, setNewAcct] = useState(false);
  const [existing, setExisting] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const [targeting, setTargeting] = useState<SavingsOverview['accounts'][number] | null>(null);
  const [goalEdit, setGoalEdit] = useState<Goal | 'new' | null>(null);
  const [adding, setAdding] = useState<Goal | null>(null);
  const [months, setMonths] = useState(() => Number(localStorage.getItem(MONTHS_KEY)) || 6);
  useEffect(() => { localStorage.setItem(MONTHS_KEY, String(months)); }, [months]);
  const hide = useAction((id: number) => api.patch(`/accounts/${id}`, { is_hidden: true }), { success: 'Hidden. Show it again from Accounts.' });

  const goals = (goalList ?? []).filter((g) => !g.archived);
  const accounts = data?.accounts ?? [];
  const full = (id: number) => all?.accounts.find((a) => a.id === id);
  const cushionTarget = (data?.avg_monthly_spend ?? 0) * months;
  const covered = data && data.avg_monthly_spend > 0 ? data.total / data.avg_monthly_spend : null;
  const rate = data && showIncome && data.income > 0 ? (data.income - data.spending) / data.income : null;
  const savedInGoals = goals.reduce((n, g) => n + g.saved, 0);
  const candidates = useMemo(() => (all?.accounts ?? []).filter((a) => a.type !== 'savings' && a.type !== 'credit' && a.type !== 'loan' && !a.item_id && !a.is_hidden), [all]);

  const add = (
    <Menu label="Add" trigger={<span className="press inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-pill text-on-pill text-[13px] font-semibold"><Plus size={15} />Add</span>}
      items={[
        { label: 'New savings account', icon: <Vault size={16} />, onClick: () => setNewAcct(true) },
        candidates.length > 0 && { label: 'Use an account I already have', icon: <Check size={16} />, onClick: () => setExisting(true) },
        { label: 'New savings goal', icon: <Target size={16} />, onClick: () => setGoalEdit('new') },
      ]} />
  );

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <PageHeader title="Savings" sub="Money you are setting aside" actions={add} />

      {isLoading || !data ? (
        <div className="space-y-4"><Skeleton className="h-52" /><Skeleton className="h-28" /><Skeleton className="h-40" /></div>
      ) : accounts.length === 0 && goals.length === 0 ? (
        <Card>
          <EmptyState icon={<PiggyBank />} title="Start your savings" body="Add a savings account, an emergency fund or any pot of money you do not plan to spend. You will see the total, how fast it grows and how many months it would cover."
            action={<div className="flex flex-wrap justify-center gap-2"><Button variant="primary" icon={<Plus size={16} />} onClick={() => setNewAcct(true)}>Add a savings account</Button>{candidates.length > 0 && <Button onClick={() => setExisting(true)}>Use an account I have</Button>}</div>} />
        </Card>
      ) : (
        <>
          {/* Total */}
          <div className="rounded-[28px] bg-pill text-on-pill p-6 shadow-card">
            <p className="text-[11px] font-semibold tracking-[0.12em] opacity-75">TOTAL SAVINGS</p>
            <p className="text-[44px] leading-none font-semibold tracking-tight num mt-2"><CountUp value={data.total} format={wholeMoney} ms={700} /></p>
            <p className="text-[14px] mt-2.5 opacity-90 num">
              {data.month_change === 0 ? 'No change yet this month' : <><b className="font-semibold">{data.month_change > 0 ? '+' : '−'}{money(Math.abs(data.month_change), { whole: true })}</b> this month</>}
            </p>
            {data.series.length > 1 && <div className="mt-4 -mb-1 opacity-95"><Trend series={data.series} /></div>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Card className="!p-4">
              <p className="text-[12px] text-muted font-medium">In savings accounts</p>
              <p className="text-lg font-semibold num mt-1">{accounts.length}</p>
              <p className="text-[11.5px] text-subtle mt-0.5">{accounts.length === 1 ? 'account' : 'accounts'}</p>
            </Card>
            {rate != null ? (
              <Card className="!p-4">
                <p className="text-[12px] text-muted font-medium">Savings rate</p>
                <p className={cx('text-lg font-semibold num mt-1', rate < 0 && 'text-neg')}>{pct(rate)}</p>
                <p className="text-[11.5px] text-subtle mt-0.5">of this month's income kept</p>
              </Card>
            ) : (
              <Card className="!p-4">
                <p className="text-[12px] text-muted font-medium">In goals</p>
                <p className="text-lg font-semibold num mt-1">{wholeMoney(savedInGoals)}</p>
                <p className="text-[11.5px] text-subtle mt-0.5">{goals.length} {goals.length === 1 ? 'goal' : 'goals'}</p>
              </Card>
            )}
          </div>

          {/* Emergency cushion */}
          <Card>
            <div className="flex items-start gap-3">
              <span className="size-10 rounded-full bg-brand-soft text-brand grid place-items-center shrink-0"><Shield size={19} /></span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[17px] font-semibold">Emergency cushion</h2>
                {covered == null ? (
                  <p className="text-[13px] text-muted mt-0.5">Add some spending and this shows how many months your savings would last without income.</p>
                ) : (
                  <p className="text-[13px] text-muted mt-0.5">Your savings cover about <b className="text-ink num">{covered < 10 ? covered.toFixed(1) : Math.round(covered)} months</b> of spending at {wholeMoney(data.avg_monthly_spend)} a month.</p>
                )}
              </div>
            </div>
            {covered != null && (
              <>
                <div className="mt-4"><Bar value={cushionTarget > 0 ? data.total / cushionTarget : 0} tone={data.total >= cushionTarget ? 'pos' : 'brand'} /></div>
                <div className="flex items-center justify-between mt-2 text-[12.5px]">
                  <span className="text-muted num">{data.total >= cushionTarget ? `Cushion reached. ${wholeMoney(data.total - cushionTarget)} to spare.` : `${wholeMoney(cushionTarget - data.total)} to go for ${months} months`}</span>
                  <span className="num font-medium">{wholeMoney(cushionTarget)}</span>
                </div>
                <div className="flex items-center gap-1.5 mt-3.5" role="group" aria-label="Months of cover to aim for">
                  <span className="text-[12.5px] text-muted mr-1">Aim for</span>
                  {[3, 6, 9, 12].map((m) => <button key={m} type="button" onClick={() => setMonths(m)} aria-pressed={months === m} className={cx('press h-8 px-3 rounded-full text-[13px] font-medium border', months === m ? 'bg-pill text-on-pill border-transparent' : 'border-line')}>{m} mo</button>)}
                </div>
              </>
            )}
          </Card>

          {/* Accounts */}
          <section>
            <SectionTitle title="Savings accounts" sub={accounts.length ? undefined : 'Nothing here yet'} />
            {accounts.length === 0 ? (
              <Card className="!p-5 text-center">
                <p className="text-sm text-muted">No savings accounts yet.</p>
                <div className="flex justify-center gap-2 mt-3"><Button size="sm" variant="primary" icon={<Plus size={15} />} onClick={() => setNewAcct(true)}>Add one</Button>{candidates.length > 0 && <Button size="sm" onClick={() => setExisting(true)}>Use an account I have</Button>}</div>
              </Card>
            ) : (
              <div className="space-y-3">
                {accounts.map((a, i) => {
                  const progress = a.target ? a.balance / a.target : null;
                  return (
                    <Card key={a.id} className="anim-up" style={{ animationDelay: `${i * 40}ms` }}>
                      <div className="flex items-start gap-3">
                        <span className="size-11 rounded-2xl bg-brand-soft text-brand grid place-items-center shrink-0"><Vault size={20} /></span>
                        <Link to={`/accounts/${a.id}`} className="min-w-0 flex-1 press">
                          <p className="font-semibold truncate">{a.name}{a.mask && <span className="text-subtle font-normal"> ··{a.mask}</span>}</p>
                          <p className="text-[12.5px] text-muted truncate">{a.institution || 'Savings'}</p>
                        </Link>
                        <Menu label={`Actions for ${a.name}`} trigger={<span className="size-9 -mr-1 grid place-items-center rounded-lg text-muted hover:bg-surface-2"><MoreHorizontal size={18} /></span>}
                          items={[
                            { label: 'Set a target', icon: <Target size={16} />, onClick: () => setTargeting(a) },
                            { label: 'Edit account', icon: <Pencil size={16} />, onClick: () => { const f = full(a.id); if (f) setEditing(f); } },
                            { label: 'Hide', icon: <EyeOff size={16} />, onClick: () => hide.mutate(a.id) },
                            !a.linked && 'divider',
                            !a.linked && { label: 'Delete', icon: <Trash2 size={16} />, danger: true, onClick: () => { const f = full(a.id); if (f) setDeleting(f); } },
                          ]} />
                      </div>
                      <div className="flex items-end justify-between gap-3 mt-4">
                        <p className="text-[30px] leading-none font-semibold tracking-tight num">{wholeMoney(a.balance)}</p>
                        <p className={cx('text-[13px] num font-medium pb-0.5', a.month_change > 0 ? 'text-pos' : a.month_change < 0 ? 'text-neg' : 'text-subtle')}>
                          {a.month_change === 0 ? 'No change this month' : `${a.month_change > 0 ? '+' : '−'}${money(Math.abs(a.month_change), { whole: true })} this month`}
                        </p>
                      </div>
                      {a.target ? (
                        <div className="mt-3.5">
                          <Bar value={progress ?? 0} tone={(progress ?? 0) >= 1 ? 'pos' : 'brand'} />
                          <p className="text-[12.5px] text-muted mt-1.5 num">{(progress ?? 0) >= 1 ? `Target of ${wholeMoney(a.target)} reached` : `${pct(progress ?? 0)} of ${wholeMoney(a.target)} · ${wholeMoney(a.target - a.balance)} to go`}</p>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setTargeting(a)} className="mt-3 text-[13px] font-medium text-brand">Set a target</button>
                      )}
                      <div className="mt-4 flex gap-2">
                        <Button size="sm" className="flex-1" icon={<ArrowRightLeft size={15} />} onClick={() => openQuickAdd('transfer', undefined, a.id)}>Move money in</Button>
                        <Link to={`/transactions?account=${a.id}`} className="press h-9 px-3.5 rounded-xl border border-line text-[13px] font-medium inline-flex items-center gap-1">History<ChevronRight size={14} className="text-subtle" /></Link>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>

          {/* Goals */}
          <section>
            <SectionTitle title="Savings goals" sub={goals.length ? 'Things you are saving toward' : undefined} action={<Link to="/goals" className="text-[13px] font-medium text-brand">Manage</Link>} />
            {goals.length === 0 ? (
              <Card className="!p-5 text-center">
                <p className="text-sm text-muted">A trip, a laptop, a down payment. Set a target and watch it fill.</p>
                <div className="mt-3"><Button size="sm" variant="primary" icon={<Plus size={15} />} onClick={() => setGoalEdit('new')}>New goal</Button></div>
              </Card>
            ) : (
              <Card pad={false} className="divide-y divide-line">
                {goals.map((g) => (
                  <div key={g.id} className="p-4">
                    <div className="flex items-center gap-3">
                      <span className="size-10 rounded-full grid place-items-center text-white shrink-0" style={{ background: g.color }}><Icon name={g.icon} size={17} /></span>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium truncate">{g.name}</p>
                        <p className="text-[12.5px] text-muted num">{wholeMoney(g.saved)} of {wholeMoney(g.target)}{g.monthly_needed != null && g.remaining > 0 ? ` · ${wholeMoney(g.monthly_needed)}/mo` : ''}</p>
                      </div>
                      <Button size="sm" onClick={() => setAdding(g)}>Add money</Button>
                    </div>
                    <div className="mt-3"><Bar value={g.progress} tone={g.progress >= 1 ? 'pos' : 'brand'} /></div>
                  </div>
                ))}
              </Card>
            )}
          </section>
        </>
      )}

      <AccountModal target={newAcct ? 'new' : editing} presetType={newAcct ? 'savings' : undefined} onClose={() => { setNewAcct(false); setEditing(null); }} onDelete={setDeleting} />
      <DeleteAccountModal acct={deleting} onClose={() => setDeleting(null)} />
      <TargetModal acct={targeting} onClose={() => setTargeting(null)} />
      <UseExisting open={existing} accounts={candidates} onClose={() => setExisting(false)} />
      <GoalModal target={goalEdit} onClose={() => setGoalEdit(null)} />
      <ContributeModal goal={adding} onClose={() => setAdding(null)} />
    </div>
  );
}

/** A target for one savings account, like "15,000 for the emergency fund". */
function TargetModal({ acct, onClose }: { acct: SavingsOverview['accounts'][number] | null; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  useEffect(() => { if (acct) setAmount(acct.target ? fromCents(acct.target) : ''); }, [acct?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction((target: number | null) => api.patch(`/accounts/${acct!.id}`, { savings_target: target }), { success: 'Saved', onSuccess: onClose });
  return (
    <Modal open={Boolean(acct)} onClose={onClose} size="sm" title={acct ? `Target for ${acct.name}` : ''}
      footer={<>{acct?.target ? <Button variant="ghost" className="text-neg hover:bg-neg-soft hover:text-neg mr-auto" onClick={() => save.mutate(null)}>Remove</Button> : null}<Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={toCents(amount || '0') <= 0} onClick={() => save.mutate(toCents(amount))}>Save</Button></>}>
      <Field label="How much do you want in here?" hint={acct ? `It has ${wholeMoney(acct.balance)} now.` : undefined}><MoneyInput autoFocus value={amount} onChange={setAmount} placeholder="15,000" /></Field>
    </Modal>
  );
}

/** Turn an account you already track into a savings account. */
function UseExisting({ open, accounts, onClose }: { open: boolean; accounts: Account[]; onClose: () => void }) {
  const set = useAction((id: number) => api.patch(`/accounts/${id}`, { type: 'savings' }), { success: 'Moved to Savings', onSuccess: onClose });
  return (
    <Modal open={open} onClose={onClose} size="sm" title="Use an account I have" description="Pick the account that holds your savings. It moves here and stays in your accounts too.">
      <div className="space-y-2 pb-1">
        {accounts.map((a) => (
          <button key={a.id} type="button" disabled={set.isPending} onClick={() => set.mutate(a.id)} className="press w-full flex items-center gap-3 rounded-2xl border border-line px-3.5 py-3 text-left">
            <span className="size-9 rounded-full bg-surface-2 grid place-items-center text-muted shrink-0"><Vault size={17} /></span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-medium truncate">{a.name}{a.mask ? ` ··${a.mask}` : ''}</span><span className="block text-xs text-muted capitalize">{a.type}</span></span>
            <span className="num text-sm font-semibold">{wholeMoney(a.balance)}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
