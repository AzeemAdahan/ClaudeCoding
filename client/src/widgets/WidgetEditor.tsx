import { useMemo, useState } from 'react';
import { useShowIncome } from '../lib/store';
import { ArrowLeft } from 'lucide-react';
import { Button, Field, Input, Modal, Select, Textarea, cx } from '../components/ui';
import { Icon } from '../lib/icons';
import { useCategories } from '../lib/hooks';
import { RANGES } from '../lib/format';
import { SPAN_OPTIONS, WIDGETS, WIDGET_BY_TYPE, isIncomeWidget, type WidgetMeta } from './registry';

export interface WidgetDraft { type: string; title: string; span: number; config: Record<string, any> }

function Fields({ meta, config, onChange }: { meta: WidgetMeta; config: Record<string, any>; onChange: (c: Record<string, any>) => void }) {
  const showIncome = useShowIncome();
  const { data: cats } = useCategories();
  const set = (k: string, v: any) => onChange({ ...config, [k]: v });
  return (
    <>
      {meta.fields.map((f) => {
        if (f.kind === 'range') return <Field key={f.key} label={f.label}><Select value={config[f.key] ?? 'this_month'} onChange={(e) => set(f.key, e.target.value)}>{(f.options ?? RANGES).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</Select></Field>;
        if (f.kind === 'select') return <Field key={f.key} label={f.label}><Select value={config[f.key] ?? f.options[0].key} onChange={(e) => set(f.key, e.target.value)}>{f.options.filter((o) => showIncome || !(f.key === 'metric' && ['income', 'net', 'savings_rate'].includes(o.key))).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</Select></Field>;
        if (f.kind === 'number') return <Field key={f.key} label={f.label}><Input type="number" min={f.min} max={f.max} value={config[f.key] ?? meta.config[f.key] ?? f.min} onChange={(e) => set(f.key, Math.max(f.min, Math.min(f.max, Number(e.target.value) || f.min)))} /></Field>;
        if (f.kind === 'category') return (
          <Field key={f.key} label={f.label}>
            <Select value={config[f.key] ?? ''} onChange={(e) => set(f.key, Number(e.target.value) || undefined)}>
              <option value="">Choose a category…</option>
              {(cats ?? []).filter((c) => c.kind !== 'transfer').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>);
        return <Field key={f.key} label={f.label}><Textarea value={config[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} maxLength={500} placeholder="Write anything…" /></Field>;
      })}
    </>
  );
}

/** Add flow: pick a widget type, then configure it. Edit flow: jump straight to configuration. */
export function WidgetEditor({ open, onClose, onSave, initial, saving }: { open: boolean; onClose: () => void; onSave: (d: WidgetDraft) => void; initial?: WidgetDraft | null; saving?: boolean }) {
  const showIncome = useShowIncome();
  const [draft, setDraft] = useState<WidgetDraft | null>(null);
  const current = draft ?? initial ?? null;
  const meta = current ? WIDGET_BY_TYPE[current.type] : null;
  const editing = Boolean(initial);
  const needsCategory = useMemo(() => meta?.fields.some((f) => f.kind === 'category') && !current?.config.category_id, [meta, current]);

  const close = () => { setDraft(null); onClose(); };
  const pick = (m: WidgetMeta) => setDraft({ type: m.type, title: '', span: m.span, config: { ...m.config } });

  return (
    <Modal open={open} onClose={close} size={meta ? 'md' : 'lg'}
      title={meta ? (editing ? `Edit ${meta.label.toLowerCase()}` : `Add ${meta.label.toLowerCase()}`) : 'Add a widget'}
      description={meta ? meta.description : 'Choose what you want to see on this dashboard.'}
      footer={meta ? (
        <>
          {!editing && <Button variant="ghost" onClick={() => setDraft(null)} icon={<ArrowLeft size={16} />} className="mr-auto">Back</Button>}
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" loading={saving} disabled={Boolean(needsCategory)} onClick={() => { onSave(current!); setDraft(null); }}>{editing ? 'Save changes' : 'Add to dashboard'}</Button>
        </>) : undefined}>
      {!meta || !current ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {WIDGETS.filter((m) => showIncome || !isIncomeWidget({ type: m.type })).map((m) => (
            <button key={m.type} onClick={() => pick(m)} className="group text-left flex gap-3 rounded-xl border border-line p-3.5 hover:border-brand/50 hover:bg-brand-soft/40 transition-all">
              <span className="size-10 shrink-0 rounded-xl bg-brand-soft text-brand grid place-items-center group-hover:scale-105 transition-transform"><Icon name={m.icon} /></span>
              <span className="min-w-0"><span className="block font-medium text-sm">{m.label}</span><span className="block text-[12.5px] text-muted leading-snug mt-0.5">{m.description}</span></span>
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <Field label="Title" hint="Leave blank to use the default."><Input value={current.title} placeholder={meta.label} maxLength={60} onChange={(e) => setDraft({ ...current, title: e.target.value })} /></Field>
          <Field label="Width">
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {SPAN_OPTIONS.map((o) => (
                <button key={o.v} type="button" onClick={() => setDraft({ ...current, span: o.v })}
                  className={cx('rounded-lg border px-1 py-2 text-[11.5px] font-medium transition-colors', current.span === o.v ? 'border-brand bg-brand-soft text-brand' : 'border-line text-muted hover:bg-surface-2')}>
                  <span className="block mx-auto h-1.5 rounded-full bg-current opacity-40 mb-1.5" style={{ width: `${(o.v / 12) * 100}%` }} />{o.l}
                </button>
              ))}
            </div>
          </Field>
          <Fields meta={meta} config={current.config} onChange={(config) => setDraft({ ...current, config })} />
        </div>
      )}
    </Modal>
  );
}
