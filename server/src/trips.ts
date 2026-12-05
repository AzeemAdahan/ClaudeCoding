import { get, type DB } from './db.js';
import { today } from './util.js';

export const TRIP_CATS = ['Flights', 'Lodging', 'Food', 'Transport', 'Activities', 'Shopping', 'Other'] as const;
export type TripCat = (typeof TRIP_CATS)[number];

/** Best guess at which part of a trip a purchase belongs to, from its normal category name. */
export function guessTripCat(categoryName: string | null | undefined): TripCat {
  const n = (categoryName ?? '').toLowerCase();
  if (/dining|restaurant|grocer|coffee|food|bar/.test(n)) return 'Food';
  if (/transport|gas|fuel|taxi|rideshare|parking|transit/.test(n)) return 'Transport';
  if (/entertain|activit|tour|museum/.test(n)) return 'Activities';
  if (/shop|cloth|gift/.test(n)) return 'Shopping';
  if (/hotel|lodg|rent|stay/.test(n)) return 'Lodging';
  if (/flight|air/.test(n)) return 'Flights';
  return 'Other';
}

/** The trip you are on today, if any. New captures are filed under it automatically. */
export function activeTrip(db: DB, userId: number, date = today()): { id: number } | undefined {
  return get<{ id: number }>(db, 'select id from trips where user_id=? and start_date <= ? and end_date >= ? order by start_date desc limit 1', userId, date, date);
}
