# Finance Pro

A personal finance app you run yourself. Plan your days and your money in one place, track spending, income, bills and debt, and build your own dashboards. It works fully by hand, so no bank connection is needed. Think Rocket Money or Copilot, except the data lives on your server and nothing sits behind a paywall.

## What you get

- **Your plan.** A home screen built around today: a week strip, top priorities with progress, a safe to spend number, and a checklist grouped by morning, afternoon and evening. Bills and paychecks show up as rows you can tick off, and ticking one records the transaction. Add daily habits, weekly money moves (a $50 transfer to a goal that actually adds to the goal), monthly chores, or one off tasks. Streaks count days you finished everything.
- **Passcode sign in.** First run asks for a name and a passcode (6+ characters). That is it. A short setup wizard then collects accounts, your paycheck, a starter budget and one goal.
- **Manage your accounts and cards.** Swipe an account row for Edit and Delete, or open a card for Edit, Hide and Delete buttons. Deleting an account asks what to do with its transactions: move them to another account (balances follow) or delete them too, with a Hide option if you are unsure.
- **Savings, on its own screen.** Expenses stay as they are. The Savings page (under More) is only for money you set aside: a total with this month's change and a year of growth, an emergency cushion that tells you how many months of spending your savings would cover, a card for each savings account with an optional target and a Move money in button, and your savings goals with Add money. Mark any account you already track as savings, or start a new one.
- **Menus that never hide.** The three dot menus open as a bottom sheet on a phone, so Delete and the other actions are always in reach, even on the last row of a list.
- **Edit anything.** Open any transaction you entered, imported or captured and change the amount, whether it is money in or out, the date, the card, category, tags and notes. Account balances follow along, and trip splits are kept in step. Only transactions synced from a real bank keep amount, date and card locked.
- **Repeating transactions.** Car insurance, rent, a gym fee: set Repeats on any transaction (weekly, every 2 weeks, monthly, every 3 months or yearly) from its edit screen or from Quick add, or flip Add it to my transactions on a bill in Bills. The next one adds itself on the due date, with the same amount, card and category, and the card balance follows. Earlier payments to the same merchant on the same card join the series, but nothing is backfilled. When you edit a transaction in a series, a sheet asks which ones to change: only this one, this and earlier ones, this and all future ones, or every one in the series. Changing the amount for future ones also updates what the next payment will be. Set Repeats back to Does not repeat to stop it, and the history stays. Cards linked to a real bank are left out, since the bank already sends those. Repeating items ride along in backups.
- **Ask Claude.** Tap Claude at the top of any screen and say what you want in plain words: "add $25 to entertainment and make it repeat monthly", "change my last gas charge to $48", "how much did I spend on food this month?", "set groceries to $400". It can add, edit, repeat, transfer, set budgets and answer questions, and every change it makes shows up as a card with Undo. Deleting always asks you first. It runs on your own Anthropic API key, pasted once in Settings and kept on the phone only (never in a backup), and the phone talks to Anthropic directly. Claude sees your account and category names and only the transactions it looks up for the question you asked. You pick the model: Sonnet 5.5 by default, Haiku 5.5 for fastest and cheapest, Opus 5.5 for the most careful.
- **Quick add.** The big plus button logs an expense, income or transfer in a few taps. The amount is big and has its own keypad (hold ⌫ to clear), your most used categories sit in a swipeable row under it, and merchants you have used before remember their category. Open it from the Calendar and it starts on the day you have selected, shown right under the amount. Categories are big icon tiles, your most used first, two rows with no sideways scrolling. The More tile opens a grid of every category with search, a Most used section on top and one tap to pick.
- **Capture from your iPhone.** Apple Pay taps and bank texts can post to Finance Pro through a Shortcut, then wait in a review inbox. See below.
- **Easy navigation.** Four tabs (Plan, Activity, Budgets, More) float at the bottom in an iOS style glass bar, with a big plus button beside them. Everything else lives on the More page, grouped and described in plain words, and every screen has a Back button.
- **Expenses only, if you like.** Settings has a Show income switch, off by default. With it off, income disappears from lists, totals, reports, dashboards and forecasts, and scanned deposits are skipped.
- **Scan a screenshot.** Upload or paste a screenshot of a bank alert, a Wallet banner or a receipt. Text is read on your device, then Finance Pro picks the card, amount, merchant and date and files it for review. A screenshot with many transactions, like a bank activity list or a stack of banners, files every one of them, and you can undo any. Several screenshots at once works too. Every transaction it finds has a pencil: tap it to fix the card it picked, the merchant, amount, date or category right there on the results screen.
- **Calendar.** The Activity tab opens a month calendar. Each day shows what you spent, shaded by how big it was, with hollow dots on days a bill is due. Swipe the calendar to change month, tap any day (or jump to a date) to see that day's purchases, and swipe the day to move between days. Below it: an animated donut and category bars, a day by day chart, and which weekday costs you most. Tap a category and the calendar shades only that category's spending, with the day list filtered to match. The old list is one tap away.
- **Swipe on a purchase.** In the calendar and the list, swipe a row left for Category and Delete, or right to Confirm something waiting in your review inbox. A long swipe left deletes straight away. Changing a category this way teaches Finance Pro the merchant.
- **Undo.** Every delete, single or bulk, shows an Undo button for a few seconds. It brings back the purchase with its receipt, trip split and account balance exactly as they were.
- **Stays up to date.** The installed app checks for a new version each time you open it and switches over at a quiet moment, after saving, never while a sheet is open. The saved copy is always fetched fresh and checked before it goes live, and if the app ever fails to draw, it clears the saved copy and reloads once on its own. Your data is never part of that.
- **Weekly recap.** Plan shows this week or last week in plain words: what you spent, how it compares to the same days last week, the top category, your big day, no-spend days and where the week is headed.
- **Notes on a day.** Add a line like "birthday dinner" to any day. Notes get a dot on the calendar, a list for the month, and ride along in backups.
- **Your own category icons.** Over 200 drawn icons in groups with search, or any emoji, so Masjid can have a mosque.
- **Trips.** Budget a trip like Spain by category (flights, lodging, food and so on), see left to spend, per person and per day, and have expenses file themselves into the trip you are on.
- **Trip split.** Add the people on a trip and split any purchase equally, by exact amount or by percent. Log things a friend paid for, see who owes whom with the fewest payments, mark payments as settled, and share a summary to your group chat. The trip budget counts only your share.
- **Named cards, in depth.** Add cards as Amex Gold, Amex Platinum, Chase Sapphire and so on. Give a card its limit, statement day, due day and rewards rate and its page shows utilization, due date countdown, statement balance estimate, how much to pay to reach 30 or 10 percent, interest and payoff at the minimum, rewards, statements, spending by category and merchant, and a 12 month chart.
- **Smart categories.** New purchases are sorted for you: your rules first, then what you chose for the same merchant before, then a built in list of restaurants, stores, gas, streaming and more, then words from your own category names. Fix one and Finance Pro learns it. Create, rename, recolor, delete or restore categories anywhere you pick one. This is a keyword and history engine, not AI, so odd merchants stay in review. Two categories that mean the same thing, like Restaurants and Eat out / Take out, can be combined: Finance Pro spots them and offers a one tap Combine, or use the Combine button to pick any set. All their transactions, rules and budgets move into one category with the name you choose.
- **Receipts.** Attach photos to any purchase, or keep a scanned screenshot as its receipt. They are compressed on the phone and ride along in backups, which makes backups bigger.
- **Import and export.** A CSV wizard recognizes Rocket Money, Copilot, Monarch, YNAB, Mint, Apple Card, Chase, Capital One and Amex files, lets you fix the column guesses, previews every row, skips duplicates and sorts categories on the way in.
- **Backup reminder.** Pick weekly, every two weeks or monthly. A banner on Plan appears when a backup is due, and Settings can add a repeating event to Calendar so iOS reminds you even with the app closed.
- **Backups to your own iCloud Drive folder.** The first time you open the app it asks where backups should go. Pick a folder in iCloud Drive (type any path, like Documents/Finance Pro) and every backup lands there with one tap, either a new dated file each time or one file that gets replaced. Or choose a folder each time through Save to Files. Change it any time in Settings under Where backups go. A web app is not allowed to write into iCloud Drive folders by itself, so the folder option uses a small Shortcut you build once; the steps and a Test button are right there in Settings.
- **Budgets by hand.** Monthly limits per category, optional rollover (unused money carries over, overspending comes off), a Fill from history button that suggests limits from your last three months, and a left to budget line against your income.
- **Bills and subscriptions.** Found automatically from history or added by hand, with price change alerts, mark paid, and an .ics file that puts every bill on your calendar.
- **Debt payoff.** Enter APR and minimums on cards and loans. Compare avalanche and snowball, add an extra payment, see the debt free date and the interest saved.
- **Cash forecast.** Your checking balance projected forward with paychecks, bills and your usual spending, plus a warning if it could run out.
- **Insights.** Plain English notes: spending pace, big or doubled charges, categories near their limit, price hikes, goals behind schedule.
- **Dashboards you build.** Twenty one widget types, drag to rearrange, resize, rename.
- **Goals, IOUs, calculators, rules, reports.** Savings goals with contributions, a ledger of who owes whom, compound growth, loan, emergency fund and financial independence calculators.
- **Look and feel.** Soft sage design, light, dark or follow your phone, five color themes, privacy mode that blurs every amount, phone first layout with a tab bar, command palette (Ctrl or Cmd K).
- **Your data stays yours.** Full JSON backup and restore, CSV import and export. On an iPhone, Settings has a Save to my iPhone button that opens the share sheet so you can drop a dated backup into iCloud Drive (about 1 MB for years of transactions).
- **Plaid, when you want it.** Still in the box, switched off by default. See below.

