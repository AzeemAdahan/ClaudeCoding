import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import type { DB } from './db.js';
import { createPlaidClient, type PlaidClient } from './plaid.js';
import { authRouter, csrfGuard, requireUser, sessionMiddleware } from './auth.js';
import { HttpError } from './util.js';
import type { Ctx } from './sync.js';
import { accountsRouter } from './routes/accounts.js';
import { transactionsRouter } from './routes/transactions.js';
import { categoriesRouter, rulesRouter } from './routes/categories.js';
import { budgetsRouter } from './routes/budgets.js';
import { goalsRouter } from './routes/goals.js';
import { recurringRouter } from './routes/recurring.js';
import { analyticsRouter } from './routes/analytics.js';
import { dashboardsRouter } from './routes/dashboards.js';
import { plaidRouter } from './routes/plaid.js';
import { settingsRouter } from './routes/settings.js';

export function createApp(db: DB, config: Config, plaid: PlaidClient = createPlaidClient(config.plaid)) {
  const ctx: Ctx = { db, config, plaid };
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    if (config.isProd) {
      res.setHeader('Content-Security-Policy',
        "default-src 'self'; script-src 'self' https://cdn.plaid.com; frame-src https://cdn.plaid.com; connect-src 'self' https://*.plaid.com; " +
        "style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; base-uri 'self'; form-action 'self'");
    }
    next();
  });
  app.use(express.json({ limit: '4mb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.use(csrfGuard);
  api.use(sessionMiddleware(ctx));
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.use(authRouter(ctx));

  const authed = express.Router();
  authed.use(requireUser);
  authed.use('/accounts', accountsRouter(ctx));
  authed.use('/transactions', transactionsRouter(ctx));
  authed.use('/categories', categoriesRouter(ctx));
  authed.use('/rules', rulesRouter(ctx));
  authed.use('/budgets', budgetsRouter(ctx));
  authed.use('/goals', goalsRouter(ctx));
  authed.use('/recurring', recurringRouter(ctx));
  authed.use('/analytics', analyticsRouter(ctx));
  authed.use('/dashboards', dashboardsRouter(ctx));
  authed.use('/plaid', plaidRouter(ctx));
  authed.use('/settings', settingsRouter(ctx));
  api.use(authed);
  api.use((_req, _res, next) => next(new HttpError(404, 'Not found')));
  app.use('/api', api);

  // Built frontend (production). In dev, Vite serves the UI and proxies /api here.
  if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
    if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid input' });
    if ((err as any)?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });

  return { app, ctx };
}
