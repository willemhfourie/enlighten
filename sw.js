// Raise VERSION with every release so phones pick up the new files.
const VERSION = 'enlighten-app-1', DICT = 'enlighten-dict-1';
const APP = ['./', 'style.css', 'app.js', 'dict/manifest.js', 'manifest.webmanifest', 'fonts/archivo.woff2', 'fonts/instrument-italic.woff2', 'icons/icon-192.png'];
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(APP.map(u => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(n => n.startsWith('enlighten-') && n !== VERSION && n !== DICT).map(n => caches.delete(n))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? self.registration.scope : e.request;
  e.respondWith(caches.match(key, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