## Run it

You need Node 22.13 or newer.

```bash
npm install
npm run dev        # API on :8787, app on :5173
```

Open http://localhost:5173. Create your passcode to start with your own empty Finance Pro, or hit **Explore with demo data** for a year of made up transactions in a separate sandbox.

For a production style run:

```bash
npm run build
npm start          # everything on http://localhost:8787
```

## On your iPhone, no computer needed

There are two ways to run Finance Pro. The phone only version is the easy one.

**Phone only (free, no server).** The whole app runs inside Safari and saves to your iPhone. A GitHub Action publishes it to GitHub Pages, so you get a normal https link that is always on.

1. One time, on github.com (works from your phone): open the repo, go to **Settings, then Pages**, and under Build and deployment set **Source** to **GitHub Actions**. Then open the **Actions** tab, pick **Publish the phone app**, and run it. When it finishes it shows your link, usually `https://<your-username>.github.io/<repo-name>/`.
2. Open that link in Safari on your iPhone, tap Share, then **Add to Home Screen**.
3. Open Finance Pro from the Home Screen. Pick a passcode and go.

How it works: the real server code is bundled for the browser (`local/`), with SQLite compiled to WebAssembly and stored in the browser's IndexedDB. No request ever leaves your phone, and there is nothing to host except static files. Updates arrive on their own the next time you open the app online. Once installed it also works offline, including if you lose signal halfway through. Screens you open less often load on first visit and are fetched quietly in the background, and charts are only drawn as you scroll to them, so the app stays quick on older phones.

