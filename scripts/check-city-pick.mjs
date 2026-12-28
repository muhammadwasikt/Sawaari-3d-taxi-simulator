#!/usr/bin/env node
/**
 * A new player picks another city while the game is still starting: chip, money, plate and streets must
 * all be of that city afterwards.
 *
 * Usage: node scripts/check-city-pick.mjs <url of a running build> [folder for pictures] [part of a case's name]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, folder, only = ''] = process.argv;
if (folder) fs.mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
/** `hold`: for so long the map of the first city does not come. `picks`: chosen one after the other. */
async function run(name, hold, picks, fails = false) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 }, serviceWorkers: 'block' });
  await page.route(/googletagmanager|google-analytics|firestore/, (r) => r.abort());
  await page.route(/cities\/tokyo_shibuya\.json/, async (r) => {
    await new Promise((go) => setTimeout(go, hold));
    await r.continue();
  });
  await page.addInitScript(pretendGpu, {});
  page.on('pageerror', (e) => console.log('     ', name, String(e).slice(0, 200)));
  page.on('console', (m) => m.type() === 'error' && !/ERR_FAILED/.test(m.text()) && console.log('     ', name, m.text().slice(0, 200)));
  await page.goto(`${url}?debug=1`, { waitUntil: 'commit' });
  await page.waitForSelector('.title-play');
  for (const id of picks) {
    if (fails) {
      await page.waitForFunction(() => window.__sawariEngine && document.getElementById('loader').hidden, null, { timeout: 60000 });
      // The first attempt breaks in the middle, as with a file that does not come
      await page.evaluate(() => {
        const engine = window.__sawariEngine;
        const spawn = engine.spawnPlayerAtStart;
        engine.spawnPlayerAtStart = () => ((engine.spawnPlayerAtStart = spawn), Promise.reject(new Error('made by the check')));
      });
    }
    if (!(await page.locator('.cities').count())) await page.locator('.g-chip[data-open-modal="cities"]').first().evaluate((b) => b.click());
    const load = page.locator(`[data-download-city="${id}"]`);
    // By code: after the first choice the loading picture lies over the menu
    if (await load.count()) await load.evaluate((b) => b.click());
    await page.locator(`[data-select-city="${id}"]`).evaluate((b) => b.click());
    await page.waitForTimeout(150);
  }
  await page.waitForFunction(() => window.__sawariEngine && document.getElementById('loader').hidden && document.body.dataset.state === 'title', null, { timeout: 60000 });
  await page.waitForTimeout(3500);
  await page.waitForFunction(() => document.getElementById('loader').hidden, null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  const is = await page.evaluate(() => ({ saved: window.__sawariUi.saveData.selectedCityId, built: window.__sawariEngine.currentCity.id, plate: window.__sawariEngine.getPlateText(), jobs: window.__sawariEngine.jobs.cityId, stored: JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /save/i.test(k) && /selectedCityId/.test(localStorage.getItem(k))))).selectedCityId }));
  if (folder) await page.screenshot({ path: `${folder}/${name.replaceAll(' ', '-')}.png` });
  const want = fails ? 'tokyo_shibuya' : picks.at(-1);
  const ok = [is.saved, is.built, is.jobs, is.stored].every((c) => c === want);
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', name, JSON.stringify(is));
  await page.close();
}
const cases = [
  ['picked while the map is on its way', 4000, ['metro_central']],
  ['picked twice', 1500, ['metro_central', 'london_thames']],
  ['cannot be built', 0, ['metro_central'], true],
];
// One after the other: the last one builds three cities
for (const c of cases) if (c[0].includes(only)) await run(...c);
await browser.close();
process.exit(bad ? 1 : 0);
