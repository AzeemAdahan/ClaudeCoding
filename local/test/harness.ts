// Lets the original server tests run against the browser build: same routes, same SQL, sql.js instead of node:sqlite.
import { readFileSync } from 'node:fs';
declare const __WASM__: string;
import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';
import { useSqlJs } from '../src/shims/sqlite';
import { openDb as realOpenDb } from '../../server/src/db';
import { createApp as realCreateApp } from '../../server/src/app';
import type { Config } from '../../server/src/config';

const wasmBinary = readFileSync(__WASM__, null);
useSqlJs(await initSqlJs({ wasmBinary }));

export const loadConfig = (o: Partial<Config> = {}): Config => ({
  port: 0, isProd: false, dataDir: '', dbPath: ':memory:', secret: 'test', clientDist: '', trustProxy: false, allowSignups: false,
  demoEnabled: true, plaidEnabled: false, syncIntervalMinutes: 0,
  plaid: { configured: false, clientId: '', secret: '', env: 'sandbox', baseUrl: '', countryCodes: ['US'], daysRequested: 730 }, ...o,
});
export const openDb = realOpenDb;

export function createApp(db: any, config: Config, ...rest: any[]) {
  const { app, ctx } = (realCreateApp as any)(db, config, ...rest);
  return {
    ctx,
    app: {
      listen() {
        const realFetch = globalThis.fetch;
        globalThis.fetch = (async (url: any, init: any = {}) => {
          const u = new URL(String(url));
          if (u.hostname !== '127.0.0.1') return realFetch(url, init);
          const jar: Record<string, string> = {};
          for (const part of String(init.headers?.cookie ?? '').split('; ').filter(Boolean)) { const i = part.indexOf('='); jar[part.slice(0, i)] = part.slice(i + 1); }
          const before = { ...jar };
          const r = await app.dispatch({ method: init.method ?? 'GET', url: u.pathname + u.search, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers, jar });
          const headers = new Headers();
          for (const [k, v] of Object.entries(r.headers)) headers.set(k, v as string);
          for (const [k, v] of Object.entries(jar)) if (before[k] !== v) headers.append('set-cookie', `${k}=${v}; Path=/`);
          for (const k of Object.keys(before)) if (!(k in jar)) headers.append('set-cookie', `${k}=; Max-Age=0; Path=/`);
          return new Response(r.body, { status: r.status, headers });
        }) as typeof fetch;
        return { address: () => ({ port: 0 }), close() { globalThis.fetch = realFetch; } } as any;
      },
    },
  };
}
