const CACHE_NAME = 'music-stream-pwa-v1';

const CORE_ASSETS = [
  '/',
  '/css/style.css',
  '/js/player.js',
  '/js/api-client.js',
  '/js/playback-sync.js',
  '/js/progress-bar.js',
  '/icon.svg',
  '/manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // Add all static core assets to the cache during SW installation
      return cache.addAll(CORE_ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  // Clean up old caches
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) {
            return caches.delete(cache);
          }
        })
      );
    })
  );
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  
  // NEVER cache the audio stream or the dynamic playback state API
  const isDynamicAPI = url.pathname.startsWith('/stream') || 
                       url.pathname.startsWith('/playback-state') || 
                       url.pathname.startsWith('/current-track') ||
                       url.pathname.startsWith('/health');

  if (isDynamicAPI) {
    // Just pass these requests straight through to the network
    return;
  }

  // Network-first approach for all other files to ensure the UI is always up to date
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        // Clone the response so we can both store it in cache and return it to the browser
        const clonedResponse = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, clonedResponse);
        });
        return networkResponse;
      })
      .catch(() => {
        // If network fails (offline), fall back to the cache
        return caches.match(event.request);
      })
  );
});