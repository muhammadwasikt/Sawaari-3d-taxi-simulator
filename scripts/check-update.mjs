#!/usr/bin/env node
/**
 * Somebody who has an earlier version stored comes back after a release. Serves the old and the
 * new build at one address, one after the other, and looks at what appears: on every kind of
 * address, with one tab and with three, quickly and slowly connected, and offline afterwards.
 *
 * Usage: node scripts/check-update.mjs <folder of the new build> <folder of an old build> [more old builds]
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [newDir, ...oldDirs] = process.argv.slice(2).map((v) => path.resolve(v));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const PAGES = { '/play': null, '/city-london.html': 'London taxi game', '/guide.html': 'Taxi game guide', '/privacy.html': 'Privacy policy', '/nothing-here.html': 'does not exist' };
/** The page with the game: at /play since the 28th of December 2026, before that at the root. */
const gameOf = (dir) => path.join(dir, fs.existsSync(path.join(dir, 'play.html')) ? 'play.html' : 'index.html');
const codeOf = (dir) => /<script type="module"[^>]* src="([^"]+)"/.exec(fs.readFileSync(gameOf(dir), 'utf8'))[1];
const newCode = codeOf(newDir);

/** A site whose build can be changed, with the headers that matter here. */
async function site(first) {
  const s = { dir: first };
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.split('?')[0]);
    let file = name === '/play' ? gameOf(s.dir) : path.join(s.dir, name === '/' ? 'index.html' : name);
    let status = 200;
    if (!file.startsWith(s.dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      status = 404;
      file = path.join(s.dir, '404.html');
      if (!fs.existsSync(file)) return res.writeHead(404).end();
    }
    const body = fs.readFileSync(file);
    const etag = `"${createHash('md5').update(body).digest('hex')}"`;
    const head = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', etag, 'cache-control': /^\/assets\/[^/]+$/.test(name) ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate' };
    if (status === 200 && req.headers['if-none-match'] === etag) return res.writeHead(304, head).end();
    res.writeHead(status, head).end(body);
  }).listen(0);
  await new Promise((done) => server.on('listening', done));
  s.url = `http://localhost:${server.address().port}`;
  s.close = () => server.close();
  return s;
}

/** A driver with 4,321 credits, written as the game writes it. */
const save = (page) => page.evaluate(() => new Promise((done, fail) => {
  const open = indexedDB.open('sawari_offline_db');
  open.onerror = () => fail(open.error);
  open.onsuccess = () => {
    const move = open.result.transaction('saves', 'readwrite');
    move.objectStore('saves').put({ slot: 'primary', data: { wallet: 4321, xp: 900, level: 3, totalRidesCompleted: 12, selectedCityId: 'metro_central' } });
    move.oncomplete = () => { open.result.close(); done(); };
  };
}));
/** What the menu shows: New York counts in dollars, one for each credit. */
const hasMoney = (page) => page.waitForFunction(() => /\$4,321/.test(document.querySelector('.title-hud')?.textContent ?? ''), null, { timeout: 15000 }).then(() => true, () => false);

/** Is this the new version of what belongs at the address? */
const isNew = (page, address, timeout) => page.waitForFunction(([word, code]) => (word
  ? document.querySelector('h1')?.textContent.includes(word) && !document.querySelector('#canvas-mount')
  : document.querySelector(`script[src="${code}"]`) && document.querySelector('[data-start=true]')), [PAGES[address], newCode], { timeout, polling: 100 }).then(() => true, () => false);

/** Asks again until the answer is yes. The browser driver's own waiting takes any promise for a yes. */
async function until(page, question, ms, about) {
  for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(700)) {
    if (await page.evaluate(question, about).catch(() => false)) return true;
  }
  return false;
}
/** The old version is in charge and has everything stored. */
const settled = async () => Boolean((await navigator.serviceWorker.getRegistration())?.active?.state === 'activated' && navigator.serviceWorker.controller);

