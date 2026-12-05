import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { addDaysISO, setCurrency, todayISO, toCents } from '../lib/format';
import { toast, useShowIncome } from '../lib/store';
import { useSession } from '../lib/hooks';
import { Logo } from './Layout';
import { ISSUERS, cardName } from '../lib/cards';
import { Button, Field, Input, MoneyInput, Select } from './ui';

type AType = 'checking' | 'savings' | 'credit' | 'cash' | 'investment' | 'loan';
interface Acct { name: string; type: AType; balance: string; apr: string; min: string }
const TYPES: { v: AType; l: string }[] = [{ v: 'checking', l: 'Checking' }, { v: 'savings', l: 'Savings' }, { v: 'credit', l: 'Credit card (owed)' }, { v: 'cash', l: 'Cash' }, { v: 'investment', l: 'Investments' }, { v: 'loan', l: 'Loan (owed)' }];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'INR', 'MXN', 'CHF', 'SEK', 'NZD', 'SGD', 'AED'];
// Share of monthly income for a sensible starting point. Everything is editable.
const STARTER: [string, number][] = [['Housing', 0.30], ['Groceries', 0.11], ['Transportation', 0.08], ['Utilities', 0.06], ['Dining Out', 0.05], ['Shopping', 0.04], ['Entertainment', 0.03], ['Health', 0.03], ['Subscriptions', 0.02]];

const STEPS = ['Welcome', 'Accounts', 'Paycheck', 'Budgets', 'First goal'];

