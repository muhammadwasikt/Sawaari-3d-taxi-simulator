#!/usr/bin/env node
/**
 * Runs the portal build (npm run build:portal) as a portal does: from a folder below the root,
 * in a frame of a page on another origin; with and without storage and full screen, and without 3D.
 * Usage: node scripts/check-portal.mjs [folder for screenshots]
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { autodrive } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2];
const root = path.resolve('dist-portal');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp' };
const listen = (handler) => new Promise((done) => { const s = http.createServer(handler).listen(0, () => done(s)); });
const missing = [];
const files = await listen((q, r) => {
  const p = decodeURIComponent(q.url.split('?')[0]).replace('/html/12345/', '/').replace(/\/$/, '/index.html');
  const f = path.join(root, p);
  if (!q.url.startsWith('/html/12345/') || !fs.existsSync(f)) {
    missing.push(q.url);
    return r.writeHead(404).end();
  }
  r.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
});
const inside = `http://127.0.0.1:${files.address().port}/html/12345/index.html`;
const portal = await listen((q, r) => r.writeHead(200, { 'content-type': 'text/html' }).end(`<h1>Portal</h1><iframe id="game" width="960" height="540" ${q.url === '/plain' ? '' : 'allow="fullscreen; accelerometer; gyroscope"'} src="${inside}?debug=1"></iframe>`));

let bad = 0;
const check = (name, ok, detail = '') => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', name, detail);
};
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--site-per-process'] });
await Promise.all([['everything allowed', '/', null], ['no storage, no full screen', '/plain', 'storage'], ['no 3D', '/', '3d']].map(async ([name, at, without]) => {
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  const outside = [];
  await context.route((u) => !['localhost', '127.0.0.1'].includes(u.hostname), (r) => { outside.push(r.request().url()); return r.abort(); });
  if (without === 'storage') await context.addInitScript(() => {
    const no = () => { throw new DOMException('Access is denied for this document.', 'SecurityError'); };
    for (const what of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) Object.defineProperty(window, what, { get: no });
  });
  if (without === '3d') await context.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${portal.address().port}${at}`);
  const frame = await (await page.waitForSelector('#game')).contentFrame();
  if (without === '3d') {
    await frame.waitForSelector('#plain-why');
    await page.waitForTimeout(800);
    const r = await frame.evaluate(() => [document.querySelectorAll('h1').length, [...document.images].map((i) => { i.loading = 'eager'; return i.src; }).length, [...document.querySelectorAll('main .links a')].every((a) => a.href.startsWith('https://'))]);
    check(`${name}: a page to read, its links lead to the site`, r[0] === 1 && r[1] >= 4 && r[2], r);
  } else {
    await frame.waitForSelector('.title-play');
    const links = await frame.evaluate(() => [...document.querySelectorAll('.title-foot a')].map((a) => a.href));
    check(`${name}: links lead to the site`, links.length > 10 && links.every((l) => /^https:\/\//.test(l)));
    const [popup] = await Promise.all([context.waitForEvent('page'), frame.locator('.title-foot p a[href*="guide"]').click()]);
    check(`${name}: a guide opens in a new tab, the game stays`, /guide\.html$/.test(popup.url()) || outside.some((u) => /guide\.html$/.test(u)), popup.url());
    await popup.close();
    await frame.locator('.title-play').click();
    await frame.waitForFunction(() => document.body.dataset.state === 'playing' && document.getElementById('loader').hidden, null, { timeout: 90000 });
    await frame.evaluate(autodrive);
    const r = await frame.evaluate(() => {
      const e = window.__sawariEngine;
      const [x, z] = [e.lastPlayerX, e.lastPlayerZ];
      window.__run(1);
      e.acceptDispatchOffer();
      window.__run(6, 11);
      return { real: Boolean(e.currentGeo.map), moved: Math.round(Math.hypot(e.lastPlayerX - x, e.lastPlayerZ - z)), kit: Boolean(e.cityWorld), entries: history.length };
    });
    check(`${name}: drives in the real city`, r.real && r.moved > 15, JSON.stringify(r));
    if (shots) await page.screenshot({ path: `${shots}/portal-${name.replace(/\W+/g, '-')}.png` });
  }
  check(`${name}: nothing of ours counts or advertises`, !outside.some((u) => /googletagmanager|google-analytics|adsbygoogle|doubleclick/.test(u)), outside.filter((u) => !/playsawari/.test(u)).join(' '));
  check(`${name}: no errors`, errors.length === 0, errors.join('; '));
  await context.close();
}));
check('no file is asked for outside the folder', missing.filter((u) => u !== '/favicon.ico').length === 0, missing.join(' '));
await browser.close();
files.close();
portal.close();
process.exit(bad ? 1 : 0);
