import { useEffect, useState } from 'react';
import { ArrowRight, Pencil, Plus, RotateCcw, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAction, useCategories, useRules } from '../lib/hooks';
import { toast, useShowIncome } from '../lib/store';
import type { Category, Kind, Rule } from '../lib/types';
import { Icon, ICON_CHOICES } from '../lib/icons';
import { CategorySelect, Tabs } from '../components/shared';
import { Badge, Button, Card, CategoryPill, ColorPicker, EmptyState, Field, IconButton, Input, Modal, PageHeader, Segmented, Select, Skeleton, cx } from '../components/ui';

const KINDS: { k: Kind; label: string; sub: string }[] = [
  { k: 'expense', label: 'Spending', sub: 'Counts toward spending and budgets' },
  { k: 'income', label: 'Income', sub: 'Counts toward income' },
  { k: 'transfer', label: 'Transfers', sub: 'Ignored in your totals, like moving money between your own accounts' },
];

export function Categories() {
  const showIncome = useShowIncome();
  const [tab, setTab] = useState<'categories' | 'rules'>('categories');
  const { data: cats } = useCategories();
  const { data: rules } = useRules();
  const [editCat, setEditCat] = useState<Category | 'new' | null>(null);
  const [editRule, setEditRule] = useState<Rule | 'new' | null>(null);
  const [removing, setRemoving] = useState<Category | null>(null);
  const [reassign, setReassign] = useState<number | null>(null);
  const delCat = useAction((v: { id: number; to: number | null }) => api.del(`/categories/${v.id}${v.to ? `?reassign_to=${v.to}` : ''}`), { success: 'Category deleted', onSuccess: () => setRemoving(null) });
  const delRule = useAction((id: number) => api.del(`/rules/${id}`), { success: 'Rule deleted' });
  const autoSort = useAction(() => api.post<{ checked: number; changed: number }>('/transactions/auto-categorize', { include_other: true }), { onSuccess: (r) => toast.info(r.changed ? `Sorted ${r.changed} of ${r.checked} transactions` : 'Nothing new to sort') });
  const restore = useAction(() => api.post<{ added: number }>('/categories/restore-defaults'), { onSuccess: (r) => toast.success(r.added ? `Added back ${r.added} built in ${r.added === 1 ? 'category' : 'categories'}` : 'You already have all the built in categories') });
  const apply = useAction(() => api.post<{ applied: number }>('/rules/apply'), { onSuccess: (r) => toast.success(r.applied ? `Updated ${r.applied} transactions` : 'Everything already matches your rules') });

  return (
    <div>
      <PageHeader title="Categories & Rules" sub="Shape how Finance Pro sorts your money."
        actions={tab === 'categories' ? <><Button size="sm" icon={<Sparkles size={15} />} loading={autoSort.isPending} onClick={() => autoSort.mutate()}>Auto-sort</Button><Button size="sm" variant="primary" icon={<Plus size={15} />} onClick={() => setEditCat('new')}>New category</Button></> : <><Button size="sm" icon={<Wand2 size={15} />} loading={apply.isPending} onClick={() => apply.mutate()}>Apply to all</Button><Button size="sm" variant="primary" icon={<Plus size={15} />} onClick={() => setEditRule('new')}>New rule</Button></>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'categories', label: 'Categories', count: cats?.length }, { value: 'rules', label: 'Rules', count: rules?.length }]} />

      {tab === 'categories' && (!cats ? <Skeleton className="h-96" /> : (
        <div className="space-y-6">
          <div className="rounded-[22px] bg-brand-soft border border-line p-4 text-sm flex gap-3 items-start">
            <Sparkles size={18} className="text-brand mt-0.5 shrink-0" />
            <p className="text-muted leading-relaxed"><b className="text-ink font-semibold">Finance Pro sorts for you.</b> It checks your rules, then what you picked for the same merchant before, then recognizes restaurants, grocery stores, gas, streaming and more. Add a category and any merchant with that word in its name lands there. Fix one and it remembers.</p>
          </div>
          {KINDS.filter((x) => showIncome || x.k !== 'income').map(({ k, label, sub }) => (
            <section key={k} className="anim-up">
              <div className="mb-2.5 px-1"><h2 className="text-[15px] font-semibold">{label}</h2><p className="text-xs text-muted">{sub}</p></div>
              <Card pad={false} className="divide-y divide-line">
                {cats.filter((c) => c.kind === k).map((c) => (
                  <div key={c.id} className="flex items-center gap-3.5 px-5 py-3 group">
                    <span className="size-9 rounded-xl grid place-items-center text-white shrink-0" style={{ background: c.color }}><Icon name={c.icon} size={17} /></span>
                    <span className="flex-1 font-medium text-sm">{c.name}</span>
                    <span className="text-xs text-muted num">{c.tx_count} transactions</span>
                    <IconButton label={`Edit ${c.name}`} size="sm" onClick={() => setEditCat(c)}><Pencil size={15} /></IconButton>
                    <IconButton label={`Delete ${c.name}`} size="sm" className="hover:text-neg" onClick={() => { setReassign(null); setRemoving(c); }}><Trash2 size={15} /></IconButton>
                  </div>
                ))}
              </Card>
            </section>
          ))}
          <div className="flex justify-center"><Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} loading={restore.isPending} onClick={() => restore.mutate()}>Put back built in categories</Button></div>
        </div>
      ))}

      {tab === 'rules' && (!rules ? <Skeleton className="h-64" /> : rules.length === 0 ? (
        <Card><EmptyState icon={<Wand2 />} title="No rules yet" body="Rules sort transactions automatically. For example: anything from “Starbucks” goes to Dining Out. You can also create one while editing a transaction." action={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditRule('new')}>Create a rule</Button>} /></Card>
      ) : (
        <Card pad={false} className="divide-y divide-line anim-up">
          {rules.map((r) => (
            <div key={r.id} className="flex items-center gap-3 px-5 py-3.5 flex-wrap">
              <div className="flex items-center gap-2 text-sm flex-1 min-w-60 flex-wrap">
                <span className="text-muted">If {r.field === 'merchant' ? 'merchant' : 'description'} {r.op === 'contains' ? 'contains' : r.op === 'equals' ? 'is' : 'starts with'}</span>
                <Badge tone="brand" className="text-[12.5px]">{r.pattern}</Badge>
                <ArrowRight size={15} className="text-subtle" />
                {r.category_name && <CategoryPill name={r.category_name} color={r.category_color} />}
                {r.rename_to && <span className="text-muted">rename to <b className="text-ink font-medium">{r.rename_to}</b></span>}
              </div>
              <IconButton label="Edit rule" size="sm" onClick={() => setEditRule(r)}><Pencil size={15} /></IconButton>
              <IconButton label="Delete rule" size="sm" className="hover:text-neg" onClick={() => delRule.mutate(r.id)}><Trash2 size={15} /></IconButton>
            </div>
          ))}
        </Card>
      ))}

      <CategoryModal target={editCat} onClose={() => setEditCat(null)} />
      <RuleModal target={editRule} onClose={() => setEditRule(null)} />
      <Modal open={Boolean(removing)} onClose={() => setRemoving(null)} title={`Delete “${removing?.name}”?`} size="sm"
        footer={<><Button onClick={() => setRemoving(null)}>Cancel</Button><Button variant="danger" loading={delCat.isPending} onClick={() => delCat.mutate({ id: removing!.id, to: reassign })}>Delete</Button></>}>
        <p className="text-sm text-muted mb-4">{removing?.tx_count ? `${removing.tx_count} transactions use this category.` : 'No transactions use this category.'} Budgets for it will be removed.</p>
        {Boolean(removing?.tx_count) && <Field label="Move its transactions to"><CategorySelect value={reassign} onChange={setReassign} noneLabel="Uncategorized" /></Field>}
      </Modal>
    </div>
  );
}

