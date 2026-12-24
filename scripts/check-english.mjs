#!/usr/bin/env node
/**
 * The game speaks English, whatever the browser's language is and whatever an older version
 * saved. Watches every word on the page from the first picture on, in menus and while driving.
 * Shop signs are pictures in the city and keep the language of the place.
 *
 * Usage: node scripts/check-english.mjs <url of a running build>. Needs playwright.
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const jobs = [['ar', 'ur-PK', 'cairo_nile'], ['ja', 'ja-JP', 'tokyo_shibuya'], ['es', 'es-ES', 'metro_central'], ['fr', 'fr-FR', 'london_thames'], ['ja', 'ar-EG', 'cairo_nile'], ['ar', 'en-GB', 'tokyo_shibuya']];
async function look([saved, locale, city]) {
  const context = await browser.newContext({ locale, viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  const page = await context.newPage();
  const fail = (what) => { failed++; console.log(`FAIL saved ${saved}, browser ${locale}, ${city}: ${what}`); };
  page.on('pageerror', (e) => fail(e.message));
  await page.addInitScript(pretendGpu, { graphicsQuality: 'lowest', language: saved, weather: 'rain', timeOfDay: 'night' });
  await page.addInitScript(() => {
    window.__odd = new Set();
    window.__words = 0;
    const read = (root) => {
      const walk = document.createTreeWalker(root, 5);
      for (let n = root; n; n = walk.nextNode()) {
        const words = n.nodeType === 3 ? (n.parentElement?.closest('script, style') ? '' : n.textContent) : ['aria-label', 'title', 'placeholder', 'alt', 'content'].map((a) => n.getAttribute?.(a) ?? '').join(' ');
        if (words.trim()) window.__words++;
        // The people and institutes behind the map data keep their names
        if (/(?!\p{ASCII})[\p{L}\p{Nd}]/u.test(words)) window.__odd.add(words.trim().slice(0, 80));
        if (n.nodeType === 1 && (getComputedStyle(n).direction === 'rtl' || n.dir === 'rtl')) window.__odd.add(`right to left: ${n.className}`);
      }
    };
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach(read);
        else read(m.target);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-label', 'title', 'placeholder', 'alt', 'dir'] });
  });
  await page.goto(`${url}?debug=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'title' && document.getElementById('loader').hidden, null, { timeout: 90000 });
  const kept = await page.evaluate(() => { const s = window.__sawariUi.settings; return [s.weather, s.timeOfDay, s.graphicsQuality, 'language' in s].join(); });
  if (kept !== 'rain,night,lowest,false') fail(`settings became ${kept}`);
  await page.evaluate(() => {
    const ui = window.__sawariUi;
    for (const modal of ['cities', 'career', 'settings', 'more', 'credits', 'feedback', 'install']) {
      ui.activeModal = modal;
      for (const tab of modal === 'settings' ? ['game', 'controls', 'camera', 'sound', 'graphics'] : modal === 'career' ? ['progress', 'missions', 'rides'] : ['']) {
        if (modal === 'settings') ui.settingsTab = tab;
        if (modal === 'career') ui.careerTab = tab;
        ui.render();
      }
    }
    ui.activeModal = 'garage';
    ui.render();
    for (const tab of ['stats', 'upgrades', 'paint', 'repair']) for (let i = 0; i < 9; i++) { ui.garage.tab = tab; ui.garage.step(1); ui.garage.render(); }
    ui.activeModal = 'none';
    ui.garage.close();
    ui.render();
  });
  if (await page.locator('[data-setting="language"], [name="language"]').count()) fail('a choice of language is left');
  const streets = await page.evaluate(() => [...new Set(window.__sawariEngine.roadGraph.segments.map((s) => s.name))].filter((n) => /(?!\p{ASCII})[\p{L}\p{Nd}]/u.test(n)));
  if (streets.length) fail(`street names ${streets.join(', ')}`);
  // Two rides with everything that is said on the way
  await page.locator('[data-start=true]').first().dispatchEvent('click');
  await page.waitForFunction(() => document.body.dataset.state === 'playing', null, { timeout: 60000 });
  await page.evaluate(autodrive);
  await page.evaluate(async () => {
    const e = window.__sawariEngine;
    for (let ride = 0; ride < 2; ride++) {
      for (let i = 0; i < 1500; i++) {
        if (!e.jobs.activeJob) e.acceptDispatchOffer();
        if (i === 200 || i === 900) window.__sawariTestWarp();
        window.__step(false, 14);
        if (i % 30 === 0) await new Promise((r) => setTimeout(r));
        if (document.body.dataset.state !== 'playing') break;
      }
      e.setGameState('paused');
      window.__sawariUi.render();
      await new Promise((r) => setTimeout(r, 50));
      e.setGameState('playing');
    }
  });
  await page.evaluate(() => window.__sawariPages?.open?.('/faq.html', 'FAQ'));
  await page.waitForTimeout(600);
  const { odd, words, lang } = await page.evaluate(() => ({ odd: [...window.__odd], words: window.__words, lang: document.documentElement.lang + document.documentElement.dir }));
  if (odd.length) fail(odd.slice(0, 8).join(' | '));
  if (lang !== 'en') fail(`html says ${lang}`);
  console.log(`${odd.length ? 'FAIL' : 'ok  '} saved ${saved}, browser ${locale}, ${city}: ${words} texts read`);
  await context.close();
}
await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await look(jobs.shift()); }));
await browser.close();
console.log(failed ? `${failed} FAILED` : 'Only English, everywhere.');
process.exit(failed ? 1 : 0);
