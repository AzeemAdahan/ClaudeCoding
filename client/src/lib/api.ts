export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

/** True in the phone-only build, where the whole server runs inside the page and saves to this device. */
export const LOCAL = import.meta.env.VITE_LOCAL === '1';

let engine: Promise<{ request: (m: string, u: string, b?: unknown, h?: Record<string, string>) => Promise<{ status: number; headers: Record<string, string>; body: string }>; flush: () => Promise<void> }> | null = null;
/** Loads the on-device server once (SQLite compiled to WebAssembly, stored in IndexedDB). */
export const startEngine = () => (engine ??= import(/* @vite-ignore */ new URL('engine/engine.js', document.baseURI).href)
  .then((m) => m.start(new URL('engine/sql-wasm.wasm', document.baseURI).href)));

/** Write any pending changes to the phone's storage right now. */
export const flushEngine = async () => { if (engine) await (await engine).flush(); };

interface Raw { status: number; ok: boolean; text: string; headers: Record<string, string> }
async function raw(method: string, path: string, body?: unknown): Promise<Raw> {
  if (LOCAL) {
    const r = await (await startEngine()).request(method, '/api' + path, body, { 'x-requested-with': 'ledger' });
    return { status: r.status, ok: r.status < 400, text: r.body, headers: r.headers };
  }
  const res = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: { 'x-requested-with': 'ledger', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, ok: res.ok, text: await res.text(), headers: Object.fromEntries(res.headers) };
}

/** GET a file-like endpoint (CSV, calendar, backup) as text, in either mode. */
export const getText = async (path: string) => {
  const r = await raw('GET', path);
  if (!r.ok) throw new ApiError(r.status, `Request failed (${r.status})`);
  return { text: r.text, type: r.headers['content-type'] ?? 'text/plain' };
};

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await raw(method, path, body);
  const text = res.text;
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/session') && !path.startsWith('/auth')) window.dispatchEvent(new Event('ledger:unauth'));
    throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data?.code);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => req<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => req<T>('POST', path, body),
  patch: <T>(path: string, body: unknown) => req<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown) => req<T>('PUT', path, body),
  del: <T>(path: string) => req<T>('DELETE', path),
};

export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? '?' + s : '';
}
