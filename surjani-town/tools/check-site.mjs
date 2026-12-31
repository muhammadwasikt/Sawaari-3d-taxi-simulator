// The website: every link, title, size and weight. node tools/check-site.mjs   (after npm run build)
import fs from 'node:fs';
import path from 'node:path';
import { launch, OUT, serve } from './browser.mjs';

const dist = new URL('../dist/', import.meta.url).pathname, bad = [], s = await serve(), browser = await launch();
const pages = ['', ...fs.readdirSync(dist).filter((d) => fs.existsSync(`${dist}${d}/index.html`) && d !== 'play').map((d) => `${d}/`)];
const seen = { title: new Map(), about: new Map() }, linked = new Set(['']);
for (const p of pages) {
  const html = fs.readFileSync(`${dist}${p}index.html`, 'utf8'), title = html.match(/<title>(.*?)<\/title>/)[1], about = html.match(/name="description" content="(.*?)"/)[1];
  for (const [k, v] of [['title', title], ['about', about]]) { if (seen[k].has(v)) bad.push(`${p}: same ${k} as ${seen[k].get(v)}`); seen[k].set(v, p); }
  if (title.length > 65) bad.push(`${p}: title of ${title.length} letters`);
  if (about.length > 160 || about.length < 60) bad.push(`${p}: description of ${about.length} letters`);
  if ((html.match(/<h1/g) ?? []).length !== 1) bad.push(`${p}: not one h1`);
  if (!html.includes('href="/play/"')) bad.push(`${p}: no Play now`);
  if (/undefined|NaN|\{\{/.test(html)) bad.push(`${p}: a gap in the text`);
  for (const m of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)) JSON.parse(m[1]);
  for (const m of html.matchAll(/(?:href|src)="(\/[^"#]*)"/g)) {
    const f = path.join(dist, m[1].endsWith('/') ? `${m[1]}index.html` : m[1]);
    if (!fs.existsSync(f)) bad.push(`${p}: dead link ${m[1]}`);
    if (m[1].endsWith('/')) linked.add(m[1].slice(1));
  }
}
for (const p of pages) if (!linked.has(p)) bad.push(`${p}: nobody links to it`);
fs.mkdirSync(OUT, { recursive: true });
await Promise.all([[320, 568], [390, 844], [844, 390], [1366, 768], [2560, 1300], [391, 844], [360, 640]].map(async ([width, height]) => {
  const c = await browser.newContext({ viewport: { width, height }, javaScriptEnabled: width !== 390 }), page = await c.newPage();
  page.on('console', (m) => { if (m.type() === 'error') bad.push(`${width} console: ${m.text()}`); });
  for (const p of pages) {
    await page.goto(s.url + p);
    if (width === 390) { await page.screenshot({ path: `${OUT}/web-390-${p.replace('/', '') || 'home'}.jpg`, type: 'jpeg', quality: 70, fullPage: p !== '' }); continue; }
    if (!p && (await page.evaluate(() => document.querySelector('.hero .go').getBoundingClientRect().bottom > innerHeight)) && height > 500) bad.push(`${width} home: Play now below the edge`);
    const f = await page.evaluate(() => {
      const out = [], w = document.documentElement.clientWidth;
      for (const h of document.querySelectorAll('h1, h2, .hero p')) { const g = document.createRange(); g.selectNodeContents(h); if (g.getBoundingClientRect().right > w) out.push(`cut off ${h.textContent}`); }
      if (document.documentElement.scrollWidth > w + 1) out.push(`wider than the screen by ${document.documentElement.scrollWidth - w}`);
      for (const a of document.querySelectorAll('header a, summary, footer li a, .go, button')) { const r = a.getBoundingClientRect(); if (r.width && r.height < 43.5) out.push(`small ${a.textContent} ${r.height}`); }
      return out;
    });
    for (const x of f) bad.push(`${width} ${p || 'home'}: ${x}`);
    if ([1366, 320].includes(width) && !p) { // walk down, so that late pictures come
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 90)); } scrollTo({ top: 0, behavior: 'instant' }); });
      await page.waitForTimeout(400);
      for (const x of await page.evaluate(() => [...document.images].filter((i) => !i.complete || !i.naturalWidth).map((i) => i.src))) bad.push(`${width} home: picture missing ${x}`);
      await page.screenshot({ path: `${OUT}/web-${width}-home.jpg`, type: 'jpeg', quality: 75, fullPage: true });
    }
  }
  await c.close();
}));
// Weight and first picture on a slow phone line
const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), page = await c.newPage(), cdp = await c.newCDPSession(page);
await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
let bytes = 0; const asked = [];
cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
page.on('request', (r) => asked.push(new URL(r.url()).pathname));
await page.addInitScript(() => { globalThis.m = { lcp: 0, cls: 0 }; new PerformanceObserver((l) => { for (const e of l.getEntries()) m.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); new PerformanceObserver((l) => { for (const e of l.getEntries()) m.cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
await page.goto(s.url, { waitUntil: 'load' });
await page.waitForTimeout(600);
const m = await page.evaluate(() => globalThis.m), kb = Math.round(bytes / 1024);
console.log(`home on a slow line: largest picture after ${(m.lcp / 1000).toFixed(1)} s, shift ${m.cls.toFixed(3)}, ${kb} KB before the film`);
if (m.lcp > 2500 || m.cls > 0.1 || kb > 1024) bad.push('home: too heavy or unsteady');
if (asked.some((a) => /^\/(packs|textures|play\/assets)/.test(a))) bad.push('home loads files of the game');
await browser.close(); s.stop();
console.log(bad.length ? bad.join('\n') : `site right: ${pages.length} pages`);
process.exit(bad.length ? 1 : 0);
