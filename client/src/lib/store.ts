import { useSyncExternalStore } from 'react';

// ---- toasts ----
export interface ToastItem { id: number; kind: 'success' | 'error' | 'info'; text: string }
let toasts: ToastItem[] = [];
let tid = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const push = (kind: ToastItem['kind'], text: string) => {
  const id = ++tid;
  toasts = [...toasts, { id, kind, text }].slice(-4);
  emit();
  setTimeout(() => dismiss(id), kind === 'error' ? 6000 : 3200);
};
export const dismiss = (id: number) => { toasts = toasts.filter((t) => t.id !== id); emit(); };
export const toast = {
  success: (t: string) => push('success', t),
  error: (t: string) => push('error', t),
  info: (t: string) => push('info', t),
};
export const useToasts = () => useSyncExternalStore((cb) => (subs.add(cb), () => subs.delete(cb)), () => toasts);

// ---- theme ----
export type Theme = 'system' | 'light' | 'dark';
const themeSubs = new Set<() => void>();
export const getTheme = (): Theme => (localStorage.getItem('ledger-theme') as Theme) || 'system';
export function applyTheme(t: Theme) {
  localStorage.setItem('ledger-theme', t);
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  themeSubs.forEach((f) => f());
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => getTheme() === 'system' && applyTheme('system'));
export const useTheme = () => useSyncExternalStore((cb) => (themeSubs.add(cb), () => themeSubs.delete(cb)), getTheme);
