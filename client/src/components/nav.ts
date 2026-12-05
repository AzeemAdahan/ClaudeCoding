import { ArrowLeftRight, CalendarDays, FileSpreadsheet, BarChart3, Calculator, CalendarCheck, Landmark, LayoutGrid, LineChart, PiggyBank, Plane, Repeat, Tags, Target, TrendingDown, Users, Vault } from 'lucide-react';

export interface NavItem { to: string; label: string; desc: string; icon: typeof Plane; end?: boolean; needsIncome?: boolean }

/** Plain names with a one line hint, grouped by what you are trying to do. */
export const NAV: { group: string; items: NavItem[] }[] = [
  { group: 'Money', items: [
    { to: '/', label: 'Plan', desc: 'Your day, bills due and what is safe to spend', icon: CalendarCheck, end: true },
    { to: '/calendar', label: 'Calendar', desc: 'Spending by day, week and month', icon: CalendarDays },
    { to: '/transactions', label: 'All transactions', desc: 'Every purchase, searchable', icon: ArrowLeftRight },
    { to: '/budgets', label: 'Budgets', desc: 'Monthly limits for each category', icon: PiggyBank },
    { to: '/accounts', label: 'Cards and accounts', desc: 'Amex Gold, checking, cash and more', icon: Landmark },
    { to: '/savings', label: 'Savings', desc: 'Emergency fund, savings accounts and goals', icon: Vault },
  ] },
  { group: 'Plan ahead', items: [
    { to: '/trips', label: 'Trips', desc: 'Budget a vacation and watch it', icon: Plane },
    { to: '/recurring', label: 'Bills and subscriptions', desc: 'What renews and when', icon: Repeat },
    { to: '/goals', label: 'Goals', desc: 'Save toward something', icon: Target },
    { to: '/debts', label: 'Debt payoff', desc: 'Get to zero faster', icon: TrendingDown },
    { to: '/forecast', label: 'Cash forecast', desc: 'Where your checking balance is heading', icon: LineChart, needsIncome: true },
  ] },
  { group: 'Insights', items: [
    { to: '/reports', label: 'Reports', desc: 'Where the money went', icon: BarChart3 },
    { to: '/dashboard', label: 'Dashboards', desc: 'Build your own views', icon: LayoutGrid },
  ] },
  { group: 'Tools', items: [
    { to: '/people', label: 'Split and IOUs', desc: 'Who owes whom', icon: Users },
    { to: '/tools', label: 'Calculators', desc: 'Loans, savings, emergency fund', icon: Calculator },
    { to: '/data', label: 'Import and export', desc: 'Bring in a CSV or take your data out', icon: FileSpreadsheet },
    { to: '/categories', label: 'Categories and rules', desc: 'Sort spending automatically', icon: Tags },
  ] },
];
