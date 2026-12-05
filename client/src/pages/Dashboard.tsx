import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { useShowIncome, getShowIncome } from '../lib/store';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Copy, GripVertical, LayoutGrid, MoreHorizontal, Pencil, Plus, RefreshCw, Settings2, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { useAction, useDashboards, useSession } from '../lib/hooks';
import { Icon } from '../lib/icons';
import { fmtD, timeAgo } from '../lib/format';
import type { Dashboard as DashboardT, Widget } from '../lib/types';
import { Button, Card, ConfirmModal, EmptyState, Field, IconButton, Input, Menu, Modal, SectionTitle, Skeleton, cx } from '../components/ui';
import { Defer } from '../components/Defer';
import { WidgetEditor, type WidgetDraft } from '../widgets/WidgetEditor';
import { WIDGET_BY_TYPE, isIncomeWidget, spanClass } from '../widgets/registry';
import * as W from '../widgets/widgets';

const COMPONENTS: Record<string, FC<W.WidgetProps>> = {
  stat: W.StatWidget, net_worth: W.NetWorthWidget, cash_flow: W.CashFlowWidget, spending_by_category: W.SpendingByCategoryWidget, spending_pace: W.SpendingPaceWidget,
  budget_progress: W.BudgetProgressWidget, upcoming_bills: W.UpcomingBillsWidget, subscriptions: W.SubscriptionsWidget, recent_transactions: W.RecentTransactionsWidget,
  accounts: W.AccountsWidget, money_flow: W.MoneyFlowWidget, top_merchants: W.TopMerchantsWidget, income_sources: W.IncomeSourcesWidget, category_trend: W.CategoryTrendWidget,
  goals: W.GoalsWidget, note: W.NoteWidget,
  plan_today: W.PlanTodayWidget, safe_to_spend: W.SafeToSpendWidget, insights: W.InsightsWidget, forecast: W.ForecastWidget, debt_payoff: W.DebtPayoffWidget,
};

export function WidgetCard({ w, edit, dragging, onEdit, onDelete, dragProps, eager = true }: { w: Widget; edit: boolean; dragging?: boolean; onEdit?: () => void; onDelete?: () => void; dragProps?: React.HTMLAttributes<HTMLDivElement>; eager?: boolean }) {
  const meta = WIDGET_BY_TYPE[w.type];
  const C = COMPONENTS[w.type];
  if (!meta || !C) return null;
  const bare = w.type === 'stat' && !w.title;
  return (
    <div className={cx(spanClass[w.span] ?? spanClass[6], 'min-w-0', dragging && 'widget-dragging')} {...dragProps}>
      <Card className={cx('h-full transition-all relative', edit && 'border-dashed border-brand/50 ring-2 ring-brand/10 cursor-grab active:cursor-grabbing')}>
        {edit && (
          <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-0.5 rounded-lg bg-surface border border-line shadow-card p-0.5 anim-pop">
            <span className="size-8 grid place-items-center text-subtle" aria-hidden title="Drag to reorder"><GripVertical size={16} /></span>
            <IconButton label="Widget settings" size="sm" onClick={onEdit}><Settings2 size={16} /></IconButton>
            <IconButton label="Remove widget" size="sm" onClick={onDelete} className="hover:text-neg"><Trash2 size={16} /></IconButton>
          </div>
        )}
        {!bare && <SectionTitle title={w.title || (w.type === 'cash_flow' && !getShowIncome() ? 'Spending by month' : meta.label)} />}
        <div className={cx(edit && 'pointer-events-none select-none')}><Defer eager={eager} minHeight={bare ? 96 : 200}><C config={w.config} /></Defer></div>
      </Card>
    </div>
  );
}

function greeting(name: string) {
  const h = new Date().getHours();
  return `${h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}${name && name !== 'You' && name !== 'Demo' ? `, ${name}` : ''}`;
}

