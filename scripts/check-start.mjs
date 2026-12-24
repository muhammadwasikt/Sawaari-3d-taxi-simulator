#!/usr/bin/env node
/**
 * Records the way from the first paint to the menu: one screen, one picture, a bar that only
 * goes forward. First visit, second visit, offline, and a phone held upright.
 *
 * Usage: node scripts/check-start.mjs <url of a running build> [folder for the film strip] [CPU slowdown]
 * Needs playwright.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, shots, slow = '4'] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0;
const check = (what, ok, detail = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${detail}`);
};
const browser = await chromium.launch();
async function visit(name, context, { offline = false, width = 825, height = 360 } = {}) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => {
    window.__film = { bars: [], art: new Set(), logos: new Set(), headings: new Set(), t0: performance.now() };
    const look = () => {
      const f = window.__film;
      const l = document.getElementById('loader');
      const bar = l?.querySelector('.ld-bar i');
      if (l && bar && !l.hidden) {
        f.bars.push([Math.round(performance.now()), +new DOMMatrixReadOnly(getComputedStyle(bar).transform).a.toFixed(3), l.querySelector('.ld-step').textContent, +getComputedStyle(l).opacity]);
        f.art.add(l.querySelector('.ld-art').currentSrc.split('/').pop());
        const r = l.querySelector('.ld-logo').getBoundingClientRect();
        if (r.width > 5) f.logos.add(`${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(slow) });
  if (!offline) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 120, downloadThroughput: 600000, uploadThroughput: 300000 });
  await context.setOffline(offline);
  const going = page.goto(url, { waitUntil: 'commit' });
  const began = Date.now();
  await going;
  const film = [];
  for (let i = 0; i < 60; i++) {
    const state = await page.evaluate(() => [document.body?.dataset.state, document.getElementById('loader')?.hidden]).catch(() => []);
    if (shots) {
      const file = `${shots}/${name}-${String(film.length).padStart(2, '0')}.jpg`;
      await page.screenshot({ path: file, type: 'jpeg', quality: 70 }).then(() => film.push([Date.now() - began, file])).catch(() => {});
    }
    if (state[0] === 'title' && state[1]) break;
    await page.waitForTimeout(shots ? 350 : 700);
  }
  await page.waitForFunction(() => document.body.dataset.state === 'title' && document.getElementById('loader').hidden, null, { timeout: 90000 });
  const r = await page.evaluate(() => ({ bars: window.__film.bars, art: [...window.__film.art], logos: [...window.__film.logos], marks: window.__sawariLoader?.marks }));
  let back = 0;
  let still = 0;
  let since = r.bars[0]?.[0] ?? 0;
  for (let i = 1; i < r.bars.length; i++) {
    if (r.bars[i][1] < r.bars[i - 1][1] - 0.004) back++;
    if (r.bars[i][1] > r.bars[i - 1][1]) since = r.bars[i][0];
    still = Math.max(still, r.bars[i][0] - since);
  }
  const parts = r.marks.map(([what, at], i) => `${what} ${((r.marks[i + 1]?.[1] ?? at) - at) / 1000}s`).join(', ');
  check(name, r.art.filter(Boolean).length <= 1 && r.logos.length <= 1 && back === 0, `${(r.marks.at(-1)[1] / 1000).toFixed(1)} s to the city behind the menu; pictures ${r.art.filter(Boolean).join()}, places of the logo ${r.logos.join(' | ')}, bar went back ${back} times, longest stand ${(still / 1000).toFixed(1)} s; ${parts}`);
  await page.close();
  return film;
}
const context = await browser.newContext({ deviceScaleFactor: 2, hasTouch: true, isMobile: true });
await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
await visit('first visit', context);
const warm = await context.newPage();
await warm.goto(url);
await warm.evaluate(() => navigator.serviceWorker.ready);
await warm.waitForTimeout(6000);
await warm.close();
await visit('second visit', context);
await visit('offline', context, { offline: true });
await context.close();
const upright = await browser.newContext({ deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
await upright.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
await visit('phone upright', upright, { width: 390, height: 800 });
await upright.close();

// The words fit on every size, also for somebody who had chosen another language before; the models never arrive, so the screen stays
await Promise.all(['en', 'ar'].map(async (language) => {
  const context = await browser.newContext({ serviceWorkers: 'block', hasTouch: true, isMobile: true });
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await context.route(/\.wasm|\.glb|\.json/, () => {});
  await context.addInitScript((l) => localStorage.setItem('sawari_settings_v1', JSON.stringify({ language: l })), language);
  const faults = [];
  // Once before any code is there, with the introduction; once after Drive was pressed too early, without it
  for (const early of [true, false]) {
  const page = await context.newPage();
  if (early) await page.route(/assets\/index-[^/]*\.js/, () => {});
  await page.goto(url, { waitUntil: 'commit' });
  if (early) await page.waitForSelector('.ld-foot nav a');
  else {
    await page.waitForFunction(() => window.__sawariLoader?.marks.length, null, { timeout: 60000 });
    await page.evaluate(() => window.__sawariLoader.front());
  }
  for (const [width, height] of [[568, 320], [667, 375], [740, 360], [932, 430], [1024, 768], [1920, 1080], [2560, 1080], [360, 740], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    const wrong = await page.evaluate(async () => {
      const l = document.getElementById('loader');
      const out = [];
      const places = new Set();
      for (let tip = 0; tip < 4; tip++) {
        window.__sawariLoader?.nextTip();
        const { width: w, height: h } = { width: l.offsetWidth, height: l.offsetHeight };
        if (l.scrollHeight > h + 1 || l.scrollWidth > w + 1) out.push('overflows');
        const top = l.querySelector('.ld-in').offsetTop;
        places.add(top);
        const foot = l.querySelector('.ld-foot');
        if (top < 4) out.push(`logo at ${top}`);
        if (foot && foot.offsetTop + foot.offsetHeight > h + 1) out.push('footer below the edge');
        for (const s of window.__sawariLoader ? ['.ld-step', '.ld-tip'] : ['.ld-step']) if (!l.querySelector(s).textContent) out.push(`${s} empty`);
      }
      if (places.size > 1) out.push(`moves with the tip: ${[...places]}`);
      return out;
    });
    if (wrong.length) faults.push(`${early ? 'before' : 'after'} ${width}x${height}: ${[...new Set(wrong)].join(', ')}`);
  }
  await page.close();
  }
  check(`words fit, saved language ${language}`, faults.length === 0, faults.join('; '));
  await context.close();
}));
await browser.close();
process.exit(bad ? 1 : 0);
