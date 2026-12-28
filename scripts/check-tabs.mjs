#!/usr/bin/env node
/**
 * The game in two and three tabs with one save: what one tab earns, spends or buys must not be lost when another writes.
 * With the database and without one, offline, during a drive, with a damaged save.
 *
 * Usage: node scripts/check-tabs.mjs <url of a running build> [part of a case's name]
 */
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, only = ''] = process.argv;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;

const put = (page, slot, data) => page.evaluate(([slot, data]) => new Promise((done) => {
  const open = indexedDB.open('sawari_offline_db');
  open.onsuccess = () => {
    const tx = open.result.transaction('saves', 'readwrite');
    tx.objectStore('saves').put({ slot, data });
    tx.oncomplete = () => { open.result.close(); done(); };
  };
}), [slot, data]);
/** What a tab holds, and what it writes: a sum earned or spent, or a car bought. */
const held = (page) => page.evaluate(() => window.__sawariUi.saveData.wallet);
/** What it holds once it is `wanted`, or after six seconds. */
const comesTo = async (page, wanted) => {
  for (const end = Date.now() + 6000; Date.now() < end && (await held(page)) !== wanted;) await page.waitForTimeout(100);
  return held(page);
};
const write = (page, sum = 0, car = null) => page.evaluate(([sum, car]) => {
  const ui = window.__sawariUi, s = ui.saveData;
  ui.onSaveUpdated({ ...s, wallet: s.wallet + sum, lastSavedAt: Date.now(), ...(car ? { ownedVehicles: { ...s.ownedVehicles, [car]: { ...Object.values(s.ownedVehicles)[0], id: car } } } : {}) });
}, [sum, car]);
const front = async (page) => { await page.bringToFront(); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(500); };
const SAVE = { wallet: 4321, xp: 900, level: 3, totalRidesCompleted: 12, selectedCityId: 'metro_central', lastSavedAt: 1000 };

async function run(name, tabs, { init, prepare = (p) => put(p, 'primary', SAVE), drive } = {}, steps) {
  if (!name.includes(only)) return;
  const context = await browser.newContext({ viewport: { width: 640, height: 320 }, serviceWorkers: 'block' });
  try {
    await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
    await context.addInitScript(pretendGpu, { graphicsQuality: 'lowest', trafficDensity: 0, pedestrianDensity: 0 });
    if (init) await context.addInitScript(init);
    const open = async (more = '') => {
      const page = await context.newPage();
      page.on('pageerror', (e) => { bad++; console.log('FAIL', name, e.message); });
      await page.goto(`${url}?debug=1&city=metro_central${more}`);
      await page.waitForFunction((s) => window.__sawariUi && window.__sawariEngine && document.body.dataset.state === s, more ? 'playing' : 'title', { timeout: 60000 });
      // The save is looked at, not the picture
      await page.evaluate(() => { const e = window.__sawariEngine; e.renderer.setAnimationLoop(null); e.stopSoftwareGlLoop?.(); });
      return page;
    };
    const first = await open();
    await prepare(first);
    await first.close();
    const pages = [];
    for (let i = 0; i < tabs; i++) pages.push(await open(drive && i === 0 ? '&autostart=1' : ''));
    const wrong = await steps(pages, context, open);
    if (wrong) bad++;
    console.log(wrong ? 'FAIL' : 'ok  ', `${name}${wrong ? `: ${wrong}` : ''}`);
  } catch (e) {
    bad++;
    console.log('FAIL', name, e.message.split('\n')[0]);
  }
  await context.close();
}
const expects = async (pairs) => { const out = []; for (const [what, got, want] of pairs) if (got !== want) out.push(`${what} ${got}, not ${want}`); return out.join('; '); };
const again = async (open) => { const p = await open(); const s = await p.evaluate(() => window.__sawariUi.saveData); await p.close(); return s; };
const earnAndWrite = async ([a, b], _c, open) => {
  await write(b, 1000);
  await b.waitForTimeout(400);
  await write(a);
  await a.waitForTimeout(400);
  return expects([['the other tab holds', await comesTo(a, 5321), 5321], ['the save has', (await again(open)).wallet, 5321]]);
};

const jobs = [
  () => run('two tabs: earn in one, write in the other', 2, {}, earnAndWrite),
  () => run('two tabs without a database', 2, { init: () => Object.defineProperty(window, 'indexedDB', { value: undefined }), prepare: (p) => p.evaluate((s) => localStorage.setItem('sawari_save_backup_v1', JSON.stringify(s)), SAVE) }, earnAndWrite),
  () => run('three tabs write at the same moment', 3, {}, async (pages, _c, open) => {
    await Promise.all(pages.map((p, i) => write(p, [100, 20, 3][i])));
    await pages[0].waitForTimeout(600);
    return expects([['the save has', (await again(open)).wallet, 4444]]);
  }),
  () => run('a car bought in one tab', 2, {}, async ([a, b], _c, open) => {
    await write(b, -1200, 'classic_sedan');
    await b.waitForTimeout(400);
    await write(a, 50);
    await a.waitForTimeout(400);
    const s = await again(open);
    return expects([['the save has', s.wallet, 3171], ['the car is there', Boolean(s.ownedVehicles.classic_sedan), true]]);
  }),
  () => run('a tab that comes to the front shows the new money', 2, {}, async ([a, b]) => {
    await write(b, 1000);
    await front(a);
    return expects([['it holds', await comesTo(a, 5321), 5321], ['the menu shows', /\$5,321/.test(await a.evaluate(() => document.querySelector('.title-hud')?.textContent ?? '')), true]]);
  }),
  () => run('during a drive', 2, { drive: true }, async ([a, b], _c, open) => {
    const car = await a.evaluate(() => { window.__car = window.__sawariEngine.playerModel; return document.body.dataset.state; });
    await write(b, 1000);
    await write(a, 7);
    await front(a);
    return expects([['state', car, 'playing'], ['still', await a.evaluate(() => document.body.dataset.state), 'playing'], ['the same car', await a.evaluate(() => window.__car === window.__sawariEngine.playerModel), true], ['it holds', await comesTo(a, 5328), 5328], ['the save has', (await again(open)).wallet, 5328]]);
  }),
  () => run('offline', 2, {}, async ([a, b], context, open) => {
    await context.setOffline(true);
    await write(b, 1000);
    await b.waitForTimeout(400);
    await write(a, 5);
    await a.waitForTimeout(400);
    await context.setOffline(false);
    return expects([['the save has', (await again(open)).wallet, 5326]]);
  }),
  () => run('a damaged save: the one before it is taken', 1, { prepare: async (p) => { await put(p, 'backup', SAVE); await put(p, 'primary', { wallet: 'x', junk: true }); await p.evaluate(() => localStorage.removeItem('sawari_save_backup_v1')); } }, async ([a], _c, open) => {
    const before = await held(a);
    await write(a, 9);
    await a.waitForTimeout(400);
    return expects([['it holds', before, 4321], ['the save has', (await again(open)).wallet, 4330]]);
  }),
];
await Promise.all([0, 1].map(async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await job(); }));
await browser.close();
console.log(bad ? `${bad} FAILED` : 'No tab takes anything from another.');
process.exit(bad ? 1 : 0);
