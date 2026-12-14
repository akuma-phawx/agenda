// Loaded into the app's service worker (vite.config.ts → workbox.importScripts).
// Shows notifications sent by your sync server and opens the app when you tap one
// (a ?nova=… address opens Nova with the briefing or the evening check-in).
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data ? event.data.text() : '' }; }
  event.waitUntil(
    self.registration.showNotification(d.title || 'Nova', {
      body: d.body || '',
      tag: d.tag,
      icon: 'icon-192.png',
      badge: 'favicon-32.png',
      data: { url: d.url || './' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (!('focus' in c)) continue;
        c.postMessage({ type: 'open', url }); // the app is already open: tell it what to show (e.g. Nova's briefing)
        return c.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
