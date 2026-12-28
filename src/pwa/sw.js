/*
 * The service worker. Four promises:
 *  - A page always comes from the network when there is one, so nobody is kept on an old version.
 *  - It takes over at once and installs nothing beforehand. The game asks it to store the rest
 *    when it is not busy.
 *  - It keeps only whole files. One that turns out to be damaged is thrown away and fetched again.
 *  - It never answers one page with another: a guide is a guide or, without a connection, a word about that.
 */
/** `whole`, where it is known, is the size and the SHA-256 of the file as it was built.
 * @type {{ url: string, revision: string | null, whole?: string }[]} */
const FILES = self.__WB_MANIFEST;
const FILE_CACHE = 'sawari-files-v3';
const NOTES = 'sawari-worker-notes';
const EXTRA = 'sawari-extra-v3';
/** So long a page may take before the stored copy is shown. */
const PAGE_MS = 4000;

const { origin } = self.location;
/** Address → the name it is stored under. A file without a hash in its name gets its revision added. */
const stored = new Map(FILES.map(({ url, revision }) => {
  const { pathname } = new URL(url, origin);
  return [pathname, revision ? `${pathname}?v=${revision}` : pathname];
}));
/** Stored name → size and hash. The plugin adds a few icons of its own without them. */
const whole = new Map(FILES.filter((f) => f.whole).map(({ url, whole: w }) => [stored.get(new URL(url, origin).pathname), w.split(':')]));
/** Looked at since the worker was started. */
const seen = new Set();
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Is this all of the file `name`, and nothing else? The hash is asked for where there is time. */
async function isWhole(name, answer, exactly) {
  const [size, hash] = whole.get(name) ?? [];
  if (!size) return true;
  try {
    const body = await answer.arrayBuffer();
    if (body.byteLength !== Number(size)) return false;
    return !exactly || !self.crypto?.subtle || hex(await crypto.subtle.digest('SHA-256', body)) === hash;
  } catch {
    return false;
  }
}

/** Keeps a file, if it is one. What came damaged is asked for once more, past every store on the way. */
async function keep(cache, name, pathname, answer) {
  const good = await isWhole(name, answer.clone(), true);
  if (good) return cache.put(name, answer);
  const again = await fetch(pathname, { cache: 'reload' });
  if (again.status !== 200 || !(await isWhole(name, again.clone(), true))) throw new Error(`${pathname} is damaged`);
  return cache.put(name, again);
}

/** The page at the root is one to read, the game is at /play. Both are stored under the names of their files. */
const FILE_OF = { '/': '/index.html', '/play': '/play.html', '/play/': '/play.html' };
const isHome = (pathname) => pathname in FILE_OF || pathname === '/index.html' || pathname === '/play.html';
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
    // Who is there is written down before anybody is taken over. Requests wait until this is done
    const oldStore = (await caches.keys()).some(isOldCache);
    const moved = await note('moved');
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (oldStore && !moved) {
      // A window without any worker was fetched from the network just now, past the old store
      const followed = new Set((await self.clients.matchAll({ type: 'window' })).map((w) => w.id));
      await note('moved', { left: windows.filter((w) => followed.has(w.id)).map((w) => w.id), mine: windows.filter((w) => !followed.has(w.id)).map((w) => w.id) });
    } else if (oldStore) {
      // The worker before this one already brought new pages
      const { left, mine = [] } = moved;
      await note('moved', { left, mine: [...mine, ...windows.map((w) => w.id).filter((id) => !left.includes(id))] });
    }
    roll = null;
    await self.clients.claim();
    // Not waited for: a page that loads waits for this worker, and would never come
    if (oldStore && !moved) setTimeout(() => void bringOver(windows), 0);
  })());
});

/**
 * Which windows run which version, while files of an old one are still stored: `left` were open
 * when this worker came, `mine` got their page from it. Kept in the notes, because the browser
 * stops and starts a worker as it likes.
 */
let roll = null;
const readRoll = () => (roll ??= (async () => ((await caches.keys()).some(isOldCache) ? { left: [], mine: [], ...(await note('moved')) } : null))().catch(() => null));

async function isMine(id) {
  const r = await readRoll();
  if (!r || !id || r.mine.includes(id)) return;
  r.mine = [...r.mine.slice(-40), id];
  await note('moved', r);
}

/**
 * A window that was still being fetched from the old store when this worker came: it is on
 * neither list. Nobody can have pressed anything there yet, so it starts again, with the new
 * version. Not more than three times in a minute, whatever goes wrong.
 */
async function startAgain(clientId, r) {
  const client = await self.clients.get(clientId);
  if (client?.type !== 'window') return;
  if (r.again?.includes(clientId)) return;
  const lately = (r.at ?? []).filter((t) => Date.now() - t < 60000);
  Object.assign(r, { again: [...(r.again ?? []), clientId], at: [...lately, Date.now()] });
  if (lately.length >= 3) r.mine.push(clientId);
  await note('moved', r);
  if (lately.length < 3) await client.navigate(client.url).catch(() => {});
}

/**
 * Windows of the old version that stand on the address of a guide. The start page is left alone:
 * the game there may just have been told to drive. Its next start comes from the network anyway.
 */
