// Keeps FreeFrame on the device so the installed web app (iPhone, iPad, Android, computers) opens
// without a connection. Files come from the device at once; a fresh copy is fetched in the
// background and used from the next start.
const CACHE = 'freeframe-v3';
const FILES = [
  './', 'index.html', 'app.js', 'styles.css', 'gif.js', 'video.js', 'README.md', 'manifest.webmanifest',
  'desktop/icon.png', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'docs/manual/overview.png', 'docs/manual/timeline.png', 'docs/manual/properties.png', 'docs/manual/library.png', 'docs/manual/lipsync.png', 'docs/manual/export.png', 'docs/manual/simple.png', 'docs/manual/home.png', 'docs/manual/brushpanel.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req, { ignoreSearch: true });
    const fresh = fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => null);
    if (hit) { e.waitUntil(fresh); return hit; }
    return (await fresh) || new Response('Offline, and this file was not saved on the device yet.', { status: 503 });
  }));
});
