# Ledger

A personal finance app you run yourself. Track spending, income, bills, subscriptions and net worth, then build your own dashboards out of widgets. Think Rocket Money or Copilot, except the data lives on your machine and nothing is locked behind a paywall.

## What you get

- **Plaid sign in.** You connect a bank through Plaid Link and that is your login. No passwords to store.
- **Dashboards you build.** Sixteen widget types, a 12 column grid, drag to rearrange, resize, rename, duplicate. Start from a template (Overview, Where money goes, Bills, Net worth) or a blank page.
- **Transactions.** Search, filter, bulk edit, recategorize, add by hand, import and export CSV. Transfers are kept out of income and spending totals.
- **Recurring bills and subscriptions.** Detected automatically from your history, with price change alerts, upcoming bills, and a monthly cost total. Pause, cancel, dismiss or add your own.
- **Budgets and goals.** Monthly category budgets with pace tracking. Savings goals with contributions.
- **Rules.** "If merchant contains X, categorize as Y," applied to new and past transactions.
- **Reports.** Cash flow, money flow Sankey, income sources, top merchants, category trends, net worth over time.
- **Light and dark mode**, phone friendly layout, full JSON backup and CSV export.

## Run it

You need Node 22.13 or newer.

```bash
npm install
npm run dev        # API on :8787, app on :5173
```

Open http://localhost:5173 and hit **Explore with demo data**. It loads a year of made up transactions so you can poke around before touching a real bank.

For a production style run:

```bash
npm run build
npm start          # everything on http://localhost:8787
```

## On your iPhone

Ledger is a web app that installs to your home screen like a native one. No App Store, no Xcode.

1. On your computer: `npm install`, `npm run build`, `npm start`.
2. The terminal prints a line like `On your phone (same Wi-Fi): http://192.168.1.23:8787`.
3. Open that address in Safari on your phone, tap **Explore with demo data**, then Share, then **Add to Home Screen**.

That works over plain HTTP on your home network, which is fine for demo data. When you want real banks from your phone, host it somewhere with HTTPS (see Deploy), because Plaid Link needs it.

## Turn on real banks with Plaid

Plaid is off by default. Nothing talks to it and the sign in screen only offers demo data. To switch it on:

1. Create a free account at https://dashboard.plaid.com and copy your client ID and secret.
2. `cp .env.example .env`, fill in `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV=sandbox`, and set `PLAID_ENABLED=true`.
3. Restart. The sign in screen now shows **Continue with Plaid**. In sandbox use `user_good` / `pass_good`.
4. For real accounts, switch to `PLAID_ENV=production` once Plaid approves your app. Banks with OAuth (Chase and friends) also need `PLAID_REDIRECT_URI` set to `https://your-domain/oauth` and added to the allowed redirects in the Plaid dashboard.

### How Plaid sign in works

Plaid is a bank connector, not an identity provider, so here is what "sign in with Plaid" means in this app. When you finish Plaid Link, the server exchanges the token and fingerprints your accounts (Plaid's persistent account ID when available, otherwise a hash of institution, mask and type). If that fingerprint matches an existing user you are signed back in. If not, a new user is created. The duplicate connection is removed at Plaid so you are not billed twice.

By default `ALLOW_SIGNUPS=false`, which means the first person to link a bank owns the instance and everyone after that is turned away. That is what you want for a personal install. Flip it to `true` only if you mean to host this for other people.

## Security notes

- Plaid access tokens are encrypted at rest with AES-256-GCM. The key comes from `APP_SECRET`, or is generated once into `data/.secret`.
- Session tokens are stored hashed. The cookie is httpOnly and SameSite=Lax.
- State changing requests need a custom header, which blocks cross site form posts.
- Auth routes are rate limited. Production mode sends a strict CSP.
- Put it behind HTTPS and set `TRUST_PROXY=true` if you deploy it.

## Deploy

```bash
docker build -t ledger .
docker run -p 8787:8787 -v ledger-data:/data --env-file .env ledger
```

Keep `/data` on a persistent volume. It holds the SQLite database and the generated secret.

## Layout

```
server/   Express 5 + node:sqlite. Plaid client, sync, recurring detection, analytics, REST API
client/   React 19 + Vite + Tailwind v4 + Recharts + TanStack Query
```

Money is stored as integer cents. Positive is money in, negative is money out, and credit cards and loans carry negative balances.

```bash
npm test           # API tests with a fake Plaid client
npm run typecheck
```

## Honest limits

- The Plaid integration is tested against a fake client. It has not been run against live Plaid in the environment this was built in, so try sandbox first.
- Recurring detection is heuristic. It is good, not perfect, which is why you can edit, pause and dismiss anything it finds.
- Net worth history before you linked is reconstructed from transactions for cash accounts. Investment and loan history only starts at your first sync.
