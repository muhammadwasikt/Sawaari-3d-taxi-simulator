#!/usr/bin/env node
/**
 * Runs the portal build (npm run build:portal) as a portal does: from a folder below the root,
 * in a frame of a page on another origin; with and without storage and full screen, without 3D, and
 * with Tag Manager answering or blocked. The answer comes from here, nothing is sent to Google.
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

/** In place of the container: it wants storage like a real one, and counts what Analytics may take for another page. */
const tag = () => {
  window.__tag = { runs: (window.__tag?.runs ?? 0) + 1, pages: 0 };
  for (const name of ['pushState', 'replaceState']) {
    const real = history[name];
    history[name] = function (...a) { window.__tag.pages++; return real.apply(this, a); };
  }
  addEventListener('popstate', () => window.__tag.pages++);
  try { localStorage.setItem('_tag', '1'); } catch { /* refused */ }
  // As Analytics does it, once plainly and once with the flags the page asks for
  const { cookie_flags: flags } = [...window.dataLayer].find((d) => d[0] === 'set')?.[1] ?? {};
  try {
    document.cookie = '_plain=1; path=/';
    document.cookie = `_flags=1; path=/; ${flags}`;
    window.__tag.cookies = ['_plain', '_flags'].filter((name) => document.cookie.includes(`${name}=1`));
  } catch { /* refused */ }
};

let bad = 0;
const check = (name, ok, detail = '') => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', name, detail);
};
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--site-per-process'] });
await Promise.all([['everything allowed', '/', null], ['no storage, no full screen', '/plain', 'storage'], ['Tag Manager blocked', '/', 'tag'], ['no 3D', '/', '3d']].map(async ([name, at, without]) => {
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  const outside = [];
  await context.route((u) => !['localhost', '127.0.0.1'].includes(u.hostname), (r) => {
    const address = r.request().url();
    outside.push(address);
    return without !== 'tag' && address.includes('googletagmanager.com/gtm.js') ? r.fulfill({ contentType: 'text/javascript', body: `(${tag})()` }) : r.abort();
  });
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
    const links = await frame.evaluate(() => [...document.querySelectorAll('.title-foot a')].map((a) => a.href)).then((all) => all.filter((l) => !/^https:\/\/(www\.)?(openstreetmap|overturemaps)\.org\//.test(l)));
    check(`${name}: links lead to the site and say where from`, links.length > 10 && links.every((l) => /^https:\/\/[^?]+\.html\?utm_source=itch\.io&utm_medium=referral&utm_campaign=game_page$/.test(l)), links.filter((l) => !l.includes('utm_source')).join(' '));
    await frame.locator('.title-about summary').click();
    const [popup] = await Promise.all([context.waitForEvent('page'), frame.locator('.title-foot a[href*="how-to-play"]').click()]);
    check(`${name}: a guide opens in a new tab, the game stays`, /how-to-play\.html\?utm_/.test(popup.url()) || outside.some((u) => /how-to-play\.html\?utm_/.test(u)), popup.url());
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
      const to = (done) => { window.__sawariTestWarp(); window.__run(25, 0, done); };
      const moved = Math.round(Math.hypot(e.lastPlayerX - x, e.lastPlayerZ - z));
      to(() => e.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF');
      to(() => document.body.dataset.state === 'ride_summary');
      return { bill: document.body.dataset.state === 'ride_summary', real: Boolean(e.currentGeo.map), moved, kit: Boolean(e.cityWorld), entries: history.length };
    });
    check(`${name}: drives in the real city, to the bill`, r.real && r.moved > 15 && r.bill, JSON.stringify(r));
    if (shots) await page.screenshot({ path: `${shots}/portal-${name.replace(/\W+/g, '-')}.png` });
  }
  const asked = outside.filter((u) => /googletagmanager/.test(u));
  check(`${name}: Tag Manager is asked for once`, asked.length === 1 && asked[0].endsWith('/gtm.js?id=GTM-K4N7TS9S'), asked.join(' '));
  const said = await frame.evaluate(() => ({ title: document.title, tag: window.__tag, layer: window.dataLayer.map((d) => d.platform ?? d.event ?? [...d].filter((v) => typeof v === 'string').join(' ')) }));
  check(`${name}: consent first, then the portal's name, then the container; one page`, said.title === 'Sawari 3D Taxi Simulator (itch.io)' && said.layer.slice(0, 4).join() === 'consent default,set,itch.io,gtm.js' && (without === 'tag' ? !said.tag : said.tag.runs === 1 && said.tag.pages === 0), JSON.stringify(said));
  if (said.tag) check(`${name}: a cookie stays in the frame only with the flags`, said.tag.cookies?.join() === '_flags', JSON.stringify(said.tag.cookies));
  check(`${name}: nothing advertises`, !outside.some((u) => /adsbygoogle|doubleclick|googlesyndication/.test(u)), outside.filter((u) => !/playsawari|googletagmanager/.test(u)).join(' '));
  check(`${name}: no errors`, errors.length === 0, errors.join('; '));
  await context.close();
}));
check('no file is asked for outside the folder', missing.filter((u) => u !== '/favicon.ico').length === 0, missing.join(' '));
await browser.close();
files.close();
portal.close();
process.exit(bad ? 1 : 0);
