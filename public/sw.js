// CreatiVoz: permite instalar la app y abrirla sin conexión. Siempre intenta la versión más nueva.
const CACHE = 'creativoz-v7';
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/', '/logo.jpg', '/icon-192.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('/'))));
});

// Notificaciones de CreatiVoz
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data && e.data.text() }; }
  const mostrar = self.registration.showNotification(d.title || 'CreatiVoz', {
    body: d.body || '', icon: '/icon-192.png', badge: '/badge-96.png', vibrate: [120, 60, 120], tag: d.tag, renotify: !!d.tag,
    data: { url: d.url || '/' }
  });
  // Los avisos que caducan (como las actualizaciones) se quitan solos del móvil
  const quitar = d.caduca && d.tag ? mostrar.then(() => new Promise(r => setTimeout(r, d.caduca * 1000)))
    .then(() => self.registration.getNotifications({ tag: d.tag })).then(ns => ns.forEach(n => n.close())) : mostrar;
  e.waitUntil(quitar);
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    for (const w of ws) if (w.url.startsWith(self.location.origin)) { w.navigate(url).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
