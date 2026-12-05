import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db.js';
import { uid } from '../auth.js';
import { HttpError, id, parse } from '../util.js';
import { createDashboard, TEMPLATES } from '../dashboards.js';
import type { Ctx } from '../sync.js';

export const WIDGET_TYPES = ['stat', 'net_worth', 'cash_flow', 'spending_by_category', 'top_merchants', 'upcoming_bills', 'subscriptions', 'budget_progress',
  'recent_transactions', 'accounts', 'money_flow', 'goals', 'spending_pace', 'category_trend', 'income_sources', 'note', 'plan_today', 'insights', 'forecast', 'safe_to_spend', 'debt_payoff'] as const;
const SPANS = [3, 4, 6, 8, 9, 12] as const;
const span = z.number().refine((n) => (SPANS as readonly number[]).includes(n), 'Invalid width');

const parseConfig = (s: string) => { try { return JSON.parse(s); } catch { return {}; } };

export function dashboardsRouter({ db }: Ctx) {
  const r = Router();

  const load = (userId: number) => {
    const ds = all<any>(db, 'select * from dashboards where user_id=? order by sort, id', userId);
    const ws = all<any>(db, `select w.* from widgets w join dashboards d on d.id=w.dashboard_id where d.user_id=? order by w.sort, w.id`, userId);
    return ds.map((d) => ({ ...d, widgets: ws.filter((w) => w.dashboard_id === d.id).map((w) => ({ ...w, config: parseConfig(w.config) })) }));
  };

  const owned = (userId: number, did: number) => {
    const d = get<any>(db, 'select * from dashboards where id=? and user_id=?', did, userId);
    if (!d) throw new HttpError(404, 'Dashboard not found');
    return d;
  };
  const ownedWidget = (userId: number, wid: number) => {
    const w = get<any>(db, `select w.* from widgets w join dashboards d on d.id=w.dashboard_id where w.id=? and d.user_id=?`, wid, userId);
    if (!w) throw new HttpError(404, 'Widget not found');
    return w;
  };

  r.get('/', (req, res) => res.json({ dashboards: load(uid(req)), templates: Object.entries(TEMPLATES).map(([key, t]) => ({ key, name: t.name, widgets: t.widgets.length })) }));

  r.post('/', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ name: z.string().trim().min(1).max(40).optional(), template: z.string().default('blank') }), req.body);
    const did = createDashboard(db, userId, b.template, b.name);
    res.status(201).json(load(userId).find((d) => d.id === did));
  });

  r.put('/reorder', (req, res) => {
    const userId = uid(req);
    const b = parse(z.object({ ids: z.array(z.number().int()) }), req.body);
    tx(db, () => b.ids.forEach((did, i) => run(db, 'update dashboards set sort=? where id=? and user_id=?', i, did, userId)));
    res.json({ ok: true });
  });

  r.patch('/:id', (req, res) => {
    const userId = uid(req), did = id(req.params.id);
    const d = owned(userId, did);
    const b = parse(z.object({ name: z.string().trim().min(1).max(40).optional(), icon: z.string().max(30).optional() }), req.body);
    run(db, 'update dashboards set name=?, icon=? where id=?', b.name ?? d.name, b.icon ?? d.icon, did);
    res.json({ ok: true });
  });

  r.delete('/:id', (req, res) => {
    const userId = uid(req), did = id(req.params.id);
    owned(userId, did);
    if ((get<{ n: number }>(db, 'select count(*) n from dashboards where user_id=?', userId)?.n ?? 0) <= 1) throw new HttpError(400, 'You need at least one dashboard');
    run(db, 'delete from dashboards where id=?', did);
    res.json({ ok: true });
  });

  r.post('/:id/duplicate', (req, res) => {
    const userId = uid(req), did = id(req.params.id);
    const d = owned(userId, did);
    const newId = tx(db, () => {
      const sort = (get<{ m: number }>(db, 'select max(sort) m from dashboards where user_id=?', userId)?.m ?? 0) + 1;
      const nid = run(db, 'insert into dashboards (user_id, name, icon, sort) values (?,?,?,?)', userId, `${d.name} copy`, d.icon, sort).id;
      run(db, 'insert into widgets (dashboard_id, type, title, config, span, sort) select ?, type, title, config, span, sort from widgets where dashboard_id=?', nid, did);
      return nid;
    });
    res.status(201).json(load(userId).find((x) => x.id === newId));
  });

  const widgetBody = z.object({
    type: z.enum(WIDGET_TYPES), title: z.string().trim().max(60).optional(), span: span.optional(), config: z.record(z.string(), z.unknown()).optional(),
  });

  r.post('/:id/widgets', (req, res) => {
    const userId = uid(req), did = id(req.params.id);
    owned(userId, did);
    const b = parse(widgetBody, req.body);
    const sort = (get<{ m: number | null }>(db, 'select max(sort) m from widgets where dashboard_id=?', did)?.m ?? -1) + 1;
    const row = run(db, 'insert into widgets (dashboard_id, type, title, config, span, sort) values (?,?,?,?,?,?)', did, b.type, b.title ?? '', JSON.stringify(b.config ?? {}), b.span ?? 6, sort);
    const w = get<any>(db, 'select * from widgets where id=?', row.id);
    res.status(201).json({ ...w, config: parseConfig(w.config) });
  });

  r.put('/:id/layout', (req, res) => {
    const userId = uid(req), did = id(req.params.id);
    owned(userId, did);
    const b = parse(z.object({ widgets: z.array(z.object({ id: z.number().int(), span: span.optional() })) }), req.body);
    tx(db, () => b.widgets.forEach((w, i) => {
      if (w.span) run(db, 'update widgets set sort=?, span=? where id=? and dashboard_id=?', i, w.span, w.id, did);
      else run(db, 'update widgets set sort=? where id=? and dashboard_id=?', i, w.id, did);
    }));
    res.json({ ok: true });
  });

  r.patch('/widgets/:wid', (req, res) => {
    const userId = uid(req), wid = id(req.params.wid);
    const w = ownedWidget(userId, wid);
    const b = parse(widgetBody.partial(), req.body);
    run(db, 'update widgets set type=?, title=?, config=?, span=? where id=?', b.type ?? w.type, b.title ?? w.title, b.config ? JSON.stringify(b.config) : w.config, b.span ?? w.span, wid);
    const out = get<any>(db, 'select * from widgets where id=?', wid);
    res.json({ ...out, config: parseConfig(out.config) });
  });

  r.delete('/widgets/:wid', (req, res) => {
    const userId = uid(req), wid = id(req.params.wid);
    ownedWidget(userId, wid);
    run(db, 'delete from widgets where id=?', wid);
    res.json({ ok: true });
  });

  return r;
}
