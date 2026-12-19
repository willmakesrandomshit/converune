// Converune service worker: push notifications only. Pushes carry no message content (see src/push.ts), so the text
// here is generic by design. There is no fetch handler and nothing is cached.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  e.waitUntil(self.registration.showNotification('Converune', { body: 'You have new activity.', tag: 'converune-activity', renotify: false, icon: 'assets/brand/icon-192.png' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const app = new URL('app', self.registration.scope);
    const open = list.find(c => {
      const current = new URL(c.url);
      return current.origin === app.origin && current.pathname === app.pathname && 'focus' in c;
    });
    if (open) return open.focus();
    return self.clients.openWindow(app.href);
  }));
});
