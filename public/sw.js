// CreatiVoz: permite instalar la app y abrirla sin conexión. Siempre intenta la versión más nueva.
const CACHE = 'creativoz-v15';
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
// Quita las notificaciones caducadas (por ejemplo, el recordatorio cuando ya empezó el culto)
const hoyMadrid = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
const deDiaPasado = t => { const m = /^(?:recordatorio|faltan|apunte)-(\d{4}-\d{2}-\d{2})/.exec(t || ''); return !!m && m[1] < hoyMadrid(); };
function limpiarCaducadas(tags) {
  const ahora = Date.now();
  return self.registration.getNotifications().then(ns => ns.forEach(n => {
    const c = n.data && n.data.caducaEn;
    if ((c && c <= ahora) || deDiaPasado(n.tag) || (tags && tags.includes(n.tag))) n.close();
  }));
}
self.addEventListener('message', e => { if (e.data === 'limpiar') e.waitUntil(limpiarCaducadas()); });
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data && e.data.text() }; }
  if (d.cerrar) {
    // Aviso interno para retirar notificaciones: se muestra y se quita al instante
    e.waitUntil(limpiarCaducadas(d.cerrar)
      .then(() => self.registration.showNotification('CreatiVoz', { tag: 'cerrar', silent: true, icon: '/icon-192.png', badge: '/badge-96.png' }))
      .then(() => self.registration.getNotifications({ tag: 'cerrar' })).then(ns => ns.forEach(n => n.close())));
    return;
  }
  const mostrar = limpiarCaducadas().then(() => self.registration.showNotification(d.title || 'CreatiVoz', {
    body: d.body || '', icon: '/icon-192.png', badge: '/badge-96.png', vibrate: [120, 60, 120], tag: d.tag, renotify: !!d.tag,
    data: { url: d.url || '/', caducaEn: d.caducaEn || 0 }
  }));
  // Si caduca pronto (como las actualizaciones), se quita solo del móvil
  const espera = d.caducaEn ? d.caducaEn - Date.now() : 0;
  const quitar = d.tag && espera > 0 && espera <= 300000 ? mostrar.then(() => new Promise(r => setTimeout(r, espera)))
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
