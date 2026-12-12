// RideWell 僅用來顯示提醒通知，不快取任何檔案
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin);
  if (target.origin !== self.location.origin || ['/app', '/app/'].includes(target.pathname)) {
    target.protocol = self.location.protocol;
    target.host = self.location.host;
    target.pathname = '/';
  }
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(client => ['/', '/app', '/app/'].includes(new URL(client.url).pathname));
    if (open) return open.focus().then(client => client?.navigate?.(target.href));
    return self.clients.openWindow(target.href);
  }));
});