export function Dashboard() {
  const qc = useQueryClient();
  const { data: session } = useSession();
  const { data } = useDashboards();
  const [activeId, setActiveId] = useState<number | null>(() => Number(localStorage.getItem('ledger-dash')) || null);
  const [edit, setEdit] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Widget | null>(null);
  const [deleting, setDeleting] = useState<Widget | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [dragId, setDragIdState] = useState<number | null>(null);
  const dragRef = useRef<number | null>(null);
  const setDragId = (id: number | null) => { dragRef.current = id; setDragIdState(id); };

  const dashboards = data?.dashboards ?? [];
  const active = dashboards.find((d) => d.id === activeId) ?? dashboards[0];
  useEffect(() => { if (active) localStorage.setItem('ledger-dash', String(active.id)); }, [active]);

  const refresh = [['dashboards']];
  const addWidget = useAction((d: WidgetDraft) => api.post(`/dashboards/${active!.id}/widgets`, d), { invalidate: refresh, onSuccess: () => setAdding(false) });
  const saveWidget = useAction((v: { id: number } & WidgetDraft) => api.patch(`/dashboards/widgets/${v.id}`, { title: v.title, span: v.span, config: v.config }), { invalidate: refresh, onSuccess: () => setEditing(null) });
  const delWidget = useAction((id: number) => api.del(`/dashboards/widgets/${id}`), { invalidate: refresh, onSuccess: () => setDeleting(null) });
  const createDash = useAction((v: { name: string; template: string }) => api.post<DashboardT>('/dashboards', v), { invalidate: refresh, onSuccess: (d) => { setActiveId(d.id); setNewOpen(false); setEdit(d.widgets.length === 0); } });
  const renameDash = useAction((name: string) => api.patch(`/dashboards/${active!.id}`, { name }), { invalidate: refresh, onSuccess: () => setRenaming(false) });
  const dupDash = useAction(() => api.post<DashboardT>(`/dashboards/${active!.id}/duplicate`), { invalidate: refresh, onSuccess: (d) => setActiveId(d.id), success: 'Dashboard duplicated' });
  const delDash = useAction(() => api.del(`/dashboards/${active!.id}`), { invalidate: refresh, onSuccess: () => { setActiveId(null); setRemoving(false); setEdit(false); } });
  const sync = useAction(() => api.post('/plaid/sync'), { success: 'Accounts synced' });
  const saveLayout = useAction((ids: number[]) => api.put(`/dashboards/${active!.id}/layout`, { widgets: ids.map((id) => ({ id })) }), { invalidate: refresh });

  const hasBank = !session?.user?.is_demo;

  // Live reorder while dragging: move the dragged card into the hovered slot in the cache, persist on drop.
  const reorder = (overId: number) => {
    const dragging = dragRef.current;
    if (dragging == null || dragging === overId || !active) return;
    qc.setQueryData<{ dashboards: DashboardT[]; templates: unknown[] }>(['dashboards'], (old) => {
      if (!old) return old;
      return { ...old, dashboards: old.dashboards.map((d) => {
        if (d.id !== active.id) return d;
        const list = [...d.widgets];
        const from = list.findIndex((x) => x.id === dragging), to = list.findIndex((x) => x.id === overId);
        if (from < 0 || to < 0) return d;
        list.splice(to, 0, list.splice(from, 1)[0]);
        return { ...d, widgets: list };
      }) };
    });
  };

  const showIncome = useShowIncome();
  const widgets = useMemo(() => (active?.widgets ?? []).filter((w) => showIncome || !isIncomeWidget(w)).map((w) => (showIncome || w.title !== 'Income vs. spending' ? w : { ...w, title: 'Spending by month' })), [active, showIncome]);

  if (!data) return <div className="space-y-4"><Skeleton className="h-10 w-72" /><div className="grid grid-cols-4 gap-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div><Skeleton className="h-80" /></div>;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-5 anim-up">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight">{greeting(session?.user?.name ?? '')}</h1>
          <p className="text-sm text-muted mt-1">{fmtD(new Date(), { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        </div>
        <div className="flex items-center gap-2">
          {hasBank && <Button size="sm" icon={<RefreshCw size={14} className={sync.isPending ? 'animate-spin' : ''} />} onClick={() => sync.mutate()} disabled={sync.isPending}>Sync</Button>}
          {edit ? (
            <>
              <Button size="sm" icon={<Plus size={15} />} onClick={() => setAdding(true)}>Add widget</Button>
              <Button size="sm" variant="primary" icon={<Check size={15} />} onClick={() => setEdit(false)}>Done</Button>
            </>
          ) : <Button size="sm" icon={<LayoutGrid size={15} />} onClick={() => setEdit(true)}>Customize</Button>}
        </div>
      </div>

      <div className="flex items-center gap-1 mb-5 overflow-x-auto pb-1 -mx-1 px-1" role="tablist" aria-label="Dashboards">
        {dashboards.map((d) => (
          <button key={d.id} role="tab" aria-selected={d.id === active?.id} onClick={() => setActiveId(d.id)}
            className={cx('inline-flex items-center gap-2 rounded-xl px-3.5 h-9 text-sm font-medium whitespace-nowrap transition-all', d.id === active?.id ? 'bg-surface text-ink shadow-card border border-line' : 'text-muted hover:text-ink hover:bg-surface-2 border border-transparent')}>
            <Icon name={d.icon} size={15} />{d.name}
          </button>
        ))}
        <button onClick={() => setNewOpen(true)} aria-label="New dashboard" className="size-9 shrink-0 grid place-items-center rounded-xl text-muted hover:text-brand hover:bg-brand-soft transition-colors"><Plus size={17} /></button>
        <div className="ml-auto pl-2">
          <Menu label="Dashboard options" trigger={<span className="size-9 grid place-items-center rounded-xl text-muted hover:bg-surface-2"><MoreHorizontal size={18} /></span>}
            items={[{ label: 'Rename', icon: <Pencil size={15} />, onClick: () => setRenaming(true) }, { label: 'Duplicate', icon: <Copy size={15} />, onClick: () => dupDash.mutate() },
              'divider', { label: 'Delete dashboard', icon: <Trash2 size={15} />, danger: true, disabled: dashboards.length <= 1, onClick: () => setRemoving(true) }]} />
        </div>
      </div>

      {edit && <p className="text-[13px] text-brand bg-brand-soft rounded-xl px-4 py-2.5 mb-4 anim-pop">Editing. Drag cards to rearrange, use the settings icon to resize or reconfigure, and add anything you like.</p>}

      {!active || widgets.length === 0 ? (
        <Card><EmptyState icon={<LayoutGrid />} title="This dashboard is empty" body="Add widgets to build exactly the view you want." action={<Button variant="primary" icon={<Plus size={16} />} onClick={() => { setEdit(true); setAdding(true); }}>Add your first widget</Button>} /></Card>
      ) : (
        <div className="grid grid-cols-12 gap-4 anim-up" key={active.id}>
          {widgets.map((w, i) => (
            <WidgetCard key={w.id} w={w} eager={i < 4} edit={edit} dragging={dragId === w.id} onEdit={() => setEditing(w)} onDelete={() => setDeleting(w)}
              dragProps={edit ? {
                draggable: true,
                onDragStart: (e) => { setDragId(w.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(w.id)); },
                onDragEnter: () => reorder(w.id),
                onDragOver: (e) => e.preventDefault(),
                onDragEnd: () => { setDragId(null); saveLayout.mutate((qc.getQueryData<{ dashboards: DashboardT[] }>(['dashboards'])?.dashboards.find((d) => d.id === active.id)?.widgets ?? []).map((x) => x.id)); },
              } : undefined} />
          ))}
        </div>
      )}

      {hasBank && data && <p className="text-xs text-subtle mt-6 text-center">Data refreshes automatically about every 6 hours. Tap Sync for the latest.</p>}

      <WidgetEditor key={adding ? 'add' : 'x'} open={adding} onClose={() => setAdding(false)} saving={addWidget.isPending} onSave={(d) => addWidget.mutate(d)} />
      <WidgetEditor key={editing?.id ?? 'edit'} open={Boolean(editing)} onClose={() => setEditing(null)} saving={saveWidget.isPending} initial={editing ? { type: editing.type, title: editing.title, span: editing.span, config: editing.config } : null}
        onSave={(d) => saveWidget.mutate({ id: editing!.id, ...d })} />
      <ConfirmModal open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={() => delWidget.mutate(deleting!.id)} loading={delWidget.isPending} danger confirmLabel="Remove" title="Remove this widget?" body="It only disappears from this dashboard. Your data isn't affected." />
      <ConfirmModal open={removing} onClose={() => setRemoving(false)} onConfirm={() => delDash.mutate()} loading={delDash.isPending} danger confirmLabel="Delete dashboard" title={`Delete “${active?.name}”?`} body="All widgets on it will be removed. Your financial data isn't affected." />
      <NewDashboardModal open={newOpen} onClose={() => setNewOpen(false)} templates={data.templates} saving={createDash.isPending} onCreate={(v) => createDash.mutate(v)} />
      <RenameModal open={renaming} onClose={() => setRenaming(false)} initial={active?.name ?? ''} onSave={(n) => renameDash.mutate(n)} saving={renameDash.isPending} />
    </div>
  );
}

function RenameModal({ open, onClose, initial, onSave, saving }: { open: boolean; onClose: () => void; initial: string; onSave: (n: string) => void; saving: boolean }) {
  const [name, setName] = useState(initial);
  useEffect(() => { if (open) setName(initial); }, [open, initial]);
  return (
    <Modal open={open} onClose={onClose} title="Rename dashboard" size="sm" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} disabled={!name.trim()} onClick={() => onSave(name.trim())}>Save</Button></>}>
      <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus onKeyDown={(e) => e.key === 'Enter' && name.trim() && onSave(name.trim())} /></Field>
    </Modal>
  );
}

