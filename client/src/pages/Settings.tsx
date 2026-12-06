import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarDays, Check, Copy, Download, EyeOff, KeyRound, Monitor, Moon, RotateCcw, ShieldCheck, Smartphone, Sun, Trash2, Upload, CloudUpload, ScanText, FileSpreadsheet, BellRing } from 'lucide-react';
import { api, LOCAL } from '../lib/api';
import { openScan, setShowIncome, useShowIncome, ACCENTS, applyAccent, applyTheme, setPrivate, toast, useAccent, usePrivate, useTheme, type Theme } from '../lib/store';
import { setCurrency } from '../lib/format';
import { downloadApi, saveFile } from '../lib/files';
import { AgentKeyForm } from '../components/AgentSheet';
import { useAgentSettings } from '../lib/agent';
import { BackupWhereSettings } from '../components/BackupWhere';
import { backupNow, useBackupTarget } from '../lib/backupTarget';
import { FREQ_LABELS, markBackup, reminderICS, setBackupFreq, useBackupStatus, type BackupFreq } from '../lib/backup';
import { useAccounts, useAction, useApi, useSession } from '../lib/hooks';
import { Badge, Button, Callout, Card, Field, Input, Modal, PageHeader, SectionTitle, Select, Switch } from '../components/ui';

const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'AUD', 'JPY', 'CHF', 'MXN', 'INR', 'NZD', 'SGD', 'SEK', 'AED'];