function CategoryModal({ target, onClose }: { target: Category | 'new' | null; onClose: () => void }) {
  const showIncome = useShowIncome();
  const cat = target && target !== 'new' ? target : null;
  const [name, setName] = useState(''); const [kind, setKind] = useState<Kind>('expense'); const [color, setColor] = useState('#257de0'); const [icon, setIcon] = useState('tag');
  useEffect(() => { if (!target) return; if (cat) { setName(cat.name); setKind(cat.kind); setColor(cat.color); setIcon(cat.icon); } else { setName(''); setKind('expense'); setColor('#257de0'); setIcon('tag'); } }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction(() => cat ? api.patch(`/categories/${cat.id}`, { name: name.trim(), kind, color, icon }) : api.post('/categories', { name: name.trim(), kind, color, icon }), { success: 'Saved', onSuccess: onClose });
  return (
    <Modal open={Boolean(target)} onClose={onClose} title={cat ? 'Edit category' : 'New category'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-xl bg-surface-2 p-3"><CategoryPill name={name || 'Preview'} color={color} icon={icon} /></div>
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Coffee" maxLength={40} autoFocus /></Field>
        <div><span className="block text-[13px] font-medium mb-1.5">Type</span><Segmented value={kind} onChange={setKind} options={[{ value: 'expense', label: 'Spending' }, ...(showIncome || kind === 'income' ? [{ value: 'income' as const, label: 'Income' }] : []), { value: 'transfer', label: 'Transfer' }]} /></div>
        <Field label="Color"><ColorPicker value={color} onChange={setColor} /></Field>
        <Field label="Icon"><div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">{ICON_CHOICES.map((i) => (
          <button key={i} type="button" onClick={() => setIcon(i)} aria-label={i} className={cx('size-9 rounded-lg grid place-items-center border transition-colors', icon === i ? 'border-brand bg-brand-soft text-brand' : 'border-line text-muted hover:bg-surface-2')}><Icon name={i} size={17} /></button>))}</div></Field>
      </div>
    </Modal>
  );
}

