// Apply the saved theme before first paint to avoid a flash.
(function () {
  var t = localStorage.getItem('ledger-theme') || 'system';
  var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.dataset.accent = localStorage.getItem('ledger-accent') || 'sage';
  document.documentElement.dataset.private = localStorage.getItem('ledger-private') === '1' ? '1' : '0';
})();
