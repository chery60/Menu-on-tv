/*
 * MenuOnTV order alerts: shows "Order 42 is ready" on the phone of a guest who asked for it. It caches nothing and
 * sees no page requests. The order page registers it with its own address as the scope (/o/<secret>), so a tap on the
 * notification can open that order again: the server never knows the address, because it keeps only its hash.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let alert = {};
  try {
    alert = event.data ? event.data.json() : {};
  } catch {
    // An unreadable message still means the order is ready.
  }
  const title = alert.title || 'Your order is ready';
  event.waitUntil(self.registration.showNotification(title, { body: alert.body || '', tag: alert.tag, renotify: Boolean(alert.tag), vibrate: [300, 150, 300] }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const page = self.registration.scope;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((pages) => {
      const open = pages.find((client) => client.url.startsWith(page));
      return open ? open.focus() : self.clients.openWindow(page);
    }),
  );
});