let bad = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
async function visit(oldDir, address, tabs, slow) {
  const s = await site(oldDir);
  const context = await browser.newContext({ viewport: { width: 640, height: 320 } });
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  const out = [];
  try {
    const first = await context.newPage();
    await first.goto(`${s.url}/play`);
    await first.waitForSelector('[data-start=true]', { timeout: 100000 });
    if (!(await until(first, settled, 100000))) throw new Error('the old version never settled');
    await save(first);
    const others = [];
    for (let i = 1; i < tabs; i++) {
      const other = await context.newPage();
      await other.goto(`${s.url}/play`);
      others.push(other);
    }
    if (tabs === 1) await first.close();
    s.dir = newDir;
    const page = await context.newPage();
    if (slow) {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 94000 });
    }
    const began = Date.now();
    await page.goto(s.url + address, { waitUntil: 'commit' });
    const patience = 45000;
    let ok = await isNew(page, address, patience);
    let how = `on the first visit, after ${((Date.now() - began) / 1000).toFixed(1)} s`;
    if (!ok && address === '/play') {
      const took = await until(page, async () => (await caches.keys()).includes('sawari-worker-notes'), 60000);
      const waited = ((Date.now() - began) / 1000).toFixed(1);
      await page.reload({ waitUntil: 'commit' });
      ok = took && (await isNew(page, address, 45000));
      how = `at the next reload; the new worker was there after ${waited} s`;
    }
    out.push([ok, ok ? how : 'STILL THE OLD ONE']);
    if (ok && address === '/play') {
      const icons = await page.evaluate(async () => {
        const { icons, id } = await (await fetch('/manifest.webmanifest', { cache: 'no-cache' })).json();
        const all = [...[...document.querySelectorAll('link[rel$=icon]')].map((l) => l.getAttribute('href')), ...icons.map((i) => i.src)];
        const answers = await Promise.all(all.map((a) => fetch(a).then((r) => r.ok && /image/.test(r.headers.get('content-type')))));
        return id === '/' && all.length > 6 && all.every((a) => /^\/icons\/taxi-\w+-[0-9a-f]{8}\./.test(a)) && answers.every(Boolean);
      });
      out.push([icons, icons ? 'new icons' : 'OLD ICONS']);
    }
    if (address === '/play') {
      const money = await hasMoney(page);
      if (money) out.push([true, 'money there']);
      else {
        // Only slow to appear, or not in the save either?
        const wallet = await page.evaluate(() => new Promise((done) => {
          const open = indexedDB.open('sawari_offline_db');
          open.onerror = () => done('no answer');
          open.onsuccess = () => {
            const ask = open.result.transaction('saves').objectStore('saves').get('primary');
            ask.onerror = () => done('no answer');
            ask.onsuccess = () => { open.result.close(); done(ask.result?.data?.wallet ?? 'nothing'); };
          };
        }));
        out.push([false, `MONEY GONE (in the save: ${wallet}; the page is at "${await page.evaluate(() => document.body.dataset.state)}")`]);
      }
    }
    if (address === '/play' && tabs === 1 && !slow) {
      // Offline, once everything is stored
      const all = await until(page, async ([code, oldCode]) => Boolean(await caches.match(code)) && !(code !== oldCode && (await caches.match(oldCode))) && (await (await caches.open('sawari-files-v3')).keys()).length > 60 && !(await caches.keys()).some((k) => k.startsWith('workbox-precache')), 100000, [newCode, codeOf(oldDir)]);
      if (!all) out.push([false, 'not everything stored, or old files left']);
      s.close();
      await context.setOffline(true);
      await page.goto(`${s.url}/city-london.html`, { waitUntil: 'commit' });
      const guide = await isNew(page, '/city-london.html', 8000);
      await page.goto(`${s.url}/nothing-here.html`, { waitUntil: 'commit' });
      const none = await page.evaluate(() => document.querySelector('h1')?.textContent);
      await page.goto(`${s.url}/play`, { waitUntil: 'commit' });
      const starts = await page.waitForFunction(() => document.body.dataset.state === 'title' && document.getElementById('loader').hidden, null, { timeout: 90000 }).then(() => true, () => false);
      out.push([guide && starts && none === 'No connection', `offline: guide ${guide}, game ${starts}, unknown "${none}"`]);
    }
  } catch (err) {
    out.push([false, err.message.split('\n')[0]]);
  }
  await context.close();
  s.close();
  const ok = out.every(([k]) => k);
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', `${path.basename(oldDir)} ${address} ${tabs} tab${tabs > 1 ? 's' : ''}${slow ? ' slow' : ''}: ${out.map(([, words]) => words).join('; ')}`);
}

const only = process.env.ONLY;
const jobs = oldDirs.flatMap((dir) => [
  ...Object.keys(PAGES).map((address) => [dir, address, 1, false]),
  [dir, '/play', 3, false], [dir, '/city-london.html', 3, false],
  [dir, '/play', 1, true], [dir, '/city-london.html', 1, true],
]).filter((job) => !only || job.slice(1).join() === only);
await Promise.all(Array.from({ length: Number(process.env.JOBS ?? 3) }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await visit(...job);
}));
await browser.close();
console.log(bad ? `${bad} FAILED` : 'Everybody gets the new version.');
process.exit(bad ? 1 : 0);
