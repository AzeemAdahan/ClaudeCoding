/**
 * Work out a category from a merchant name, with no network and no AI. Order of trust:
 *   1. your own rules
 *   2. what you chose before for the same merchant (learned from your fixes)
 *   3. a built in word list (restaurants, grocery stores, gas stations, streaming and so on)
 *   4. a word from one of your own category names ("Pets" catches "Happy Pet Supply")
 * Whatever it picks is only a suggestion: the review inbox shows it, and a fix teaches step 2.
 */
import { all, get, type DB } from './db.js';
import { loadRules, matchRule } from './categories.js';

export type CatSource = 'rule' | 'learned' | 'auto';
export interface Suggestion { category_id: number | null; source: CatSource | null }

interface Entry { cat: string; prefer?: string[]; kind?: 'income' | 'transfer'; re: RegExp }
/** Words end up space separated and lowercase. A trailing $ means "whole word only", otherwise it is a prefix. */
const rx = (...parts: string[]) => new RegExp('\\b(?:' + parts.map((p) => (p.endsWith('$') ? p.slice(0, -1) + '\\b' : p)).join('|') + ')');
const E = (cat: string, re: RegExp, extra: Partial<Entry> = {}): Entry => ({ cat, re, ...extra });

// First match wins, so specific things come before general ones ("uber eats" before "uber").
const ENTRIES: Entry[] = [
  E('Credit Card Payment', rx('payment thank you', 'autopay', 'credit card payment', 'card payment', 'online payment', 'epayment', 'e payment'), { kind: 'transfer' }),
  E('Paycheck', rx('payroll', 'direct dep', 'direct deposit', 'salary', 'paycheck', 'adp$', 'gusto$', 'paychex'), { kind: 'income' }),
  E('Interest & Dividends', rx('interest paid', 'interest earned', 'dividend', 'interest payment'), { kind: 'income' }),

  E('Dining Out', rx('uber eats', 'ubereats', 'doordash', 'grubhub', 'postmates', 'seamless', 'caviar$', 'gopuff', 'waiter com'), {}),
  E('Dining Out', rx('starbucks', 'dunkin', 'peet s', 'peets', 'blue bottle', 'philz', 'caribou coffee', 'tim hortons', 'dutch bros', 'coffee', 'espresso', 'roaster', 'tea house', 'boba', 'bubble tea'), { prefer: ['Coffee', 'Coffee Shops', 'Cafes'] }),
  E('Dining Out', rx('mcdonald', 'burger king', 'wendy s', 'wendys', 'taco bell', 'kfc$', 'popeyes', 'chick fil a', 'chipotle', 'panera', 'subway$', 'domino', 'papa john', 'pizza hut', 'little caesars', 'five guys', 'shake shack', 'in n out', 'panda express',
    'sweetgreen', 'cava$', 'olive garden', 'applebee', 'chili s', 'chilis', 'ihop$', 'denny s', 'dennys', 'cheesecake factory', 'texas roadhouse', 'buffalo wild', 'wingstop', 'jersey mike', 'jimmy john', 'arby', 'sonic drive', 'whataburger',
    'culver', 'raising cane', 'zaxby', 'waffle house', 'cracker barrel', 'red lobster', 'outback', 'carl s jr', 'jack in the box', 'einstein bro', 'noodles and co', 'krispy kreme', 'jamba', 'smoothie', 'tropical smoothie', 'baskin', 'cold stone', 'dairy queen',
    'restaurant', 'cafe', 'bistro', 'brasserie', 'trattoria', 'osteria', 'cantina', 'eatery', 'diner$', 'grill', 'kitchen', 'tavern', 'pub$', 'brewery', 'brewing', 'taproom', 'gastropub', 'steakhouse', 'bbq', 'barbecue', 'pizza', 'pizzeria', 'burger', 'sushi',
    'ramen', 'pho$', 'noodle', 'taco', 'taqueria', 'burrito', 'wings', 'deli$', 'bakery', 'donut', 'doughnut', 'bagel', 'creamery', 'ice cream', 'gelato', 'dumpling', 'thai ', 'curry', 'kebab', 'food truck', 'bar and grill', 'sports bar', 'wine bar', 'cocktail', 'lounge$')),

  E('Subscriptions', rx('netflix', 'spotify', 'hulu', 'disney plus', 'disneyplus', 'disney$', 'hbo', 'max com', 'paramount', 'peacock', 'apple com bill', 'apple music', 'apple tv', 'itunes', 'icloud', 'google one', 'google storage', 'youtube premium', 'youtube tv', 'youtubepremium',
    'amazon prime', 'prime video', 'audible', 'kindle unlimited', 'adobe', 'microsoft 365', 'office 365', 'dropbox', 'github', 'openai', 'chatgpt', 'anthropic', 'claude ai', 'notion', '1password', 'lastpass', 'nytimes', 'new york times', 'washington post', 'wsj', 'medium com',
    'patreon', 'substack', 'tidal$', 'crunchyroll', 'duolingo', 'headspace', 'calm com', 'sirius', 'pandora', 'twitch', 'nordvpn', 'expressvpn', 'canva', 'grammarly', 'evernote', 'zoom us', 'masterclass')),
  E('Transportation', rx('uber trip', 'uber$', 'lyft', 'taxi', 'cab$', 'yellow cab', 'curb mobility', 'parking', 'parkmobile', 'spothero', 'e zpass', 'ezpass', 'toll', 'fastrak', 'sunpass', 'mta ', 'metro$', 'metrocard', 'transit', 'bart$', 'clipper', 'ventra', 'lime$', 'bird$', 'citi bike', 'zipcar',
    'shell ', 'shell$', 'chevron', 'exxon', 'mobil$', 'bp$', 'bp ', 'texaco', 'sunoco', 'marathon', 'valero', 'arco$', 'citgo', 'speedway', 'phillips 66', 'conoco', 'circle k', 'wawa', 'sheetz', 'gas station', 'fuel', 'jiffy lube', 'autozone', 'o reilly', 'advance auto', 'pep boys',
    'car wash', 'dmv$', 'tire', 'midas', 'valvoline')),
  E('Travel', rx('delta air', 'united air', 'american air', 'southwest', 'jetblue', 'alaska air', 'spirit air', 'frontier air', 'lufthansa', 'ryanair', 'easyjet', 'british airways', 'air france', 'emirates', 'qatar air', 'airlines', 'airways', 'airline', 'airport', 'airbnb', 'vrbo', 'booking com',
    'expedia', 'hotels com', 'kayak', 'tripadvisor', 'marriott', 'hilton', 'hyatt', 'holiday inn', 'sheraton', 'westin', 'hampton inn', 'motel', 'hostel', 'resort', 'hotel', 'inn$', 'hertz', 'avis$', 'enterprise rent', 'budget rent', 'turo', 'amtrak', 'greyhound', 'flixbus', 'cruise', 'carnival')),
  E('Groceries', rx('whole foods', 'trader joe', 'kroger', 'safeway', 'albertsons', 'aldi$', 'publix', 'wegmans', 'h e b', 'heb$', 'food lion', 'giant eagle', 'giant food', 'stop and shop', 'shoprite', 'sprouts', 'fresh market', 'harris teeter', 'meijer', 'winco', 'vons$', 'ralphs', 'fred meyer',
    'market basket', 'hy vee', 'instacart', 'fresh direct', 'freshdirect', 'grocery', 'grocer', 'supermarket', 'farmers market', 'costco', 'sam s club', 'bj s', 'lidl', 'smart and final', 'food co', 'piggly', 'save a lot', 'stater bro', 'h mart', 'patel')),
  E('Utilities', rx('comcast', 'xfinity', 'verizon', 'at and t$', 'att$', 't mobile', 'tmobile', 'sprint$', 'spectrum', 'cox comm', 'optimum', 'frontier comm', 'centurylink', 'internet', 'electric', 'pg and e', 'pge$', 'con ed', 'coned', 'duke energy', 'national grid', 'water bill', 'water dept', 'sewer',
    'utility', 'utilities', 'waste management', 'republic services', 'mint mobile', 'google fi', 'cricket wireless', 'boost mobile', 'visible$', 'xcel', 'dominion energy', 'southern california edison', 'sdge', 'power and light', 'gas and electric')),
  E('Housing', rx('rent$', 'rent payment', 'landlord', 'mortgage', 'hoa$', 'apartment', 'property management', 'lease$', 'realty', 'zillow rental', 'apartments com')),
  E('Health', rx('cvs', 'walgreens', 'rite aid', 'pharmacy', 'drug store', 'dental', 'dentist', 'orthodont', 'doctor', 'clinic', 'hospital', 'urgent care', 'medical', 'health', 'optometr', 'vision', 'lenscrafters', 'labcorp', 'quest diag', 'therapy', 'physio', 'chiropract', 'dermatolog', 'pediatric', 'planet fitness',
    'gym$', 'fitness', 'yoga', 'pilates', 'crossfit', 'equinox', 'orangetheory', 'peloton', 'anytime fitness', '24 hour fitness', 'la fitness'), { prefer: [] }),
  E('Insurance', rx('insurance', 'geico', 'state farm', 'allstate', 'progressive', 'liberty mutual', 'usaa', 'nationwide', 'lemonade', 'metlife', 'farmers ins', 'aflac')),
  E('Personal Care', rx('salon', 'barber', 'hair', 'spa$', 'nail', 'massage', 'beauty', 'sephora', 'ulta', 'waxing', 'cosmetic', 'great clips', 'supercuts')),
  E('Education', rx('tuition', 'university', 'college', 'school', 'coursera', 'udemy', 'skillshare', 'chegg', 'kaplan', 'bookstore', 'textbook', 'academy', 'learning')),
  E('Gifts & Donations', rx('donation', 'donate', 'charity', 'red cross', 'unicef', 'gofundme', 'church', 'tithe', 'salvation army', 'foundation', '1800flowers', '1 800 flowers', 'ftd$', 'flowers', 'florist', 'hallmark')),
  E('Home & Garden', rx('home depot', 'lowe s', 'lowes', 'ace hardware', 'ikea', 'bed bath', 'wayfair', 'crate and barrel', 'pottery barn', 'container store', 'garden', 'nursery', 'lumber', 'hardware', 'furniture', 'west elm', 'harbor freight', 'menards', 'rh$', 'homegoods', 'floor and decor')),
  E('Entertainment', rx('amc ', 'amc$', 'regal', 'cinemark', 'cinema', 'movie', 'theater', 'theatre', 'ticketmaster', 'stubhub', 'eventbrite', 'live nation', 'concert', 'bowling', 'arcade', 'steam ', 'steampowered', 'playstation', 'xbox', 'nintendo', 'museum', 'zoo$', 'aquarium', 'theme park', 'six flags', 'golf', 'ski ', 'topgolf', 'escape room', 'dave and buster')),
  E('Loan Payments', rx('student loan', 'navient', 'nelnet', 'sallie mae', 'mohela', 'great lakes', 'auto loan', 'loan payment', 'sofi$', 'affirm', 'klarna', 'afterpay', 'upstart', 'lendingclub')),
  E('Fees & Charges', rx('overdraft', 'atm fee', 'service charge', 'late fee', 'annual fee', 'foreign transaction', 'wire fee', 'monthly fee', 'interest charge', 'finance charge')),
  E('Taxes', rx('irs$', 'irs ', 'internal revenue', 'turbotax', 'h and r block', 'franchise tax', 'dept of revenue', 'department of revenue', 'tax payment', 'property tax')),
  E('Business', rx('quickbooks', 'slack$', 'amazon web services', 'aws$', 'google workspace', 'godaddy', 'squarespace', 'shopify', 'wix com', 'mailchimp', 'fedex', 'ups store', 'usps', 'staples', 'office depot', 'docusign', 'linkedin')),
  E('Shopping', rx('amazon', 'amzn', 'target$', 'walmart', 'wal mart', 'best buy', 'macy', 'nordstrom', 'kohl', 'tj maxx', 'tjmaxx', 'marshalls', 'ross stores', 'ross dress', 'old navy', 'gap$', 'h and m', 'zara$', 'uniqlo', 'nike', 'adidas', 'lululemon', 'etsy', 'ebay', 'shein', 'temu', 'apple store', 'apple com',
    'aliexpress', 'dollar tree', 'dollar general', 'five below', 'big lots', 'burlington', 'urban outfitters', 'j crew', 'banana republic', 'barnes and noble', 'michaels', 'joann', 'gamestop', 'goodwill', 'thrift', 'boutique', 'apparel', 'clothing', 'shoes', 'footwear')),
];

