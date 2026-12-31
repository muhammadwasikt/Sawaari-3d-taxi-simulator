// The whole game, kept for playing without a network. pwa.ts puts the list of files in: address -> hash of the content.
// A file is kept under its hash, so a new version fetches only what has changed, and a broken download goes on where it stopped.
const FILES = __FILES__;
const STORE = 'surjani-files';
const key = (path) => `${path}?h=${FILES[path]}`;

const tell = async (message) => { for (const c of await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })) c.postMessage(message); };

async function fetchAll() {
  const store = await caches.open(STORE), have = new Set((await store.keys()).map((r) => { const u = new URL(r.url); return u.pathname + u.search; }));
  const missing = Object.keys(FILES).filter((p) => !have.has(key(p)));
  let done = 0;
  const all = missing.length, one = async () => {
    for (let path; (path = missing.shift());) {
      for (let t = 0; ; t++) {
        try {
          const r = await fetch(path, { cache: 'no-cache' });
          if (!r.ok) throw new Error(`${path}: ${r.status}`);
          await store.put(key(path), r);
          break;
        } catch (e) {
          if (t === 3 || e.name === 'QuotaExceededError') throw e;
          await new Promise((ok) => setTimeout(ok, 1000 * 2 ** t));
        }
      }
      tell({ kept: ++done / all });
    }
  };
  await Promise.all([one(), one(), one(), one()]);
}

self.addEventListener('install', (e) => e.waitUntil(fetchAll().catch((err) => { tell({ failed: String(err) }); throw err; })));

// Runs only when no page of the old version is open any more: old and new files never mix
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const store = await caches.open(STORE), wanted = new Set(Object.keys(FILES).map(key));
  for (const r of await store.keys()) { const u = new URL(r.url); if (!wanted.has(u.pathname + u.search)) await store.delete(r); }
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const path = e.request.mode === 'navigate' && (u.pathname === '/play/' || u.pathname === '/play/index.html') ? '/play/' : u.pathname;
  if (!(path in FILES)) return;
  e.respondWith(caches.open(STORE).then((s) => s.match(key(path))).then((r) => r ?? fetch(e.request)));
});