function RuleModal({ target, onClose }: { target: Rule | 'new' | null; onClose: () => void }) {
  const rule = target && target !== 'new' ? target : null;
  const [field, setField] = useState<'merchant' | 'name'>('merchant'); const [op, setOp] = useState<'contains' | 'equals' | 'starts'>('contains');
  const [pattern, setPattern] = useState(''); const [cat, setCat] = useState<number | null>(null); const [rename, setRename] = useState('');
  useEffect(() => { if (!target) return; if (rule) { setField(rule.field); setOp(rule.op); setPattern(rule.pattern); setCat(rule.category_id); setRename(rule.rename_to ?? ''); } else { setField('merchant'); setOp('contains'); setPattern(''); setCat(null); setRename(''); } }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction(() => {
    const body = { field, op, pattern: pattern.trim(), category_id: cat, rename_to: rename.trim() || null };
    return rule ? api.patch<{ applied: number }>(`/rules/${rule.id}`, body) : api.post<{ applied: number }>('/rules', body);
  }, { onSuccess: (r: any) => { toast.success(r.applied ? `Rule saved. Updated ${r.applied} existing transactions.` : 'Rule saved'); onClose(); } });
  return (
    <Modal open={Boolean(target)} onClose={onClose} title={rule ? 'Edit rule' : 'New rule'} description="Rules apply to new transactions and are run on your existing ones when you save. Transactions you've edited by hand are left alone."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!pattern.trim() || (!cat && !rename.trim())} onClick={() => save.mutate()}>Save rule</Button></>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="When the"><Select value={field} onChange={(e) => setField(e.target.value as 'merchant' | 'name')}><option value="merchant">merchant</option><option value="name">bank description</option></Select></Field>
          <Field label="…"><Select value={op} onChange={(e) => setOp(e.target.value as 'contains' | 'equals' | 'starts')}><option value="contains">contains</option><option value="equals">is exactly</option><option value="starts">starts with</option></Select></Field>
        </div>
        <Field label="Text"><Input value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="e.g. starbucks" autoFocus maxLength={80} /></Field>
        <Field label="Set category to"><CategorySelect value={cat} onChange={setCat} noneLabel="Don't change" /></Field>
        <Field label="Rename merchant to" hint="Optional."><Input value={rename} onChange={(e) => setRename(e.target.value)} placeholder="e.g. Starbucks" maxLength={60} /></Field>
      </div>
    </Modal>
  );
}
