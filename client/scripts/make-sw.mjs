// Writes dist-local/sw.js: a tiny service worker that caches the app so it opens instantly and offline.
// The OCR files are big, so they are cached the first time you scan, not up front.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const dist = new URL('../dist-local/', import.meta.url).pathname;
const files = [];
(function walk(dir) {
  for (const n of readdirSync(dir)) {
    const f = join(dir, n);
    if (statSync(f).isDirectory()) { if (n !== 'ocr') walk(f); } else if (n !== 'sw.js') files.push(relative(dist, f));
  }
})(dist);

const hash = createHash('sha256');
for (const f of files.sort()) hash.update(f).update(readFileSync(join(dist, f)));
const version = hash.digest('hex').slice(0, 12);

writeFileSync(join(dist, 'sw.js'), `const CACHE = 'ledger-${version}';
const FILES = ${JSON.stringify(['./', ...files])};
// Fetch every file straight from the network, never from the browser's own HTTP cache. GitHub Pages
// lets browsers keep files for 10 minutes, and an old index page paired with new scripts is a blank screen.
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    // Refuse to go live unless the saved index page only points at files saved alongside it.
    const html = await (await c.match('./')).text();
    const missing = (html.match(/assets\\/[^"'\\s]+\\.(?:js|css)/g) || []).filter((a) => !FILES.includes(a));
    if (missing.length) { await caches.delete(CACHE); throw new Error('stale index: ' + missing[0]); }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('ledger-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(caches.match(r, { ignoreSearch: true }).then((hit) => hit || fetch(r).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(r, copy)); }
    return res;
  }).catch(() => (r.mode === 'navigate' ? caches.match(self.registration.scope) : Response.error()))));
});
`);
console.log('Service worker written for', files.length, 'files, version', version);
