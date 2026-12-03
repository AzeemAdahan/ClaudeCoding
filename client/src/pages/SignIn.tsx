import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Lock, PlayCircle, ShieldCheck, Sparkles, Landmark } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { toast } from '../lib/store';
import type { AppConfig } from '../lib/types';
import { usePlaid } from '../components/plaid';
import { Logo } from '../components/Layout';
import { Button, Callout } from '../components/ui';

export function signInWithPlaid(publicToken: string) {
  return api.post<{ created: boolean }>('/auth/plaid', { public_token: publicToken });
}

function Preview() {
  // Decorative product preview. Static, not real data.
  return (
    <div className="relative w-full max-w-md mx-auto select-none" aria-hidden>
      <div className="rounded-2xl bg-white/95 text-slate-900 p-5 shadow-2xl shadow-black/20 anim-up">
        <p className="text-xs font-medium text-slate-500">Net worth</p>
        <p className="text-3xl font-semibold tracking-tight mt-1 num">$67,975.40</p>
        <p className="text-xs text-emerald-600 font-medium mt-1">▲ $4,262 this month</p>
        <svg viewBox="0 0 300 80" className="w-full mt-3"><defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#5b5bd6" stopOpacity=".35" /><stop offset="1" stopColor="#5b5bd6" stopOpacity="0" /></linearGradient></defs>
          <path d="M0 62 C30 58 50 60 80 48 S130 44 160 34 S230 30 300 8 V80 H0Z" fill="url(#g)" /><path d="M0 62 C30 58 50 60 80 48 S130 44 160 34 S230 30 300 8" fill="none" stroke="#5b5bd6" strokeWidth="2.5" strokeLinecap="round" /></svg>
      </div>
      <div className="absolute -bottom-10 -left-6 w-60 rounded-2xl bg-white/95 text-slate-900 p-4 shadow-2xl shadow-black/20 anim-up" style={{ animationDelay: '.12s' }}>
        <p className="text-xs font-medium text-slate-500 mb-2">Due this week</p>
        {[['Netflix', '$17.99', '#e50914'], ['Comcast', '$64.99', '#257de0'], ['Geico', '$132.40', '#00b894']].map(([n, a, c]) => (
          <div key={n} className="flex items-center justify-between text-sm py-1"><span className="flex items-center gap-2"><i className="size-2 rounded-full" style={{ background: c }} />{n}</span><span className="num font-medium">{a}</span></div>
        ))}
      </div>
      <div className="absolute -top-6 -right-4 rounded-2xl bg-white/95 text-slate-900 px-4 py-3 shadow-2xl shadow-black/20 anim-up" style={{ animationDelay: '.22s' }}>
        <p className="text-xs text-slate-500">Savings rate</p><p className="text-xl font-semibold num">28.4%</p>
      </div>
    </div>
  );
}

