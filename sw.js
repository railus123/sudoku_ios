/* Service Worker: кэширует приложение для офлайн-игры.
 * При обновлении файлов увеличьте CACHE_VERSION.
 */
const CACHE_VERSION = 'sudoku-ios-v3';
const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './engine.js',
  './app.js',
  './worker.js',
  './manifest.json',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/favicon-64.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Страницы: сначала сеть, при отсутствии связи — сохранённая оболочка.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put('./index.html', copy));
            return response;
          }
          // Если сайт-хостинг вернул ошибку (например, 410 после истечения
          // срока или 5xx), но приложение уже установлено — запускаем его
          // из сохранённой оболочки: игра продолжает работать офлайн.
          if (response && (response.status === 404 || response.status === 410 || response.status >= 500)) {
            const cache = await caches.open(CACHE_VERSION);
            const cached = (await cache.match('./index.html')) || (await cache.match('./'));
            if (cached) return cached;
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_VERSION);
          return (await cache.match('./index.html'))
            || (await cache.match('./'))
            || Response.error();
        })
    );
    return;
  }

  // Статика: из кэша, а при промахе — из сети с сохранением копии.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