/** Names a user might use for a default category, so a renamed category still gets matches. */
const ALIASES: Record<string, string[]> = {
  'Dining Out': ['restaurants', 'restaurant', 'dining', 'eating out', 'food & dining', 'food and dining', 'restaurants & bars', 'food & drink', 'food', 'takeout'],
  'Groceries': ['grocery', 'groceries & supplies', 'supermarket', 'food & groceries'],
  'Transportation': ['transport', 'auto & transport', 'transit', 'car', 'auto', 'gas & fuel', 'gas', 'commute'],
  'Travel': ['vacation', 'trips', 'travel & vacation'],
  'Subscriptions': ['subscription', 'streaming', 'memberships'],
  'Utilities': ['bills & utilities', 'bills', 'utility', 'phone & internet'],
  'Housing': ['rent', 'rent & mortgage', 'mortgage', 'home'],
  'Health': ['healthcare', 'medical', 'health & fitness', 'fitness'],
  'Shopping': ['shops', 'retail', 'clothing', 'general merchandise'],
  'Entertainment': ['fun', 'entertainment & recreation', 'recreation'],
  'Personal Care': ['beauty', 'self care'],
  'Gifts & Donations': ['gifts', 'charity', 'donations'],
  'Home & Garden': ['home improvement', 'household'],
  'Fees & Charges': ['fees', 'bank fees'],
  'Loan Payments': ['loans', 'debt'],
  'Business': ['business expenses', 'work'],
  'Paycheck': ['salary', 'income', 'wages', 'pay'],
  'Interest & Dividends': ['interest', 'investment income'],
  'Credit Card Payment': ['credit card payments', 'card payment', 'cc payment'],
};