export function SignIn({ config }: { config: AppConfig }) {
  const qc = useQueryClient();
  const [demoLoading, setDemoLoading] = useState(false);

  const { start, busy, node } = usePlaid({
    purpose: 'signin',
    fetchToken: async () => (await api.post<{ link_token: string }>('/auth/link-token')).link_token,
    onSuccess: async (pt) => {
      const r = await signInWithPlaid(pt);
      toast.success(r.created ? 'Welcome to Ledger. Pulling in your accounts…' : 'Welcome back.');
      await qc.invalidateQueries();
    },
  });

  const demo = async () => {
    setDemoLoading(true);
    try { await api.post('/auth/demo'); await qc.invalidateQueries(); }
    catch (e) { toast.error((e as Error).message); setDemoLoading(false); }
  };

  return (
    <div className="min-h-dvh grid lg:grid-cols-[1.05fr_1fr]">
      <section className="hidden lg:flex relative overflow-hidden flex-col justify-between p-12 text-white" style={{ background: 'linear-gradient(135deg,#3b3bb3 0%,#5b5bd6 45%,#7c5ce0 100%)' }}>
        <div className="absolute -top-32 -right-32 size-[28rem] rounded-full bg-white/10 blur-3xl" />
        <div className="absolute -bottom-40 -left-24 size-[26rem] rounded-full bg-fuchsia-400/20 blur-3xl" />
        <div className="relative flex items-center gap-2.5"><Logo size={36} /><span className="text-xl font-semibold tracking-tight">Ledger</span></div>
        <div className="relative my-10"><Preview /></div>
        <div className="relative">
          <h2 className="text-3xl font-semibold tracking-tight leading-tight max-w-md">Every dollar, in one place. Fully yours.</h2>
          <ul className="mt-6 space-y-3 text-white/85 text-[15px]">
            {[[Sparkles, 'Build your own dashboards, widgets and budgets'], [Landmark, 'Bills, subscriptions and income tracked automatically'], [ShieldCheck, 'Self-hosted. Your data never leaves your server']].map(([I, t]: any) => (
              <li key={t} className="flex items-center gap-3"><span className="size-8 rounded-lg bg-white/15 grid place-items-center"><I size={17} /></span>{t}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm anim-up">
          <div className="lg:hidden flex items-center gap-2.5 mb-10"><Logo /><span className="text-lg font-semibold">Ledger</span></div>
          <h1 className="text-[28px] font-semibold tracking-tight">{config.plaidEnabled ? 'Sign in' : 'Welcome to Ledger'}</h1>
          <p className="text-muted mt-2 text-[15px] leading-relaxed">{config.plaidEnabled ? "Your bank is your login. Connect through Plaid and you're in. No password to remember." : 'Bank linking is switched off while you get familiar. Jump in with demo data and try everything.'}</p>

          <div className="mt-8 space-y-3">
            {config.plaidEnabled && <Button variant="primary" size="lg" className="w-full" onClick={start} loading={busy} disabled={!config.plaidConfigured} icon={<Lock size={17} />}>
              Continue with Plaid
            </Button>}
            {config.demoEnabled && (
              <>
                {config.plaidEnabled && <div className="flex items-center gap-3 text-xs text-subtle my-1"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>}
                <Button size="lg" variant={config.plaidEnabled ? 'secondary' : 'primary'} className="w-full" onClick={demo} loading={demoLoading} icon={<PlayCircle size={18} />}>Explore with demo data<ArrowRight size={16} className="ml-auto opacity-60" /></Button>
              </>
            )}
          </div>

          {config.plaidEnabled && !config.plaidConfigured && (
            <Callout tone="warn" className="mt-5">
              <p className="font-medium">Plaid isn't connected yet</p>
              <p className="text-muted mt-0.5">Add <code className="text-[12px] bg-surface-2 rounded px-1">PLAID_CLIENT_ID</code> and <code className="text-[12px] bg-surface-2 rounded px-1">PLAID_SECRET</code> to your <code className="text-[12px] bg-surface-2 rounded px-1">.env</code> and restart to sign in with your bank. The demo works without it.</p>
            </Callout>
          )}
          {config.plaidConfigured && config.hasOwner && !config.allowSignups && (
            <p className="text-[13px] text-muted mt-5">This Ledger is private. Sign in with the bank you originally connected.</p>
          )}
          {config.plaidConfigured && config.plaidEnv === 'sandbox' && (
            <p className="text-[13px] text-muted mt-5">Sandbox mode: pick any bank and use <span className="font-medium text-ink">user_good</span> / <span className="font-medium text-ink">pass_good</span>.</p>
          )}

          {config.plaidEnabled && <p className="flex items-start gap-2 text-xs text-subtle mt-8 leading-relaxed"><ShieldCheck size={15} className="shrink-0 mt-px" />Ledger never sees your bank password. Plaid handles the connection, and access tokens are encrypted on your server.</p>}
        </div>
      </section>
      {node}
    </div>
  );
}
