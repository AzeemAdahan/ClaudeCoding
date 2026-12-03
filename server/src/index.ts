import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { syncAllUsers } from './sync.js';

const config = loadConfig();
const db = openDb(config.dbPath);
const { app, ctx } = createApp(db, config);

app.listen(config.port, () => {
  const mode = config.plaid.configured ? `Plaid ${config.plaid.env}` : 'demo mode (no Plaid keys)';
  console.log(`Ledger running at http://localhost:${config.port}  [${mode}]`);
  if (!config.plaid.configured) console.log('Add PLAID_CLIENT_ID and PLAID_SECRET to .env to enable bank sign-in. See README.md.');
});

// Keep balances and transactions fresh without webhooks (this is a self-hosted app with no public endpoint).
if (config.plaid.configured && config.syncIntervalMinutes > 0) {
  setInterval(() => syncAllUsers(ctx).catch((e) => console.error('background sync failed:', e.message)), config.syncIntervalMinutes * 60_000).unref();
}
