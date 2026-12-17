/**
 * The offline service worker, for the installed web app.
 *
 * This file is a template: `npm run build` (scripts/vite-offline.mjs) fills in
 * VERSION and FILES with every file the build wrote, and writes the result to
 * dist/sw.js. Nothing else in the game depends on it — without it the game is
 * just a web page again.
 *
 * The whole game is a handful of small files, so they are all stored on the
 * phone the first time it opens, and from then on it starts from there: no
 * wifi needed, and no waiting on the network. When a new version is put
 * online, the phone fetches it in the background the next time the game is
 * opened with a connection, and the time after that she gets the new one.
 */

const VERSION = "d0b9ee2c5dda";
const FILES = [
  "./assets/index-CMhtw84K.js",
  "./assets/index-SJczB2L6.css",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/icon.svg",
  "./index.html",
  "./manifest.webmanifest",
  "./vo/manifest.json"
];

const PREFIX = 'sofias-village-';
const CACHE = `${PREFIX}${VERSION}`;
const PAGE = new URL('index.html', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // `reload` skips the browser's own HTTP cache, so a new version never
    // gets stored with a stale copy of one of its files.
    await cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(PREFIX) && name !== CACHE)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // The game is one page, so opening the app at all means index.html.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cached = await caches.match(PAGE);
      return cached || fetch(request);
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    const response = await fetch(request);
    // Recorded voice lines that weren't around at install time: keep each one
    // the first time it plays, so it plays offline after that.
    if (response.ok && url.pathname.includes('/vo/')) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  })());
});
