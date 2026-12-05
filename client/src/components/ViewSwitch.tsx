import { Link } from 'react-router-dom';
import { CalendarDays, List } from 'lucide-react';
import { cx } from './ui';

/** Calendar and list are two views of the same activity. */
export function ViewSwitch({ current }: { current: 'calendar' | 'list' }) {
  const items = [{ k: 'calendar', to: '/calendar', label: 'Calendar', icon: CalendarDays }, { k: 'list', to: '/transactions', label: 'List', icon: List }] as const;
  return (
    <div className="inline-flex rounded-full bg-surface-2 p-1" role="tablist" aria-label="View">
      {items.map((i) => (
        <Link key={i.k} to={i.to} replace role="tab" aria-selected={current === i.k}
          className={cx('h-8 px-3.5 rounded-full inline-flex items-center gap-1.5 text-[13px] font-semibold transition-all', current === i.k ? 'bg-surface shadow-card text-ink' : 'text-muted')}>
          <i.icon size={14} />{i.label}
        </Link>
      ))}
    </div>
  );
}
