const prefix = 'my-dashboard:' + self.registration.scope + ':'
const cacheName = prefix + '5b49f64394412d4b'
const assets = ["index.html", "model.js", "supabase/functions/_shared/model.js", "cloud.js", "integrations.js", "session.js", "storage.js", "view.js", "app.js", "style.css", "icon.svg", "icon-192.png", "icon-512.png", "icon-maskable-192.png", "icon-maskable-512.png", "favicon.png", "apple-touch-icon.png", "manifest.webmanifest"]
self.addEventListener('install', event => {
  if (self.skipWaiting) event.waitUntil(self.skipWaiting())
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets.map(path =>
    new Request(path, { cache: 'reload' })))))
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(prefix) && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return
  const path = url.pathname.slice(new URL(self.registration.scope).pathname.length)
  if (path && !assets.includes(path)) return
  event.respondWith(caches.open(cacheName).then(async cache =>
    (await cache.match(path || 'index.html')) || fetch(event.request)))
})
