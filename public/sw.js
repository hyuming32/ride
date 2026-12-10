// RideWell 僅用來顯示提醒通知，不快取任何檔案
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/app/', self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(client => client.url.startsWith(self.location.origin + '/app/'));
    if (open) return open.focus().then(client => client?.navigate?.(target));
    return self.clients.openWindow(target);
  }));
});
