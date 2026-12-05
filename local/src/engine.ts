// The whole Finance Pro server, running in the browser. Requests never leave the device.
import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';
import { useSqlJs } from './shims/sqlite';
import { openDb, type DB } from '../../server/src/db';
import { createApp } from '../../server/src/app';
import type { Config } from '../../server/src/config';

export interface Storage {
  load(): Promise<Uint8Array | undefined>;
  save(bytes: Uint8Array): Promise<void>;
  loadJar(): Record<string, string>;
  saveJar(jar: Record<string, string>): void;
}

export interface EngineOptions { wasmUrl: string; storage: Storage }
export interface Reply { status: number; headers: Record<string, string>; body: string }

const config: Config = {
  port: 0, isProd: true, dataDir: '', dbPath: ':memory:', secret: 'on-device', clientDist: '',
  trustProxy: false, allowSignups: false, demoEnabled: true, plaidEnabled: false, syncIntervalMinutes: 0,
  plaid: { configured: false, clientId: '', secret: '', env: 'sandbox', baseUrl: '', countryCodes: ['US'], daysRequested: 730 },
};

export async function createEngine(opts: EngineOptions) {
  const SQL = await initSqlJs({ locateFile: () => opts.wasmUrl });
  useSqlJs(SQL, await opts.storage.load());
  const db: DB = openDb(':memory:');
  const { app } = createApp(db, config);
  let jar = opts.storage.loadJar();

  // Save the database shortly after it changes, and right away when the page is hidden.
  let timer: ReturnType<typeof setTimeout> | null = null;
  let changed = false;
  const flush = async () => {
    if (!changed) return;
    changed = false;
    await opts.storage.save((db as any).snapshot());
  };
  (db as any).onDirty = () => {
    changed = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; flush().catch(() => { changed = true; }); }, 350);
  };

  // One request at a time, like a single threaded server.
  let queue: Promise<unknown> = Promise.resolve();
  const request = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> => {
    const job = queue.then(async () => {
      const before = JSON.stringify(jar);
      const reply: Reply = await app.dispatch({ method, url, body, headers, jar });
      if (JSON.stringify(jar) !== before) opts.storage.saveJar(jar);
      return reply;
    });
    queue = job.catch(() => {});
    return job;
  };

  return { request, flush, db };
}
export type Engine = Awaited<ReturnType<typeof createEngine>>;