export function SettingsPage() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const { data: session } = useSession();
  const { data } = useApi<{ counts: { transactions: number; accounts: number; connections: number }; plaid: { configured: boolean; env: string } }>('/settings');
  const theme = useTheme();
  const accent = useAccent();
  const priv = usePrivate();
  const showIncome = useShowIncome();
  const [name, setName] = useState('');
  const [currency, setCur] = useState('USD');
  const [danger, setDanger] = useState<'reset' | 'delete' | null>(null);
  const [confirmText, setConfirmText] = useState('');
  useEffect(() => { if (session?.user) { setName(session.user.name); setCur(session.user.currency); } }, [session?.user]);

  const save = useAction(() => api.patch('/settings', { name: name.trim(), currency }), { success: 'Saved', invalidate: [['session'], ['settings']], onSuccess: () => setCurrency(currency) });
  const reset = useAction(() => api.post('/settings/reset', { confirm: 'RESET' }), { success: 'All data cleared', onSuccess: () => { setDanger(null); setConfirmText(''); } });
  const wipe = useAction(() => api.post('/settings/delete-account', { confirm: 'DELETE' }), { onSuccess: () => { qc.clear(); location.href = import.meta.env.BASE_URL; } });
  const demo = Boolean(session?.user?.is_demo);
  const word = danger === 'reset' ? 'RESET' : 'DELETE';

  return (
    <div className="max-w-3xl mx-auto">
      <PageHeader title="Settings" />
      <div className="space-y-5">
        <Card className="anim-up">
          <SectionTitle title="Profile" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Display name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></Field>
            <Field label="Currency"><Select value={currency} onChange={(e) => setCur(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          </div>
          <div className="mt-4 flex justify-end"><Button variant="primary" size="sm" loading={save.isPending} disabled={!name.trim() || (name === session?.user?.name && currency === session?.user?.currency)} onClick={() => save.mutate()}>Save changes</Button></div>
        </Card>

        <Card className="anim-up">
          <SectionTitle title="Appearance" />
          <div className="grid grid-cols-3 gap-3">
            {([['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', Monitor]] as [Theme, string, typeof Sun][]).map(([t, l, I]) => (
              <button key={t} onClick={() => applyTheme(t)} className={`rounded-2xl border p-3.5 flex flex-col items-center gap-2 text-sm font-medium transition-all ${theme === t ? 'border-brand bg-brand-soft text-brand ring-2 ring-brand/20' : 'border-line text-muted hover:bg-surface-2'}`}><I size={20} />{l}</button>
            ))}
          </div>
          <p className="text-[13px] font-medium mt-5 mb-2">Color</p>
          <div className="flex flex-wrap gap-3">
            {ACCENTS.map((a) => (
              <button key={a.key} onClick={() => applyAccent(a.key)} aria-label={a.label} aria-pressed={accent === a.key} title={a.label}
                className={`size-11 rounded-full grid place-items-center text-white transition-transform active:scale-95 ${accent === a.key ? 'ring-2 ring-offset-2 ring-offset-surface ring-ink/70' : ''}`} style={{ background: a.color }}>{accent === a.key && <Check size={18} strokeWidth={3} />}</button>
            ))}
          </div>
          <div className="flex items-center justify-between mt-5 rounded-2xl border border-line p-3.5">
            <div className="flex items-start gap-3"><EyeOff size={18} className="text-muted mt-0.5" /><div><p className="text-sm font-medium">Privacy mode</p><p className="text-xs text-muted">Blur every amount. Press and hold a number to peek. Handy on the train.</p></div></div>
            <Switch checked={priv} onChange={setPrivate} label="Privacy mode" />
          </div>
        </Card>

        <ClaudeCard />

        <Card className="anim-up">
          <SectionTitle title="What to track" />
          <div className="flex items-center justify-between rounded-2xl border border-line p-3.5 gap-4">
            <div><p className="text-sm font-medium">Show income</p><p className="text-xs text-muted mt-0.5">Off keeps Finance Pro about spending only. Paychecks, deposits and income charts stay out of sight. Turn on to track money coming in too.</p></div>
            <Switch checked={showIncome} onChange={setShowIncome} label="Show income" />
          </div>
        </Card>

        {LOCAL ? <LocalCapture /> : <CaptureCard />}

        {!demo && <Passcode />}

        <Card className="anim-up">
          <SectionTitle title="Your data" sub={data ? `${data.counts.transactions.toLocaleString()} transactions across ${data.counts.accounts} accounts` : undefined} />
          <div className="flex flex-wrap gap-2">
            <Button icon={<FileSpreadsheet size={15} />} onClick={() => nav('/data')}>Import or export CSV</Button>
            <SaveToPhone />
            <Button icon={<Download size={15} />} onClick={async () => { await downloadApi('/settings/export', 'finance-pro-backup.json'); markBackup(); }}>Full backup (JSON)</Button>
            <Button icon={<CalendarDays size={15} />} onClick={() => downloadApi('/recurring/calendar.ics', 'finance-pro-bills.ics')}>Bills for your calendar</Button>
            {!demo && <Restore />}
          </div>
          {<BackupWhereSettings setup={sp.get('backup') === 'setup'} />}
          <BackupReminder />
          <p className="text-xs text-muted mt-3 leading-relaxed">Everything is yours. Back up now saves a copy where you chose above, and Restore a backup reads it back from there. The calendar file adds every bill and paycheck as a repeating event.</p>
        </Card>

        {session?.config.plaidEnabled && (
          <Card className="anim-up">
            <SectionTitle title="Bank connections" />
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3"><span className="text-muted">Plaid environment</span>{data?.plaid.configured ? <Badge tone={data.plaid.env === 'production' ? 'pos' : 'warn'}>{data.plaid.env}</Badge> : <Badge>Not configured</Badge>}</div>
              <div className="flex items-center justify-between gap-3"><span className="text-muted">Connected banks</span><span className="font-medium num">{data?.counts.connections ?? '…'}</span></div>
            </div>
            <p className="flex items-start gap-2 text-xs text-muted mt-4 leading-relaxed"><ShieldCheck size={15} className="shrink-0 mt-px text-pos" />Access tokens are encrypted at rest. Manage banks from the Accounts page.</p>
          </Card>
        )}

        <p className="text-center text-xs text-subtle">Finance Pro · version {__BUILD__}</p>

        <Card className="anim-up border-neg/30">
          <SectionTitle title="Danger zone" />
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">Reset all data</p><p className="text-xs text-muted">Clears transactions, budgets, rules, goals, dashboards and manual accounts.</p></div><Button icon={<RotateCcw size={15} />} onClick={() => { setConfirmText(''); setDanger('reset'); }}>Reset</Button></div>
            <div className="h-px bg-line" />
            <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">Delete account</p><p className="text-xs text-muted">Permanently deletes everything{session?.config.plaidEnabled ? ' and revokes every bank connection' : ''}.</p></div><Button variant="danger" icon={<Trash2 size={15} />} onClick={() => { setConfirmText(''); setDanger('delete'); }}>Delete account</Button></div>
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

function Passcode() {
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState(''), [next, setNext] = useState(''), [again, setAgain] = useState('');
  const change = useAction(() => api.post('/settings/passcode', { current: cur, next }), { success: 'Passcode changed', onSuccess: () => { setOpen(false); setCur(''); setNext(''); setAgain(''); } });
  const ok = cur.length > 0 && next.length >= 6 && next === again;
  return (
    <Card className="anim-up">
      <SectionTitle title="Security" />
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-start gap-3"><KeyRound size={18} className="text-muted mt-0.5" /><div><p className="text-sm font-medium">Passcode</p><p className="text-xs text-muted">Six characters or more. It protects the whole app.</p></div></div>
        <Button size="sm" onClick={() => setOpen(true)}>Change</Button>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Change passcode" size="sm" footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" disabled={!ok} loading={change.isPending} onClick={() => change.mutate()}>Change passcode</Button></>}>
        <div className="space-y-4">
          <Field label="Current passcode"><Input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" autoFocus /></Field>
          <Field label="New passcode" hint="At least 6 characters."><Input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" /></Field>
          <Field label="New passcode again" error={again && next !== again ? 'These do not match' : undefined}><Input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></Field>
        </div>
      </Modal>
    </Card>
  );
}


/** Backs up the way chosen under Where backups go: share sheet, or straight to an iCloud Drive folder. */
function SaveToPhone() {
  const { last } = useBackupStatus();
  const t = useBackupTarget();
  const [busy, setBusy] = useState(false);
  const days = last ? Math.floor((Date.now() - last) / 86_400_000) : null;
  const run = () => { setBusy(true); backupNow().catch((e) => toast.error(e.message)).finally(() => setBusy(false)); };
  return (
    <div className="w-full mb-1">
      <Button variant="primary" icon={<CloudUpload size={15} />} loading={busy} onClick={run}>Back up now</Button>
      <p className="text-xs text-muted mt-2 leading-relaxed">
        {t.mode === 'folder' ? <>Saves to <b className="font-semibold text-ink">iCloud Drive › {t.folder.split('/').join(' › ')}</b>. </> : <>Tap it, then choose <b className="font-semibold text-ink">Save to Files</b> and pick a folder. </>}
        {days === null ? 'No backup saved from this device yet.' : days === 0 ? 'Last saved today.' : `Last saved ${days} day${days === 1 ? '' : 's'} ago.`}
      </p>
    </div>
  );
}

function BackupReminder() {
  const { freq, days } = useBackupStatus();
  const ics = () => saveFile('finance-pro-backup-reminder.ics', reminderICS(freq === 'off' ? 'weekly' : freq), 'text/calendar');
  return (
    <div className="mt-4 rounded-2xl border border-line p-4">
      <div className="flex items-center gap-3">
        <span className="size-9 rounded-full bg-brand-soft text-brand grid place-items-center shrink-0"><BellRing size={17} /></span>
        <div className="flex-1 min-w-0"><p className="text-sm font-medium whitespace-nowrap">Backup reminder</p><p className="text-xs text-muted">{days === null ? 'No backup yet.' : days === 0 ? 'Backed up today.' : `Last backup ${days} day${days === 1 ? '' : 's'} ago.`}</p></div>
        <div className="w-32 shrink-0"><Select compact value={freq} onChange={(e) => setBackupFreq(e.target.value as BackupFreq)} aria-label="Reminder frequency">{(Object.keys(FREQ_LABELS) as BackupFreq[]).map((f) => <option key={f} value={f}>{FREQ_LABELS[f]}</option>)}</Select></div>
      </div>
      <p className="text-xs text-muted mt-3 leading-relaxed">Your data lives only on this phone, so a copy in iCloud Drive is your safety net. A web app cannot send alerts while it is closed, so you get a banner on the Plan page when a backup is due. Want iOS to remind you too? Add a repeating event to your calendar.</p>
      {freq !== 'off' && <Button size="sm" className="mt-3" icon={<CalendarDays size={14} />} onClick={ics}>Add repeating reminder to Calendar</Button>}
    </div>
  );
}

function Restore() {
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<any>(null);
  const [text, setText] = useState('');
  const run = useAction(() => api.post('/settings/import', { confirm: 'RESTORE', data: file }), { success: 'Backup restored', onSuccess: () => { setFile(null); setText(''); } });
  const pick = async (f?: File) => {
    if (!f) return;
    try { const j = JSON.parse(await f.text()); if (j.app !== 'ledger') throw new Error('x'); setFile(j); } catch { toast.error('That is not a Finance Pro backup file'); }
    if (ref.current) ref.current.value = '';
  };
  return (
    <>
      <input ref={ref} type="file" accept="application/json,.json,text/plain,.txt" hidden onChange={(e) => pick(e.target.files?.[0])} />
      <Button icon={<Upload size={15} />} onClick={() => ref.current?.click()}>Restore a backup</Button>
      <Modal open={Boolean(file)} onClose={() => setFile(null)} size="sm" title="Restore this backup?" footer={<><Button onClick={() => setFile(null)}>Cancel</Button><Button variant="danger" disabled={text !== 'RESTORE'} loading={run.isPending} onClick={() => run.mutate()}>Replace my data</Button></>}>
        <Callout tone="neg" className="mb-4">This replaces everything currently in Finance Pro with the backup. Export first if you want a way back.</Callout>
        <Field label="Type RESTORE to confirm"><Input value={text} onChange={(e) => setText(e.target.value)} autoFocus /></Field>
      </Modal>
    </>
  );
}

function Copyable({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-2xl bg-surface-2 pl-3.5 pr-1.5 py-1.5">
      <span className="text-xs text-muted shrink-0">{label}</span>
      <code className="flex-1 min-w-0 truncate text-[13px] text-ink">{value}</code>
      <button onClick={async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); } catch { toast.error('Copy failed. Select it and copy by hand.'); } }}
        className="size-9 grid place-items-center rounded-xl text-muted hover:text-ink hover:bg-surface" aria-label={`Copy ${label}`}>{done ? <Check size={16} className="text-pos" /> : <Copy size={16} />}</button>
    </div>
  );
}

