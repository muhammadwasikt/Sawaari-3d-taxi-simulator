#!/usr/bin/env node
/**
 * A player who has the last version stored opens the game after a release. Serves two builds
 * at one address, one after the other, and checks that every stored file is the new one and
 * that the game starts.
 *
 * Usage: node scripts/check-update.mjs <folder of the old build> <folder of the new build>. Needs playwright.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , oldDir, newDir] = process.argv.map((v) => path.resolve(v));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
let dir = oldDir;
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(req.url.split('?')[0]);
  const file = path.join(dir, name === '/' ? 'index.html' : name);
  if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}).listen(0);
const url = `http://localhost:${server.address().port}/`;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 844, height: 390 } });
await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
const errors = [];
const open = async () => {
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${url}?debug=1`);
  await page.waitForSelector('[data-start=true]', { timeout: 90000 });
  return page;
};
const worker = (page, state) => page.waitForFunction(async (state) => Boolean((await navigator.serviceWorker.getRegistration())?.[state]), state, { timeout: 90000 });

let page = await open();
await worker(page, 'active');
await page.close();
dir = newDir;
page = await open();
await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
await worker(page, 'waiting');
await page.close();
errors.length = 0;
// With the last tab gone the new version takes over
await new Promise((r) => setTimeout(r, 1500));
page = await open();
const stored = await page.evaluate(async () => {
  const out = [];
  for (const name of await caches.keys()) {
    if (!name.includes('precache')) continue;
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      const { pathname } = new URL(request.url);
      const digest = await crypto.subtle.digest('SHA-1', await (await fetch(pathname)).arrayBuffer());
      out.push([pathname, [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')]);
    }
  }
  return out;
});
const { createHash } = await import('node:crypto');
const stale = stored.filter(([name, sum]) => {
  const file = path.join(newDir, name);
  return !fs.existsSync(file) || createHash('sha1').update(fs.readFileSync(file)).digest('hex') !== sum;
});
const running = await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'title', null, { timeout: 60000 }).then(() => true, () => false);
console.log(`${stored.length} stored files, ${stale.length} not from the new build${stale.length ? `: ${stale.map(([n]) => n).slice(0, 8).join(' ')}` : ''}`);
console.log(`game starts: ${running}; errors: ${errors.length ? errors.join(' | ') : 'none'}`);
await browser.close();
server.close();
process.exit(stale.length || errors.length || !running ? 1 : 0);
