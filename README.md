# Ledger

A personal finance app you run yourself. Plan your days and your money in one place, track spending, income, bills and debt, and build your own dashboards. It works fully by hand, so no bank connection is needed. Think Rocket Money or Copilot, except the data lives on your server and nothing sits behind a paywall.

## What you get

- **Your plan.** A home screen built around today: a week strip, top priorities with progress, a safe to spend number, and a checklist grouped by morning, afternoon and evening. Bills and paychecks show up as rows you can tick off, and ticking one records the transaction. Add daily habits, weekly money moves (a $50 transfer to a goal that actually adds to the goal), monthly chores, or one off tasks. Streaks count days you finished everything.
- **Passcode sign in.** First run asks for a name and a passcode (6+ characters). That is it. A short setup wizard then collects accounts, your paycheck, a starter budget and one goal.
- **Quick add.** The big plus button logs an expense, income or transfer in a few taps. Merchants you have used before remember their category.
- **Capture from your iPhone.** Apple Pay taps and bank texts can post to Ledger through a Shortcut, then wait in a review inbox. See below.
- **Budgets by hand.** Monthly limits per category, optional rollover (unused money carries over, overspending comes off), a Fill from history button that suggests limits from your last three months, and a left to budget line against your income.
- **Bills and subscriptions.** Found automatically from history or added by hand, with price change alerts, mark paid, and an .ics file that puts every bill on your calendar.
- **Debt payoff.** Enter APR and minimums on cards and loans. Compare avalanche and snowball, add an extra payment, see the debt free date and the interest saved.
- **Cash forecast.** Your checking balance projected forward with paychecks, bills and your usual spending, plus a warning if it could run out.
- **Insights.** Plain English notes: spending pace, big or doubled charges, categories near their limit, price hikes, goals behind schedule.
- **Dashboards you build.** Twenty one widget types, drag to rearrange, resize, rename.
- **Goals, IOUs, calculators, rules, reports.** Savings goals with contributions, a ledger of who owes whom, compound growth, loan, emergency fund and financial independence calculators.
- **Look and feel.** Soft sage design, light and dark, five color themes, privacy mode that blurs every amount, phone first layout with a tab bar, command palette (Ctrl or Cmd K).
- **Your data stays yours.** Full JSON backup and restore, CSV import and export.
- **Plaid, when you want it.** Still in the box, switched off by default. See below.

## Run it

You need Node 22.13 or newer.

```bash
npm install
npm run dev        # API on :8787, app on :5173
```

Open http://localhost:5173. Create your passcode to start with your own empty Ledger, or hit **Explore with demo data** for a year of made up transactions in a separate sandbox.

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

## Capture from your iPhone

iOS does not let any app read another app's notifications, so Ledger cannot watch the lock screen banner. What works is catching the same event before it becomes a banner. A Shortcuts automation fires on an Apple Pay tap or an incoming bank text and sends it to Ledger, and the transaction lands in a review inbox, already categorized by your rules.

1. In Ledger go to Settings, then Capture from your iPhone, and turn it on. Copy the key (it is shown once) and the URL.
2. The Setup steps button walks you through building the Shortcut: **Get Contents of URL**, POST, an `Authorization: Bearer <key>` header, and a JSON body with a `text` field set to the Shortcut Input.
3. Add an automation of type **Transaction** (Apple Pay) or **Message** (bank texts) set to Run Immediately, and have it run that Shortcut.

The endpoint is `POST /api/capture`. It accepts `text` (a whole alert, parsed for amount, merchant and card digits), or `amount`, `merchant`, `card`, `date` and `type` (`income` for deposits). It matches the card's last four digits to an account, falls back to the account you pick in Settings, ignores a duplicate sent twice within ten minutes, and can only ever add transactions flagged for review.

**You need Ledger reachable from your phone.** On your home Wi-Fi that works over plain HTTP. Away from home it needs to be hosted on the internet over HTTPS (see Deploy).

## Turn on real banks with Plaid

Plaid is off by default and Ledger does not need it. Nothing talks to it and sign in is your passcode. To switch it on:

1. Create a free account at https://dashboard.plaid.com and copy your client ID and secret.
2. `cp .env.example .env`, fill in `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV=sandbox`, and set `PLAID_ENABLED=true`.
3. Restart. The sign in screen now also shows **Continue with Plaid**, and Accounts gets a Connect a bank button. In sandbox use `user_good` / `pass_good`.
4. For real accounts, switch to `PLAID_ENV=production` once Plaid approves your app. Banks with OAuth (Chase and friends) also need `PLAID_REDIRECT_URI` set to `https://your-domain/oauth` and added to the allowed redirects in the Plaid dashboard.

### How Plaid sign in works (only when enabled)

Plaid is a bank connector, not an identity provider, so here is what "sign in with Plaid" means in this app. When you finish Plaid Link, the server exchanges the token and fingerprints your accounts (Plaid's persistent account ID when available, otherwise a hash of institution, mask and type). If that fingerprint matches an existing user you are signed back in. If not, a new user is created. The duplicate connection is removed at Plaid so you are not billed twice.

By default `ALLOW_SIGNUPS=false`, which means the first person to link a bank owns the instance and everyone after that is turned away. That is what you want for a personal install. Flip it to `true` only if you mean to host this for other people.

## Security notes

- Your passcode is hashed with scrypt and never stored. Capture keys are stored as SHA-256 hashes, can be revoked any time, and can only add transactions flagged for review.
- Plaid access tokens are encrypted at rest with AES-256-GCM. The key comes from `APP_SECRET`, or is generated once into `data/.secret`.
- Session tokens are stored hashed. The cookie is httpOnly and SameSite=Lax.
- State changing requests need a custom header, which blocks cross site form posts.
- Auth routes are rate limited. Production mode sends a strict CSP.
- Put it behind HTTPS and set `TRUST_PROXY=true` if you deploy it.

## Deploy

To use Ledger away from home (and for iPhone capture) it needs to live on a server with HTTPS. Any host that runs a Docker container and keeps a small persistent disk works, for example Fly.io or Render. Mount the volume at `/data`, set `TRUST_PROXY=true`, and keep `APP_SECRET` set to a long random string. Take a full backup from Settings before you move, and restore it on the new server.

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
npm test           # API tests, including the manual first flows
npm run typecheck
```

## Honest limits

- iPhone capture needs a Shortcut you build once. Apple does not allow shipping a signed one, and the Apple Pay trigger only covers cards in Wallet.
- The Plaid integration is tested against a fake client. It has not been run against live Plaid in the environment this was built in, so try sandbox first.
- Recurring detection is heuristic. It is good, not perfect, which is why you can edit, pause and dismiss anything it finds.
- Net worth history before you linked is reconstructed from transactions for cash accounts. Investment and loan history only starts at your first sync.