const STOP = new Set(['other', 'misc', 'general', 'fees', 'charges', 'personal', 'home', 'garden', 'business', 'income', 'transfer', 'transfers', 'payments', 'payment', 'loan', 'credit', 'card', 'care', 'subscriptions', 'expense', 'expenses', 'things', 'stuff', 'uncategorized', 'out']);

const normName = (s: string) => ' ' + s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';

interface Cat { id: number; name: string; kind: string }

/** Build a categorizer once, then call it for every transaction. It loads your rules and categories one time. */
export function makeCategorizer(db: DB, userId: number) {
  const rules = loadRules(db, userId);
  const cats = all<Cat>(db, 'select id, name, kind from categories where user_id=?', userId);
  const byName = new Map(cats.map((c) => [c.name.toLowerCase(), c]));
  const memo = new Map<string, Suggestion>();

  const resolve = (canonical: string, prefer: string[] = [], kind: string = 'expense'): number | null => {
    const names = [...prefer, canonical, ...(ALIASES[canonical] ?? [])];
    for (const n of names) { const c = byName.get(n.toLowerCase()); if (c && c.kind === kind) return c.id; }
    // A combined category like "Restaurants & Dining Out" still counts as the home for eating out.
    if (canonical === 'Dining Out') return cats.find((c) => c.kind === kind && /restaurant|dining|eat(ing)? out|take ?(out|away)/i.test(c.name))?.id ?? null;
    return null;
  };

  const learned = (merchant: string): number | null => {
    const r = get<{ category_id: number }>(db, `select category_id from transactions where user_id=? and category_locked=1 and category_id is not null and merchant = ? collate nocase
      group by category_id order by count(*) desc, max(id) desc limit 1`, userId, merchant);
    return r?.category_id ?? null;
  };

  const ownWords = cats.filter((c) => c.kind !== 'transfer').map((c) => {
    const words = c.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w));
    const forms = new Set<string>();
    for (const w of words) { forms.add(w); if (w.endsWith('ies')) forms.add(w.slice(0, -3) + 'y'); else if (w.endsWith('s') && w.length > 3) forms.add(w.slice(0, -1)); else forms.add(w + 's'); }
    return { c, forms };
  }).filter((x) => x.forms.size);

  return (t: { name: string; merchant: string; amount: number }): Suggestion => {
    const key = `${t.merchant.toLowerCase()}|${t.name.toLowerCase()}|${Math.sign(t.amount)}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const out = ((): Suggestion => {
      const rule = matchRule(rules, t);
      if (rule?.category_id) return { category_id: rule.category_id, source: 'rule' };
      const l = learned(t.merchant);
      if (l) return { category_id: l, source: 'learned' };
      const text = normName(t.merchant) + normName(t.name);
      const money = t.amount > 0 ? 'in' : 'out';
      for (const e of ENTRIES) {
        if (!e.re.test(text)) continue;
        const kind = e.kind ?? 'expense';
        if (kind === 'income' && money !== 'in') continue;
        if (kind === 'expense' && money === 'in') continue; // refunds are left for you to sort
        const id = resolve(e.cat, e.prefer, kind);
        if (id) return { category_id: id, source: 'auto' };
      }
      if (money === 'out') {
        const tokens = new Set(normName(t.merchant).trim().split(' '));
        for (const { c, forms } of ownWords) if (c.kind === 'expense' && [...forms].some((f) => tokens.has(f))) return { category_id: c.id, source: 'auto' };
      }
      return { category_id: null, source: null };
    })();
    memo.set(key, out);
    return out;
  };
}

/** One off version for a single transaction. */
export const suggestCategory = (db: DB, userId: number, t: { name: string; merchant: string; amount: number }) => makeCategorizer(db, userId)(t);
