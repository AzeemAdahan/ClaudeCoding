import { useSyncExternalStore } from 'react';

// ---- toasts ----
export interface ToastItem { id: number; kind: 'success' | 'error' | 'info'; text: string; action?: { label: string; run: () => void } }
let toasts: ToastItem[] = [];
let tid = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const push = (kind: ToastItem['kind'], text: string, action?: ToastItem['action']) => {
  const id = ++tid;
  toasts = [...toasts, { id, kind, text, action }].slice(-4);
  emit();
  setTimeout(() => dismiss(id), action ? 7000 : kind === 'error' ? 6000 : 3200);
  if (kind === 'error') buzz('error'); else if (kind === 'success') buzz();
};
export const dismiss = (id: number) => { toasts = toasts.filter((t) => t.id !== id); emit(); };
export const toast = {
  success: (t: string) => push('success', t),
  error: (t: string) => push('error', t),
  info: (t: string) => push('info', t),
  /** A toast with one button, like Undo. */
  action: (t: string, label: string, run: () => void) => push('success', t, { label, run }),
};

/** A short tap of feedback on phones that support it (Android; iOS Safari ignores it quietly). */
export function buzz(kind: 'tap' | 'error' = 'tap') {
  try { if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(kind === 'error' ? [30, 40, 30] : 12); } catch { /* not supported */ }
}
export const useToasts = () => useSyncExternalStore((cb) => (subs.add(cb), () => subs.delete(cb)), () => toasts);

// ---- theme ----
export type Theme = 'system' | 'light' | 'dark';
const themeSubs = new Set<() => void>();
export const getTheme = (): Theme => (localStorage.getItem('ledger-theme') as Theme) || 'system';
export function applyTheme(t: Theme) {
  localStorage.setItem('ledger-theme', t);
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0b0f0d' : '#f4f5f2');
  themeSubs.forEach((f) => f());
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => getTheme() === 'system' && applyTheme('system'));
export const useTheme = () => useSyncExternalStore((cb) => (themeSubs.add(cb), () => themeSubs.delete(cb)), getTheme);

// ---- accent color ----
export type Accent = 'sage' | 'ocean' | 'plum' | 'terra' | 'slate';
export const ACCENTS: { key: Accent; label: string; color: string }[] = [
  { key: 'sage', label: 'Sage', color: '#2f7d4f' }, { key: 'ocean', label: 'Ocean', color: '#2a6fdb' }, { key: 'plum', label: 'Plum', color: '#8a4bb8' },
  { key: 'terra', label: 'Terracotta', color: '#c4622d' }, { key: 'slate', label: 'Slate', color: '#475569' },
];
const accentSubs = new Set<() => void>();
export const getAccent = (): Accent => (localStorage.getItem('ledger-accent') as Accent) || 'sage';
export function applyAccent(a: Accent) {
  localStorage.setItem('ledger-accent', a);
  document.documentElement.dataset.accent = a;
  accentSubs.forEach((f) => f());
}
export const useAccent = () => useSyncExternalStore((cb) => (accentSubs.add(cb), () => accentSubs.delete(cb)), getAccent);

// ---- privacy mode (blur every number) ----
const privSubs = new Set<() => void>();
export const getPrivate = () => localStorage.getItem('ledger-private') === '1';
export function setPrivate(on: boolean) {
  localStorage.setItem('ledger-private', on ? '1' : '0');
  document.documentElement.dataset.private = on ? '1' : '0';
  privSubs.forEach((f) => f());
}
export const usePrivate = () => useSyncExternalStore((cb) => (privSubs.add(cb), () => privSubs.delete(cb)), getPrivate);

// ---- income (hidden by default: the app is built around spending) ----
const incSubs = new Set<() => void>();
export const getShowIncome = () => localStorage.getItem('ledger-show-income') === '1';
export function setShowIncome(on: boolean) {
  localStorage.setItem('ledger-show-income', on ? '1' : '0');
  incSubs.forEach((f) => f());
}
export const useShowIncome = () => useSyncExternalStore((cb) => (incSubs.add(cb), () => incSubs.delete(cb)), getShowIncome);

// ---- global overlays (quick add, command palette) ----
interface UiState { quickAdd: null | { kind?: 'expense' | 'income' | 'transfer'; tripId?: number; to?: number; date?: string }; palette: boolean; scan: boolean; agent: boolean }
let ui: UiState = { quickAdd: null, palette: false, scan: false, agent: false };
const uiSubs = new Set<() => void>();
const setUi = (patch: Partial<UiState>) => { ui = { ...ui, ...patch }; uiSubs.forEach((f) => f()); };
/** `to` pre-picks the receiving account, for "move money into this savings account". */
/** A screen that is showing one particular day (the calendar) says so here, so + starts on that day. */
let dayHint: string | null = null;
export const setQuickAddDate = (d: string | null) => { dayHint = d; };
export const openQuickAdd = (kind?: 'expense' | 'income' | 'transfer', tripId?: number, to?: number, date?: string) => setUi({ quickAdd: { kind, tripId, to, date: date ?? dayHint ?? undefined } });
export const closeQuickAdd = () => setUi({ quickAdd: null });
export const openScan = () => setUi({ scan: true, quickAdd: null });
export const closeScan = () => setUi({ scan: false });
export const openAgent = () => setUi({ agent: true, quickAdd: null, palette: false });
export const closeAgent = () => setUi({ agent: false });
export const openPalette = () => setUi({ palette: true });
export const closePalette = () => setUi({ palette: false });
export const useUi = () => useSyncExternalStore((cb) => (uiSubs.add(cb), () => uiSubs.delete(cb)), () => ui);
