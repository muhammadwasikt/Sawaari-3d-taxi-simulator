#!/usr/bin/env node
/**
 * How long until the menu can be used and until the first driven picture, on an imitated phone.
 *
 * Usage: node scripts/check-loading.mjs <folder of a build> [cases] [visits]
 *   cases: Mbit/s x how many times slower the processor, e.g. 40x1,9x4,3x1 (default)
 * Serves the folder itself, compressed and with the headers of vercel.json, because both matter here.
 * Without a graphics card the pictures are drawn by the processor, so the times are good for
 * comparing two builds on one machine and say little about a real phone.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , folder, cases = '40x1,9x4,3x1', visits = '2'] = process.argv;
const root = path.resolve(folder);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.txt': 'text/plain' };
const rules = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).headers.map((h) => [new RegExp(`^${h.source}$`), h.headers.find((x) => x.key === 'Cache-Control')?.value]);
const ready = new Map();
const server = http.createServer((q, r) => {
  const p = decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html').replace(/^\/play$/, '/play.html');
  const file = path.join(root, p);
  if (!file.startsWith(root) || !fs.existsSync(file)) return r.writeHead(404).end();
  if (!ready.has(p)) {
    const raw = fs.readFileSync(file);
    const ext = path.extname(p);
    const zip = /js|css|html|json|wasm|webmanifest|txt|glb/.test(ext);
    ready.set(p, { body: zip ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : raw, zip, type: types[ext] ?? 'application/octet-stream', tag: `"${crypto.createHash('md5').update(raw).digest('hex')}"` });
  }
  const { body, zip, type, tag } = ready.get(p);
  const cache = rules.filter(([re, v]) => v && re.test(p)).at(-1)?.[1] ?? 'public, max-age=0, must-revalidate';
  const head = { 'content-type': type, 'cache-control': cache, etag: tag, ...(zip ? { 'content-encoding': 'br' } : {}) };
  if (q.headers['if-none-match'] === tag) return r.writeHead(304, head).end();
  r.writeHead(200, head).end(body);
}).listen(0);
await new Promise((done) => server.on('listening', done));
const url = `http://localhost:${server.address().port}/${fs.existsSync(path.join(root, 'play.html')) ? 'play' : ''}`;

const watch = () => {
  window.__blocks = [];
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__blocks.push([Math.round(e.startTime), Math.round(e.duration)]))).observe({ type: 'longtask', buffered: true });
  const look = () => {
    const play = document.querySelector('.title-play');
    const r = play?.getBoundingClientRect();
    // Usable means: a finger would hit it
    if (!window.__menu && r?.width && play.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) window.__menu = Math.round(performance.now());
    if (window.__menu) return;
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
};
console.log('| Connection, processor | Visit | Menu usable | Drive pressed at once: first picture | City behind the menu | Longest block after the menu | Blocked in all | Loaded |\n| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const one of cases.split(',')) {
  const [mbit, slower] = one.split('x').map(Number);
  // Two browsers: one waits in the menu, the other presses Drive as soon as it can
  const rows = await Promise.all([false, true].map(async (press) => {
    if (press) await new Promise((r) => setTimeout(r, 0));
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const context = await browser.newContext({ viewport: { width: 825, height: 360 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
    await context.addInitScript(pretendGpu, {});
    await context.addInitScript(watch);
    const out = [];
    for (let visit = 1; visit <= Number(visits); visit++) {
      const page = await context.newPage();
      page.on('pageerror', (e) => console.error('PAGE ERROR', e.message));
      const cdp = await context.newCDPSession(page);
      let bytes = 0;
      await cdp.send('Network.enable');
      cdp.on('Network.dataReceived', (e) => (bytes += e.encodedDataLength));
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: (mbit * 1e6) / 8, uploadThroughput: 1e6 });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: slower });
      await page.goto(url, { waitUntil: 'commit' });
      await page.waitForFunction(() => window.__menu, null, { timeout: 170000 });
      if (press) await page.locator('.title-play').tap({ noWaitAfter: true, timeout: 60000 });
      await page.waitForFunction((s) => document.body.dataset.state === s && document.getElementById('loader').hidden, press ? 'playing' : 'title', { timeout: 170000, polling: 100 });
      out.push(await page.evaluate((loaded) => {
        const after = window.__blocks.filter(([t, d]) => t + d > window.__menu);
        return { menu: window.__menu, end: Math.round(performance.now()), longest: Math.max(0, ...after.map((b) => b[1])), blocked: window.__blocks.reduce((s, b) => s + b[1], 0), loaded, all: window.__blocks };
      }, bytes));
      if (process.env.BLOCKS && !press) console.error(one, visit, JSON.stringify(out.at(-1).all.filter((b) => b[1] > 100)));
      // What the first visit stores for later has to arrive before the second one
      if (visit < Number(visits)) {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
        await page.evaluate(() => navigator.serviceWorker?.ready);
        await page.waitForTimeout(4000);
      }
      await page.close();
    }
    await browser.close();
    return out;
  }));
  const s = (ms) => `${(ms / 1000).toFixed(1)} s`;
  rows[0].forEach((w, i) => console.log(`| ${mbit} Mbit/s, ${slower === 1 ? 'full speed' : `${slower} times slower`} | ${i ? 'second' : 'first'} | ${s(w.menu)} | ${s(rows[1][i].end)} | ${s(w.end)} | ${w.longest} ms | ${s(w.blocked)} | ${(w.loaded / 1e6).toFixed(1)} MB |`));
}
server.close();
