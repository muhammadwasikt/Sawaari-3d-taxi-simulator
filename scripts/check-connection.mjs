#!/usr/bin/env node
/**
 * Starts the game over a bad connection: every file of the start fails once, three times or for
 * ever, breaks off in the middle or comes as an error, and the whole connection is gone for 1, 5
 * and 20 seconds at different moments. In the end the taxi must drive. The page for browsers
 * without 3D must never appear, and Drive must not be pressed twice.
 *
 * Usage: node scripts/check-connection.mjs <folder of a build> [part of a scenario's name]
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(process.argv[2]);
const only = process.argv[3] ?? '';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp' };
const FILES = { menu: /assets\/index-[^/]*\.js$/, style: /assets\/index-[^/]*\.css$/, code: /assets\/gameEngine-/, physics: /assets\/physics-/, car: /models\/hatchback\.glb$/, person: /people\/man_a\.glb$/, city: /cities\/tokyo.*\.json$/, photo: /surfaces\/asphalt\.webp$/, kit: /kits\/.*\.glb$/ };

/** What goes wrong. `fault(name, count, ms since the first request)` returns null for a good answer. */
const SCENARIOS = [];
const add = (name, fault, more = {}) => SCENARIOS.push({ name, fault, ...more });
for (const [what, re] of Object.entries(FILES)) {
  add(`${what} fails once`, (file, n) => (re.test(file) && n <= 1 ? 'reset' : null));
  add(`${what} fails three times`, (file, n) => (re.test(file) && n <= 3 ? 'reset' : null), { later: true });
  add(`${what} breaks off, then error 500`, (file, n) => (re.test(file) ? [null, 'cut', '500'][n] ?? null : null), { upright: true });
}
for (const what of ['car', 'person', 'photo', 'kit']) add(`${what} never comes`, (file) => (FILES[what].test(file) ? 'reset' : null));
for (const what of ['menu', 'code', 'physics', 'city']) add(`${what} never comes`, (file) => (FILES[what].test(file) ? 'reset' : null), { waits: true });
for (const long of [1, 5, 20]) for (const at of [0.05, 0.8, 2.5]) {
  add(`nothing for ${long} s after ${at} s`, (_, __, ms) => (ms > at * 1000 && ms < (at + long) * 1000 ? 'reset' : null), { upright: at === 0.8, later: long === 5 });
}
add('phone offline for 8 s', () => null, { offline: 8 });
add('slow 3G', () => null, { slow: true });
add('stored, nothing for 20 s', () => null, { stored: (_, __, ms) => (ms < 20000 ? 'reset' : null) });
add('stored, physics and code fail', () => null, { stored: (file) => (FILES.physics.test(file) || FILES.code.test(file) ? 'reset' : null) });

let bad = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function run({ name, fault, later, upright, waits, offline, slow, stored }) {
  let now = fault;
  let count = new Map();
  let began = 0;
  const server = http.createServer((req, res) => {
    const file = decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html').replace(/^\/play$/, '/play.html');
    const full = path.join(root, file);
    if (!fs.existsSync(full)) return res.writeHead(404).end();
    began ||= Date.now();
    const n = (count.get(file) ?? 0) + 1;
    count.set(file, n);
    // The page itself has arrived, or there would be nothing to look at
    const what = file === '/play.html' && n === 1 ? null : now(file, n, Date.now() - began);
    if (what === 'reset') return res.destroy();
    if (what === '500') return res.writeHead(500).end('error');
    const body = fs.readFileSync(full);
    const head = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'content-length': body.length };
    if (what === 'cut') {
      res.writeHead(200, head);
      return res.write(body.subarray(0, body.length / 2), () => setTimeout(() => res.destroy(), 50));
    }
    return res.writeHead(200, head).end(body);
  });
  await new Promise((done) => server.listen(0, done));
  const url = `http://localhost:${server.address().port}/play`;
  const context = await browser.newContext({ viewport: upright ? { width: 390, height: 844 } : { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await context.addInitScript(() => {
    new MutationObserver(() => {
      if (document.body?.dataset.state === 'plain') sessionStorage.setItem('seen_plain', document.querySelector('.why')?.textContent ?? 'yes');
      if (/weak/.test(document.querySelector('.ld-step')?.textContent ?? '')) sessionStorage.setItem('seen_weak', '1');
    }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  const page = await context.newPage();
  const start = Date.now();
  let presses = 0;
  let result = '';
  let ok = false;
  try {
    if (stored) {
      await page.goto(url);
      for (let i = 0; i < 80; i++) {
        await page.waitForTimeout(700);
        if (await page.evaluate(async () => (await (await caches.open('sawari-files-v3')).keys()).length > 105).catch(() => false)) break;
      }
      now = stored;
      count = new Map();
      began = Date.now();
    }
    if (slow) {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 90000, uploadThroughput: 40000 });
    }
    await page.goto(url, { waitUntil: 'commit' });
    if (offline) {
      await page.waitForTimeout(500);
      await context.setOffline(true);
      setTimeout(() => context.setOffline(false).catch(() => {}), offline * 1000);
    }
    const deadline = Date.now() + (waits ? 14000 : slow ? 110000 : 75000);
    while (Date.now() < deadline) {
      await page.waitForTimeout(300);
      const s = await page.evaluate(() => ({ state: document.body.dataset.state, there: document.getElementById('loader')?.hidden, play: Boolean(document.querySelector('.title-play')), front: !document.getElementById('loader')?.classList.contains('behind') })).catch(() => null);
      if (!s) continue;
      if (s.state === 'plain') break;
      if (!presses && s.play && s.state === 'title' && (!later || s.there || Date.now() - start > 6000)) {
        presses++;
        await page.locator('.title-play').tap({ noWaitAfter: true, timeout: 5000 }).catch(() => presses--);
      }
      if (s.state === 'playing' && s.there) {
        ok = true;
        break;
      }
    }
    const seen = await page.evaluate(() => [sessionStorage.getItem('seen_plain'), sessionStorage.getItem('seen_weak'), document.querySelector('.ld-step')?.textContent]);
    if (waits) ok = !seen[0] && Boolean(seen[1]);
    if (seen[0]) ok = false;
    result = `${ok && !waits ? `drives after ${((Date.now() - start) / 1000).toFixed(0)} s` : `"${seen[2]}"`}${seen[0] ? `, PLAIN PAGE: ${seen[0]}` : ''}${seen[1] ? ', said that it tries again' : ''}`;
  } catch (err) {
    ok = false;
    result = err.message.split('\n')[0];
  }
  await context.close();
  server.close();
  server.closeAllConnections();
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', `${name}${upright ? ', upright' : ''}${later ? ', Drive later' : ''}: ${result}`);
}
const todo = SCENARIOS.filter((s) => s.name.includes(only));
await Promise.all(Array.from({ length: Number(process.env.JOBS ?? 3) }, async () => {
  for (let s = todo.shift(); s; s = todo.shift()) await run(s);
}));
await browser.close();
console.log(bad ? `${bad} FAILED` : 'The game starts over any connection that comes back.');
process.exit(bad ? 1 : 0);
