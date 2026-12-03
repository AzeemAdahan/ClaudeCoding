import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');

export interface Config {
  port: number;
  isProd: boolean;
  dataDir: string;
  dbPath: string;
  secret: string;
  clientDist: string;
  trustProxy: boolean;
  allowSignups: boolean;
  demoEnabled: boolean;
  plaidEnabled: boolean;
  syncIntervalMinutes: number;
  plaid: {
    configured: boolean;
    clientId: string;
    secret: string;
    env: string;
    baseUrl: string;
    countryCodes: string[];
    redirectUri?: string;
    daysRequested: number;
  };
}

const bool = (v: string | undefined, d: boolean) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

function loadDotEnv() {
  const file = path.join(root, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let val = m[2];
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = val;
  }
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  loadDotEnv();
  const e = process.env;
  const dataDir = path.resolve(e.DATA_DIR || path.join(root, 'data'));
  fs.mkdirSync(dataDir, { recursive: true });

  let secret = e.APP_SECRET || '';
  if (!secret) {
    // No secret supplied: generate one once and keep it next to the database.
    const f = path.join(dataDir, '.secret');
    if (fs.existsSync(f)) secret = fs.readFileSync(f, 'utf8').trim();
    else {
      secret = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(f, secret, { mode: 0o600 });
    }
  }

  const plaidEnv = (e.PLAID_ENV || 'sandbox').toLowerCase();
  const clientId = e.PLAID_CLIENT_ID || '';
  const plaidSecret = e.PLAID_SECRET || '';
  // Master switch. Plaid stays fully off (no sign-in button, no network calls) until PLAID_ENABLED=true.
  const plaidEnabled = bool(e.PLAID_ENABLED, false);
  const configured = plaidEnabled && Boolean(clientId && plaidSecret);

  const cfg: Config = {
    port: Number(e.PORT || 8787),
    isProd: e.NODE_ENV === 'production',
    dataDir,
    dbPath: e.DB_PATH ? path.resolve(e.DB_PATH) : path.join(dataDir, 'ledger.db'),
    secret,
    clientDist: path.join(root, 'client', 'dist'),
    trustProxy: bool(e.TRUST_PROXY, false),
    allowSignups: bool(e.ALLOW_SIGNUPS, false),
    // Demo mode is on by default only when Plaid isn't configured, so a fresh clone is explorable.
    demoEnabled: bool(e.DEMO_MODE, !configured),
    plaidEnabled,
    syncIntervalMinutes: Number(e.SYNC_INTERVAL_MINUTES || 360),
    plaid: {
      configured,
      clientId,
      secret: plaidSecret,
      env: plaidEnv,
      baseUrl: e.PLAID_BASE_URL || `https://${plaidEnv}.plaid.com`,
      countryCodes: (e.PLAID_COUNTRY_CODES || 'US').split(',').map((s) => s.trim().toUpperCase()),
      redirectUri: e.PLAID_REDIRECT_URI || undefined,
      daysRequested: Number(e.PLAID_DAYS_REQUESTED || 730),
    },
  };
  return { ...cfg, ...overrides, plaid: { ...cfg.plaid, ...(overrides.plaid || {}) } };
}
