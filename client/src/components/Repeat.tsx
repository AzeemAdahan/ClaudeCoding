import { CalendarClock, CalendarRange, History, Repeat as RepeatIcon, Rewind, Target } from 'lucide-react';
import type { ReactNode } from 'react';
import { FREQ_LABEL } from '../lib/format';
import type { Frequency } from '../lib/types';
import { Modal, Select, cx } from './ui';

export type Scope = 'this' | 'previous' | 'future' | 'all';
export interface SeriesInfo { repeats: boolean; recurring_id?: number; frequency?: Frequency; status?: string; next_due?: string; before?: number; after?: number; same_day?: number }

/** "Does not repeat", weekly, monthly and so on. */
export function RepeatSelect({ value, onChange, ...rest }: { value: Frequency | ''; onChange: (v: Frequency | '') => void } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value as Frequency | '')} {...rest}>
      <option value="">Does not repeat</option>
      {Object.entries(FREQ_LABEL).map(([k, v]) => <option key={k} value={k}>{v === 'Quarterly' ? 'Every 3 months' : v}</option>)}
    </Select>
  );
}

const Option = ({ icon, title, sub, onClick, primary }: { icon: ReactNode; title: string; sub: string; onClick: () => void; primary?: boolean }) => (
  <button type="button" onClick={onClick} className={cx('press w-full flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left', primary ? 'border-brand bg-brand-soft/50' : 'border-line bg-surface')}>
    <span className={cx('size-10 rounded-full grid place-items-center shrink-0', primary ? 'bg-brand text-on-brand' : 'bg-surface-2 text-muted')}>{icon}</span>
    <span className="min-w-0"><span className="block font-semibold text-[15px]">{title}</span><span className="block text-[13px] text-muted">{sub}</span></span>
  </button>
);

/** Asked after you edit one payment of a repeating series: which of its siblings should change too? */
export function ScopeSheet({ open, onClose, onPick, info, changed, dateChanged, name }: { open: boolean; onClose: () => void; onPick: (s: Scope) => void; info: SeriesInfo | undefined; changed: string[]; dateChanged: boolean; name: string }) {
  const before = info?.before ?? 0, after = info?.after ?? 0, same = info?.same_day ?? 0;
  const live = info?.status === 'active';
  const total = before + after + same + 1;
  const what = changed.length ? changed.join(', ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) : 'Your changes';
  return (
    <Modal open={open} onClose={onClose} size="sm" title="Which ones should change?"
      description={<>{what} on <b className="text-ink font-medium">{name}</b>, which repeats{info?.frequency ? ` ${FREQ_LABEL[info.frequency].toLowerCase()}` : ''}.</>}>
      <div className="space-y-2.5 pb-1">
        <Option icon={<Target size={18} />} title="Only this one" sub="Leave the rest of the series as it is" onClick={() => onPick('this')} />
        {before > 0 && <Option icon={<Rewind size={18} />} title="This and earlier ones" sub={`${before} earlier ${before === 1 ? 'payment' : 'payments'}, not the ones coming up`} onClick={() => onPick('previous')} />}
        {(after > 0 || live) && <Option primary icon={<CalendarClock size={18} />} title="This and all future ones" sub={`${after > 0 ? `${after} later ${after === 1 ? 'payment' : 'payments'} and ` : ''}every one added from now on`} onClick={() => onPick('future')} />}
        {total > 2 && <Option icon={<History size={18} />} title="Every one in the series" sub={`All ${total} payments, past and future`} onClick={() => onPick('all')} />}
        {dateChanged && <p className="text-xs text-muted flex gap-1.5 pt-1"><CalendarRange size={13} className="shrink-0 mt-0.5" />A new date applies to this payment. Later ones follow from it.</p>}
      </div>
    </Modal>
  );
}

export const RepeatBadge = ({ freq, size = 12 }: { freq?: string | null; size?: number }) => freq ? <RepeatIcon size={size} className="inline ml-1.5 -mt-0.5 text-brand" aria-label={`Repeats ${FREQ_LABEL[freq]?.toLowerCase() ?? ''}`} /> : null;
