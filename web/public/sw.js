// Dyzen's service worker: notifications, plus a "no connection" page when the
// PC can't be reached. The app itself is never cached, so it is never stale.
const OFFLINE = 'dyzen-offline-v1';
const OFFLINE_FILES = ['/offline.html', '/brand/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(OFFLINE).then((c) => c.addAll(OFFLINE_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== OFFLINE) await caches.delete(k);
  await self.clients.claim();
})()));

// Only page loads: when the network fails, show the offline page instead of Safari's error.
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(async () => (await caches.match('/offline.html')) || Response.error()));
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Dyzen', {
    body: data.body || '',
    tag: data.tag,
    icon: '/brand/icon-192.png',
    badge: '/brand/icon-192.png',
    data: { url: data.url || '/#inicio' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/#inicio', self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) {
        await c.focus();
        return c.navigate(url).catch(() => c.postMessage({ type: 'open', url }));
      }
    }
    return self.clients.openWindow(url);
  })());
});
