// Browser entry: wires the engine to IndexedDB and exposes it to the app.
import { createEngine, type Storage } from './engine';

const DB_NAME = 'ledger-local';
const idb = <T>(fn: (s: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode = 'readonly') =>
  new Promise<T>((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('kv', mode);
      const r = fn(tx.objectStore('kv'));
      tx.oncomplete = () => { open.result.close(); resolve(r.result); };
      tx.onerror = () => reject(tx.error);
    };
  });

const JAR_KEY = 'ledger-local-cookies';
const storage: Storage = {
  load: async () => ((await idb<Uint8Array | undefined>((s) => s.get('db'))) as Uint8Array | undefined),
  save: async (bytes) => { await idb((s) => s.put(bytes, 'db'), 'readwrite'); },
  loadJar: () => { try { return JSON.parse(localStorage.getItem(JAR_KEY) || '{}'); } catch { return {}; } },
  saveJar: (jar) => localStorage.setItem(JAR_KEY, JSON.stringify(jar)),
};

export async function start(wasmUrl: string) {
  const engine = await createEngine({ wasmUrl, storage });
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') engine.flush(); });
  addEventListener('pagehide', () => { engine.flush(); });
  // Ask Safari not to evict our data when space runs low.
  navigator.storage?.persist?.().catch(() => {});
  return { request: engine.request, flush: engine.flush };
}