/** Phone-only build: no server to post to, so the Shortcut opens a link that files the purchase on this device. */
function LocalCapture() {
  const nav = useNavigate();
  const link = `${location.origin}${location.pathname}#/capture?merchant=`;
  return (
    <Card className="anim-up">
      <SectionTitle title="Capture purchases" sub="Screenshot scanning works everywhere. Tap to pay needs one Shortcut." />
      <div className="flex gap-3 rounded-2xl bg-brand-soft p-4 text-sm leading-relaxed">
        <Smartphone size={18} className="text-brand shrink-0 mt-0.5" />
        <p>Everything here lives on this iPhone, so there is no server for a Shortcut to post to. Two ways to log a purchase fast: screenshot the bank banner and tap <b>Scan a screenshot</b> (works inside the app, nothing leaves your phone), or use a Shortcut that opens a link after Apple Pay.</p>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" icon={<ScanText size={15} />} onClick={openScan}>Scan a screenshot</Button>
        <Button size="sm" onClick={() => nav('/capture?merchant=Test%20Coffee&amount=4.50')}>Try the link</Button>
      </div>
      <h3 className="font-semibold text-[15px] mt-6 mb-2">Optional: file purchases after Apple Pay</h3>
      <ol className="list-decimal pl-5 space-y-2 text-sm leading-relaxed text-muted marker:text-ink">
        <li>Open <b className="text-ink">Shortcuts</b>, then <b className="text-ink">Automation</b>, then New Automation, then <b className="text-ink">Transaction</b>. Pick your cards and choose <b className="text-ink">Run Immediately</b>.</li>
        <li>Add the action <b className="text-ink">Open URLs</b> and set it to this link, dropping the variables from the Transaction in after each equals sign:</li>
      </ol>
      <div className="mt-2 rounded-xl bg-surface-2 p-3 text-[13px] break-all"><code>{link}<span className="text-brand">Merchant</span>&amp;amount=<span className="text-brand">Amount</span>&amp;card=<span className="text-brand">Card or Pass</span></code></div>
      <Callout tone="warn" className="mt-4">Heads up: an app on your Home Screen and Safari keep separate data on iPhone. A Shortcut opens links in Safari, so this link files into the Safari copy, not the Home Screen app. Pick one place to live. If you use the Home Screen app, use screenshots. If you use Finance Pro in Safari, the Shortcut works.</Callout>
    </Card>
  );
}

