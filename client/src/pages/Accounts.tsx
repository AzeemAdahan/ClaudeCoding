import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Banknote, Bitcoin, Building2, CreditCard, EyeOff, Home, Landmark, Link2, MoreHorizontal, PiggyBank, Plus, RefreshCw, TrendingUp, Wallet, Pencil, Trash2, Unplug } from 'lucide-react';
import { api } from '../lib/api';
import { useAccounts, useAction, useApi, useSession } from '../lib/hooks';
import { dueIn, fromCents, money, pct, timeAgo, toCents } from '../lib/format';
import { SwipeRow } from '../components/SwipeRow';
import { toast } from '../lib/store';
import type { Account, AccountType, CardsOverview, PlaidItem } from '../lib/types';
import { usePlaid } from '../components/plaid';
import { Badge, Button, Callout, Card, Checkbox, ConfirmModal, EmptyState, Field, Input, Menu, Modal, MoneyInput, PageHeader, Progress, RangeSelect, SectionTitle, Select, Skeleton, Switch, cx } from '../components/ui';
import { NetWorthWidget } from '../widgets/widgets';
import { RANGES } from '../lib/format';
import { ISSUERS, cardName, issuerFor } from '../lib/cards';

const TYPES: { value: AccountType; label: string; icon: typeof Wallet; group: string }[] = [
  { value: 'checking', label: 'Checking', icon: Landmark, group: 'Cash' }, { value: 'savings', label: 'Savings', icon: PiggyBank, group: 'Cash' }, { value: 'cash', label: 'Cash', icon: Banknote, group: 'Cash' },
  { value: 'credit', label: 'Credit card', icon: CreditCard, group: 'Credit cards' }, { value: 'investment', label: 'Investment', icon: TrendingUp, group: 'Investments' },
  { value: 'crypto', label: 'Crypto', icon: Bitcoin, group: 'Investments' }, { value: 'property', label: 'Property', icon: Home, group: 'Investments' },
  { value: 'loan', label: 'Loan', icon: Building2, group: 'Loans' }, { value: 'other', label: 'Other', icon: Wallet, group: 'Other' },
];
const GROUPS = ['Cash', 'Credit cards', 'Investments', 'Loans', 'Other'];
const meta = (t: string) => TYPES.find((x) => x.value === t) ?? TYPES[TYPES.length - 1];

