import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import type { DB } from './db.js';
import { createPlaidClient, type PlaidClient } from './plaid.js';
import { authRouter, csrfGuard, requireUser, sessionMiddleware, uid } from './auth.js';
import { HttpError, today } from './util.js';
import { postDueRecurring } from './recurring.js';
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
import { planRouter } from './routes/plan.js';
import { debtsRouter } from './routes/debts.js';
import { iousRouter } from './routes/ious.js';
import { onboardingRouter } from './routes/onboarding.js';
import { captureRouter } from './routes/capture.js';
import { tripsRouter } from './routes/trips.js';
import { receiptsRouter } from './routes/receipts.js';
import { dayNotesRouter } from './routes/daynotes.js';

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
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://cdn.plaid.com; worker-src 'self'; frame-src https://cdn.plaid.com; connect-src 'self' https://*.plaid.com; " +
        "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; base-uri 'self'; form-action 'self'");
    }
    next();
  });
  app.use(express.json({ limit: '4mb' }));
  app.use(cookieParser());

  // iPhone Shortcuts can't send our CSRF header; they authenticate with a personal capture key instead.
  app.use('/api/capture', captureRouter(ctx));

  const api = express.Router();
  api.use(csrfGuard);
  api.use(sessionMiddleware(ctx));
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.use(authRouter(ctx));

  const authed = express.Router();
  authed.use(requireUser);
  // Repeating transactions that came due since the app was last open get added once a day, before anything is read.
  const postedOn = new Map<number, string>();
  authed.use((req, _res, next) => {
    const u = uid(req), d = today();
    if (postedOn.get(u) !== d) { postedOn.set(u, d); try { postDueRecurring(db, u); } catch { /* the next request tries again tomorrow */ } }
    next();
  });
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
  authed.use('/plan', planRouter(ctx));
  authed.use('/debts', debtsRouter(ctx));
  authed.use('/ious', iousRouter(ctx));
  authed.use('/trips', tripsRouter(ctx));
  authed.use('/receipts', receiptsRouter(ctx));
  authed.use('/day-notes', dayNotesRouter(ctx));
  authed.use('/setup', onboardingRouter(ctx));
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