async function bringOver(windows) {
  for (const w of windows) if (!isHome(new URL(w.url).pathname)) await w.navigate(w.url).catch(() => {});
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== origin || request.headers.has('range')) return;
  const { pathname } = url;
  if (request.mode === 'navigate' || pathname.endsWith('.html')) event.respondWith(page(request, pathname, event.resultingClientId));
  else if (/^\/assets\/(site|feedback)\//.test(pathname)) event.respondWith(extra(request));
  else if (stored.has(pathname)) event.respondWith(file(request, pathname, event));
  else if (pathname.startsWith('/assets/')) event.respondWith(unknown(request, event.clientId));
});

const kept = async (pathname) => {
  const file = FILE_OF[pathname] ?? pathname;
  const name = stored.get(file);
  if (!name) return undefined;
  const cache = await caches.open(FILE_CACHE);
  const hit = await cache.match(name);
  if (hit && (await isWhole(name, hit.clone()))) return hit;
  if (!isHome(pathname)) return undefined;
  // This version is not stored yet, but the game of the one before may be: until the 28th of December 2026 it stood at the root
  for (const old of file === '/play.html' ? [file, '/index.html'] : [file]) {
    const before = await cache.match(old, { ignoreSearch: true });
    if (before && (file !== '/play.html' || (await before.clone().text()).includes('id="canvas-mount"'))) return before;
  }
  return undefined;
};

async function page(request, pathname, clientId) {
  // Without storage there is no old version either, and a page comes in any case
  await isMine(clientId).catch(() => {});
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
      '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>No connection</title><body style="background:#0b0d11;color:#f4f1ea;font:18px/1.6 system-ui;padding:10vh 8vw"><h1>No connection</h1><p>This page is not stored on your device. <a style="color:#ffc14a" href="/play">To the game</a></p>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  } finally {
    clearTimeout(timer);
  }
}

/** A window that still runs the old version needs the files that version was built with. */
async function forOldWindow(request, clientId) {
  const r = clientId ? await readRoll() : null;
  if (!r || r.mine.includes(clientId)) return undefined;
  if (!r.left.includes(clientId)) await startAgain(clientId, r);
  if (r.mine.includes(clientId)) return undefined;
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
  if (hit) {
    if (seen.has(name) || (await isWhole(name, hit.clone()))) {
      seen.add(name);
      return hit;
    }
    await cache.delete(name);
  }
  try {
    const answer = await fetch(hit ? new Request(request, { cache: 'reload' }) : request);
    if (answer.status === 200) event.waitUntil(keep(cache, name, pathname, answer.clone()).catch(() => {}));
    if (answer.ok) return answer;
    return (await elsewhere(pathname)) ?? answer;
  } catch (err) {
    const other = await elsewhere(pathname);
    if (other) return other;
    throw err;
  }
}

/** The same file from any store: by its hash, or the copy of an earlier version of this worker's time. */
async function elsewhere(pathname) {
  const hashed = stored.get(pathname) === pathname;
  if (hashed) return caches.match(pathname, { ignoreSearch: true });
  return (await caches.open(FILE_CACHE)).match(pathname, { ignoreSearch: true });
}

/** Files of another version: of an old window from its store, of a newer one from the network. */
async function unknown(request, clientId) {
  const old = await forOldWindow(request, clientId);
  if (old) return old;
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
/** Everything for playing offline, `first` what the game starts with. What an earlier version already stored unchanged is not loaded again. */
function store(first = []) {
  storing ??= (async () => {
    const cache = await caches.open(FILE_CACHE);
    const have = new Set((await cache.keys()).map((r) => r.url.slice(origin.length)));
    // Files that an earlier worker stored, without looking at them: once for each version
    const mark = FILES.map((f) => f.whole ?? f.revision).join();
    const id = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(mark))).slice(0, 16);
    if ((await note('looked')) !== id) {
      for (const name of [...have]) {
        if (!whole.has(name)) continue;
        if (await isWhole(name, await cache.match(name), true)) continue;
        await cache.delete(name);
        have.delete(name);
      }
      await note('looked', id);
    }
    const rank = new Map(first.map((pathname, i) => [pathname, i - first.length]));
    const todo = [...stored].filter(([, name]) => !have.has(name)).sort(([a], [b]) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
    let failed = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let next = todo.shift(); next; next = todo.shift()) {
        const [pathname, name] = next;
        try {
          const answer = await fetch(pathname, { cache: 'no-cache' });
          if (!answer.ok) throw new Error(String(answer.status));
          await keep(cache, name, pathname, answer);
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
  roll = null;
}

self.addEventListener('message', (event) => {
  const { type, code, first } = event.data ?? {};
  // The button of the versions before
  if (type === 'SKIP_WAITING') return self.skipWaiting();
  if (type !== 'store') return undefined;
  /** Is the window that asks of the same version as this worker? */
  const current = stored.has(code);
  event.waitUntil((async () => {
    if (current) await isMine(event.source?.id);
    const done = await store(first).catch(() => false);
    if (done && current) await tidy();
    event.ports[0]?.postMessage({ done, current });
  })());
  return undefined;
});
