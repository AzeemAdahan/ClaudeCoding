import { RANGES } from '../lib/format';

export type FieldSpec =
  | { key: string; label: string; kind: 'range'; options?: { key: string; label: string }[] }
  | { key: string; label: string; kind: 'select'; options: { key: string; label: string }[] }
  | { key: string; label: string; kind: 'number'; min: number; max: number }
  | { key: string; label: string; kind: 'category'; of: 'expense' | 'income' }
  | { key: string; label: string; kind: 'text' };

export interface WidgetMeta { type: string; label: string; description: string; icon: string; span: number; config: Record<string, any>; fields: FieldSpec[]; minHeight?: string }

export const STAT_METRICS = [
  { key: 'net_worth', label: 'Net worth' }, { key: 'income', label: 'Income' }, { key: 'spending', label: 'Spending' }, { key: 'net', label: 'Net cash flow' },
  { key: 'savings_rate', label: 'Savings rate' }, { key: 'avg_daily', label: 'Average daily spend' }, { key: 'bills_monthly', label: 'Bills per month' },
  { key: 'subscriptions_monthly', label: 'Subscriptions per month' }, { key: 'upcoming_7d', label: 'Due in the next 7 days' },
];

const R = (key = 'range'): FieldSpec => ({ key, label: 'Time period', kind: 'range' });
const LIMIT = (max = 15): FieldSpec => ({ key: 'limit', label: 'How many to show', kind: 'number', min: 3, max });

export const WIDGETS: WidgetMeta[] = [
  { type: 'stat', label: 'Key number', description: 'Any single metric with a trend: income, spending, savings rate, net worth…', icon: 'percent', span: 3, config: { metric: 'spending', range: 'this_month' },
    fields: [{ key: 'metric', label: 'Metric', kind: 'select', options: STAT_METRICS }, R()] },
  { type: 'net_worth', label: 'Net worth', description: 'Total assets minus debts, charted over time.', icon: 'trending-up', span: 8, config: { range: 'last_12m' }, fields: [R()] },
  { type: 'cash_flow', label: 'Income vs. spending', description: 'Monthly money in and money out, side by side.', icon: 'banknote', span: 8, config: { range: 'last_6m' }, fields: [R()] },
  { type: 'spending_by_category', label: 'Spending by category', description: 'Where your money went, by category.', icon: 'shopping-bag', span: 4, config: { range: 'this_month' }, fields: [R()] },
  { type: 'spending_pace', label: 'Spending pace', description: 'This month vs. last month, day by day, with a projection.', icon: 'route', span: 6, config: {}, fields: [] },
  { type: 'budget_progress', label: 'Budgets', description: 'How much of each monthly budget you have used.', icon: 'target', span: 6, config: { limit: 6 }, fields: [LIMIT(12)] },
  { type: 'upcoming_bills', label: 'Upcoming bills', description: 'Bills, subscriptions and paychecks coming up.', icon: 'receipt', span: 4, config: { days: 14 }, fields: [{ key: 'days', label: 'Look ahead (days)', kind: 'number', min: 3, max: 90 }] },
  { type: 'subscriptions', label: 'Subscriptions', description: 'Your recurring subscriptions and what they cost.', icon: 'repeat', span: 4, config: { limit: 6 }, fields: [LIMIT(12)] },
  { type: 'recent_transactions', label: 'Recent transactions', description: 'The latest activity across your accounts.', icon: 'arrow-left-right', span: 8, config: { limit: 8 }, fields: [LIMIT(20)] },
  { type: 'accounts', label: 'Accounts', description: 'Balances for every account, grouped by type.', icon: 'landmark', span: 4, config: {}, fields: [] },
  { type: 'money_flow', label: 'Money flow', description: 'A Sankey map from income sources to where it all went.', icon: 'route', span: 12, config: { range: 'last_90' }, fields: [R()] },
  { type: 'top_merchants', label: 'Top merchants', description: 'Where you spend the most.', icon: 'shopping-basket', span: 6, config: { range: 'last_90', limit: 8 }, fields: [R(), LIMIT(15)] },
  { type: 'income_sources', label: 'Income sources', description: 'Who pays you, and how much.', icon: 'banknote', span: 6, config: { range: 'last_90' }, fields: [R()] },
  { type: 'category_trend', label: 'Category trend', description: 'Track one category month by month.', icon: 'trending-up', span: 6, config: { range: 'last_12m' }, fields: [{ key: 'category_id', label: 'Category', kind: 'category', of: 'expense' }, R()] },
  { type: 'goals', label: 'Savings goals', description: 'Progress toward the things you are saving for.', icon: 'target', span: 6, config: {}, fields: [] },
  { type: 'plan_today', label: 'Today\'s plan', description: 'Your checklist for today with a progress bar.', icon: 'check', span: 4, config: {}, fields: [] },
  { type: 'safe_to_spend', label: 'Safe to spend', description: 'What you can spend today and still stay on budget.', icon: 'wallet', span: 4, config: {}, fields: [] },
  { type: 'insights', label: 'Insights', description: 'Plain-English notes on spending pace, big charges and bills.', icon: 'sparkles', span: 6, config: { limit: 4 }, fields: [LIMIT(8)] },
  { type: 'forecast', label: 'Cash forecast', description: 'Where your cash balance is heading.', icon: 'trending-up', span: 6, config: { days: 60 }, fields: [{ key: 'days', label: 'Look ahead (days)', kind: 'number', min: 14, max: 120 }] },
  { type: 'debt_payoff', label: 'Debt payoff', description: 'Total owed and your debt free date.', icon: 'credit-card', span: 4, config: {}, fields: [] },
  { type: 'note', label: 'Note', description: 'A text note for reminders, plans or rules of thumb.', icon: 'file-text', span: 4, config: { text: '' }, fields: [{ key: 'text', label: 'Text', kind: 'text' }] },
];
export const WIDGET_BY_TYPE: Record<string, WidgetMeta> = Object.fromEntries(WIDGETS.map((w) => [w.type, w]));
export const SPAN_OPTIONS = [{ v: 3, l: 'Quarter' }, { v: 4, l: 'One third' }, { v: 6, l: 'Half' }, { v: 8, l: 'Two thirds' }, { v: 9, l: 'Three quarters' }, { v: 12, l: 'Full width' }];
export const spanClass: Record<number, string> = {
  3: 'col-span-6 lg:col-span-3', 4: 'col-span-12 lg:col-span-4', 6: 'col-span-12 lg:col-span-6',
  8: 'col-span-12 lg:col-span-8', 9: 'col-span-12 lg:col-span-9', 12: 'col-span-12',
};
export const RANGE_OPTIONS = RANGES;

/** Widgets that only make sense when income is tracked. */
const INCOME_TYPES = ['income_sources', 'money_flow'];
const INCOME_METRICS = ['income', 'net', 'savings_rate'];
export const isIncomeWidget = (w: { type: string; config?: Record<string, any> }) =>
  INCOME_TYPES.includes(w.type) || (w.type === 'stat' && INCOME_METRICS.includes(w.config?.metric));