export function Onboarding() {
  const qc = useQueryClient();
  const { data } = useSession();
  const [step, setStep] = useState(0);
  const [currency, setCur] = useState(data?.user?.currency ?? 'USD');
  const [accts, setAccts] = useState<Acct[]>([{ name: 'Checking', type: 'checking', balance: '', apr: '', min: '' }]);
  const showIncome = useShowIncome();
  const [incomeOn, setIncomeOn] = useState(true);
  const [incAmount, setIncAmount] = useState('');
  const [incFreq, setIncFreq] = useState<'weekly' | 'biweekly' | 'monthly'>('biweekly');
  const [incNext, setIncNext] = useState(addDaysISO(todayISO(), 7));
  const [budgets, setBudgets] = useState<Record<string, string>>({});
  const [budgetsTouched, setBudgetsTouched] = useState(false);
  const [goalName, setGoalName] = useState('Emergency fund');
  const [goalTarget, setGoalTarget] = useState('');
  const [busy, setBusy] = useState(false);

  const monthlyIncome = useMemo(() => {
    const a = Math.abs(toCents(incAmount || '0'));
    if (!showIncome) return a;
    return Math.round(a * (incFreq === 'weekly' ? 52 / 12 : incFreq === 'biweekly' ? 26 / 12 : 1));
  }, [incAmount, incFreq, showIncome]);

  const starter = useMemo(() => Object.fromEntries(STARTER.map(([c, p]) => [c, String(Math.round((monthlyIncome * p) / 100 / 5) * 5)])), [monthlyIncome]);
  const shownBudgets = budgetsTouched ? budgets : starter;

  const finish = async (skipBudgets = false) => {
    setBusy(true);
    try {
      setCurrency(currency);
      await api.post('/setup/starter', {
        currency,
        accounts: accts.filter((a) => a.name.trim()).map((a) => ({ name: a.name.trim(), type: a.type, balance: toCents(a.balance || '0'), apr: Number(a.apr) || 0, min_payment: Math.abs(toCents(a.min || '0')) })),
        income: showIncome && incomeOn && monthlyIncome > 0 ? { name: 'Paycheck', amount: Math.abs(toCents(incAmount)), frequency: incFreq, next_due: incNext } : null,
        budgets: skipBudgets ? [] : Object.entries(shownBudgets).map(([category, v]) => ({ category, amount: Math.abs(toCents(v || '0')) })).filter((b) => b.amount > 0),
        goal: goalName.trim() && toCents(goalTarget || '0') > 0 ? { name: goalName.trim(), target: Math.abs(toCents(goalTarget)) } : null,
      });
      await qc.invalidateQueries();
      toast.success('You are all set');
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };

  const skip = async () => { setBusy(true); try { await api.post('/setup/skip'); await qc.invalidateQueries(); } catch (e) { toast.error((e as Error).message); setBusy(false); } };

  const last = step === STEPS.length - 1;
  const setA = (i: number, patch: Partial<Acct>) => setAccts((l) => l.map((a, k) => (k === i ? { ...a, ...patch } : a)));

  return (
    <div className="fixed inset-0 z-50 bg-bg overflow-y-auto">
      <div className="min-h-full grid place-items-center p-4 sm:p-8">
        <div className="w-full max-w-lg">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2.5"><Logo size={30} /><span className="font-semibold tracking-tight">Finance Pro</span></div>
            <button onClick={skip} disabled={busy} className="text-sm text-muted hover:text-ink">Skip setup</button>
          </div>
          <div className="flex gap-1.5 mb-6" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
            {STEPS.map((s, i) => <span key={s} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= step ? 'bg-brand' : 'bg-line'}`} />)}
          </div>

          <div className="rounded-[28px] bg-surface border border-line shadow-card p-6 sm:p-8 anim-up" key={step}>
            {step === 0 && (
              <>
                <h1 className="text-[28px] font-semibold tracking-tight">Hi {data?.user?.name}. Let's set you up.</h1>
                <p className="text-muted mt-2 leading-relaxed">Four quick steps and your plan is ready. Nothing here is permanent, and you can change all of it later.</p>
                <Field label="Currency" className="mt-6"><Select value={currency} onChange={(e) => { setCur(e.target.value); setCurrency(e.target.value); }}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
              </>
            )}

            {step === 1 && (
              <>
                <h2 className="text-2xl font-semibold tracking-tight">Where is your money?</h2>
                <p className="text-muted mt-1.5 text-sm">Add your accounts with today's balance. For cards and loans, enter what you owe as a positive number.</p>
                <div className="mt-5 space-y-3">
                  {accts.map((a, i) => (
                    <div key={i} className="rounded-2xl border border-line p-3 space-y-2.5">
                      <div className="grid grid-cols-[1fr_auto] gap-2">
                        <Input list="ob-cards" value={a.name} onChange={(e) => setA(i, { name: e.target.value })} placeholder={a.type === 'credit' ? 'Card name, like Amex Gold' : 'Account name'} maxLength={60} aria-label="Account name" />
                        {accts.length > 1 && <button onClick={() => setAccts((l) => l.filter((_, k) => k !== i))} className="size-11 grid place-items-center rounded-2xl text-subtle hover:text-neg hover:bg-neg-soft" aria-label="Remove account"><Trash2 size={16} /></button>}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Select value={a.type} onChange={(e) => setA(i, { type: e.target.value as AType })} aria-label="Type">{TYPES.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}</Select>
                        <MoneyInput value={a.balance} onChange={(v) => setA(i, { balance: v })} placeholder="Balance" aria-label="Balance" />
                      </div>
                      {(a.type === 'credit' || a.type === 'loan') && (
                        <div className="grid grid-cols-2 gap-2">
                          <Input value={a.apr} onChange={(e) => setA(i, { apr: e.target.value.replace(/[^0-9.]/g, '') })} inputMode="decimal" placeholder="APR %" aria-label="APR" />
                          <MoneyInput value={a.min} onChange={(v) => setA(i, { min: v })} placeholder="Min. payment" aria-label="Minimum payment" />
                        </div>
                      )}
                    </div>
                  ))}
                  <datalist id="ob-cards">{ISSUERS.flatMap((i) => i.cards.map((c) => cardName(i, c))).map((n) => <option key={n} value={n} />)}</datalist>
                  {accts.length < 8 && <Button size="sm" icon={<Plus size={15} />} onClick={() => setAccts((l) => [...l, { name: '', type: 'savings', balance: '', apr: '', min: '' }])}>Add another account</Button>}
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <h2 className="text-2xl font-semibold tracking-tight">{showIncome ? 'How do you get paid?' : 'What do you spend in a month?'}</h2>
                <p className="text-muted mt-1.5 text-sm">{showIncome ? 'This powers your cash forecast and shows paydays on your plan.' : 'A rough number is fine. It only sets your starting budgets, and you can change every one of them.'}</p>
                {!showIncome ? (
                  <div className="mt-5 space-y-3">
                    <Field label="Roughly, per month"><MoneyInput value={incAmount} onChange={setIncAmount} placeholder="0.00" autoFocus /></Field>
                    <p className="text-sm text-muted">Not sure? Skip it and enter budgets yourself on the next step.</p>
                  </div>
                ) : incomeOn ? (
                  <div className="mt-5 space-y-3">
                    <Field label="Take-home pay each time"><MoneyInput value={incAmount} onChange={setIncAmount} placeholder="0.00" autoFocus /></Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="How often"><Select value={incFreq} onChange={(e) => setIncFreq(e.target.value as typeof incFreq)}><option value="weekly">Weekly</option><option value="biweekly">Every 2 weeks</option><option value="monthly">Monthly</option></Select></Field>
                      <Field label="Next payday"><Input type="date" value={incNext} onChange={(e) => setIncNext(e.target.value)} /></Field>
                    </div>
                    {monthlyIncome > 0 && <p className="text-sm text-muted">About <b className="text-ink num">{new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(monthlyIncome / 100)}</b> a month.</p>}
                  </div>
                ) : <p className="mt-5 text-sm text-muted">No problem. You can add income any time from Bills and subscriptions.</p>}
                {showIncome && <button onClick={() => setIncomeOn((v) => !v)} className="mt-5 text-sm text-brand font-medium">{incomeOn ? 'I would rather skip this' : 'Add my paycheck'}</button>}
              </>
            )}

            {step === 3 && (
              <>
                <h2 className="text-2xl font-semibold tracking-tight">A starting budget</h2>
                <p className="text-muted mt-1.5 text-sm">{monthlyIncome > 0 ? (showIncome ? 'Based on your income, here is a sensible split.' : 'Based on what you spend, here is a sensible split.')+'  Change any number, or clear the ones you do not want.' : 'Enter amounts per month. You can also fill these from your real spending later.'}</p>
                <div className="mt-5 grid gap-2">
                  {STARTER.map(([c]) => (
                    <div key={c} className="flex items-center gap-3">
                      <span className="flex-1 text-sm font-medium">{c}</span>
                      <div className="w-36"><MoneyInput value={shownBudgets[c] ?? ''} onChange={(v) => { setBudgetsTouched(true); setBudgets({ ...shownBudgets, [c]: v }); }} placeholder="0" aria-label={c + ' budget'} /></div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {step === 4 && (
              <>
                <h2 className="text-2xl font-semibold tracking-tight">One thing to save for</h2>
                <p className="text-muted mt-1.5 text-sm">A goal gives your plan something to move toward. Skip it if you like.</p>
                <div className="mt-5 grid gap-3">
                  <Field label="Goal"><Input value={goalName} onChange={(e) => setGoalName(e.target.value)} placeholder="Emergency fund" maxLength={60} /></Field>
                  <Field label="Target amount"><MoneyInput value={goalTarget} onChange={setGoalTarget} placeholder="10,000" /></Field>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-between mt-5">
            <Button variant="ghost" icon={<ArrowLeft size={16} />} onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || busy} className={step === 0 ? 'invisible' : ''}>Back</Button>
            {last
              ? <Button variant="primary" size="lg" loading={busy} onClick={() => finish()}>Finish setup</Button>
              : <Button variant="primary" size="lg" onClick={() => setStep((s) => s + 1)} icon={<ArrowRight size={16} />} className="flex-row-reverse">Continue</Button>}
          </div>
        </div>
      </div>
    </div>
  );
}
