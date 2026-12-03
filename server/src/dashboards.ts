import { get, run, tx, type DB } from './db.js';

export interface WidgetSpec { type: string; title?: string; span: number; config?: Record<string, unknown> }

export const TEMPLATES: Record<string, { name: string; icon: string; widgets: WidgetSpec[] }> = {
  overview: {
    name: 'Overview', icon: 'layout-dashboard',
    widgets: [
      { type: 'stat', span: 3, config: { metric: 'net_worth', range: 'last_30' } },
      { type: 'stat', span: 3, config: { metric: 'income', range: 'last_30' } },
      { type: 'stat', span: 3, config: { metric: 'spending', range: 'last_30' } },
      { type: 'stat', span: 3, config: { metric: 'savings_rate', range: 'last_30' } },
      { type: 'cash_flow', span: 8, config: { range: 'last_6m' } },
      { type: 'spending_by_category', span: 4, config: { range: 'last_30' } },
      { type: 'spending_pace', span: 6, config: {} },
      { type: 'budget_progress', span: 6, config: { limit: 6 } },
      { type: 'upcoming_bills', span: 4, config: { days: 14 } },
      { type: 'recent_transactions', span: 8, config: { limit: 8 } },
    ],
  },
  money: {
    name: 'Where money goes', icon: 'route',
    widgets: [
      { type: 'money_flow', span: 12, config: { range: 'last_90' } },
      { type: 'top_merchants', span: 6, config: { range: 'last_90', limit: 8 } },
      { type: 'income_sources', span: 6, config: { range: 'last_90' } },
    ],
  },
  bills: {
    name: 'Bills & subscriptions', icon: 'repeat',
    widgets: [
      { type: 'stat', span: 4, config: { metric: 'bills_monthly' } },
      { type: 'stat', span: 4, config: { metric: 'subscriptions_monthly' } },
      { type: 'stat', span: 4, config: { metric: 'upcoming_7d' } },
      { type: 'upcoming_bills', span: 6, config: { days: 30 } },
      { type: 'subscriptions', span: 6, config: { limit: 8 } },
    ],
  },
  wealth: {
    name: 'Net worth', icon: 'trending-up',
    widgets: [
      { type: 'net_worth', span: 12, config: { range: 'last_12m' } },
      { type: 'accounts', span: 6, config: {} },
      { type: 'goals', span: 6, config: {} },
    ],
  },
  blank: { name: 'New dashboard', icon: 'layout-dashboard', widgets: [] },
};

export function addWidgets(db: DB, dashboardId: number, widgets: WidgetSpec[], startSort = 0) {
  widgets.forEach((w, i) => {
    run(db, 'insert into widgets (dashboard_id, type, title, config, span, sort) values (?,?,?,?,?,?)',
      dashboardId, w.type, w.title ?? '', JSON.stringify(w.config ?? {}), w.span, startSort + i);
  });
}

export function createDashboard(db: DB, userId: number, template: string, name?: string): number {
  const t = TEMPLATES[template] ?? TEMPLATES.blank;
  return tx(db, () => {
    const sort = (get<{ m: number | null }>(db, 'select max(sort) m from dashboards where user_id=?', userId)?.m ?? -1) + 1;
    const id = run(db, 'insert into dashboards (user_id, name, icon, sort) values (?,?,?,?)', userId, name || t.name, t.icon, sort).id;
    addWidgets(db, id, t.widgets);
    return id;
  });
}

export function seedDashboards(db: DB, userId: number) {
  for (const k of ['overview', 'money', 'bills', 'wealth']) createDashboard(db, userId, k);
}
