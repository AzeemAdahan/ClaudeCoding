import { useSyncExternalStore } from 'react';

/** How often to nag. The data lives only on this phone, so a recent backup is the safety net. */
export type BackupFreq = 'off' | 'weekly' | 'biweekly' | 'monthly';
export const FREQ_DAYS: Record<Exclude<BackupFreq, 'off'>, number> = { weekly: 7, biweekly: 14, monthly: 30 };
export const FREQ_LABELS: Record<BackupFreq, string> = { off: 'Off', weekly: 'Every week', biweekly: 'Every 2 weeks', monthly: 'Every month' };

const LAST = 'ledger-last-backup', FREQ = 'ledger-backup-freq', SNOOZE = 'ledger-backup-snooze', SINCE = 'ledger-backup-since';
const DAY = 86_400_000;
const listeners = new Set<() => void>();
const emit = () => { cache = null; listeners.forEach((l) => l()); };
const num = (k: string) => Number(localStorage.getItem(k)) || 0;

export function markBackup() { localStorage.setItem(LAST, String(Date.now())); localStorage.removeItem(SNOOZE); emit(); }
export function setBackupFreq(f: BackupFreq) { localStorage.setItem(FREQ, f); localStorage.removeItem(SNOOZE); emit(); }
export function snoozeBackup(days = 2) { localStorage.setItem(SNOOZE, String(Date.now() + days * DAY)); emit(); }

export interface BackupStatus { freq: BackupFreq; last: number; days: number | null; due: boolean; overdueBy: number }
let cache: BackupStatus | null = null;

function read(): BackupStatus {
  if (cache) return cache;
  const freq = (localStorage.getItem(FREQ) as BackupFreq) || 'weekly';
  const last = num(LAST);
  if (!num(SINCE)) localStorage.setItem(SINCE, String(Date.now()));
  // A fresh install has nothing worth saving yet, so the clock starts at first use.
  const anchor = last || num(SINCE);
  const days = last ? Math.floor((Date.now() - last) / DAY) : null;
  const every = freq === 'off' ? Infinity : FREQ_DAYS[freq];
  const overdueBy = Math.floor((Date.now() - anchor) / DAY) - (every === Infinity ? 0 : every);
  const due = freq !== 'off' && overdueBy >= 0 && num(SNOOZE) < Date.now();
  return (cache = { freq, last, days, due, overdueBy });
}

export function useBackupStatus(): BackupStatus {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, read, read);
}

/** A repeating calendar event, so iOS itself taps you on the shoulder even when the app is closed. */
export function reminderICS(freq: Exclude<BackupFreq, 'off'>): string {
  const d = new Date(); d.setDate(d.getDate() + FREQ_DAYS[freq]); d.setHours(10, 0, 0, 0);
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
  const rule = freq === 'weekly' ? 'FREQ=WEEKLY' : freq === 'biweekly' ? 'FREQ=WEEKLY;INTERVAL=2' : 'FREQ=MONTHLY';
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Finance Pro//Backup reminder//EN', 'BEGIN:VEVENT', `UID:finance-pro-backup-${freq}@local`, `DTSTAMP:${stamp}`, `DTSTART:${stamp}`, 'DURATION:PT15M', `RRULE:${rule}`,
    'SUMMARY:Back up Finance Pro', 'DESCRIPTION:Open Finance Pro > Settings > Save to my iPhone\\, then choose Save to Files.', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Back up Finance Pro', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
