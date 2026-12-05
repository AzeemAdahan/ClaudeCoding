import { all, run, tx, type DB } from './db.js';
import { addDays, addMonths, diffDays, fmtDate, monthStart, parseDate, today } from './util.js';
import { detectRecurring, refreshRecurring } from './recurring.js';
import { seedPlan } from './plan.js';

// Small deterministic PRNG so the demo looks the same shape every time.
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedDemoData(db: DB, userId: number) {
  const rnd = mulberry32(20261203);
  const between = (a: number, b: number) => a + rnd() * (b - a);
  const cents = (d: number) => Math.round(d * 100);
  const pick = <T,>(arr: T[]) => arr[Math.floor(rnd() * arr.length)];
  const chance = (p: number) => rnd() < p;

  const cat: Record<string, number> = {};
  for (const c of all<{ id: number; name: string }>(db, 'select id, name from categories where user_id=?', userId)) cat[c.name] = c.id;

  const mkAcct = (name: string, institution: string, type: string, subtype: string, mask: string, sort: number) =>
    run(db, `insert into accounts (user_id, name, institution, type, subtype, mask, balance, sort) values (?,?,?,?,?,?,0,?)`, userId, name, institution, type, subtype, mask, sort).id;
  const checking = mkAcct('Everyday Checking', 'First Horizon', 'checking', 'checking', '4821', 0);
  const savings = mkAcct('High-Yield Savings', 'First Horizon', 'savings', 'savings', '9034', 1);
  const card = mkAcct('Sapphire Card', 'Chase', 'credit', 'credit card', '7712', 2);
  const brokerage = mkAcct('Brokerage', 'Fidelity', 'investment', 'brokerage', '3350', 3);
  const roth = mkAcct('Roth IRA', 'Fidelity', 'investment', 'ira', '6618', 4);
  const loan = mkAcct('Student Loan', 'Nelnet', 'loan', 'student', '1190', 5);

  const now = today();
  const start = addDays(now, -395);
  let cardSinceLastPayment = 0;

  const insert = db.prepare(`insert into transactions (user_id, account_id, date, amount, name, merchant, category_id, is_manual) values (?,?,?,?,?,?,?,0)`);
  const add = (acct: number, date: string, amountDollars: number, merchant: string, category: string, raw?: string) => {
    const amt = cents(amountDollars);
    const name = raw ?? merchant.toUpperCase() + (chance(0.5) ? ' #' + Math.floor(between(1000, 9999)) : '');
    insert.run(userId, acct, date, amt, name, merchant, cat[category] ?? null);
    if (acct === card && amt < 0 && category !== 'Credit Card Payment') cardSinceLastPayment += -amt;
  };
  const spendCard = (date: string, amt: number, merchant: string, category: string) => add(chance(0.88) ? card : checking, date, -amt, merchant, category);

  const groceries = ['Whole Foods', "Trader Joe's", 'Safeway', 'Costco'];
  const restaurants = ['Sweetgreen', 'Chipotle', 'Ramen Nagi', 'La Taqueria', 'Blue Bottle Coffee', 'Shake Shack', 'Pizzeria Delfina', 'Thai Basil', 'Din Tai Fung'];
  const subs = [
    { m: 'Netflix', a: 15.49, a2: 17.99, change: -95, dom: 11, c: 'Subscriptions' },
    { m: 'Spotify', a: 11.99, dom: 12, c: 'Subscriptions' },
    { m: 'Hulu', a: 17.99, dom: 3, c: 'Subscriptions' },
    { m: 'Apple iCloud', a: 2.99, dom: 17, c: 'Subscriptions' },
    { m: 'ChatGPT Plus', a: 20, dom: 9, c: 'Subscriptions' },
    { m: 'Adobe Creative Cloud', a: 59.99, dom: 24, c: 'Subscriptions' },
    { m: 'New York Times', a: 17, dom: 27, c: 'Subscriptions' },
    { m: 'Planet Fitness', a: 24.99, dom: 6, c: 'Health' },
    { m: 'YouTube Premium', a: 13.99, dom: 19, c: 'Subscriptions' },
    { m: 'Notion', a: 10, dom: 28, c: 'Subscriptions' },
  ];
  const fridayAnchor = (() => { let d = start; while (parseDate(d).getDay() !== 5) d = addDays(d, 1); return d; })();
  const trips = [
    { off: -282, items: [['Delta Air Lines', 412, 'Travel'], ['Airbnb', 640, 'Travel'], ['Uber', 58, 'Transportation']] },
    { off: -141, items: [['United Airlines', 338, 'Travel'], ['Marriott', 520, 'Travel']] },
    { off: -36, items: [['Delta Air Lines', 289, 'Travel'], ['Hyatt', 410, 'Travel'], ['Uber', 42, 'Transportation']] },
  ] as const;

  tx(db, () => {
    let nextGas = 3, nextBarber = 12;
    for (let d = start; d <= now; d = addDays(d, 1)) {
      const dt = parseDate(d);
      const dom = dt.getDate(), dow = dt.getDay();
      const weekend = dow === 0 || dow === 6;
      const daysAgo = diffDays(now, d);

      // Income
      if (diffDays(d, fridayAnchor) >= 0 && diffDays(d, fridayAnchor) % 14 === 0) {
        add(checking, d, daysAgo > 190 ? 2846.12 : 3012.4, 'Acme Corp', 'Paycheck', 'ACME CORP PAYROLL DIRECT DEP');
      }
      if (daysAgo === 118) add(checking, d, 1500, 'Acme Corp Bonus', 'Paycheck', 'ACME CORP BONUS DIRECT DEP');
      if (dom === 12 && chance(0.6)) add(checking, d, between(450, 1600), 'Stripe Payout', 'Freelance & Side Income', 'STRIPE TRANSFER');
      if (dom === 15 && chance(0.4)) add(checking, d, between(300, 900), 'Client Invoice', 'Freelance & Side Income', 'ACH DEPOSIT INVOICE');

      // Housing, bills and insurance (autopay from checking)
      if (dom === 1) add(checking, d, -(daysAgo > 150 ? 1850 : 1925), 'Maple Street Apartments', 'Housing', 'ZELLE PAYMENT MAPLE STREET APTS');
      if (dom === 14) add(checking, d, -between(82, 142), 'Pacific Power & Light', 'Utilities');
      if (dom === 8) add(checking, d, -64.99, 'Comcast Xfinity', 'Utilities');
      if (dom === 20) add(checking, d, -85, 'Verizon Wireless', 'Utilities');
      if (dom === 22) add(checking, d, -between(36, 54), 'City Water Dept', 'Utilities');
      if (dom === 5) { add(checking, d, -132.4, 'Geico', 'Insurance'); add(checking, d, -14, 'Lemonade', 'Insurance'); }
      if (dom === 15) add(checking, d, -310, 'Nelnet Student Loan', 'Loan Payments');

      // Transfers
      if (dom === 2) {
        add(checking, d, -1200, 'Transfer to Savings', 'Transfers', 'ONLINE TRANSFER TO SAV 9034');
        add(savings, d, 1200, 'Transfer from Checking', 'Transfers', 'ONLINE TRANSFER FROM CHK 4821');
        add(checking, d, -400, 'Transfer to Brokerage', 'Transfers', 'FIDELITY INVESTMENTS TRANSFER');
      }
      if (dom === 28) add(savings, d, between(31, 46), 'Interest Payment', 'Interest & Dividends', 'INTEREST PAYMENT');
      if (dom === 25 && cardSinceLastPayment > 0) {
        const pay = cardSinceLastPayment / 100;
        add(checking, d, -pay, 'Chase Card Payment', 'Credit Card Payment', 'CHASE CREDIT CRD AUTOPAY');
        add(card, d, pay, 'Payment Thank You', 'Credit Card Payment', 'PAYMENT THANK YOU');
        cardSinceLastPayment = 0;
      }

      // Subscriptions on the card
      for (const s of subs) {
        if (dom === s.dom) {
          const amt = 'a2' in s && s.a2 && daysAgo <= -s.change! ? s.a2 : s.a;
          add(card, d, -amt, s.m, s.c);
        }
      }
      if (daysAgo === 20 || daysAgo === 385) add(card, d, -139, 'Amazon Prime', 'Subscriptions');

      // Everyday spending
      if (chance(weekend ? 0.6 : 0.2)) spendCard(d, between(38, 148), pick(groceries), 'Groceries');
      if (!weekend && chance(0.5)) spendCard(d, between(4.5, 9), 'Starbucks', 'Dining Out');
      if (chance(weekend ? 0.38 : 0.18)) spendCard(d, between(16, 88), pick(restaurants), 'Dining Out');
      if (chance(0.09)) spendCard(d, between(24, 52), 'DoorDash', 'Dining Out');
      if (--nextGas <= 0) { spendCard(d, between(38, 64), 'Shell', 'Transportation'); nextGas = 9 + Math.floor(rnd() * 5); }
      if (chance(0.08)) spendCard(d, between(9, 34), 'Uber', 'Transportation');
      if (chance(0.015)) spendCard(d, between(6, 22), 'City Parking', 'Transportation');
      if (chance(0.16)) spendCard(d, between(11, 124), 'Amazon', 'Shopping');
      if (chance(0.05)) spendCard(d, between(25, 140), 'Target', 'Shopping');
      if (chance(0.016)) spendCard(d, between(80, 340), pick(['Apple Store', 'Best Buy', 'Nordstrom']), 'Shopping');
      if (chance(0.04)) spendCard(d, between(8, 40), 'CVS Pharmacy', 'Health');
      if (chance(0.01)) spendCard(d, between(30, 65), 'Dr. Patel Medical', 'Health');
      if (chance(0.03)) spendCard(d, between(14, 36), 'AMC Theatres', 'Entertainment');
      if (chance(0.012)) spendCard(d, between(80, 190), 'Ticketmaster', 'Entertainment');
      if (chance(0.015)) spendCard(d, between(12, 60), 'Steam', 'Entertainment');
      if (--nextBarber <= 0) { spendCard(d, 38, 'Fade Barbershop', 'Personal Care'); nextBarber = 26 + Math.floor(rnd() * 5); }
      if (chance(0.025)) spendCard(d, between(25, 100), pick(['Red Cross', 'GoFundMe', 'Local Food Bank']), 'Gifts & Donations');
      if (chance(0.012)) spendCard(d, between(45, 210), pick(['Home Depot', 'IKEA']), 'Home & Garden');
      if (chance(0.02)) add(checking, d, between(15, 85), 'Venmo Cashout', 'Other Income', 'VENMO CASHOUT');
      if (chance(0.01)) add(card, d, between(14, 60), 'Amazon', 'Shopping', 'AMAZON.COM REFUND');
      for (const t of trips) if (daysAgo === -t.off) for (const [m, a, c] of t.items) add(card, d, -a, m, c);
    }

    const bal = (id: number, v: number) => run(db, 'update accounts set balance=? where id=?', cents(v), id);
    bal(checking, 4812.37); bal(savings, 17640.52);
    run(db, 'update accounts set balance=? where id=?', -cardSinceLastPayment, card);

    // Balance snapshots for accounts we can't reconstruct from transactions: monthly growth curves.
    const snap = (id: number, from: number, to: number, noise: number) => {
      const months = 13;
      for (let i = 0; i <= months; i++) {
        const date = i === months ? now : addMonths(monthStart(addDays(now, -395)), i, 1);
        const t = i / months;
        const v = from + (to - from) * t + (i > 0 && i < months ? between(-noise, noise) : 0);
        run(db, 'insert or replace into account_snapshots (account_id, date, balance) values (?,?,?)', id, date, cents(v));
      }
      run(db, 'update accounts set balance=? where id=?', cents(to), id);
    };
    snap(brokerage, 29200.4, 38420.18, 900);
    snap(roth, 17100.0, 22806.4, 450);
    snap(loan, -17800, -14820, 0);
  });

  // Categorization rules, budgets and goals
  const rule = (pattern: string, category: string, rename?: string) =>
    run(db, 'insert into rules (user_id, field, op, pattern, category_id, rename_to) values (?,?,?,?,?,?)', userId, 'merchant', 'contains', pattern, cat[category], rename ?? null);
  rule('starbucks', 'Dining Out'); rule('doordash', 'Dining Out'); rule('uber', 'Transportation'); rule('amazon prime', 'Subscriptions');

  const budget = (c: string, d: number) => run(db, 'insert into budgets (user_id, category_id, amount) values (?,?,?)', userId, cat[c], cents(d));
  budget('Groceries', 650); budget('Dining Out', 480); budget('Transportation', 220); budget('Shopping', 350);
  budget('Entertainment', 120); budget('Subscriptions', 190); budget('Health', 90); budget('Utilities', 350);

  const goal = (name: string, target: number, saved: number, months: number, color: string, icon: string) => {
    const id = run(db, 'insert into goals (user_id, name, target, saved, target_date, color, icon) values (?,?,?,?,?,?,?)',
      userId, name, cents(target), cents(saved), addMonths(now, months), color, icon).id;
    run(db, 'insert into goal_entries (goal_id, date, amount, note) values (?,?,?,?)', id, addDays(now, -40), cents(saved * 0.6), 'Started');
    run(db, 'insert into goal_entries (goal_id, date, amount, note) values (?,?,?,?)', id, addDays(now, -9), cents(saved * 0.4), 'Top up');
  };
  goal('Emergency fund', 10000, 6400, 10, '#00b894', 'shield');
  goal('Japan trip', 5500, 2150, 8, '#f47230', 'plane');
  goal('New MacBook', 2200, 1540, 3, '#257de0', 'laptop');

  detectRecurring(db, userId);
  refreshRecurring(db, userId);
  run(db, `insert into recurring (user_id, name, kind, amount, frequency, next_due, category_id, status, notes)
           values (?,?,?,?,?,?,?, 'active', 'Renews each spring')`,
    userId, 'Car registration', 'bill', cents(-185), 'yearly', addMonths(now, 4), cat['Transportation']);
  // Debt details so the payoff planner has something to work with
  run(db, 'update accounts set apr=?, min_payment=? where id=?', 22.9, cents(35), card);
  run(db, 'update accounts set apr=?, min_payment=? where id=?', 5.5, cents(240), loan);

  // A habit streak, so the plan screen shows some history
  const created = addDays(now, -45) + ' 08:00:00';
  const items = seedPlan(db, userId, created);
  for (let i = 1; i <= 9; i++) run(db, 'insert or ignore into plan_checks (item_id, period_key) values (?,?)', items[0].id, addDays(now, -i));
  run(db, `insert into plan_items (user_id, title, note, icon, period, time_of_day, goal_id, amount, sort, created_at) values (?,?,?,?, 'weekly', 'morning', (select id from goals where user_id=? and name='Emergency fund'), ?, 4, ?)`,
    userId, 'Move $50 to Emergency fund', 'Weekly saving', 'piggy-bank', userId, cents(50), created);

  // A couple of IOUs
  run(db, 'insert into ious (user_id, person, amount, note, date) values (?,?,?,?,?)', userId, 'Alex', cents(42.5), 'Dinner split', addDays(now, -6));
  run(db, 'insert into ious (user_id, person, amount, note, date) values (?,?,?,?,?)', userId, 'Sam', -cents(18), 'Concert ticket', addDays(now, -12));
  // A trip with a budget and a couple of prepaid bookings
  const trip = run(db, `insert into trips (user_id, name, destination, start_date, end_date, budget, travelers, icon, color, notes) values (?,?,?,?,?,?,?,?,?,?)`,
    userId, 'Spain', 'Barcelona and Madrid', addDays(now, 38), addDays(now, 48), cents(5400), 2, 'plane', '#c4622d', 'Two weeks of tapas and trains');
  for (const [c, v] of [['Flights', 1700], ['Lodging', 1600], ['Food', 1000], ['Transport', 450], ['Activities', 450], ['Shopping', 200]] as const) {
    run(db, 'insert into trip_lines (trip_id, category, planned) values (?,?,?)', trip.id, c, cents(v));
  }
  for (const [name, amt, tc, ago] of [['Iberia Airlines', 1486.4, 'Flights', 20], ['Booking.com Barcelona', 612, 'Lodging', 14]] as const) {
    run(db, `insert into transactions (user_id, account_id, date, amount, name, merchant, category_id, is_manual, trip_id, trip_cat) values (?,?,?,?,?,?,?,1,?,?)`,
      userId, card, addDays(now, -ago), -cents(amt), name, name, cat['Travel'] ?? null, trip.id, tc);
    run(db, 'update accounts set balance = balance - ? where id=?', cents(amt), card);
  }
  void fmtDate;
}