function CaptureCard() {
  const qc = useQueryClient();
  const { data: cap } = useApi<{ enabled: boolean; account_id: number | null }>('/settings/capture');
  const { data: accts } = useAccounts();
  const [token, setToken] = useState<string | null>(null);
  const [steps, setSteps] = useState(false);
  const url = `${location.origin}/api/capture`;
  const refresh = () => qc.invalidateQueries({ queryKey: ['/settings/capture'] });
  const make = useAction(() => api.post<{ token: string }>('/settings/capture/token'), { invalidate: [['/settings/capture']], onSuccess: (d) => setToken(d.token) });
  const off = useAction(() => api.del('/settings/capture/token'), { success: 'Capture turned off', onSuccess: () => { setToken(null); refresh(); } });
  const setAcct = useAction((id: number | null) => api.patch('/settings/capture', { account_id: id }), { success: 'Saved', invalidate: [['/settings/capture']] });
  const test = useAction(async () => {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ text: 'Apple Pay: $4.50 at Test Coffee', merchant: 'Test Coffee', amount: 4.5 }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'The test failed');
    return j;
  }, { success: 'Test worked. Look for Test Coffee in your review inbox.' });
  const cash = (accts?.accounts ?? []).filter((a) => !a.item_id && !a.is_hidden);
  const local = /^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname);

  return (
    <Card className="anim-up">
      <div className="flex items-start justify-between gap-3">
        <SectionTitle title="Capture from your iPhone" sub="Log a purchase the moment you tap to pay" />
        {cap?.enabled ? <Badge tone="pos">On</Badge> : <Badge>Off</Badge>}
      </div>
      <div className="flex gap-3 rounded-2xl bg-brand-soft p-4 text-sm leading-relaxed">
        <Smartphone size={18} className="text-brand shrink-0 mt-0.5" />
        <p>Here is how it works. iPhone does not let any app read your notifications, so Finance Pro cannot watch the banner itself. What it can do is catch the same event two ways: Apple Pay taps, and bank text messages. A Shortcut on your phone sends the details here, and the transaction lands in your review inbox in about a second.</p>
      </div>

      {local && <Callout tone="warn" className="mt-4">You are on a local address. Your iPhone can only reach this server on the same Wi-Fi. For capture to work anywhere, host Finance Pro on the internet over HTTPS. The README has the steps.</Callout>}

      {!cap?.enabled && !token ? (
        <div className="mt-4"><Button variant="primary" icon={<KeyRound size={15} />} loading={make.isPending} onClick={() => make.mutate()}>Turn on capture</Button></div>
      ) : (
        <div className="mt-4 space-y-3">
          {token ? (
            <>
              <Callout tone="info">Copy your key now. For safety it is shown once. If you lose it, make a new one and update your Shortcut.</Callout>
              <Copyable label="Key" value={token} />
            </>
          ) : <p className="text-sm text-muted">Your key is set. Make a new one if you lose it. The old one stops working.</p>}
          <Copyable label="URL" value={url} />
          <Field label="Account for captures with no card info" hint="Finance Pro matches the last four digits of a card first, then falls back to this account.">
            <Select value={cap?.account_id ?? ''} onChange={(e) => setAcct.mutate(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Pick automatically</option>{cash.map((a) => <option key={a.id} value={a.id}>{a.name}{a.mask ? ` ··${a.mask}` : ''}</option>)}
            </Select>
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setSteps(true)}>Setup steps</Button>
            {token && <Button size="sm" loading={test.isPending} onClick={() => test.mutate()}>Send a test</Button>}
            <Button size="sm" loading={make.isPending} onClick={() => make.mutate()}>New key</Button>
            <Button size="sm" variant="ghost" className="text-neg" loading={off.isPending} onClick={() => off.mutate()}>Turn off</Button>
          </div>
        </div>
      )}

      <Modal open={steps} onClose={() => setSteps(false)} title="Set up capture on iPhone" size="lg">
        <div className="space-y-6 text-sm leading-relaxed">
          <section>
            <h3 className="font-semibold text-[15px] mb-2">One time: build the Shortcut</h3>
            <ol className="list-decimal pl-5 space-y-2 text-muted marker:text-ink">
              <li>Open the <b className="text-ink">Shortcuts</b> app, tap the plus, and name it <b className="text-ink">Log to Finance Pro</b>.</li>
              <li>Add the action <b className="text-ink">Get Contents of URL</b>.</li>
              <li>URL: <code className="text-ink">{url}</code></li>
              <li>Tap Show More. Set Method to <b className="text-ink">POST</b>.</li>
              <li>Under Headers add <code className="text-ink">Authorization</code> with the value <code className="text-ink">Bearer your-key</code>.</li>
              <li>Set Request Body to <b className="text-ink">JSON</b>. Add a Text field named <code className="text-ink">text</code> and drop the <b className="text-ink">Shortcut Input</b> variable in as its value.</li>
            </ol>
          </section>
          <section>
            <h3 className="font-semibold text-[15px] mb-2">Apple Pay taps</h3>
            <ol className="list-decimal pl-5 space-y-2 text-muted marker:text-ink">
              <li>Shortcuts, then <b className="text-ink">Automation</b>, then New Automation, then <b className="text-ink">Transaction</b>.</li>
              <li>Pick your cards. Choose <b className="text-ink">Run Immediately</b> so it never asks.</li>
              <li>Add the action <b className="text-ink">Run Shortcut</b>, pick Log to Finance Pro, and pass <b className="text-ink">Shortcut Input</b>.</li>
              <li>Better: in the JSON body skip <code className="text-ink">text</code> and add three fields from the Transaction input. <code className="text-ink">merchant</code> gets the <b className="text-ink">Merchant</b>, <code className="text-ink">amount</code> gets the <b className="text-ink">Amount</b>, and <code className="text-ink">card</code> gets <b className="text-ink">Card or Pass</b>. Finance Pro matches the card name to your account, so name your cards the way Wallet does, like Amex Gold.</li>
            </ol>
          </section>
          <section>
            <h3 className="font-semibold text-[15px] mb-2">Bank text messages</h3>
            <ol className="list-decimal pl-5 space-y-2 text-muted marker:text-ink">
              <li>New Automation, then <b className="text-ink">Message</b>. Fill in <b className="text-ink">Message Contains</b> with a word your bank uses, like <i>purchase</i> or <i>charged</i>. Add your bank's number as the sender.</li>
              <li>Choose <b className="text-ink">Run Immediately</b>, then run Log to Finance Pro with the message as input.</li>
              <li>Finance Pro reads the amount, merchant and card digits out of the text on its own.</li>
            </ol>
          </section>
          <section>
            <h3 className="font-semibold text-[15px] mb-2">Fastest fallback: a screenshot</h3>
            <p className="text-muted">No automation needed. Screenshot any bank alert, then use Scan a screenshot in the plus menu, More, or Transactions. Finance Pro reads the card, amount and date on your device and files it. Do this once at the end of the day for everything you missed.</p>
          </section>
          <Callout tone="info">Captured items show up in your Plan under To review, already sorted by your rules. Fix a category and it drops off the list. Turn on Run Immediately and iOS may still show a small banner each time. That is Apple's rule, not Finance Pro's.</Callout>
          <section>
            <h3 className="font-semibold text-[15px] mb-2">What Finance Pro understands</h3>
            <p className="text-muted">POST JSON with any of: <code className="text-ink">text</code> (a whole alert), <code className="text-ink">amount</code>, <code className="text-ink">merchant</code>, <code className="text-ink">card</code> (last four digits or an account name), <code className="text-ink">date</code>, and <code className="text-ink">type</code> (<code className="text-ink">income</code> for a deposit).</p>
          </section>
        </div>
      </Modal>
    </Card>
  );
}

function ClaudeCard() {
  const { key } = useAgentSettings();
  return (
    <Card className="anim-up">
      <SectionTitle title="Claude assistant" sub={key ? 'On. Tap Claude at the top of any screen.' : 'Add things, edit them and ask questions by typing what you want'} />
      <AgentKeyForm />
    </Card>
  );
}
