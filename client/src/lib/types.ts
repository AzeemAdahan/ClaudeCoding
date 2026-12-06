export interface User { id: number; name: string; is_demo: number; currency: string; onboarded: number }
export interface AppConfig { plaidEnabled: boolean; plaidConfigured: boolean; plaidEnv: string; demoEnabled: boolean; hasOwner: boolean; passcodeSet: boolean; allowSignups: boolean }
export interface SessionData { user: User | null; config: AppConfig }

export type AccountType = 'checking' | 'savings' | 'credit' | 'investment' | 'loan' | 'cash' | 'property' | 'crypto' | 'other';
export interface Account {
  id: number; name: string; official_name: string | null; institution: string | null; type: AccountType; subtype: string | null; mask: string | null;
  balance: number; available: number | null; apr: number; min_payment: number; credit_limit: number; statement_day: number | null; due_day: number | null; rewards_rate: number; is_manual: number; is_hidden: number; in_networth: number; item_id: number | null;
  item_status?: string | null; item_synced?: string | null; item_error?: string | null; savings_target?: number | null;
}
export interface SavingsOverview {
  accounts: { id: number; name: string; institution: string | null; mask: string | null; balance: number; target: number | null; linked: boolean; month_change: number }[];
  total: number; month_change: number; series: { date: string; balance: number }[];
  income: number; spending: number; avg_monthly_spend: number;
}
export interface AccountsResponse { accounts: Account[]; totals: { assets: number; liabilities: number; net: number } }
export interface PlaidItem { id: number; institution_name: string | null; status: string; error: string | null; last_synced_at: string | null; account_count: number }

export type Kind = 'income' | 'expense' | 'transfer';
export interface Category { id: number; name: string; kind: Kind; color: string; icon: string; tx_count?: number }
export interface Tx {
  id: number; account_id: number; date: string; amount: number; name: string; merchant: string; category_id: number | null; notes: string; tags: string;
  pending: number; is_manual: number; excluded: number; category_locked: number; category_name: string | null; category_color: string | null; category_icon: string | null;
  kind: Kind; account_name: string; account_mask: string | null; needs_review: number; trip_id: number | null; trip_cat: string | null;
  cat_source?: 'rule' | 'learned' | 'auto' | 'you' | null; receipts?: number; split?: number;
  recurring_id?: number | null; repeat_freq?: Frequency | null; repeat_status?: string | null;
}
export interface TxList { items: Tx[]; total: number; income: number; spending: number }
export interface Rule { id: number; field: 'merchant' | 'name'; op: 'contains' | 'equals' | 'starts'; pattern: string; category_id: number | null; rename_to: string | null; category_name?: string; category_color?: string }

export interface BudgetItem { id: number; category_id: number; amount: number; spent: number; name: string; color: string; icon: string; rollover: boolean; carry: number; available: number }
export interface BudgetsResponse {
  month: string; items: BudgetItem[]; unbudgeted: { category_id: number; name: string; color: string; icon: string; spent: number }[]; income: number; expected_income: number;
  totals: { budgeted: number; available: number; spent: number; unbudgetedSpent: number };
}

export type Frequency = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
export interface Recurring {
  id: number; name: string; kind: 'bill' | 'subscription' | 'income'; amount: number; prev_amount: number | null; frequency: Frequency; next_due: string; last_paid: string | null;
  category_id: number | null; account_id: number | null; status: 'active' | 'paused' | 'cancelled' | 'dismissed'; auto_detected: number; url: string | null; notes: string; auto_post?: number;
  category_name?: string | null; category_color?: string | null; account_name?: string | null; monthly: number; yearly: number; price_change: number | null;
}
export interface Upcoming { recurring_id: number; name: string; kind: Recurring['kind']; amount: number; frequency: Frequency; date: string; overdue: boolean; category_name: string | null; category_color: string | null }

export interface Goal {
  id: number; name: string; target: number; saved: number; target_date: string | null; color: string; icon: string; archived: number;
  remaining: number; progress: number; monthly_needed: number | null; entries: { id: number; date: string; amount: number; note: string }[];
}

export interface Widget { id: number; dashboard_id: number; type: string; title: string; config: Record<string, any>; span: number; sort: number }
export interface Dashboard { id: number; name: string; icon: string; sort: number; widgets: Widget[] }

export interface Summary { income: number; spending: number; net: number; savings_rate: number | null; count: number; prev: Omit<Summary, 'prev' | 'range'>; range: { from: string; to: string; key: string } }
export interface CategorySpend { category_id: number | null; name: string; color: string; icon: string; amount: number; count: number; pct: number; prev_amount: number }
export interface NetWorthData { current: number; assets: number; liabilities: number; points: { date: string; value: number }[]; change: number; start: number }

export type PriorityDetail =
  | { kind: 'goal'; saved: number; target: number; target_date: string | null }
  | { kind: 'budget'; spent: number; budget: number }
  | { kind: 'bills'; total: number; count: number };
