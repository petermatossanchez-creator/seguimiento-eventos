/* Service worker: permite que la app abra sin conexión.
 *
 * Estrategia:
 *   - Programa (html, js, css, manifest): PRIMERO LA RED, y si no hay señal se
 *     sirve la copia guardada. Así una versión nueva llega siempre en cuanto el
 *     teléfono tenga internet, sin que nadie tenga que borrar nada.
 *   - Iconos: primero la copia guardada, porque no cambian.
 *   - Llamadas al servidor de Apps Script: nunca se guardan, siempre van a la
 *     red, porque son datos que cambian a cada momento.
 */
var CACHE = 'seguimiento-eventos-3.3.0';
var ARMAZON = [
  './', './index.html', './estilos.css?v=3.3.0', './app.js?v=3.3.0', './config.js?v=3.3.0',
  './cotizacion.js?v=3.3.0', './vendor/jspdf.umd.min.js?v=3.3.0',
  './marca/logo.jpg', './marca/sello.jpg',
  './manifest.json',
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

function esImagen(url) {
  return /\.(png|jpg|jpeg|svg|webp|ico)$/i.test(url.pathname);
}

self.addEventListener('fetch', function (ev) {
  var req = ev.request;
  if (req.method !== 'GET') { return; }                    // escrituras: a la red
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) { return; }     // servidor externo: a la red

  if (esImagen(url)) {
    ev.respondWith(
      caches.match(req).then(function (hit) {
        return hit || fetch(req).then(function (resp) {
          if (resp && resp.ok) {
            var copia = resp.clone();
            caches.open(CACHE).then(function (c) { c.put(req, copia); });
          }
          return resp;
        });
      })
    );
    return;
  }

  /* Programa: primero la red, con la copia guardada como respaldo. */
  ev.respondWith(
    fetch(req).then(function (resp) {
      if (resp && resp.ok) {
        var copia = resp.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copia); });
      }
      return resp;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        return hit || caches.match('./index.html');
      });
    })
  );
});
