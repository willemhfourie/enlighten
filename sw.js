// The app was first called Enlighten. The enlighten- names stay so updates keep working.
// Raise VERSION with every release so phones pick up the new files.
const VERSION = 'enlighten-app-6', DICT = 'enlighten-dict-2', DETAIL = 'enlighten-detail-1';
const APP = ['./', 'style.css', 'app.js', 'dict/manifest.js', 'manifest.webmanifest', 'fonts/archivo.woff2', 'fonts/instrument-italic.woff2', 'fonts/dog.woff2', 'fonts/ear.woff2', 'icons/icon-192.png'];
const fill = () => caches.open(VERSION).then(c => c.addAll(APP.map(u => new Request(u, { cache: 'reload' }))));
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(fill()); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(n => n.startsWith('enlighten-') && ![VERSION, DICT, DETAIL].includes(n));
  await Promise.all(old.map(n => caches.delete(n)));
  await self.clients.claim();
  // An update: refresh open copies of the app, or they keep running the old version.
  if (old.some(n => n.startsWith('enlighten-app-'))) for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // Other apps on the same github.io address may clear our cache: restore it on the next visit.
  if (e.request.mode === 'navigate') e.waitUntil(caches.match('app.js').then(r => r || fill()).catch(() => {}));
  const key = e.request.mode === 'navigate' ? self.registration.scope : e.request;
  e.respondWith(caches.match(key, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
