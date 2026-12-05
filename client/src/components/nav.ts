import { Plane, ArrowLeftRight, BarChart3, CalendarCheck, Calculator, Landmark, LayoutGrid, LineChart, PiggyBank, Repeat, Tags, Target, TrendingDown, Users } from 'lucide-react';

export const NAV = [
  { group: 'Today', items: [
    { to: '/', label: 'Plan', icon: CalendarCheck, end: true },
    { to: '/dashboard', label: 'Dashboards', icon: LayoutGrid },
  ] },
  { group: 'Money', items: [
    { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
    { to: '/accounts', label: 'Accounts', icon: Landmark },
    { to: '/budgets', label: 'Budgets', icon: PiggyBank },
    { to: '/recurring', label: 'Bills & subscriptions', icon: Repeat },
  ] },
  { group: 'Grow', items: [
    { to: '/goals', label: 'Goals', icon: Target },
    { to: '/trips', label: 'Trips', icon: Plane },
    { to: '/debts', label: 'Debt payoff', icon: TrendingDown },
    { to: '/forecast', label: 'Cash forecast', icon: LineChart },
    { to: '/reports', label: 'Reports', icon: BarChart3 },
  ] },
  { group: 'Extras', items: [
    { to: '/tools', label: 'Calculators', icon: Calculator },
    { to: '/people', label: 'Shared & IOUs', icon: Users },
    { to: '/categories', label: 'Categories & rules', icon: Tags },
  ] },
] as const;
