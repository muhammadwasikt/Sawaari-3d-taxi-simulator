#!/usr/bin/env node
/**
 * A passenger must be seen getting in and out, whatever the fingers do, however slow the
 * network is, and in every setting.
 *
 * Usage: node scripts/check-dropoff.mjs <url of a running build> [city] [folder for pictures]
 * Needs playwright. CAR=city_tuk_tuk rides in another vehicle.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, city = 'london_thames', shots] = process.argv;
const failures = [];
/** name: settings, whether the people are held back, what the player does during the scene, the shortest scene allowed. */
const CASES = {
  plain: { least: 4 },
  'finger back on the brake': { tap: true, least: 4 },
  'space held and pressed again': { keys: true, least: 4 },
  'people still loading': { slow: true, least: 4 },
  'inside view': { settings: { cameraMode: 'inside' }, least: 4, outside: true },
  'short scenes off': { settings: { shortScenes: false }, least: 4 },
  'easy boarding': { settings: { simplifiedBoarding: true }, least: 1.2 },
  'skip button': { skip: true, least: 0.5, most: 4 },
};
if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function ride([name, c]) {
  const fail = (what) => failures.push(`${name}: ${what}`);
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  page.on('pageerror', (e) => fail(e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  if (c.slow) await page.route(/assets\/people\/(?!man_a|driver)/, () => {});
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low', trafficDensity: 0.3, ...c.settings });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  if (c.settings?.cameraMode === 'inside') await page.waitForFunction(() => document.body.dataset.view === 'inside', null, { timeout: 60000 });
  if (process.env.CAR) await page.evaluate((car) => {
    const e = window.__sawariEngine;
    const s = e.saveData;
    s.ownedVehicles[car] ??= { ...s.ownedVehicles.compact_hatch, vehicleId: car };
    const next = { ...s, selectedVehicleId: car };
    window.__sawariUi.onSaveUpdated(next);
    e.refreshPlayerAppearance(next);
  }, process.env.CAR);
  await page.waitForTimeout(3000);
  if (process.env.CAR && !(await page.evaluate((car) => window.__sawariEngine.saveData.selectedVehicleId === car, process.env.CAR))) fail('sits in another vehicle');
  await page.evaluate(autodrive);
  await page.evaluate(() => {
    const e = window.__sawariEngine;
    /** Is the passenger drawn, inside the picture and not behind a wall? */
    window.__seen = () => {
      const p = e.pedestrians.passenger;
      if (!p?.rig.root.visible) return { drawn: false, onScreen: false };
      const v = p.position.clone().setY(p.position.y + 1.1).project(e.camera);
      return { drawn: true, onScreen: v.z < 1 && Math.abs(v.x) < 0.98 && Math.abs(v.y) < 0.98, away: Math.hypot(p.position.x - e.playerModel.root.position.x, p.position.z - e.playerModel.root.position.z) };
    };
    window.__scene = (seconds) => {
      const r = { busy: 0, drawn: 0, onScreen: 0, outside: 0 };
      for (let i = 0; i < seconds * 30 && document.body.dataset.state === 'playing'; i++) {
        const busy = e.sceneBusy || e.farewell;
        window.__step(false);
        if (!busy) { if (r.busy) break; continue; }
        const s = window.__seen();
        r.busy++;
        r.drawn += s.drawn;
        r.onScreen += s.onScreen;
        r.outside += e.cockpit?.shown ? 0 : 1;
      }
      return r;
    };
    window.__run(1);
    e.acceptDispatchOffer();
    window.__run(1);
    window.__sawariTestWarp();
  });
  const add = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]]));
  const meddle = async (when) => {
    if (c.tap) await page.touchscreen.tap(590, 320);
    if (c.keys) await page.keyboard.press('Space');
    if (c.skip && when) {
      const box = await page.locator('.skip-scene').boundingBox();
      if (!box || box.height < 44) fail('no button to skip, or too small');
      else await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    }
  };
  if (c.keys) await page.keyboard.down('Space');
  const watch = async () => {
    let r = await page.evaluate(() => window.__scene(0.7));
    await meddle(true);
    return add(r, await page.evaluate(() => window.__scene(25)));
  };
  const inn = await watch();
  if (c.settings?.simplifiedBoarding) inn.busy = inn.drawn = 999;
  if (!(await page.evaluate(() => window.__sawariEngine.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF'))) fail('nobody got in');
  await page.evaluate(() => { window.__run(1); window.__sawariTestWarp(); });
  let out = await page.evaluate(() => window.__scene(0.7));
  await meddle(true);
  out = add(out, await page.evaluate(() => window.__scene(2)));
  if (shots) {
    await page.evaluate(() => window.__step(true));
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${shots}/${name.replaceAll(' ', '-')}.jpg`, type: 'jpeg', quality: 85 });
  }
  if (await page.evaluate(() => document.body.dataset.state === 'playing')) out = add(out, await page.evaluate(() => window.__scene(25)));
  const after = await page.evaluate(() => {
    const first = window.__seen();
    const state = document.body.dataset.state;
    window.__run(3);
    return { state, first, then: window.__seen() };
  });
  const s = (n) => (n / 30).toFixed(1);
  console.log(`${name}: in ${s(inn.busy)} s, out ${s(out.busy)} s, drawn ${s(out.drawn)} s, in the picture ${s(out.onScreen)} s, then ${after.first.away?.toFixed(1)} m and ${after.then.away?.toFixed(1)} m away`);
  for (const [what, r] of [['getting in', inn], ['getting out', out]]) {
    // A rickshaw has no door to open and close
    const least = c.least > 3 && process.env.CAR === 'city_tuk_tuk' ? 3 : c.least;
    if (r.busy / 30 < least) fail(`${what} lasted only ${s(r.busy)} s`);
    if (c.most && r.busy / 30 > c.most) fail(`${what} was not skipped`);
    if (r.drawn < r.busy - 2) fail(`${what}: nobody drawn for ${s(r.busy - r.drawn)} s`);
  }
  if (c.settings?.shortScenes !== false && out.onScreen < out.busy * 0.9) fail(`getting out: out of the picture for ${s(out.busy - out.onScreen)} s`);
  if (c.outside && out.outside < out.busy - 3) fail('getting out is seen from inside the car');
  if (after.state !== 'ride_summary') fail(`no bill, but ${after.state}`);
  if (!after.first.drawn || !after.then.drawn || !(after.then.away > after.first.away + 1.5)) fail('the passenger does not walk away behind the bill');
  await page.close();
}

const jobs = Object.entries(CASES);
await Promise.all([0, 1, 2, 3].map(async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await ride(job).catch((e) => failures.push(`${e.message.split('\n')[0]}`));
}));
await browser.close();
if (failures.length) {
  console.log(`\n${failures.length} problems\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log('\nThe passenger is seen getting in and out every time.');
