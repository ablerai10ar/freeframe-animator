// Keeps the app on the device so the installed web app (iPhone, iPad, Android, computers) opens
// without a connection. When online, each file is fetched fresh first, so a new version shows as
// soon as the app opens; the saved copy is used when offline or when the connection is too slow
// (4 s), and every fresh copy replaces it.
const CACHE = 'freeframe-v4';
const FILES = [
  './', 'index.html', 'app.js', 'styles.css', 'gif.js', 'video.js', 'README.md', 'privacy.html', 'manifest.webmanifest',
  'desktop/icon.png', 'icons/logo.svg', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'docs/manual/overview.png', 'docs/manual/timeline.png', 'docs/manual/properties.png', 'docs/manual/library.png', 'docs/manual/lipsync.png', 'docs/manual/export.png', 'docs/manual/simple.png', 'docs/manual/home.png', 'docs/manual/brushpanel.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    // 'no-cache' asks the server whether the file changed (cheap when it didn't) instead of using
    // the browser's own copy, which GitHub Pages lets go stale for 10 minutes.
    const fresh = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(res => {
      if (res.ok) c.put(req, res.clone());
      return res;
    }).catch(() => null);
    const hit = await c.match(req, { ignoreSearch: true });
    if (!hit) return (await fresh) || new Response('Offline, and this file was not saved on the device yet.', { status: 503 });
    const res = await Promise.race([fresh, new Promise(r => setTimeout(() => r(null), 4000))]);
    if (res && res.ok) return res;
    e.waitUntil(fresh); // keep it when it arrives
    return hit;
  }));
});
