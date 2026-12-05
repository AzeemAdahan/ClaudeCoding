import { useMemo, useState } from 'react';
import { Calculator, Flag, Landmark, PiggyBank, TrendingUp } from 'lucide-react';
import { money, toCents } from '../lib/format';
import { Card, Field, Input, MoneyInput, PageHeader } from '../components/ui';

const cents = (s: string) => Math.max(0, toCents(s || '0'));
const num = (s: string) => Number(s.replace(/[^0-9.]/g, '')) || 0;

/** Results: the headline gets the full width on a phone, the other two sit side by side. */
const RES = 'grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4 [&>*:first-child]:col-span-2 sm:[&>*:first-child]:col-span-1';
function Result({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="rounded-2xl bg-surface-2 p-4"><p className="text-[13px] text-muted">{label}</p><p className="text-[22px] sm:text-2xl font-semibold tracking-tight num mt-0.5 break-words">{value}</p>{sub && <p className="text-xs text-subtle mt-1">{sub}</p>}</div>;
}
function Box({ icon, title, sub, children }: { icon: React.ReactNode; title: string; sub: string; children: React.ReactNode }) {
  return <Card><div className="flex items-center gap-3 mb-4"><span className="size-10 rounded-full bg-brand-soft text-brand grid place-items-center">{icon}</span><div><h2 className="font-semibold leading-tight">{title}</h2><p className="text-[13px] text-muted">{sub}</p></div></div>{children}</Card>;
}

function Compound() {
  const [start, setStart] = useState('5000'), [monthly, setMonthly] = useState('300'), [rate, setRate] = useState('7'), [years, setYears] = useState('20');
  const r = useMemo(() => {
    const m = num(rate) / 100 / 12, n = Math.round(num(years) * 12);
    let bal = cents(start), put = cents(start);
    for (let i = 0; i < n; i++) { bal = bal * (1 + m) + cents(monthly); put += cents(monthly); }
    return { bal: Math.round(bal), put, gain: Math.round(bal) - put };
  }, [start, monthly, rate, years]);
  return (
    <Box icon={<TrendingUp size={18} />} title="Compound growth" sub="What steady saving turns into">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starting amount"><MoneyInput value={start} onChange={setStart} /></Field><Field label="Add each month"><MoneyInput value={monthly} onChange={setMonthly} /></Field>
        <Field label="Yearly return (%)"><Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></Field><Field label="Years"><Input inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} /></Field>
      </div>
      <div className={RES}><Result label="You end with" value={money(r.bal, { whole: true })} /><Result label="You put in" value={money(r.put, { whole: true })} /><Result label="Growth" value={money(r.gain, { whole: true })} /></div>
      <p className="text-xs text-subtle mt-3">Returns are never guaranteed. Treat this as a what if.</p>
    </Box>
  );
}

function Loan() {
  const [amt, setAmt] = useState('25000'), [rate, setRate] = useState('6.5'), [years, setYears] = useState('5');
  const r = useMemo(() => {
    const p = cents(amt), m = num(rate) / 100 / 12, n = Math.round(num(years) * 12);
    if (!n || !p) return null;
    const pay = m === 0 ? p / n : (p * m) / (1 - Math.pow(1 + m, -n));
    return { pay: Math.round(pay), total: Math.round(pay * n), interest: Math.round(pay * n - p) };
  }, [amt, rate, years]);
  return (
    <Box icon={<Landmark size={18} />} title="Loan payment" sub="Monthly cost and total interest">
      <div className="grid grid-cols-3 gap-3"><Field label="Amount"><MoneyInput value={amt} onChange={setAmt} /></Field><Field label="APR (%)"><Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></Field><Field label="Years"><Input inputMode="decimal" value={years} onChange={(e) => setYears(e.target.value)} /></Field></div>
      {r && <div className={RES}><Result label="Monthly" value={money(r.pay, { whole: true })} /><Result label="Total paid" value={money(r.total, { whole: true })} /><Result label="Interest" value={money(r.interest, { whole: true })} /></div>}
    </Box>
  );
}

function Emergency() {
  const [exp, setExp] = useState('3200'), [months, setMonths] = useState('6'), [saved, setSaved] = useState('2000'), [add, setAdd] = useState('250');
  const r = useMemo(() => {
    const target = cents(exp) * num(months), gap = Math.max(0, target - cents(saved));
    return { target, gap, wait: cents(add) > 0 ? Math.ceil(gap / cents(add)) : null };
  }, [exp, months, saved, add]);
  return (
    <Box icon={<PiggyBank size={18} />} title="Emergency fund" sub="How much cushion is enough">
      <div className="grid grid-cols-2 gap-3"><Field label="Monthly essentials"><MoneyInput value={exp} onChange={setExp} /></Field><Field label="Months of cover"><Input inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} /></Field><Field label="Saved so far"><MoneyInput value={saved} onChange={setSaved} /></Field><Field label="Add each month"><MoneyInput value={add} onChange={setAdd} /></Field></div>
      <div className={RES}><Result label="Target" value={money(r.target, { whole: true })} /><Result label="Still to go" value={money(r.gap, { whole: true })} /><Result label="Time" value={r.gap === 0 ? 'Done' : r.wait == null ? '—' : `${r.wait} mo`} /></div>
    </Box>
  );
}

function FI() {
  const [spend, setSpend] = useState('4000'), [saved, setSaved] = useState('40000'), [monthly, setMonthly] = useState('1200'), [ret, setRet] = useState('6'), [wr, setWr] = useState('4');
  const r = useMemo(() => {
    const target = Math.round((cents(spend) * 12) / (num(wr) / 100 || 0.04));
    const m = num(ret) / 100 / 12;
    let bal = cents(saved), n = 0;
    while (bal < target && n < 1200) { bal = bal * (1 + m) + cents(monthly); n++; }
    return { target, months: n >= 1200 ? null : n };
  }, [spend, saved, monthly, ret, wr]);
  return (
    <Box icon={<Flag size={18} />} title="Financial independence" sub="The number where work becomes optional">
      <div className="grid grid-cols-2 gap-3"><Field label="Spending per month"><MoneyInput value={spend} onChange={setSpend} /></Field><Field label="Invested so far"><MoneyInput value={saved} onChange={setSaved} /></Field><Field label="Invest each month"><MoneyInput value={monthly} onChange={setMonthly} /></Field><Field label="Yearly return (%)"><Input inputMode="decimal" value={ret} onChange={(e) => setRet(e.target.value)} /></Field><Field label="Withdrawal rate (%)"><Input inputMode="decimal" value={wr} onChange={(e) => setWr(e.target.value)} /></Field></div>
      <div className="grid grid-cols-2 gap-3 mt-4"><Result label="Your number" value={money(r.target, { whole: true })} /><Result label="Time to get there" value={r.months == null ? 'Over 100 years' : r.months === 0 ? 'You are there' : `${Math.floor(r.months / 12)} yr ${r.months % 12} mo`} /></div>
    </Box>
  );
}

export function Tools() {
  return (
    <div className="space-y-5">
      <PageHeader title="Calculators" sub="Quick what if math. Nothing here touches your data." />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start"><Compound /><Loan /><Emergency /><FI /></div>
      <p className="text-xs text-subtle flex items-center gap-1.5"><Calculator size={13} /> Estimates only, not financial advice.</p>
    </div>
  );
}