Things worth knowing about this version:

- **Your data lives on the phone.** Use Settings, then **Save to my iPhone**, now and then to put a backup in iCloud Drive. If you delete the app or clear Safari data, the backup is how you get everything back. Restore a backup from the same screen.
- **The Home Screen app and Safari keep separate data** on iPhone. Pick one and stick with it. The Home Screen app is the better choice.
- **No bank connection and no automatic Apple Pay capture**, because there is no server to receive it. Screenshot scanning works fully, and an optional Shortcut can open a capture link (details in Settings). That link files into Safari's copy of the data, not the Home Screen app's.
- Your data cannot be shared between your phone and your laptop. If you want that, run the server version below.

**Server version (your own machine).** Everything in the next sections.

1. On your computer: `npm install`, `npm run build`, `npm start`.
2. The terminal prints a line like `On your phone (same Wi-Fi): http://192.168.1.23:8787`.
3. Open that address in Safari on your phone, tap **Explore with demo data**, then Share, then **Add to Home Screen**.

That works over plain HTTP on your home network, which is fine for demo data. For use away from home, or if you ever turn on Plaid, host it somewhere with HTTPS (see Deploy).

## Capture from your iPhone

iOS does not let any app read another app's notifications, so Finance Pro cannot watch the lock screen banner. What works is catching the same event before it becomes a banner. A Shortcuts automation fires on an Apple Pay tap or an incoming bank text and sends it to Finance Pro, and the transaction lands in a review inbox, already categorized by your rules.

