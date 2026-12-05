import type { NextFunction, Request, Response, Router as ExpressRouter } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from './db.js';
import { hashPasscode, randomToken, sha256, verifyPasscode } from './crypto.js';
import { HttpError, parse } from './util.js';
import { seedCategories } from './categories.js';
import { seedDashboards } from './dashboards.js';
import { PlaidError } from './plaid.js';
import { accountFingerprint, exchange, scheduleFollowUpSyncs, storeItem, syncItem, syncUser, type Ctx } from './sync.js';
import { seedDemoData } from './demo.js';
import { seedPlan } from './plan.js';

export interface SessionUser { id: number; name: string; is_demo: number; currency: string; onboarded: number }
const USER_COLS = 'id, name, is_demo, currency, onboarded';
declare global {
  namespace Express { interface Request { user?: SessionUser } }
}

const COOKIE = 'ledger_session';
const SESSION_DAYS = 90;

export function sessionMiddleware(ctx: Ctx) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = req.cookies?.[COOKIE];
    if (token) {
      const row = get<SessionUser & { expires_at: number }>(ctx.db,
        `select u.id, u.name, u.is_demo, u.currency, u.onboarded, s.expires_at from sessions s join users u on u.id=s.user_id where s.token_hash=?`, sha256(token));
      if (row && row.expires_at > Date.now()) req.user = { id: row.id, name: row.name, is_demo: row.is_demo, currency: row.currency, onboarded: row.onboarded };
    }
    next();
  };
}

export const requireUser = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) throw new HttpError(401, 'Not signed in', 'UNAUTHENTICATED');
  next();
};

export const uid = (req: Request): number => {
  if (!req.user) throw new HttpError(401, 'Not signed in', 'UNAUTHENTICATED');
  return req.user.id;
};

/** Mutating requests must carry a custom header, which browsers won't send cross-site without a CORS preflight. */
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('x-requested-with') !== 'ledger') {
    throw new HttpError(403, 'Missing request header', 'CSRF');
  }
  next();
}

const hits = new Map<string, number[]>();
function rateLimit(limit: number, windowMs: number) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const key = req.ip || 'x';
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length >= limit) throw new HttpError(429, 'Too many attempts. Try again in a minute.');
    list.push(now);
    hits.set(key, list);
    next();
  };
}

function startSession(ctx: Ctx, req: Request, res: Response, userId: number) {
  const token = randomToken();
  run(ctx.db, 'insert into sessions (token_hash, user_id, expires_at) values (?,?,?)', sha256(token), userId, Date.now() + SESSION_DAYS * 86400_000);
  run(ctx.db, 'delete from sessions where expires_at < ?', Date.now());
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_DAYS * 86400_000,
    secure: req.secure || ctx.config.isProd && req.get('x-forwarded-proto') === 'https',
  });
}

function publicConfig(ctx: Ctx) {
  return {
    plaidEnabled: ctx.config.plaidEnabled,
    plaidConfigured: ctx.config.plaid.configured,
    plaidEnv: ctx.config.plaid.env,
    demoEnabled: ctx.config.demoEnabled,
    hasOwner: Boolean(get(ctx.db, 'select 1 x from users where is_demo=0 limit 1')),
    passcodeSet: Boolean(get(ctx.db, 'select 1 x from users where is_demo=0 and passcode_hash is not null limit 1')),
    allowSignups: ctx.config.allowSignups,
  };
}

function plaidFail(e: unknown): never {
  if (e instanceof PlaidError) {
    throw new HttpError(e.status === 503 ? 503 : 502, e.message, e.code);
  }
  throw e;
}

