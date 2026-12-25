/* global __FILES__, URL, caches, fetch, self, setTimeout */
/**
 * Keeps the city on the visitor's own disk, so that coming back needs no download (and works
 * without a connection). Written into the build by cachePlugin.ts, which fills in FILES.
 *
 * Every address in FILES carries a hash of what it holds, so a kept file can never be out of
 * date: a new release has new addresses for what changed, and only those are fetched. The page
 * itself has no hash; it is asked for each time and the kept one only serves when that fails.
 */
const FILES = __FILES__;
const CACHE = 'itahari';
const PAGE = '/';
const PAGE_WAIT = 4000; // ms for the network before the kept page is shown

/** `force-cache`: what the page has just downloaded is taken from the browser, not again. */
async function keep(cache, file) {
  if (await cache.match(file)) return;
  const res = await fetch(file, { cache: 'force-cache' });
  if (res.ok) await cache.put(file, res);
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const left = [...FILES];
      const worker = async () => {
        // One missing file must not cost the others: it is asked for again when it is needed.
        for (let f = left.shift(); f; f = left.shift()) await keep(cache, f).catch(() => {});
      };
      await Promise.all([worker(), worker(), worker()]);
      const page = await fetch(PAGE, { cache: 'no-cache' }).catch(() => null);
      if (page?.ok) await cache.put(PAGE, page);
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const wanted = new Set([PAGE, ...FILES].map((f) => new URL(f, self.location.origin).href));
      for (const req of await cache.keys()) if (!wanted.has(req.url)) await cache.delete(req);
      await self.clients.claim();
    })(),
  );
});

async function page(request) {
  const cache = await caches.open(CACHE);
  const fresh = fetch(request).then(async (res) => {
    if (res.ok) await cache.put(PAGE, res.clone());
    return res;
  });
  const late = new Promise((resolve) => setTimeout(resolve, PAGE_WAIT));
  const first = await Promise.race([fresh.catch(() => null), late]);
  return first ?? (await cache.match(PAGE)) ?? fresh;
}

async function file(request) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(request.url);
  if (kept) return kept;
  const res = await fetch(request);
  if (res.status === 200) await cache.put(request.url, res.clone()).catch(() => {});
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Films are asked for in pieces, which only the browser itself puts together again.
  if (request.destination === 'video' || request.headers.has('range')) return;
  if (request.mode === 'navigate') {
    if (url.pathname === PAGE) event.respondWith(page(request));
  } else if (url.pathname.startsWith('/assets/') || url.searchParams.has('v')) {
    event.respondWith(file(request));
  }
});