const TEMPLATE_INFO: Record<string, { icon: string; blurb: string }> = {
  blank: { icon: 'plus-circle', blurb: 'Start empty and add exactly what you want.' },
  overview: { icon: 'layout-dashboard', blurb: 'Key numbers, cash flow, budgets and bills.' },
  money: { icon: 'route', blurb: 'Sankey flow, top merchants and income sources.' },
  bills: { icon: 'repeat', blurb: 'Recurring bills, subscriptions and what is due.' },
  wealth: { icon: 'trending-up', blurb: 'Net worth, accounts and savings goals.' },
};
function NewDashboardModal({ open, onClose, templates, onCreate, saving }: { open: boolean; onClose: () => void; templates: { key: string; name: string; widgets: number }[]; onCreate: (v: { name: string; template: string }) => void; saving: boolean }) {
  const [name, setName] = useState('');
  const [tpl, setTpl] = useState('blank');
  useEffect(() => { if (open) { setName(''); setTpl('blank'); } }, [open]);
  const ordered = [...templates].sort((a, b) => (a.key === 'blank' ? -1 : b.key === 'blank' ? 1 : 0));
  return (
    <Modal open={open} onClose={onClose} title="New dashboard" description="Start from a template or build from scratch." size="lg"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={() => onCreate({ name: name.trim() || (templates.find((t) => t.key === tpl)?.name ?? 'Dashboard'), template: tpl })}>Create dashboard</Button></>}>
      <div className="space-y-4">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Monthly review" maxLength={40} autoFocus /></Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {ordered.map((t) => (
            <button key={t.key} type="button" onClick={() => setTpl(t.key)} className={cx('text-left flex gap-3 rounded-xl border p-3.5 transition-all', tpl === t.key ? 'border-brand bg-brand-soft/60 ring-2 ring-brand/20' : 'border-line hover:bg-surface-2')}>
              <span className="size-10 shrink-0 rounded-xl bg-brand-soft text-brand grid place-items-center"><Icon name={TEMPLATE_INFO[t.key]?.icon} /></span>
              <span><span className="block font-medium text-sm">{t.key === 'blank' ? 'Blank canvas' : t.name}</span><span className="block text-[12.5px] text-muted leading-snug mt-0.5">{TEMPLATE_INFO[t.key]?.blurb}{t.widgets ? ` · ${t.widgets} widgets` : ''}</span></span>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}
void X;
