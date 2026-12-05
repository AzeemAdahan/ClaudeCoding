import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
declare const __WASM__: string;
import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';
import { useSqlJs } from '../src/shims/sqlite';
import { createEngine, type Storage } from '../src/engine';

test('the engine saves to storage and comes back with the same data', async () => {
  const wasm = readFileSync(__WASM__);
  let saved: Uint8Array | undefined;
  let jar: Record<string, string> = {};
  const storage: Storage = { load: async () => saved, save: async (b) => { saved = b; }, loadJar: () => jar, saveJar: (j) => { jar = { ...j }; } };
  // createEngine loads sql.js with a URL, so hand it the binary through the already initialised runtime.
  const real = await initSqlJs({ wasmBinary: wasm });
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(wasm, { headers: { 'content-type': 'application/wasm' } })) as any;
  try {
    const one = await createEngine({ wasmUrl: 'http://x/sql-wasm.wasm', storage });
    const H = { 'x-requested-with': 'ledger' };
    const setup = await one.request('POST', '/api/auth/setup', { name: 'Sam', passcode: 'correct horse' }, H);
    assert.equal(setup.status, 201);
    const acct = await one.request('POST', '/api/accounts', { name: 'Amex Gold', type: 'credit', balance: -12000, mask: '1005' }, H);
    assert.equal(acct.status, 201, acct.body);
    await one.flush();
    assert.ok(saved && saved.length > 10_000, 'database bytes were written');
    assert.ok(jar.ledger_session, 'the session cookie was kept');

    // A fresh engine (like reopening the app) sees the same data and is still signed in.
    const two = await createEngine({ wasmUrl: 'http://x/sql-wasm.wasm', storage });
    const list = await two.request('GET', '/api/accounts', undefined, H);
    assert.equal(list.status, 200);
    assert.ok(JSON.parse(list.body).accounts.some((a: any) => a.name === 'Amex Gold'));
    const bad = await two.request('POST', '/api/auth/login', { passcode: 'wrong one' }, H);
    assert.equal(bad.status, 401);
  } finally { globalThis.fetch = origFetch; void real; void useSqlJs; }
});
