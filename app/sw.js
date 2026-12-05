// Each release gets its own cache. A new release installs completely (every file in
// release.json) before it can take over; if any file fails, the old release stays active.
const RELEASE = '__RELEASE__';
const CACHE = 'ocad-' + RELEASE;
const AUDIO = 'ocad-audio'; // narration files are named by content hash, so they outlive releases

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const res = await fetch('release.json?r=' + RELEASE, { cache: 'reload' });
    const rel = await res.json();
    if (rel.release !== RELEASE) throw new Error('release mismatch');
    const cache = await caches.open(CACHE);
    await cache.addAll(rel.files.map((f) => new Request(f, { cache: 'reload' })));
    await cache.put('release.json', new Response(JSON.stringify(rel), { headers: { 'content-type': 'application/json' } }));
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('ocad-') && k !== CACHE && k !== AUDIO).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/audio/')) {
    event.respondWith((async () => {
      const cache = await caches.open(AUDIO);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok) await cache.put(req, res.clone());
        return res;
      } catch {
        return new Response('', { status: 504 });
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      return (await cache.match('./')) || (await cache.match('index.html')) || fetch(req);
    }
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      return await fetch(req);
    } catch {
      return new Response('', { status: 504 });
    }
  })());
});
