import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CalendarCheck, Check, Lock, PlayCircle, ShieldCheck, Landmark, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { api, LOCAL } from '../lib/api';
import { toast } from '../lib/store';
import type { AppConfig } from '../lib/types';
import { usePlaid } from '../components/plaid';
import { Logo } from '../components/Layout';
import { Button, Callout, cx, Field, Input } from '../components/ui';

export function signInWithPlaid(publicToken: string) {
  return api.post<{ created: boolean }>('/auth/plaid', { public_token: publicToken });
}

/** Decorative preview of the plan screen. Static, not real data. */
function Preview() {
  const days = [['M', 6], ['T', 7], ['W', 8], ['T', 9], ['F', 10], ['S', 11], ['S', 12]] as const;
  const rows = [['Log today\'s spending', 'Habit · Evening', true], ['Move $50 to Emergency fund', 'Weekly saving', true], ['Pay rent', 'Bill · $1,450', false]] as const;
  return (
    <div className="relative w-full max-w-sm mx-auto select-none -rotate-2" aria-hidden>
      <div className="rounded-[32px] bg-white text-slate-900 p-5 shadow-2xl shadow-black/30 anim-up">
        <p className="text-xs text-slate-400">Thursday, December 4</p>
        <p className="text-2xl font-semibold tracking-tight">Your plan</p>
        <div className="grid grid-cols-7 gap-1.5 mt-4">
          {days.map(([l, d], i) => (
            <div key={i} className={cx('rounded-2xl py-1.5 text-center', i === 3 ? 'bg-[#1c3a2b] text-white' : 'bg-slate-50')}>
              <p className="text-[9px] opacity-60">{l}</p><p className="text-sm font-semibold">{d}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 rounded-2xl bg-slate-50 p-3.5">
          <div className="flex items-baseline gap-2"><span className="text-3xl font-light text-[#2f7d4f]">1</span><div><p className="text-sm font-semibold">Fund Emergency fund</p><p className="text-[11px] text-slate-500">$6,400 of $10,000 saved</p></div></div>
          <div className="mt-2 h-1.5 rounded-full bg-slate-200"><div className="h-full w-[64%] rounded-full bg-[#2f7d4f]" /></div>
        </div>
        <div className="mt-3 space-y-2">
          {rows.map(([t, s, done]) => (
            <div key={t} className="flex items-center gap-2.5">
              <span className={cx('size-6 rounded-lg grid place-items-center border', done ? 'bg-[#2f7d4f] border-[#2f7d4f] text-white' : 'border-slate-200')}>{done && <Check size={14} strokeWidth={3} />}</span>
              <div className="flex-1 rounded-2xl bg-slate-50 px-3 py-2"><p className="text-[13px] font-medium">{t}</p><p className="text-[11px] text-slate-500">{s}</p></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PlaidSignIn() {
  const qc = useQueryClient();
  const { start, busy, node } = usePlaid({
    purpose: 'signin',
    fetchToken: async () => (await api.post<{ link_token: string }>('/auth/link-token')).link_token,
    onSuccess: async (pt) => {
      const r = await signInWithPlaid(pt);
      toast.success(r.created ? 'Welcome to Finance Pro. Pulling in your accounts…' : 'Welcome back.');
      await qc.invalidateQueries();
    },
  });
  return <>{<Button size="lg" className="w-full" onClick={start} loading={busy} icon={<Landmark size={17} />}>Continue with your bank</Button>}{node}</>;
}

export function SignIn({ config }: { config: AppConfig }) {
  const qc = useQueryClient();
  const setup = !config.hasOwner;
  const [name, setName] = useState('');
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (setup) {
      if (!name.trim()) return setError('What should we call you?');
      if (pass.length < 6) return setError('Use at least 6 characters.');
      if (pass !== again) return setError('The two passcodes do not match.');
    }
    setBusy(true);
    try {
      if (setup) await api.post('/auth/setup', { name: name.trim(), passcode: pass });
      else await api.post('/auth/login', { passcode: pass });
      await qc.invalidateQueries();
    } catch (err) { setError((err as Error).message); setBusy(false); setPass(''); }
  };

  const demo = async () => {
    setDemoLoading(true);
    try { await api.post('/auth/demo'); await qc.invalidateQueries(); }
    catch (e) { toast.error((e as Error).message); setDemoLoading(false); }
  };

  const plaidOwnerOnly = config.hasOwner && !config.passcodeSet;

  return (
    <div className="min-h-dvh grid lg:grid-cols-[1.05fr_1fr]">
      <section className="hidden lg:flex relative overflow-hidden flex-col justify-between p-12 text-white" style={{ background: 'linear-gradient(145deg,#12281d 0%,#1c3a2b 50%,#2c5a40 100%)' }}>
        <div className="absolute -top-32 -right-32 size-[28rem] rounded-full bg-emerald-300/10 blur-3xl" />
        <div className="absolute -bottom-40 -left-24 size-[26rem] rounded-full bg-lime-200/10 blur-3xl" />
        <div className="relative flex items-center gap-2.5"><Logo size={36} /><span className="text-xl font-semibold tracking-tight">Finance Pro</span></div>
        <div className="relative my-10"><Preview /></div>
        <div className="relative">
          <h2 className="text-3xl font-semibold tracking-tight leading-tight max-w-md">A calm plan for your money. Entirely yours.</h2>
          <ul className="mt-6 space-y-3 text-white/85 text-[15px]">
            {[[CalendarCheck, 'A daily plan with habits, bills and goals'], [Sparkles, 'Budgets, debt payoff, forecasts and insights'], [ShieldCheck, (LOCAL ? 'Private by design. Your data stays on this iPhone' : 'Self-hosted. Your data never leaves your server')]].map(([I, t]: any) => (
              <li key={t} className="flex items-center gap-3"><span className="size-8 rounded-xl bg-white/12 grid place-items-center"><I size={17} /></span>{t}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm anim-up">
          <div className="lg:hidden flex items-center gap-2.5 mb-10"><Logo /><span className="text-lg font-semibold tracking-tight">Finance Pro</span></div>
          <h1 className="text-[30px] font-semibold tracking-tight">{setup ? 'Make it yours' : 'Welcome back'}</h1>
          <p className="text-muted mt-2 text-[15px] leading-relaxed">
            {setup ? (LOCAL ? 'Pick a passcode. Everything stays on this iPhone, and no bank connection is needed.' : 'Pick a passcode. Everything stays on your server, and no bank connection is needed.') : 'Enter your passcode to unlock your money.'}
          </p>

          {!plaidOwnerOnly && (
            <form onSubmit={submit} className="mt-7 space-y-3.5">
              {setup && <Field label="Your name"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Sam" maxLength={40} autoComplete="given-name" /></Field>}
              <Field label="Passcode" error={error && !setup ? error : undefined}>
                <Input autoFocus={!setup} type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder={setup ? 'At least 6 characters' : 'Passcode'} autoComplete={setup ? 'new-password' : 'current-password'} />
              </Field>
              {setup && <Field label="Confirm passcode" error={error}><Input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></Field>}
              <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} icon={<Lock size={16} />}>{setup ? 'Create my account' : 'Unlock'}</Button>
            </form>
          )}

          {config.plaidEnabled && (
            <div className="mt-3"><PlaidSignIn /></div>
          )}
          {plaidOwnerOnly && !config.plaidEnabled && <Callout tone="warn" className="mt-6">This Finance Pro was created with bank sign-in, which is switched off. Turn on PLAID_ENABLED to get back in.</Callout>}

          {config.demoEnabled && (
            <>
              <div className="flex items-center gap-3 text-xs text-subtle my-5"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
              <Button size="lg" className="w-full" onClick={demo} loading={demoLoading} icon={<PlayCircle size={18} />}>Explore with demo data<ArrowRight size={16} className="ml-auto opacity-60" /></Button>
              <p className="text-xs text-subtle mt-2 text-center">Sample data in a separate sandbox. It does not touch your own.</p>
            </>
          )}

          <p className="flex items-start gap-2 text-xs text-subtle mt-8 leading-relaxed"><ShieldCheck size={15} className="shrink-0 mt-px" />{LOCAL ? 'Your passcode is hashed on this iPhone and never leaves it. Nothing is sent to anyone else.' : 'Your passcode is hashed on your server and never leaves it. Nothing is sent to anyone else.'}</p>
        </div>
      </section>
    </div>
  );
}
