/* Service worker: permite instalar la app y usarla sin internet.
   Sube VERSION en cada despliegue para que los celulares tomen los cambios. */
const VERSION = "admin-v1";
const SHELL = [
  "./", "./index.html", "./manifest.webmanifest",
  "./tokens.css", "./styles.css", "./css/responsive.css", "./css/admin.css",
  "./js/app.js", "./js/store.js",
  "./assets/isotipo-ambulante.svg", "./assets/logo-ambulante-stacked.svg",
  "./assets/cenefa-talavera.svg", "./assets/sello-pagado.svg",
  "./icons/icon-192.png", "./icons/icon-512.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const isFont = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (url.origin !== location.origin && !isFont) return;

  // Red primero (para recibir actualizaciones); si no hay internet, lo guardado.
  e.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok || res.type === "opaque") {
          const copy = res.clone();
          caches.open(VERSION).then(c => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match("./index.html")))
  );
});