1. In Finance Pro go to Settings, then Capture from your iPhone, and turn it on. Copy the key (it is shown once) and the URL.
2. The Setup steps button walks you through building the Shortcut: **Get Contents of URL**, POST, an `Authorization: Bearer <key>` header, and a JSON body with a `text` field set to the Shortcut Input.
3. Add an automation of type **Transaction** (Apple Pay) or **Message** (bank texts) set to Run Immediately, and have it run that Shortcut.

The endpoint is `POST /api/capture`. It accepts `text` (a whole alert, parsed for amount, merchant and card digits), or `amount`, `merchant`, `card`, `date` and `type` (`income` for deposits). It matches the card's last four digits to an account, falls back to the account you pick in Settings, ignores a duplicate sent twice within ten minutes, and can only ever add transactions flagged for review.

### No automation? Use a screenshot

Take a screenshot of the banner (or anything that shows a charge), then in Finance Pro tap the plus button, then **Scan a screenshot**. You can also paste an image with Ctrl or Cmd V. The reading happens in your browser with Tesseract, so the image never leaves your device. Only the extracted text goes to your server. If the text looks wrong you can edit it and retry. The OCR files (about 15 MB) are copied from `node_modules` by `client/scripts/copy-ocr.mjs` at build time and cached by the browser after the first scan.

**You need Finance Pro reachable from your phone.** On your home Wi-Fi that works over plain HTTP. Away from home it needs to be hosted on the internet over HTTPS (see Deploy).

## Turn on real banks with Plaid

Plaid is off by default and Finance Pro does not need it. Nothing talks to it and sign in is your passcode. To switch it on:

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

To use Finance Pro away from home (and for iPhone capture) it needs to live somewhere with HTTPS. Here is the honest picture on free options, because the database is a SQLite file and needs a disk that survives restarts.

- **Your own computer with Cloudflare Tunnel.** Free, no card, your data stays home. Run `npm run build && npm start`, then `cloudflared tunnel --url http://localhost:8787` for a quick public HTTPS address (a named tunnel gives you a fixed one). It only works while the computer is on and awake.
- **Fly.io.** `fly.toml` is included, with a 1 GB volume at `/data`. It has a small free allowance but usually asks for a card, so check current pricing before you commit.
- **Render and similar.** The free web tier has no persistent disk and sleeps, so your data would vanish on restart. Use a paid disk or pick another host.

Whatever you pick: mount a volume at `/data`, set `TRUST_PROXY=true`, and set `APP_SECRET` to a long random string. Take a full backup from Settings before you move and restore it on the new server.

```bash
docker build -t ledger .
docker run -p 8787:8787 -v ledger-data:/data --env-file .env ledger
```

The Docker build runs the client build, which also copies the OCR files, so scanning works in the container.

## Layout

```
server/   Express 5 + node:sqlite. Plaid client, sync, recurring detection, analytics, REST API
local/    Runs that same server code inside the browser (sql.js, a tiny Express stand in, IndexedDB) for the phone only build
client/   React 19 + Vite + Tailwind v4 + Recharts + TanStack Query
```

Money is stored as integer cents. Positive is money in, negative is money out, and credit cards and loans carry negative balances.

```bash
npm test           # API tests, including the manual first flows
npm run test:local # the same flows again, on the in browser build
npm run typecheck
```

## Honest limits

- iPhone capture needs a Shortcut you build once. Apple does not allow shipping a signed one, and the Apple Pay trigger only covers cards in Wallet.
- The Plaid integration is tested against a fake client. It has not been run against live Plaid in the environment this was built in, so try sandbox first.
- Screenshot reading is OCR. Clear, high contrast banners read well. Blurry or busy ones may need a quick text fix, which the scanner lets you do.
- Backup reminders cannot be push notifications. A web app has no way to alert you while it is closed, so the banner shows when you open it and the Calendar event does the rest.
- Your data lives on this phone. The Home Screen app and Safari keep separate copies, so pick one. Back up.
- Recurring detection is heuristic. It is good, not perfect, which is why you can edit, pause and dismiss anything it finds.
- Net worth history before you linked is reconstructed from transactions for cash accounts. Investment and loan history only starts at your first sync.