export function Accounts() {
  const [sp, setSp] = useSearchParams();
  const qc = useQueryClient();
  const { data: session } = useSession();
  const { data } = useAccounts();
  const { data: items } = useApi<PlaidItem[]>('/plaid/items');
  const [range, setRange] = useState('last_12m');
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const [disconnect, setDisconnect] = useState<PlaidItem | null>(null);
  const [keep, setKeep] = useState(true);
  useEffect(() => { if (sp.get('new')) { setEditing('new'); sp.delete('new'); setSp(sp, { replace: true }); } }, [sp, setSp]);

  const demo = Boolean(session?.user?.is_demo);
  const plaidOn = session?.config.plaidConfigured && !demo;
  const connect = usePlaid({
    purpose: 'connect',
    fetchToken: async () => (await api.post<{ link_token: string }>('/plaid/link-token', {})).link_token,
    onSuccess: async (pt) => { await api.post('/plaid/exchange', { public_token: pt }); toast.success('Bank connected. Pulling in your history…'); await qc.invalidateQueries(); },
  });
  const sync = useAction((id: number) => api.post(`/plaid/items/${id}/sync`), { success: 'Synced' });
  const remove = useAction((v: { id: number; keep: boolean }) => api.del(`/plaid/items/${v.id}?keep_data=${v.keep}`), { success: 'Bank disconnected', onSuccess: () => setDisconnect(null) });
  const patch = useAction((v: { id: number; body: Record<string, unknown> }) => api.patch(`/accounts/${v.id}`, v.body));

  return (
    <div>
      <PageHeader title="Accounts" sub={data ? `${data.accounts.length} accounts · net worth ${money(data.totals.net, { whole: true })}` : ' '}
        actions={<>
          <Button size="sm" variant={session?.config.plaidEnabled ? 'secondary' : 'primary'} icon={<Plus size={15} />} onClick={() => setEditing('new')}>Add account</Button>
          {session?.config.plaidEnabled && <Button size="sm" variant="primary" icon={<Link2 size={15} />} onClick={connect.start} loading={connect.busy} disabled={!plaidOn} title={demo ? 'Not available in demo mode' : undefined}>Connect a bank</Button>}
        </>} />
      {demo && <Callout className="mb-5">{session?.config.plaidEnabled ? <>You're exploring demo data. Sign out and use <b>Continue with Plaid</b> to connect a real bank.</> : <>You are exploring demo data. Sign out and create your own passcode to start fresh with your real numbers.</>}</Callout>}
      {!demo && session?.config.plaidEnabled && !session.config.plaidConfigured && <Callout tone="warn" className="mb-5">Plaid isn't configured on this server yet. Add your keys to <code className="text-[12px]">.env</code> to connect banks.</Callout>}

      <Card className="mb-6 anim-up">
        <SectionTitle title="Net worth" action={<RangeSelect value={range} onChange={setRange} options={RANGES.filter((r) => ['last_90', 'last_6m', 'ytd', 'last_12m', 'all'].includes(r.key))} />} />
        <NetWorthWidget config={{ range }} />
      </Card>

      <CardsStrip />

      {items && items.length > 0 && (
        <section className="mb-8">
          <h2 className="text-[15px] font-semibold mb-3">Bank connections</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {items.map((it) => (
              <Card key={it.id} className="flex items-center gap-4">
                <span className="size-11 rounded-xl bg-brand-soft text-brand grid place-items-center shrink-0"><Building2 size={20} /></span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium truncate">{it.institution_name || 'Connected bank'}</p>
                  <p className="text-xs text-muted flex items-center gap-1.5 flex-wrap">
                    {it.status === 'ok' ? <Badge tone="pos">Connected</Badge> : it.status === 'login_required' ? <Badge tone="warn"><AlertTriangle size={11} />Needs re-login</Badge> : it.status === 'pending' ? <Badge tone="brand">Importing…</Badge> : <Badge tone="neg">Error</Badge>}
                    {it.account_count} accounts · synced {timeAgo(it.last_synced_at)}
                  </p>
                  {it.status === 'error' && it.error && <p className="text-xs text-neg mt-1 truncate" title={it.error}>{it.error}</p>}
                </div>
                {it.status === 'login_required' && <Reconnect item={it} />}
                <Button size="sm" icon={<RefreshCw size={14} className={sync.isPending && sync.variables === it.id ? 'animate-spin' : ''} />} onClick={() => sync.mutate(it.id)} disabled={sync.isPending}>Sync</Button>
                <Menu trigger={<span className="size-9 grid place-items-center rounded-lg text-muted hover:bg-surface-2"><MoreHorizontal size={18} /></span>} items={[{ label: 'Disconnect', icon: <Unplug size={15} />, danger: true, onClick: () => { setKeep(true); setDisconnect(it); } }]} />
              </Card>
            ))}
          </div>
        </section>
      )}

      {!data ? <Skeleton className="h-64" /> : data.accounts.length === 0 ? (
        <Card><EmptyState icon={<Landmark />} title="No accounts yet" body="Add your accounts by hand: checking, savings, cards, cash, property, crypto. Balances update as you log transactions." action={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing('new')}>Add an account</Button>} /></Card>
      ) : (
        <div className="space-y-6">
          {GROUPS.map((g) => {
            const list = data.accounts.filter((a) => meta(a.type).group === g);
            if (!list.length) return null;
            const total = list.filter((a) => !a.is_hidden && a.in_networth).reduce((s, a) => s + a.balance, 0);
            return (
              <section key={g} className="anim-up">
                <div className="flex items-baseline justify-between mb-2.5 px-1"><h2 className="text-[15px] font-semibold">{g}</h2><span className={cx('num text-sm font-medium', total < 0 ? 'text-ink' : 'text-muted')}>{money(total, { whole: true })}</span></div>
                <Card pad={false} className="divide-y divide-line">
                  {list.map((a) => {
                    const M = meta(a.type);
                    return (
                      <SwipeRow key={a.id} right={[{ label: 'Edit', icon: <Pencil size={19} />, tone: 'brand', onClick: () => setEditing(a) }, a.item_id ? { label: a.is_hidden ? 'Show' : 'Hide', icon: <EyeOff size={19} />, tone: 'brand', onClick: () => patch.mutate({ id: a.id, body: { is_hidden: !a.is_hidden } }) } : { label: 'Delete', icon: <Trash2 size={19} />, tone: 'neg', onClick: () => setDeleting(a) }]}>
                      <div className={cx('flex items-center gap-3.5 px-4 py-3.5 bg-surface', a.is_hidden && 'opacity-55')}>
                        {(() => { const iss = a.type === 'credit' ? issuerFor(a) : undefined; return iss ? <span className="h-9 w-[52px] rounded-lg grid place-items-center text-white shrink-0 shadow-sm" style={{ background: `linear-gradient(135deg, ${iss.color}, color-mix(in srgb, ${iss.color} 55%, #000))` }}><CreditCard size={17} /></span> : <span className="size-10 rounded-xl bg-surface-2 text-muted grid place-items-center shrink-0"><M.icon size={19} /></span>; })()}
                        <Link to={`/accounts/${a.id}`} className="min-w-0 flex-1 press">
                          <p className="font-medium text-sm truncate">{a.name}{a.mask && <span className="text-subtle font-normal"> ··{a.mask}</span>}</p>
                          <p className="text-xs text-muted truncate">{a.institution || 'Manual'}{a.is_manual ? ' · manual' : ''}{a.is_hidden ? ' · hidden' : !a.in_networth ? ' · not in net worth' : ''}</p>
                        </Link>
                        <span className="num font-semibold">{money(a.balance)}</span>
                        <Menu trigger={<span className="size-9 grid place-items-center rounded-lg text-muted hover:bg-surface-2"><MoreHorizontal size={18} /></span>}
                          items={[{ label: 'Edit', icon: <Pencil size={15} />, onClick: () => setEditing(a) },
                            { label: a.is_hidden ? 'Show account' : 'Hide account', icon: <EyeOff size={15} />, onClick: () => patch.mutate({ id: a.id, body: { is_hidden: !a.is_hidden } }) },
                            !a.item_id && 'divider', !a.item_id && { label: 'Delete', icon: <Trash2 size={15} />, danger: true, onClick: () => setDeleting(a) }]} />
                      </div>
                      </SwipeRow>
                    );
                  })}
                </Card>
              </section>
            );
          })}
        </div>
      )}

      <AccountModal target={editing} onClose={() => setEditing(null)} onDelete={setDeleting} />
      <DeleteAccountModal acct={deleting} onClose={() => setDeleting(null)} />
      <Modal open={Boolean(disconnect)} onClose={() => setDisconnect(null)} title={`Disconnect ${disconnect?.institution_name ?? 'bank'}?`} size="sm"
        footer={<><Button onClick={() => setDisconnect(null)}>Cancel</Button><Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate({ id: disconnect!.id, keep })}>Disconnect</Button></>}>
        <p className="text-sm text-muted mb-4">Finance Pro stops syncing and revokes its access at Plaid.</p>
        <Checkbox checked={keep} onChange={setKeep} label="Keep my accounts and transaction history as manual accounts" />
      </Modal>
      {connect.node}
    </div>
  );
}

function Reconnect({ item }: { item: PlaidItem }) {
  const qc = useQueryClient();
  const p = usePlaid({
    purpose: 'connect',
    fetchToken: async () => (await api.post<{ link_token: string }>('/plaid/link-token', { item_id: item.id })).link_token,
    onSuccess: async () => { await api.post(`/plaid/items/${item.id}/sync`).catch(() => {}); toast.success('Reconnected'); await qc.invalidateQueries(); },
  });
  return <><Button size="sm" variant="primary" onClick={p.start} loading={p.busy}>Reconnect</Button>{p.node}</>;
}

export function AccountModal({ target, onClose, onDelete, presetType }: { target: Account | 'new' | null; onClose: () => void; onDelete?: (a: Account) => void; presetType?: AccountType }) {
  const isNew = target === 'new';
  const acct = target && target !== 'new' ? target : null;
  const linked = Boolean(acct?.item_id);
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('checking');
  const [institution, setInstitution] = useState('');
  const [balance, setBalance] = useState('');
  const [inNet, setInNet] = useState(true);
  const [apr, setApr] = useState('');
  const [minPay, setMinPay] = useState('');
  const [mask, setMask] = useState('');
  const [issuer, setIssuer] = useState('');
  const [limit, setLimit] = useState('');
  const [stmtDay, setStmtDay] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [rewards, setRewards] = useState('');
  useEffect(() => {
    if (!target) return;
    if (isNew) { setName(''); setType(presetType ?? 'checking'); setInstitution(''); setBalance(''); setInNet(true); setApr(''); setMinPay(''); setMask(''); setIssuer(''); setLimit(''); setStmtDay(''); setDueDay(''); setRewards(''); }
    else if (acct) { setName(acct.name); setType(acct.type); setInstitution(acct.institution ?? ''); setBalance(fromCents(Math.abs(acct.balance))); setInNet(Boolean(acct.in_networth)); setApr(acct.apr ? String(acct.apr) : ''); setMinPay(acct.min_payment ? fromCents(acct.min_payment) : ''); setMask(acct.mask ?? ''); setIssuer(''); setLimit(acct.credit_limit ? fromCents(acct.credit_limit) : ''); setStmtDay(acct.statement_day ? String(acct.statement_day) : ''); setDueDay(acct.due_day ? String(acct.due_day) : ''); setRewards(acct.rewards_rate ? String(acct.rewards_rate) : ''); }
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const debt = type === 'credit' || type === 'loan';
  const save = useAction(() => {
    const day = (v: string) => { const n = Number(v); return n >= 1 && n <= 31 ? Math.round(n) : null; };
    const cardBits = type === 'credit' ? { credit_limit: Math.abs(toCents(limit || '0')), statement_day: day(stmtDay), due_day: day(dueDay), rewards_rate: Number(rewards) || 0 } : {};
    const debtBits = { apr: Number(apr) || 0, min_payment: Math.abs(toCents(minPay || '0')), ...cardBits };
    const cents = Math.abs(toCents(balance || '0')) * (debt ? -1 : Math.sign(toCents(balance || '0')) || 1);
    return isNew ? api.post('/accounts', { name: name.trim(), type, institution: institution.trim() || undefined, balance: debt ? Math.abs(toCents(balance || '0')) : toCents(balance || '0'), mask: mask || undefined, ...(debt ? debtBits : {}) })
      : api.patch(`/accounts/${acct!.id}`, { name: name.trim(), in_networth: inNet, mask: linked ? undefined : mask || null, ...(debt ? debtBits : {}), ...(linked ? {} : { type, institution: institution.trim(), balance: cents }) });
  }, { success: 'Saved', onSuccess: onClose });
  return (
    <Modal open={Boolean(target)} onClose={onClose} title={isNew ? 'Add manual account' : 'Edit account'} description={isNew ? 'Checking, cards, cash, property, crypto, a loan from a friend. Anything you want to track.' : undefined}
      footer={<>{acct && !linked && onDelete && <Button variant="ghost" className="text-neg hover:bg-neg-soft hover:text-neg mr-auto" icon={<Trash2 size={15} />} onClick={() => { onClose(); onDelete(acct); }}>Delete</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!name.trim()} loading={save.isPending} onClick={() => save.mutate()}>{isNew ? 'Add account' : 'Save'}</Button></>}>
      <div className="space-y-4">
        {type === 'credit' && !linked && (
          <div>
            <p className="text-[13px] font-medium mb-1.5">Pick a card</p>
            <div className="flex flex-wrap gap-1.5">
              {ISSUERS.map((i) => (
                <button type="button" key={i.key} onClick={() => { setIssuer(i.key); if (i.key === 'other') { setInstitution(''); } else { setInstitution(i.full); if (i.key === 'apple') setName('Apple Card'); } }}
                  className={cx('press h-8 rounded-full px-3 text-[13px] font-medium border', issuer === i.key ? 'text-white border-transparent' : 'bg-surface border-line hover:bg-surface-2')} style={issuer === i.key ? { background: i.color } : undefined}>{i.key === 'other' ? 'Other' : i.short}</button>
              ))}
            </div>
            {issuer && issuer !== 'other' && issuer !== 'apple' && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {ISSUERS.find((i) => i.key === issuer)!.cards.map((c) => {
                  const iss = ISSUERS.find((i) => i.key === issuer)!, label = cardName(iss, c);
                  return <button type="button" key={c} onClick={() => setName(label)} className={cx('press h-8 rounded-full px-3 text-[13px] border', name === label ? 'bg-pill text-on-pill border-transparent' : 'bg-surface-2 border-transparent text-ink')}>{c}</button>;
                })}
              </div>
            )}
            <p className="text-xs text-muted mt-2">Or type your own name below. Finance Pro uses the name and the last four digits to match captured purchases to the right card.</p>
          </div>
        )}
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={type === 'credit' ? 'e.g. Amex Gold' : 'e.g. Emergency cash'} maxLength={80} autoFocus={type !== 'credit'} /></Field>
        {!linked && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Type"><Select value={type} onChange={(e) => setType(e.target.value as AccountType)}>{TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</Select></Field>
              <Field label="Institution"><Input value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="Optional" maxLength={80} /></Field>
            </div>
            {(type === 'credit' || type === 'checking' || type === 'savings') && <Field label="Last 4 digits (optional)" hint="Helps match Apple Pay and bank alerts to this account."><Input inputMode="numeric" maxLength={4} value={mask} onChange={(e) => setMask(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="1005" /></Field>}
            <Field label={debt ? 'Amount owed' : 'Current balance'} hint={debt ? 'Enter what you owe as a positive number.' : 'Manual accounts update as you add transactions.'}><MoneyInput value={balance} onChange={setBalance} placeholder="0.00" /></Field>
          </>
        )}
        {debt && <div className="grid grid-cols-2 gap-3"><Field label="APR (%)" hint="Used by the debt payoff planner."><Input inputMode="decimal" value={apr} onChange={(e) => setApr(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="22.9" /></Field><Field label="Minimum payment"><MoneyInput value={minPay} onChange={setMinPay} placeholder="35.00" /></Field></div>}
        {type === 'credit' && (
          <div className="rounded-2xl border border-line p-3.5 space-y-3">
            <p className="text-[13px] font-medium">Card details <span className="text-muted font-normal">(optional, unlocks the in-depth view)</span></p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Credit limit"><MoneyInput value={limit} onChange={setLimit} placeholder="10,000" /></Field>
              <Field label="Rewards (%)"><Input inputMode="decimal" value={rewards} onChange={(e) => setRewards(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="2" /></Field>
              <Field label="Statement closes on day"><Input inputMode="numeric" value={stmtDay} onChange={(e) => setStmtDay(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="1 to 31" /></Field>
              <Field label="Payment due on day"><Input inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="1 to 31" /></Field>
            </div>
          </div>
        )}
        <div className="flex items-center justify-between rounded-xl border border-line p-3.5"><div><p className="text-sm font-medium">Include in net worth</p><p className="text-xs text-muted">Turn off for accounts you want to track separately.</p></div><Switch checked={inNet} onChange={setInNet} label="Include in net worth" /></div>
      </div>
    </Modal>
  );
}

/** All your cards at a glance: balance, how much of the limit is used and when each is due. */
function CardsStrip() {
  const { data } = useApi<CardsOverview>('/accounts/cards/overview');
  if (!data || data.cards.length === 0) return null;
  const t = data.totals;
  return (
    <section className="mb-8">
      <div className="flex items-baseline justify-between mb-2.5 px-1">
        <h2 className="text-[15px] font-semibold">Your cards</h2>
        <span className="text-sm text-muted num">{money(t.owed, { whole: true })} owed{t.utilization != null ? ` · ${pct(t.utilization)} used` : ''}</span>
      </div>
      {data.next_due && <Callout className="mb-3">Next payment: <b>{data.next_due.name}</b> {dueIn(data.next_due.next_due).toLowerCase()}, balance {money(data.next_due.owed, { whole: true })}.</Callout>}
      <div className="flex gap-3 overflow-x-auto -mx-4 px-4 pb-1 snap-x">
        {data.cards.map((c) => {
          const iss = issuerFor({ name: c.name, institution: c.institution });
          const bg = iss?.color ?? '#475569';
          return (
            <Link key={c.id} to={`/accounts/${c.id}`} className="press snap-start shrink-0 w-[250px] rounded-[22px] text-white p-4 shadow-card" style={{ background: `linear-gradient(135deg, ${bg}, color-mix(in srgb, ${bg} 55%, #000))` }}>
              <p className="text-[13px] font-semibold truncate">{c.name}{c.mask ? ` ··${c.mask}` : ''}</p>
              <p className="text-[26px] font-semibold tracking-tight num mt-3 leading-none">{money(c.owed, { whole: true })}</p>
              {c.utilization != null ? <div className="mt-3 h-1.5 rounded-full bg-white/25 overflow-hidden"><div className="h-full bg-white rounded-full" style={{ width: `${Math.min(1, c.utilization) * 100}%` }} /></div> : <div className="mt-3 h-1.5" />}
              <p className="text-[12px] opacity-90 mt-2 num">{c.utilization != null ? `${pct(c.utilization)} of limit` : 'Add a limit'}{c.days_to_due != null ? ` · due ${dueIn(c.next_due!).replace(/^in /, 'in ')}` : ''}</p>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Deleting an account is the one thing here that cannot be undone, so it spells out what happens to
 * the transactions and offers two safer ways out: move them to another account, or just hide it.
 */
export function DeleteAccountModal({ acct, onClose, onDone }: { acct: Account | null; onClose: () => void; onDone?: () => void }) {
  const { data: all } = useAccounts();
  const usage = useApi<{ transactions: number; bills: number; capture_default: boolean }>(acct ? `/accounts/${acct.id}/usage` : '/accounts/0/usage', {}, Boolean(acct));
  const others = (all?.accounts ?? []).filter((a) => a.id !== acct?.id);
  const n = usage.data?.transactions ?? 0;
  const [mode, setMode] = useState<'move' | 'delete'>('move');
  const [to, setTo] = useState<number | ''>('');
  useEffect(() => { if (acct) { setMode('move'); setTo(''); } }, [acct?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (acct && to === '' && others.length) setTo((others.find((a) => a.type === acct.type && !a.item_id) ?? others.find((a) => !a.item_id) ?? others[0]).id); }, [acct?.id, others.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const moving = n > 0 && mode === 'move' && others.length > 0;
  const del = useAction(() => api.del<{ moved: number; removed: number }>(`/accounts/${acct!.id}${moving && to !== '' ? `?move_to=${to}` : ''}`),
    { success: 'Account deleted', onSuccess: () => { onClose(); onDone?.(); } });
  const hide = useAction(() => api.patch(`/accounts/${acct!.id}`, { is_hidden: true }), { success: 'Hidden. You can show it again any time.', onSuccess: () => { onClose(); onDone?.(); } });
  const dest = others.find((a) => a.id === to);
  return (
    <Modal open={Boolean(acct)} onClose={onClose} size="sm" title={`Delete ${acct?.name ?? ''}?`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" loading={del.isPending} disabled={moving && to === ''} onClick={() => del.mutate()}>{moving ? 'Move and delete' : n > 0 ? `Delete with ${n} transaction${n === 1 ? '' : 's'}` : 'Delete account'}</Button></>}>
      <div className="space-y-4 pb-1">
        {usage.isLoading ? <p className="text-sm text-muted">Checking what is in it…</p> : n === 0 ? (
          <p className="text-sm text-muted">There are no transactions in this account, so nothing else is lost.</p>
        ) : (
          <>
            <p className="text-sm text-muted">This account has <b className="text-ink">{n}</b> transaction{n === 1 ? '' : 's'}. What should happen to {n === 1 ? 'it' : 'them'}?</p>
            <div className="space-y-2">
              {others.length > 0 && (
                <button type="button" onClick={() => setMode('move')} className={cx('press w-full text-left rounded-2xl border p-3.5', mode === 'move' ? 'border-brand bg-brand-soft/60' : 'border-line')}>
                  <p className="text-sm font-semibold">Keep them, in another account</p>
                  <p className="text-xs text-muted mt-0.5">Your history and reports stay the same.</p>
                  {mode === 'move' && (
                    <div className="mt-2.5" onClick={(e) => e.stopPropagation()}>
                      <Select aria-label="Move transactions to" value={to} onChange={(e) => setTo(e.target.value ? Number(e.target.value) : '')}>
                        {others.map((a) => <option key={a.id} value={a.id}>{a.name}{a.mask ? ` ··${a.mask}` : ''}</option>)}
                      </Select>
                      {dest && !dest.item_id && <p className="text-xs text-muted mt-1.5">{dest.name}'s balance changes by the total of these transactions.</p>}
                    </div>
                  )}
                </button>
              )}
              <button type="button" onClick={() => setMode('delete')} className={cx('press w-full text-left rounded-2xl border p-3.5', mode === 'delete' || others.length === 0 ? 'border-neg bg-neg-soft/50' : 'border-line')}>
                <p className="text-sm font-semibold">Delete them too</p>
                <p className="text-xs text-muted mt-0.5">They disappear from your history and reports. This can't be undone.</p>
              </button>
            </div>
          </>
        )}
        {(usage.data?.bills ?? 0) > 0 && <p className="text-xs text-muted">{usage.data!.bills} bill{usage.data!.bills === 1 ? ' is' : 's are'} set to pay from this account. {moving ? 'They move too.' : 'They stay, with no account chosen.'}</p>}
        {acct && !acct.is_hidden && <button type="button" onClick={() => hide.mutate()} className="text-[13px] font-medium text-brand">{hide.isPending ? 'Hiding…' : 'Not sure? Hide it instead'}</button>}
      </div>
    </Modal>
  );
}
