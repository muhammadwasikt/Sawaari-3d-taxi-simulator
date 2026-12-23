/*
 * The service worker. Three promises:
 *  - A page always comes from the network when there is one, so nobody is kept on an old version.
 *  - It takes over at once and installs nothing beforehand. The game asks it to store the rest
 *    when it is not busy.
 *  - It never answers one page with another: a guide is a guide or, without a connection, a word about that.
 */
/** @type {{ url: string, revision: string | null }[]} */
const FILES = self.__WB_MANIFEST;
const FILE_CACHE = 'sawari-files-v3';
const NOTES = 'sawari-worker-notes';
const EXTRA = 'sawari-extra-v3';
/** So long a page may take before the stored copy is shown. */
const PAGE_MS = 4000;
const STARTED = Date.now();

const { origin } = self.location;
/** Address → the name it is stored under. A file without a hash in its name gets its revision added. */
const stored = new Map(FILES.map(({ url, revision }) => {
  const { pathname } = new URL(url, origin);
  return [pathname, revision ? `${pathname}?v=${revision}` : pathname];
}));
const isHome = (pathname) => pathname === '/' || pathname === '/index.html';
/** The stores of the versions before this kind of worker. */
const isOldCache = (name) => name.startsWith('workbox-precache');

async function note(name, value) {
  const cache = await caches.open(NOTES);
  if (value === undefined) return (await cache.match(`/${name}`))?.json();
  await cache.put(`/${name}`, new Response(JSON.stringify(value)));
  return value;
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const fromOld = (await caches.keys()).some(isOldCache) && !(await note('moved'));
    if (!fromOld) return;
    const windows = await self.clients.matchAll({ type: 'window' });
    await note('moved', { left: windows.map((w) => w.id) });
    // Not waited for: a page that loads waits for this worker, and would never come
    setTimeout(() => void bringOver(windows), 0);
  })());
});

/** Windows that still show the old version. It cannot be asked whether a ride is going on. */
async function bringOver(windows) {
  const home = windows.filter((w) => isHome(new URL(w.url).pathname));
  for (const w of windows) {
    // The old version put the game under every address; a guide is never a ride
    const lost = !home.includes(w);
    // Opening this one window is what brought the new worker, so it has only just been opened
    const fresh = windows.length === 1 && w.visibilityState === 'visible' && Date.now() - STARTED < 15000;
    if (lost || fresh) await w.navigate(w.url).catch(() => {});
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== origin || request.headers.has('range')) return;
  const { pathname } = url;
  if (request.mode === 'navigate' || pathname.endsWith('.html')) event.respondWith(page(request, pathname));
  else if (/^\/assets\/(site|feedback)\//.test(pathname)) event.respondWith(extra(request));
  else if (stored.has(pathname)) event.respondWith(file(request, pathname, event));
  else if (pathname.startsWith('/assets/')) event.respondWith(unknown(request));
});

const kept = async (pathname) => {
  const name = stored.get(isHome(pathname) ? '/index.html' : pathname);
  return name ? (await caches.open(FILE_CACHE)).match(name) : undefined;
};

async function page(request, pathname) {
  const network = fetch(request);
  network.catch(() => {});
  let timer;
  const late = new Promise((done) => (timer = setTimeout(done, PAGE_MS)));
  try {
    const first = await Promise.race([network, late]);
    if (first) return first;
    return (await kept(pathname)) ?? (await network);
  } catch {
    return (await kept(pathname)) ?? new Response(
      '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>No connection</title><body style="background:#0b0d11;color:#f4f1ea;font:18px/1.6 system-ui;padding:10vh 8vw"><h1>No connection</h1><p>This page is not stored on your device. <a style="color:#ffc14a" href="/">To the game</a></p>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  } finally {
    clearTimeout(timer);
  }
}

/** A window that still runs the old version needs the files that version was built with. */
async function forOldWindow(request, clientId) {
  if (!clientId || !(await note('moved'))?.left.includes(clientId)) return undefined;
  for (const name of (await caches.keys()).filter(isOldCache)) {
    const hit = await (await caches.open(name)).match(request, { ignoreSearch: true });
    if (hit) return hit;
  }
  return undefined;
}

async function file(request, pathname, event) {
  const old = await forOldWindow(request, event.clientId);
  if (old) return old;
  const cache = await caches.open(FILE_CACHE);
  const name = stored.get(pathname);
  const hit = await cache.match(name);
  if (hit) return hit;
  const answer = await fetch(request);
  if (answer.ok && answer.status === 200) event.waitUntil(cache.put(name, answer.clone()).catch(() => {}));
  return answer;
}

/** Files of another version: of an old window from its store, of a newer one from the network. */
async function unknown(request) {
  const here = await caches.match(request, { ignoreSearch: true });
  return here ?? fetch(request);
}

/** Pictures of the guides and the feedback form, once somebody has looked at them. */
async function extra(request) {
  const cache = await caches.open(EXTRA);
  const hit = await cache.match(request);
  if (hit) return hit;
  const answer = await fetch(request);
  if (answer.status === 200) {
    await cache.put(request, answer.clone()).catch(() => {});
    const names = await cache.keys();
    for (const name of names.slice(0, Math.max(0, names.length - 80))) await cache.delete(name);
  }
  return answer;
}

let storing = null;
/** Everything for playing offline. What an earlier version already stored unchanged is not loaded again. */
function store() {
  storing ??= (async () => {
    const cache = await caches.open(FILE_CACHE);
    const have = new Set((await cache.keys()).map((r) => r.url.slice(origin.length)));
    const todo = [...stored].filter(([, name]) => !have.has(name));
    let failed = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let next = todo.shift(); next; next = todo.shift()) {
        const [pathname, name] = next;
        try {
          const answer = await fetch(pathname, { cache: 'no-cache' });
          if (!answer.ok) throw new Error(String(answer.status));
          await cache.put(name, answer);
        } catch {
          failed++;
        }
      }
    }));
    return failed === 0;
  })().finally(() => (storing = null));
  return storing;
}

/** What earlier versions left behind, once no window of theirs is open. */
async function tidy() {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (windows.length > 1) return;
  const cache = await caches.open(FILE_CACHE);
  const wanted = new Set(stored.values());
  for (const request of await cache.keys()) if (!wanted.has(request.url.slice(origin.length))) await cache.delete(request);
  for (const name of await caches.keys()) if (isOldCache(name) || ['sawari-guide-pictures', 'sawari-on-demand-code'].includes(name)) await caches.delete(name);
}

self.addEventListener('message', (event) => {
  const { type, code } = event.data ?? {};
  // The button of the versions before
  if (type === 'SKIP_WAITING') return self.skipWaiting();
  if (type !== 'store') return undefined;
  /** Is the window that asks of the same version as this worker? */
  const current = stored.has(code);
  event.waitUntil((async () => {
    const done = await store().catch(() => false);
    if (done && current) await tidy();
    event.ports[0]?.postMessage({ done, current });
  })());
  return undefined;
});
