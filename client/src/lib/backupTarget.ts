import { useSyncExternalStore } from 'react';
import { api } from './api';
import { markBackup } from './backup';
import { saveFile } from './files';
import { toast } from './store';

/**
 * Where backups go.
 *  ask:    the share sheet, where Save to Files lets you pick a folder each time.
 *  folder: straight into a named iCloud Drive folder. A web app is not allowed to write to
 *          iCloud Drive itself, so a small Shortcut does the saving: the app puts the backup on
 *          the clipboard and opens the Shortcut with the folder and file name.
 */
export type BackupMode = 'ask' | 'folder';
export interface BackupTarget { mode: BackupMode; folder: string; keep: 'dated' | 'latest'; shortcut: string; chosen: boolean; tested: boolean }

const KEY = 'ledger-backup-target';
const DEFAULT: BackupTarget = { mode: 'ask', folder: 'Finance Pro Backups', keep: 'dated', shortcut: 'Finance Pro Backup', chosen: false, tested: false };
const subs = new Set<() => void>();
let cache: BackupTarget | null = null;

function read(): BackupTarget {
  if (cache) return cache;
  try { cache = { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { cache = { ...DEFAULT }; }
  return cache!;
}
export function setBackupTarget(patch: Partial<BackupTarget>) {
  cache = { ...read(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(cache));
  subs.forEach((f) => f());
}
export const getBackupTarget = read;
export const useBackupTarget = () => useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, read, read);

/** "Finance Pro Backups/2026" style path, cleaned so it always stays inside iCloud Drive. */
export function cleanFolder(f: string): string {
  return f.split('/').map((p) => p.replace(/[\\:*?"<>|]/g, '').trim()).filter((p) => p && p !== '.' && p !== '..').join('/');
}
export const backupName = (keep: BackupTarget['keep']) => (keep === 'latest' ? 'finance-pro-backup.json' : `finance-pro-backup-${new Date().toISOString().slice(0, 10)}.json`);
export const shortcutUrl = (shortcut: string, path: string) => `shortcuts://run-shortcut?name=${encodeURIComponent(shortcut)}&input=text&text=${encodeURIComponent(path)}`;

// ---- the sheet that hands over to Shortcuts ----
export interface Handoff { url: string; path: string; test: boolean }
let handoff: Handoff | null = null;
const hsubs = new Set<() => void>();
const setHandoff = (h: Handoff | null) => { handoff = h; hsubs.forEach((f) => f()); };
export const closeHandoff = () => setHandoff(null);
export const useHandoff = () => useSyncExternalStore((cb) => { hsubs.add(cb); return () => { hsubs.delete(cb); }; }, () => handoff, () => handoff);

/**
 * Put text on the clipboard. Safari only allows this during the tap itself, so the content is
 * handed over as a promise straight away and filled in when it is ready.
 */
async function copyLater(text: Promise<string>) {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })]); return; } catch { /* fall back below */ }
  }
  await navigator.clipboard.writeText(await text);
}

/** Make a backup the way the person chose. Call it directly from a tap, not after an await. */
export async function backupNow(opts: { test?: boolean } = {}): Promise<boolean> {
  const t = read();
  if (t.mode === 'folder') {
    const folder = cleanFolder(t.folder) || DEFAULT.folder;
    const path = `${folder}/${opts.test ? 'finance-pro-test.json' : backupName(t.keep)}`;
    const data = opts.test
      ? Promise.resolve(JSON.stringify({ app: 'Finance Pro', test: true, at: new Date().toISOString() }))
      : api.get<unknown>('/settings/export').then((d) => JSON.stringify(d));
    try { await copyLater(data); }
    catch { toast.error('Could not prepare the backup. Try again, or switch to choosing a folder each time.'); return false; }
    setHandoff({ url: shortcutUrl(t.shortcut || DEFAULT.shortcut, path), path, test: Boolean(opts.test) });
    return true;
  }
  const data = await api.get<unknown>('/settings/export');
  const ok = await saveFile(backupName('dated'), JSON.stringify(data), 'application/json');
  if (ok) markBackup();
  return ok;
}
