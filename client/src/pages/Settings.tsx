import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Download, Monitor, Moon, Sun, Trash2, RotateCcw, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { applyTheme, useTheme, type Theme } from '../lib/store';
import { setCurrency } from '../lib/format';
import { useAction, useApi, useSession } from '../lib/hooks';
import { Badge, Button, Callout, Card, Field, Input, Modal, PageHeader, SectionTitle, Select } from '../components/ui';

const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'AUD', 'JPY', 'CHF', 'MXN', 'INR'];

export function SettingsPage() {
  const qc = useQueryClient();
  const { data: session } = useSession();
  const { data } = useApi<{ counts: { transactions: number; accounts: number; connections: number }; plaid: { configured: boolean; env: string } }>('/settings');
  const theme = useTheme();
  const [name, setName] = useState('');
  const [currency, setCur] = useState('USD');
  const [danger, setDanger] = useState<'reset' | 'delete' | null>(null);
  const [confirmText, setConfirmText] = useState('');
  useEffect(() => { if (session?.user) { setName(session.user.name); setCur(session.user.currency); } }, [session?.user]);

  const save = useAction(() => api.patch('/settings', { name: name.trim(), currency }), { success: 'Saved', invalidate: [['session'], ['settings']], onSuccess: () => setCurrency(currency) });
  const reset = useAction(() => api.post('/settings/reset', { confirm: 'RESET' }), { success: 'All data cleared', onSuccess: () => { setDanger(null); setConfirmText(''); } });
  const wipe = useAction(() => api.post('/settings/delete-account', { confirm: 'DELETE' }), { onSuccess: () => { qc.clear(); location.href = '/'; } });
  const demo = Boolean(session?.user?.is_demo);
  const word = danger === 'reset' ? 'RESET' : 'DELETE';

  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" />
      <div className="space-y-5">
        <Card className="anim-up">
          <SectionTitle title="Profile" />
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Display name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></Field>
            <Field label="Currency"><Select value={currency} onChange={(e) => setCur(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          </div>
          <div className="mt-4 flex justify-end"><Button variant="primary" size="sm" loading={save.isPending} disabled={!name.trim() || (name === session?.user?.name && currency === session?.user?.currency)} onClick={() => save.mutate()}>Save changes</Button></div>
        </Card>

        <Card className="anim-up">
          <SectionTitle title="Appearance" />
          <div className="grid grid-cols-3 gap-3">
            {([['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', Monitor]] as [Theme, string, typeof Sun][]).map(([t, l, I]) => (
              <button key={t} onClick={() => applyTheme(t)} className={`rounded-xl border p-3.5 flex flex-col items-center gap-2 text-sm font-medium transition-all ${theme === t ? 'border-brand bg-brand-soft text-brand ring-2 ring-brand/20' : 'border-line text-muted hover:bg-surface-2'}`}><I size={20} />{l}</button>
            ))}
          </div>
        </Card>

        <Card className="anim-up">
          <SectionTitle title="Sign-in & bank access" />
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3"><span className="text-muted">Sign-in method</span><span className="font-medium">{demo ? 'Demo session' : 'Plaid'}</span></div>
            <div className="flex items-center justify-between gap-3"><span className="text-muted">Plaid environment</span>{data?.plaid.configured ? <Badge tone={data.plaid.env === 'production' ? 'pos' : 'warn'}>{data.plaid.env}</Badge> : <Badge>Not configured</Badge>}</div>
            <div className="flex items-center justify-between gap-3"><span className="text-muted">Connected banks</span><span className="font-medium num">{data?.counts.connections ?? '…'}</span></div>
          </div>
          <p className="flex items-start gap-2 text-xs text-muted mt-4 leading-relaxed"><ShieldCheck size={15} className="shrink-0 mt-px text-pos" />Bank access tokens are encrypted at rest on your server. Manage or disconnect banks from the Accounts page.</p>
        </Card>

        <Card className="anim-up">
          <SectionTitle title="Your data" sub={data ? `${data.counts.transactions.toLocaleString()} transactions across ${data.counts.accounts} accounts` : undefined} />
          <div className="flex flex-wrap gap-2">
            <a href="/api/transactions/export.csv" download><Button icon={<Download size={15} />}>Transactions (CSV)</Button></a>
            <a href="/api/settings/export" download><Button icon={<Download size={15} />}>Full backup (JSON)</Button></a>
          </div>
          <p className="text-xs text-muted mt-3">Everything is yours. Export it any time, or take the SQLite file from your server's data folder.</p>
        </Card>

        <Card className="anim-up border-neg/30">
          <SectionTitle title="Danger zone" />
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">Reset all data</p><p className="text-xs text-muted">Clears transactions, budgets, rules, goals, dashboards and manual accounts. Bank connections stay and re-sync.</p></div><Button icon={<RotateCcw size={15} />} onClick={() => { setConfirmText(''); setDanger('reset'); }}>Reset</Button></div>
            <div className="h-px bg-line" />
            <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">Delete account</p><p className="text-xs text-muted">Permanently deletes everything and revokes every Plaid connection.</p></div><Button variant="danger" icon={<Trash2 size={15} />} onClick={() => { setConfirmText(''); setDanger('delete'); }}>Delete account</Button></div>
          </div>
        </Card>
      </div>

      <Modal open={Boolean(danger)} onClose={() => setDanger(null)} size="sm" title={danger === 'reset' ? 'Reset all data?' : 'Delete your account?'}
        footer={<><Button onClick={() => setDanger(null)}>Cancel</Button><Button variant="danger" disabled={confirmText !== word} loading={reset.isPending || wipe.isPending} onClick={() => (danger === 'reset' ? reset.mutate() : wipe.mutate())}>{danger === 'reset' ? 'Reset everything' : 'Delete forever'}</Button></>}>
        <Callout tone="neg" className="mb-4">This can't be undone. Consider exporting a backup first.</Callout>
        <Field label={`Type ${word} to confirm`}><Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoFocus /></Field>
      </Modal>
    </div>
  );
}