export interface Priority { n: number; title: string; detail: PriorityDetail; progress: number | null; to: string; tone: 'good' | 'warn' | 'bad' | 'info' }
export interface PlanRow {
  key: string; source: 'plan' | 'bill'; id: number; title: string; note?: string; icon: string; done: boolean; overdue: boolean; time_of_day: string;
  period?: 'daily' | 'weekly' | 'monthly' | 'once'; day?: number | null; goal_id?: number | null; amount: number | null; kind?: string; scheduled?: boolean;
}
export interface PlanData {
  date: string; today: string; week_start: string; days: { date: string; total: number; done: number; bills: number }[];
  groups: { key: string; items: PlanRow[] }[]; stats: { done: number; total: number }; review: number; streak: number; priorities: Priority[];
  safe: { mode: 'budget' | 'average' | 'none'; left: number; per_day: number; days_left: number; spent: number; budget: number };
}
export interface PlanItem { id: number; title: string; note: string; icon: string; period: 'daily' | 'weekly' | 'monthly' | 'once'; day: number | null; due_date: string | null; time_of_day: string; goal_id: number | null; amount: number | null }
export interface Insight { id: string; tone: 'good' | 'warn' | 'bad' | 'info'; icon: string; title: string; body: string; to?: string }
export interface ForecastData { start: number; per_day: number; points: { date: string; balance: number; events: { name: string; amount: number }[] }[]; low: { date: string; balance: number } | null; end: number; has_cash: boolean }
export interface Trip { id: number; name: string; destination: string; start_date: string; end_date: string; budget: number; travelers: number; icon: string; color: string; notes: string; spent: number; status: 'upcoming' | 'active' | 'past'; days: number; count: number; shared?: boolean }
export interface TripPerson { person_id: number; name: string; is_me: number; paid: number; share: number; sent: number; received: number; net: number }
export interface TripExpense { id: number; tx_id: number | null; date: string; merchant: string; amount: number; paid_by: number; paid_by_name: string; trip_cat: string; mode: 'equal' | 'exact' | 'percent'; note: string; shares: { person_id: number; name: string; amount: number }[] }
export interface TripDetail {
  trip: Trip; lines: { category: string; planned: number; spent: number }[]; spent: number; budget: number; remaining: number; per_person: number; group_spent: number; per_day_budget: number; per_day_actual: number; days_done: number;
  series: { date: string; v: number }[]; transactions: { id: number; date: string; amount: number; merchant: string; trip_cat: string | null; category_name: string | null; account_name: string; split: number; receipts: number }[];
  people: TripPerson[]; settle: { from: number; to: number; amount: number; from_name: string; to_name: string }[]; expenses: TripExpense[];
  payments: { id: number; from_person: number; to_person: number; from_name: string; to_name: string; amount: number; date: string; note: string }[];
}
export interface CardInfo {
  owed: number; limit: number; available: number | null; utilization: number | null; statement_day: number | null; due_day: number | null; apr: number; min_payment: number; rewards_rate: number;
  cycle: { start: string; end: string; spent: number; count: number; payments: number; day: number; length: number; days_left: number; projected: number | null; prev_spent: number | null };
  statement_balance: number | null; next_due: string | null; days_to_due: number | null; pay_to_30: number | null; pay_to_10: number | null; interest_per_month: number; interest_if_unpaid: number;
  payoff_minimum: { months: number | null; interest: number | null } | null; rewards_cycle: number | null; rewards_year: number | null;
}
export interface AccountDetail {
  account: Account; card: CardInfo | null; window: { from: string; to: string; label: string };
  summary: { month_spent: number; month_count: number; avg_month: number; window_spent: number; window_count: number; transactions: number; since: string | null; review: number; biggest: { merchant: string; amount: number; date: string } | null };
  categories: { category_id: number | null; name: string; color: string; icon: string; amount: number; count: number; pct: number }[];
  merchants: { merchant: string; amount: number; count: number; last: string }[];
  months: { month: string; spent: number; payments: number }[];
  cycles: { start: string; end: string; spent: number; count: number; payments: number }[];
  payments: { id: number; date: string; amount: number; merchant: string }[];
  recent: { id: number; date: string; amount: number; merchant: string; needs_review: number; category_name: string | null; category_color: string | null }[];
  subscriptions: { id: number; name: string; amount: number; frequency: string; next_due: string }[];
}
export interface CardsOverview {
  cards: { id: number; name: string; mask: string | null; institution: string | null; owed: number; limit: number; utilization: number | null; cycle_spent: number; month_spent: number; share: number; next_due: string | null; days_to_due: number | null; min_payment: number; apr: number }[];
  totals: { owed: number; limit: number; utilization: number | null; month_spent: number }; next_due: { id: number; name: string; next_due: string; days_to_due: number; owed: number } | null;
}
export interface Iou { id: number; person: string; amount: number; note: string; date: string; settled: number }

export interface CalendarMonth {
  month: string; from: string; to: string; today: string; spent: number; income: number; count: number; prev_spent: number; avg_day: number; days_elapsed: number;
  biggest_day: { date: string; spent: number } | null; biggest: { merchant: string; amount: number; date: string } | null;
  days: { date: string; spent: number; income: number; count: number }[];
  categories: { category_id: number | null; name: string; color: string; icon: string; amount: number; count: number; pct: number }[];
  /** Spending per day for each category id (or "none"), for filtering the calendar. */
  by_category: Record<string, Record<string, number>>;
  weekdays: { dow: number; total: number; avg: number }[];
  bills: { date: string; name: string; amount: number; kind: string; recurring_id: number }[];
  notes: { date: string; note: string }[];
}

export interface WeekRecap {
  offset: number; start: string; end: string; through: string; elapsed: number; spent: number; count: number; prev_spent: number; prev_total: number; projected: number | null; free_days: number;
  week: { date: string; spent: number; future: boolean }[];
  top: { name: string; color: string; icon: string; amount: number; prev: number }[];
  biggest: { merchant: string; amount: number; date: string } | null; busiest: { date: string; spent: number } | null;
}
