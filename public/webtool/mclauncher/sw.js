/*
 * Streack Minecraft Launcher - demo Service Worker
 * GPLv3 (see repository LICENSE)
 *
 * 缓存策略：在线优先（Network First）。
 *  - 每次请求先走网络，成功且为 200 时更新缓存后返回；
 *  - 网络失败（离线）时回退到 Cache Storage 中最近一次成功缓存的响应；
 *  - 首次成功加载时预缓存应用壳，保证首次启动后后续断网也能打开。
 */

const CACHE_NAME = 'streack-web-shell-v1';
const SCOPE = self.registration.scope;

const SHELL_PATHS = [
  './',
  './index.html',
  './about.html',
  './app.css',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

function shellUrls() {
  return SHELL_PATHS.map((path) => new URL(path, SCOPE).href);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        shellUrls().map((url) => {
          return fetch(new Request(url, { cache: 'no-cache' }))
            .then((response) => {
              if (response && response.ok && (response.type === 'basic' || response.type === 'default')) {
                return cache.put(url, response.clone());
              }
              return undefined;
            })
            .catch(() => undefined);
        })
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(networkFirst(request));
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    // 在线优先：绕过 HTTP 缓存取最新资源，同时刷新 Cache Storage
    const networkRequest = request.mode === 'navigate'
      ? request
      : new Request(request, { cache: 'no-cache' });
    const response = await fetch(networkRequest);
    if (response && response.ok && (response.type === 'basic' || response.type === 'default')) {
      cache.put(request, response.clone()).catch(() => undefined);
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) {
      return cached;
    }
    // 根路径导航（./）回退到已缓存的 index.html
    if (request.mode === 'navigate') {
      const indexUrl = new URL('./index.html', SCOPE).href;
      if (request.url === SCOPE || request.url === new URL('./', SCOPE).href) {
        const fallback = await cache.match(indexUrl);
        if (fallback) return fallback;
      }
    }
    throw error;
  }
}
