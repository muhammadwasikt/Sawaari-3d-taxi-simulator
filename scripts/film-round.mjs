#!/usr/bin/env node
/**
 * One sheet of pictures per city: every vehicle on the road by day, by night in the rain, from the
 * driver's seat, with a passenger getting in and paying. For looking at, it judges nothing.
 *
 * Usage: node scripts/film-round.mjs <url> <folder> [cities] [vehicles]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, folder, cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile', only] = process.argv;
const VEHICLES = ['compact_hatch', 'city_tuk_tuk', 'classic_sedan', 'modern_taxi', 'urban_suv', 'city_van', 'utility_pickup', 'rubicon_4x4', 'gt_sport_coupe'];
fs.mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const city of cities.split(',')) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => console.log(city, 'ERROR', e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'medium', trafficDensity: 0.6 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  await page.evaluate(autodrive);
  const ids = only?.split(',') ?? VEHICLES;
  let turn = 0;
  for (const id of ids) {
    if (id === 'city_tuk_tuk' && city !== 'cairo_nile') continue;
    await page.evaluate((v) => {
      const ui = window.__sawariUi;
      const save = ui.saveData;
      const any = Object.values(save.ownedVehicles)[0];
      ui.onSaveUpdated({ ...save, selectedVehicleId: v, ownedVehicles: { ...save.ownedVehicles, [v]: { ...any, id: v } } });
      window.__sawariEngine.refreshPlayerAppearance(ui.saveData);
    }, id);
    await page.waitForFunction((v) => window.__sawariEngine.carFrame?.spec.id === v, id, { timeout: 30000 }).catch(() => console.log(city, id, 'did not come'));
    for (const what of ['day', 'inside', 'pickup', 'pay', 'night']) {
      const note = await page.evaluate(async ([kind, n]) => {
        const e = window.__sawariEngine;
        const still = (k) => Object.assign(k, { throttle: 0, brake: 1, steer: 0, handbrake: true });
        e.farewell = null;
        e.emergency.clear();
        if (e.jobs.activeJob) e.cancelJob();
        e.setGameState('playing');
        Object.assign(e.settings, { timeOfDay: kind === 'night' ? 'night' : 'day', weather: kind === 'night' ? 'rain' : 'clear', cameraMode: kind === 'inside' ? 'inside' : 'chase', shortScenes: true });
        e.applyAtmosphere();
        const nodes = [...e.roadGraph.nodesById.values()];
        const node = nodes[(n * 37 + 11) % nodes.length];
        const jobs = e.jobs.generateOffers(e.roadGraph, node.x, node.z, 3);
        const job = jobs[n % jobs.length];
        e.physics.resetVehicleUpright(job.pickupX, job.pickupZ, job.pickupHeadingRad);
        window.__run(0.5, 0);
        if (kind === 'day' || kind === 'night') window.__run(2.5, 8);
        if (kind === 'pickup' || kind === 'pay') {
          e.jobs.availableJobs = [job];
          e.acceptJob(job.id);
          const state = () => e.jobs.activeJob?.state;
          e.physics.resetVehicleUpright(job.pickupX, job.pickupZ, job.pickupHeadingRad);
          for (let k = 0; k < 900 && !/BOARDING/.test(state() ?? ''); k++) window.__step(false, 0, 1 / 30, still);
          if (kind === 'pickup') for (let k = 0; k < 75; k++) window.__step(false, 0, 1 / 30, still);
          else {
            for (let k = 0; k < 900 && state() !== 'EN_ROUTE_DROPOFF'; k++) window.__step(false, 0, 1 / 30, still);
            e.physics.resetVehicleUpright(job.dropoffX, job.dropoffZ, job.dropoffHeadingRad);
            for (let k = 0; k < 900 && !/EXITING/.test(state() ?? ''); k++) window.__step(false, 0, 1 / 30, still);
            for (let k = 0; k < 120; k++) window.__step(false, 0, 1 / 30, still);
          }
        }
        for (let k = 0; k < 6; k++) {
          window.__step(true, 0, 1 / 30, still);
          if (kind === 'inside') for (let w = 0; w < (k ? 1 : 40) && !(k && w) && !e.cockpit?.shown; w++) { await new Promise((r) => setTimeout(r, 100)); window.__step(true, 0, 1 / 30, still); }
        }
        return `${e.jobs.activeJob?.state ?? '-'} ${Math.round(e.lastPlayerX)},${Math.round(e.lastPlayerZ)}`;
      }, [what, turn++]);
      await page.screenshot({ path: `${folder}/${city}_${id}_${what}.jpg`, type: 'jpeg', quality: 80 });
      console.log(city, id, what, note);
    }
  }
  await page.close();
}
await browser.close();
