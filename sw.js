/* PagesGathr service worker: cache the static shell so the phone inbox works offline,
   and run deterministic reminder checks on periodic sync (no server, no push service). */
importScripts('idb-store.js');
const CACHE = 'pagesgathr-v3';
const ASSETS = [
  './',
  './index.html',
  './install.html',
  './privacy.html',
  './share.html',
  './offline.html',
  './styles.css',
  './app.js',
  './categorizer.js',
  './idb-store.js',
  './manifest.webmanifest',
  './favicon.png',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(ASSETS)).catch(() => {}).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('./offline.html').then(hit => hit || caches.match('./index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => {
      const network = fetch(request).then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
        }
        return response;
      }).catch(() => cached);
      return cached || network;
    })
  );
});

// Silent on-device reminders: evaluated from the phone's own inbox database.
self.addEventListener('periodicsync', event => {
  if (event.tag !== 'pagesgathr-reminders') return;
  event.waitUntil((async () => {
    try {
      if (typeof pgEvaluateReminders !== 'function') return;
      const notes = await pgEvaluateReminders(Date.now());
      for (const note of notes) {
        await self.registration.showNotification(note.title, {
          body: note.body, tag: note.tag, silent: true,
          icon: 'icon-192.png', badge: 'icon-192.png',
          data: { url: note.url || './index.html#inbox' }
        });
      }
    } catch {}
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || './index.html#inbox';
  const targetUrl = new URL(target, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if ('focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
