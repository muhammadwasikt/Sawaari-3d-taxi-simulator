#!/usr/bin/env node
/**
 * The page at the root and the game at /play. A new visitor reads without loading a line of the game; somebody who
 * played the version before finds their money again, online and offline; an installed game and old links go straight
 * to the game with everything that stood in the address, and nobody goes round in circles.
 *
 * Usage: node scripts/check-home.mjs <folder of the new build> <folder of a build from before the page>
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const [newDir, oldDir] = process.argv.slice(2).map((v) => path.resolve(v));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain' };
let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', name, typeof more === 'string' ? more : JSON.stringify(more));
};
async function site(dir) {
  const s = { dir, asked: [] };
  const server = http.createServer((q, r) => {
    const name = decodeURIComponent(q.url.split('?')[0]);
    s.asked.push(name);
    let file = path.join(s.dir, name === '/' ? 'index.html' : name === '/play' ? 'play.html' : name);
    let status = 200;
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) [status, file] = [404, path.join(s.dir, '404.html')];
    const body = fs.readFileSync(file);
    const etag = `"${createHash('md5').update(body).digest('hex')}"`;
    if (status === 200 && q.headers['if-none-match'] === etag) return r.writeHead(304).end();
    const range = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
    const head = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', etag, 'cache-control': /^\/assets\/[^/]+$/.test(name) ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate' };
    if (range) {
      const [from, to] = [Number(range[1]), range[2] ? Number(range[2]) : body.length - 1];
      return r.writeHead(206, { ...head, 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${body.length}` }).end(body.subarray(from, to + 1));
    }
    r.writeHead(status, head).end(body);
  });
  await new Promise((done) => server.listen(0, done));
  return Object.assign(s, { url: `http://localhost:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } });
}
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 960, height: 540 }, ...options });
  const tags = [];
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => { tags.push(r.request().url()); return r.abort(); });
  return Object.assign(context, { tags });
}
const until = async (page, question, ms, arg) => {
  for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(500)) if (await page.evaluate(question, arg).catch(() => false)) return true;
  return false;
};
const menu = (page, ms = 90000) => page.waitForFunction(() => document.body.dataset.state === 'title' && document.getElementById('loader')?.hidden, null, { timeout: ms }).then(() => true, () => false);
const isLanding = (page) => page.evaluate(() => Boolean(document.querySelector('.hero')) && !document.querySelector('#canvas-mount'));
const words = (page) => page.evaluate(() => [...document.querySelectorAll('[data-play]')].map((a) => a.textContent));
const money = (page) => page.waitForFunction(() => /\$4,321/.test(document.querySelector('.title-hud')?.textContent ?? ''), null, { timeout: 15000 }).then(() => true, () => false);

{ // ---- Somebody new, on a phone and on a computer
  const s = await site(newDir);
  for (const [name, options] of [['phone', { ...devices['Pixel 5'] }], ['computer', {}]]) {
    s.asked.length = 0;
    const context = await open(options);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${s.url}/?utm_source=x&gclid=1`);
    await page.waitForTimeout(3500);
    const game = s.asked.filter((f) => /\.(js|wasm|glb|json)$/.test(f));
    const film = s.asked.filter((f) => f.endsWith('.mp4'));
    check(`${name}: the page loads nothing of the game`, (await isLanding(page)) && !game.length && !errors.length, { game, errors });
    check(`${name}: one film, the right one, and it runs without sound`, new Set(film).size === 1 && film[0].includes('phone') === (name === 'phone') && (await page.evaluate(() => { const v = document.querySelector('video'); return v.muted && !v.paused && v.currentTime > 0; })), [...new Set(film)]);
    await page.evaluate(() => scrollTo(0, 2500));
    await page.waitForTimeout(600);
    const away = await page.evaluate(() => ({ still: document.querySelector('video').paused, bar: getComputedStyle(document.querySelector('.play-bar')).display !== 'none' && document.querySelector('.play-bar').classList.contains('on'), wide: document.documentElement.scrollWidth <= innerWidth }));
    check(`${name}: out of sight the film stops, nothing sticks out`, away.still && away.wide && away.bar === (name === 'phone'), away);
    check(`${name}: "Play now" for somebody new`, (await words(page)).every((w) => w === 'Play now'));
    await page.evaluate(() => scrollTo(0, 0));
    await page.click('.hero .play');
    const starts = await menu(page);
    check(`${name}: the button leads to the menu of the game`, starts && new URL(page.url()).pathname === '/play', page.url().replace(s.url, ''));
    check(`${name}: Tag Manager on both pages`, context.tags.length === 2, `${context.tags.length} times`);
    await page.goBack();
    await page.waitForTimeout(800);
    check(`${name}: back leads to the page and stays there`, new URL(page.url()).pathname === '/' && (await isLanding(page)));
    await context.close();
  }
  const saver = await open({ reducedMotion: 'reduce' });
  const quiet = await saver.newPage();
  s.asked.length = 0;
  await quiet.goto(s.url);
  await quiet.waitForTimeout(2500);
  check('no film for those who want no motion', !s.asked.some((f) => f.endsWith('.mp4')));
  await saver.close();
  const nothing = await open({ javaScriptEnabled: false });
  const plain = await nothing.newPage();
  await plain.goto(s.url);
  const text = await plain.locator('main').innerText();
  check('all texts are there without scripts', ['Why I made this game', 'Accept a ride', 'You keep', 'Muhammad Wasi Imran Khatri'].every((w) => text.includes(w)));
  await nothing.close();
  // ---- Addresses that were always meant for the game
  const context = await open();
  for (const address of ['/?city=cairo_nile&fps=1#x', '/?look=hd', '/?debug=1&utm_source=a']) {
    const page = await context.newPage();
    const went = [];
    page.on('framenavigated', (f) => f === page.mainFrame() && went.push(f.url().replace(s.url, '')));
    await page.goto(s.url + address, { waitUntil: 'commit' }).catch(() => {});
    await page.waitForTimeout(3000);
    check(`${address} goes on to the game, once`, page.url() === `${s.url}/play${address.slice(1)}` && went.length <= 2, went);
    await page.close();
  }
  await context.close();
  s.close();
}

{ // ---- Somebody who played the version before
  const s = await site(oldDir);
  const context = await open();
  const old = await context.newPage();
  await old.goto(`${s.url}/`);
  if (!(await menu(old))) throw new Error('the old version does not start');
  const stored = () => until(old, async () => { const c = await caches.open('sawari-files-v3'); const n = (await c.keys()).length; const same = window.__n === n; window.__n = n; return n > 90 && same; }, 90000);
  check('the old version is stored', await stored());
  await old.evaluate(() => new Promise((done, fail) => {
    const open = indexedDB.open('sawari_offline_db');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const move = open.result.transaction('saves', 'readwrite');
      const data = { wallet: 4321, xp: 900, level: 3, totalRidesCompleted: 12, selectedCityId: 'metro_central' };
      move.objectStore('saves').put({ slot: 'primary', data });
      localStorage.setItem('sawari_save_backup_v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('sawari_save_backup_v1') ?? '{}'), ...data }));
      move.oncomplete = () => { open.result.close(); done(); };
    };
  }));
  await old.close();
  s.dir = newDir;

  // The old worker is still in charge, and the connection breaks off right after one look
  const brief = await context.newPage();
  await brief.goto(`${s.url}/`);
  check('they see the new page', await isLanding(brief));
  check('and "Continue playing"', (await words(brief)).every((w) => w === 'Continue playing'), (await words(brief))[0]);
  await context.setOffline(true);
  await brief.goto(`${s.url}/play`, { waitUntil: 'commit' });
  // The old worker knows no /play. Its answer holds a link to the root, where it has the game
  await brief.waitForTimeout(1500);
  const link = brief.locator('a[href="/"]', { hasText: 'To the game' });
  const oneMore = (await link.count()) > 0;
  if (oneMore) await link.click();
  check('without a connection right after that the game still starts, with the money', (await menu(brief)) && (await money(brief)), oneMore ? 'after one more press' : 'at once');
  // Now the new worker has come, but nothing of the new version is stored yet
  await context.setOffline(false);
  await brief.addInitScript(() => navigator.serviceWorker.addEventListener('controllerchange', () => (window.__new = true)));
  await brief.goto(`${s.url}/`);
  const came = await until(brief, () => window.__new === true, 20000);
  await context.setOffline(true);
  await brief.goto(`${s.url}/play`, { waitUntil: 'commit' });
  check('with the new worker, before anything new is stored, it starts at once', (await menu(brief)) && (await money(brief)), came ? '' : 'the worker had come before');
  await context.setOffline(false);
  await brief.close();

  const page = await context.newPage();
  await page.goto(`${s.url}/`);
  await page.click('.hero .play');
  check('the button leads to the game, and the money is there', (await menu(page)) && (await money(page)));
  const code = /<script type="module"[^>]* src="([^"]+)"/.exec(fs.readFileSync(path.join(newDir, 'play.html'), 'utf8'))[1];
  check('the new version is stored', await until(page, async (code) => { const c = await caches.open('sawari-files-v3'); const names = (await c.keys()).map((r) => r.url); const n = names.length; const same = window.__n === n; window.__n = n; return same && Boolean(await c.match(code)) && names.some((u) => u.includes('/play.html')) && names.some((u) => u.includes('/index.html')); }, 100000, code));
  await context.setOffline(true);
  await page.goto(`${s.url}/`, { waitUntil: 'commit' });
  await page.waitForTimeout(1000);
  check('offline: the page at the root', await isLanding(page));
  await page.goto(`${s.url}/play`, { waitUntil: 'commit' });
  check('offline: the game, with the money', (await menu(page)) && (await money(page)));
  await page.goto(`${s.url}/?city=tokyo_shibuya`, { waitUntil: 'commit' }).catch(() => {});
  check('offline: an old link with a city', (await menu(page)) && page.url() === `${s.url}/play?city=tokyo_shibuya`, page.url().replace(s.url, ''));
  await page.close();

  // The installed game: its first address was the root, and it stands alone
  const app = await context.newPage();
  await app.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => (/display-mode: standalone/.test(q) ? { ...real(q), matches: true, media: q, addEventListener() {}, removeEventListener() {} } : real(q));
  });
  for (const offline of [true, false]) {
    await context.setOffline(offline);
    await app.goto(`${s.url}/`, { waitUntil: 'commit' }).catch(() => {});
    check(`the installed game opens the game${offline ? ' offline' : ''}, not the page`, (await menu(app)) && new URL(app.url()).pathname === '/play' && (await money(app)));
  }
  const manifest = await app.evaluate(async () => (await fetch('/manifest.webmanifest')).json());
  check('it stays the same app', manifest.id === '/' && manifest.start_url === '/play' && manifest.scope === '/');
  await context.close();
  s.close();
}
await browser.close();
console.log(bad ? `${bad} FAILED` : 'The page and the game find each other.');
process.exit(bad ? 1 : 0);
