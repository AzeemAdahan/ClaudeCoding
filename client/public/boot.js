// Apply the saved theme before first paint to avoid a flash.
(function () {
  var t = localStorage.getItem('ledger-theme') || 'system';
  var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  var meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.setAttribute('content', dark ? '#0b0f0d' : '#f4f5f2');
  document.documentElement.dataset.accent = localStorage.getItem('ledger-accent') || 'sage';
  document.documentElement.dataset.private = localStorage.getItem('ledger-private') === '1' ? '1' : '0';
})();

// Self repair: if the app has not drawn anything after a while (for example a half updated copy of the
// app is saved on the phone), drop the saved copy and load fresh. Your data is not touched. It lives in
// the phone's database, not in this cache. Tries once per session so it can never loop.
setTimeout(function () {
  var root = document.getElementById('root');
  if (root && root.childElementCount > 0) return;
  if (sessionStorage.getItem('ledger-repaired')) return;
  sessionStorage.setItem('ledger-repaired', '1');
  var done = function () { location.reload(); };
  Promise.all([
    navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); }) : 0,
    window.caches ? caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }) : 0,
  ]).then(done, done);
}, 8000);
