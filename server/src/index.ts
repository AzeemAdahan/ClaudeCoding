import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { syncAllUsers } from './sync.js';
import os from 'node:os';

const config = loadConfig();
const db = openDb(config.dbPath);
const { app, ctx } = createApp(db, config);

app.listen(config.port, () => {
  const mode = config.plaid.configured ? `Plaid ${config.plaid.env}` : 'demo mode';
  console.log(`Finance Pro running at http://localhost:${config.port}  [${mode}]`);
  const lan = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal);
  for (const i of lan) console.log(`On your phone (same Wi-Fi): http://${i!.address}:${config.port}`);
  if (!config.plaidEnabled) console.log('Plaid is switched off. Set PLAID_ENABLED=true plus your keys in .env to turn on bank sign-in.');
  else if (!config.plaid.configured) console.log('PLAID_ENABLED is on but PLAID_CLIENT_ID / PLAID_SECRET are missing. See README.md.');
});

// Keep balances and transactions fresh without webhooks (this is a self-hosted app with no public endpoint).
if (config.plaid.configured && config.syncIntervalMinutes > 0) {
  setInterval(() => syncAllUsers(ctx).catch((e) => console.error('background sync failed:', e.message)), config.syncIntervalMinutes * 60_000).unref();
}
