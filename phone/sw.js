/* PagesGathr phone app service worker — offline shell + on-device reminder checks. */
importScripts('idb-store.js');
const CACHE = 'pagesgathr-phone-v3';
const ASSETS = [
  './', './index.html', './styles.css', './app.js', './categorizer.js',
  './idb-store.js', './manifest.webmanifest', './favicon.png', './icon-192.png', './icon-512.png'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('./index.html')));
    return;
  }
  // Network-first so a redeploy is visible at once; cache is the offline fallback.
  e.respondWith(fetch(req).then(res => {
    if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {}); }
    return res;
  }).catch(() => caches.match(req)));
});
self.addEventListener('periodicsync', event => {
  if (event.tag !== 'pagesgathr-reminders') return;
  event.waitUntil((async () => {
    try {
      if (typeof pgEvaluateReminders !== 'function') return;
      const notes = await pgEvaluateReminders(Date.now());
      for (const note of notes) {
        await self.registration.showNotification(note.title, { body: note.body, tag: note.tag, silent: true, icon: 'icon-192.png' });
      }
    } catch {}
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if ('focus' in c) { c.navigate('./index.html').catch(() => {}); return c.focus(); } }
    return self.clients.openWindow('./index.html');
  }));
});
