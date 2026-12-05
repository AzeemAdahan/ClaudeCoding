/** Starting points for naming a card. Purely labels, nothing is looked up or sent anywhere. */
export interface Issuer { key: string; short: string; full: string; color: string; cards: string[] }

export const ISSUERS: Issuer[] = [
  { key: 'amex', short: 'Amex', full: 'American Express', color: '#2b6cb0', cards: ['Gold', 'Platinum', 'Green', 'Blue Cash Everyday', 'Blue Cash Preferred', 'Delta SkyMiles', 'Hilton Honors'] },
  { key: 'chase', short: 'Chase', full: 'Chase', color: '#1a4b8c', cards: ['Sapphire Preferred', 'Sapphire Reserve', 'Freedom Unlimited', 'Freedom Flex', 'Amazon Prime Visa', 'United Explorer', 'Ink Business'] },
  { key: 'capone', short: 'Capital One', full: 'Capital One', color: '#c0392b', cards: ['Venture', 'Venture X', 'Quicksilver', 'Savor', 'SavorOne', 'Platinum'] },
  { key: 'citi', short: 'Citi', full: 'Citi', color: '#0a5aa8', cards: ['Double Cash', 'Custom Cash', 'Premier', 'Strata Premier', 'AAdvantage'] },
  { key: 'discover', short: 'Discover', full: 'Discover', color: '#e07b00', cards: ['it Cash Back', 'it Miles', 'it Chrome'] },
  { key: 'apple', short: 'Apple', full: 'Goldman Sachs', color: '#4b5563', cards: ['Card'] },
  { key: 'boa', short: 'BofA', full: 'Bank of America', color: '#b91c1c', cards: ['Customized Cash Rewards', 'Travel Rewards', 'Premium Rewards', 'Unlimited Cash Rewards'] },
  { key: 'wells', short: 'Wells Fargo', full: 'Wells Fargo', color: '#a31621', cards: ['Active Cash', 'Autograph', 'Reflect'] },
  { key: 'usbank', short: 'US Bank', full: 'U.S. Bank', color: '#1d4e89', cards: ['Altitude Go', 'Cash+', 'Shopper Cash Rewards'] },
  { key: 'other', short: '', full: '', color: '#475569', cards: [] },
];

export const cardName = (i: Issuer, product: string) => (i.key === 'apple' ? 'Apple Card' : `${i.short} ${product}`.trim());

/** Best guess at the issuer from an account's institution or name, to tint its card in lists. */
export function issuerFor(a: { name: string; institution: string | null }): Issuer | undefined {
  const t = `${a.institution ?? ''} ${a.name}`.toLowerCase();
  return ISSUERS.find((i) => i.key !== 'other' && (t.includes(i.short.toLowerCase()) || t.includes(i.full.toLowerCase())));
}
