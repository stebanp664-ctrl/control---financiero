/* Mi Control Financiero — service worker.
   1. Guarda los archivos de la app en el dispositivo para que abra sin internet.
      Siempre intenta primero la versión en línea (así llegan las actualizaciones)
      y, si no hay conexión, usa la copia guardada.
   2. Muestra las alarmas de pagos como notificaciones y abre la app al tocarlas.
   Los datos de las cuentas NO pasan por aquí: los maneja js/offline.js. */
const VERSION = 'mcf-v4';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/styles.css',
  'js/config.js', 'js/offline.js', 'js/app.js', 'js/pagos.js', 'js/informe-excel.js',
  'js/vendor/supabase.min.js', 'js/vendor/591.supabase.js', 'js/vendor/jszip.min.js',
  'assets/icon.svg', 'assets/icon-192.png', 'assets/icon-512.png', 'assets/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('mcf-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const timeout = (p, ms) => new Promise((ok, fail) => { const t = setTimeout(() => fail(new Error('timeout')), ms); p.then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); fail(e); }); });

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Supabase y cualquier API: siempre directo a la red (los datos los maneja la app)
  if (url.hostname.endsWith('supabase.co')) return;

  // Fuentes de Google: primero la copia guardada
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(VERSION).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      try { const res = await fetch(req); if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; }
      catch (er) { return new Response('', { status: 504 }); }
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;

  // Archivos de la app: primero la red (con límite de espera) y si falla, la copia guardada
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    try {
      const res = await timeout(fetch(req), 6000);
      if (res.ok) c.put(req.mode === 'navigate' ? 'index.html' : req, res.clone());
      return res;
    } catch (er) {
      const hit = await c.match(req.mode === 'navigate' ? 'index.html' : req, { ignoreSearch: true });
      return hit || (req.mode === 'navigate' ? c.match('index.html') : new Response('', { status: 504 }));
    }
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './#pagos', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.startsWith(self.registration.scope)) { c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
