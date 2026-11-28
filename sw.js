/* Service worker: guarda el armazon de la app para que abra sin conexion.
   Las llamadas al servidor (Apps Script) nunca se guardan en cache: siempre
   deben ir a la red, porque son datos que cambian. */
var CACHE = 'seguimiento-eventos-v1';
var ARMAZON = [
  './', './index.html', './estilos.css', './app.js', './manifest.json',
  './iconos/icono-192.png', './iconos/icono-512.png',
  './iconos/icono-180.png', './iconos/icono-maskable-512.png'
];

self.addEventListener('install', function (ev) {
  ev.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(ARMAZON.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (ev) {
  ev.waitUntil(
    caches.keys().then(function (ks) {
      return Promise.all(ks.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (ev) {
  var req = ev.request;
  if (req.method !== 'GET') { return; }                       // escrituras: a la red
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) { return; }        // servidor externo: a la red

  ev.respondWith(
    caches.match(req).then(function (hit) {
      var red = fetch(req).then(function (resp) {
        if (resp && resp.ok) {
          var copia = resp.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copia); });
        }
        return resp;
      }).catch(function () {
        return hit || caches.match('./index.html');
      });
      return hit || red;                                       // cache primero, luego red
    })
  );
});
