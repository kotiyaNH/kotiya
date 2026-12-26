// Offline Service Worker for kotiya-anki (network-first for code, cache-first for WASM/zip)
const CACHE_NAME = "kotiya-anki-offline-v27";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./wasi-vfs.js",
  "./anki-backend.js",
  "./anki-schema.json",
  "./anki_wasm.wasm",
  "./pylib-anki.zip",
  "./pyodide-host.js",
  "./fsrs-worker.js",
  "./anki-ui.js",
  "./kotiya-anki.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith("kotiya-anki-offline-") && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isHeavyStatic = /\.(wasm|zip)$/i.test(url.pathname);
  if (isHeavyStatic) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((resp) => {
          if (resp && resp.status === 200) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return resp;
        });
      })
    );
    return;
  }

  event.respondWith(
    fetch(req).then((resp) => {
      if (resp && resp.status === 200) {
        const clone = resp.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
      }
      return resp;
    }).catch(() => caches.match(req))
  );
});