export function authRouter(ctx: Ctx): ExpressRouter {
  const r = Router();

  r.get('/session', (req, res) => {
    res.json({ user: req.user ?? null, config: publicConfig(ctx) });
  });

  // Link token for the sign-in screen. No account yet, so Plaid gets a throwaway user id.
  r.post('/auth/link-token', rateLimit(20, 60_000), async (_req, res) => {
    try {
      const link_token = await ctx.plaid.createLinkToken({ userId: 'signin-' + randomToken(12) });
      res.json({ link_token });
    } catch (e) { plaidFail(e); }
  });

  /**
   * Plaid sign-in. Completing Link proves the person can authenticate with a real bank.
   * - If the linked accounts match an existing user, sign in as that user (and drop the duplicate Item).
   * - Otherwise this is a first run: create the owner (when signups are allowed) and keep the Item.
   */
  r.post('/auth/plaid', rateLimit(10, 60_000), async (req, res) => {
    const { public_token } = parse(z.object({ public_token: z.string().min(10) }), req.body);
    try {
      const ex = await exchange(ctx, public_token);
      const fps = ex.accounts.map((a) => accountFingerprint(a, ex.institutionId));
      const matches = fps.length
        ? all<{ user_id: number }>(ctx.db,
            `select distinct a.user_id from accounts a join users u on u.id=a.user_id
             where u.is_demo=0 and a.fingerprint in (${fps.map(() => '?').join(',')})`, ...fps)
        : [];

      if (matches.length) {
        const userId = matches[0].user_id;
        // We already hold a connection to this institution; the new Item is redundant. Release it at Plaid.
        await ctx.plaid.removeItem(ex.access_token).catch(() => {});
        startSession(ctx, req, res, userId);
        syncUser(ctx, userId).catch(() => {});
        const user = get<SessionUser>(ctx.db, `select ${USER_COLS} from users where id=?`, userId);
        return res.json({ user, created: false });
      }

      const hasOwner = Boolean(get(ctx.db, 'select 1 x from users where is_demo=0 limit 1'));
      if (hasOwner && !ctx.config.allowSignups) {
        await ctx.plaid.removeItem(ex.access_token).catch(() => {});
        throw new HttpError(403, 'This Finance Pro is private and these accounts are not linked to it. Sign in with the bank you originally connected.', 'NOT_OWNER');
      }

      const userId = tx(ctx.db, () => {
        const id = run(ctx.db, `insert into users (name) values ('You')`).id;
        seedCategories(ctx.db, id);
        seedDashboards(ctx.db, id);
        return id;
      });
      const item = await storeItem(ctx, userId, ex);
      try { await syncItem(ctx, item); } catch { /* surfaced on the connection card; first sync can lag */ }
      scheduleFollowUpSyncs(ctx, item);
      startSession(ctx, req, res, userId);
      const user = get<SessionUser>(ctx.db, `select ${USER_COLS} from users where id=?`, userId);
      res.json({ user, created: true });
    } catch (e) { plaidFail(e); }
  });

  /** First run: create the owner with a passcode. No bank needed. */
  r.post('/auth/setup', rateLimit(10, 60_000), (req, res) => {
    const b = parse(z.object({ name: z.string().trim().min(1).max(40), passcode: z.string().min(6, 'Use at least 6 characters').max(100), currency: z.string().length(3).toUpperCase().optional() }), req.body);
    if (get(ctx.db, 'select 1 x from users where is_demo=0 limit 1')) throw new HttpError(403, 'This Finance Pro is already set up. Sign in with your passcode.', 'ALREADY_SETUP');
    const userId = tx(ctx.db, () => {
      const id = run(ctx.db, 'insert into users (name, currency, passcode_hash, onboarded) values (?,?,?,0)', b.name, b.currency ?? 'USD', hashPasscode(b.passcode)).id;
      seedCategories(ctx.db, id);
      seedDashboards(ctx.db, id);
      seedPlan(ctx.db, id);
      return id;
    });
    startSession(ctx, req, res, userId);
    res.status(201).json({ user: get<SessionUser>(ctx.db, `select ${USER_COLS} from users where id=?`, userId) });
  });

  r.post('/auth/login', rateLimit(8, 60_000), (req, res) => {
    const b = parse(z.object({ passcode: z.string().min(1).max(100) }), req.body);
    const owners = all<{ id: number; passcode_hash: string }>(ctx.db, 'select id, passcode_hash from users where is_demo=0 and passcode_hash is not null');
    const owner = owners.find((o) => verifyPasscode(b.passcode, o.passcode_hash));
    if (!owner) throw new HttpError(401, 'That passcode is not right', 'BAD_PASSCODE');
    startSession(ctx, req, res, owner.id);
    res.json({ user: get<SessionUser>(ctx.db, `select ${USER_COLS} from users where id=?`, owner.id) });
  });

  r.post('/auth/demo', rateLimit(10, 60_000), (req, res) => {
    if (!ctx.config.demoEnabled) throw new HttpError(403, 'Demo mode is disabled');
    // Housekeeping: demo accounts older than two days are discarded.
    run(ctx.db, `delete from users where is_demo=1 and created_at < datetime('now','-2 days')`);
    const userId = tx(ctx.db, () => {
      const id = run(ctx.db, `insert into users (name, is_demo) values ('Demo', 1)`).id;
      seedCategories(ctx.db, id);
      seedDashboards(ctx.db, id);
      seedDemoData(ctx.db, id);
      return id;
    });
    startSession(ctx, req, res, userId);
    res.json({ user: { id: userId, name: 'Demo', is_demo: 1, currency: 'USD', onboarded: 1 } });
  });

  r.post('/auth/logout', (req, res) => {
    const token = req.cookies?.[COOKIE];
    if (token) run(ctx.db, 'delete from sessions where token_hash=?', sha256(token));
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  return r;
}
