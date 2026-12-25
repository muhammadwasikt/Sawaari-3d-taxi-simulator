#!/usr/bin/env node
/**
 * Large pictures from the running game without buttons and cards, for posts about it. Of every
 * scene several moments are taken; the good one is chosen by eye.
 *
 * Usage: node scripts/render-devlog.mjs <url of a running build> <out folder> [scene,scene]
 * Needs playwright.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, out, only] = process.argv;

/** city, settings, preparation, seconds between two moments, how many, pace of the driver in m/s. */
const SCENES = {
  'new-york-day': { city: 'metro_central', pace: 11, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(4, 11); } },
  'london-dusk': { city: 'london_thames', settings: { timeOfDay: 'sunset' }, pace: 9, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(3, 9); } },
  'tokyo-day': { city: 'tokyo_shibuya', pace: 9, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(3, 9); } },
  'cairo-day': { city: 'cairo_nile', car: 'city_tuk_tuk', pace: 8, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(3, 8); } },
  // At the kerb of the starting street, where the shops are lit on both sides
  'tokyo-wet-night': { city: 'tokyo_shibuya', settings: { timeOfDay: 'night', weather: 'rain' }, before: () => __run(4) },
  'driver-seat': { city: 'metro_central', settings: { cameraMode: 'inside', timeOfDay: 'sunset' }, pace: 9, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(4, 9); } },
  shops: { city: 'london_thames', every: 1.2, before: () => __run(1), look: (i) => {
    // From the road across to lit shops, along the row
    const e = __sawariEngine;
    const { x, z } = e.playerModel.root.position;
    const h = e.getPlayerHeadingRad();
    const side = i % 2 ? 1 : -1;
    const d = 14 + i * 5;
    e.camera.position.set(x + Math.sin(h) * d, 1.6, z + Math.cos(h) * d);
    e.camera.lookAt(x + Math.sin(h) * (d + 9) + Math.cos(h) * 11 * side, 2.1, z + Math.cos(h) * (d + 9) - Math.sin(h) * 11 * side);
    e.camera.updateMatrixWorld();
    for (let k = 0; k < 60; k++) e.cityWorld.updateStreaming(e.camera.position.x, e.camera.position.z, e.camera);
    e.drawScene();
  } },
  rescue: { city: 'london_thames', car: 'classic_sedan', every: 4, count: 9, wait: 4000, before: () => {
    __run(1);
    const e = __sawariEngine;
    const P = e.playerModel.root.position;
    const h = e.getPlayerHeadingRad();
    const w = e.pedestrians.walkers[0];
    const q = w.path.poseAt(w.along);
    w.worldX = P.x + Math.sin(h) * 5;
    w.worldZ = P.z + Math.cos(h) * 5;
    w.knockOffsetX = w.worldX - q.x;
    w.knockOffsetZ = w.worldZ - q.z;
    w.fallTimer = w.hitCooldown = 3;
    e.handlePedestrianAccidentResponse(0, w.worldX, w.worldZ, P.x, P.z, h);
  }, then: () => __run(30, 0, () => Boolean(__sawariEngine.emergency.rescue)) },
};

fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [name, s] of Object.entries(SCENES).filter(([n]) => !only || only.split(',').includes(n))) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => console.log(name, 'PAGE ERROR', e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'high', trafficDensity: 1, pedestrianDensity: 1, timeOfDay: 'day', ...s.settings });
  await page.goto(`${url}?debug=1&autostart=1&city=${s.city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  if (s.car) await page.evaluate((car) => {
    const save = window.__sawariEngine.saveData;
    save.ownedVehicles[car] ??= { ...save.ownedVehicles.compact_hatch, vehicleId: car, paintHex: '#f2a60c' };
    const next = { ...save, selectedVehicleId: car };
    window.__sawariUi.onSaveUpdated(next);
    window.__sawariEngine.refreshPlayerAppearance(next);
  }, s.car);
  if (s.settings?.cameraMode === 'inside') await page.waitForFunction(() => document.body.dataset.view === 'inside', null, { timeout: 60000 });
  await page.waitForTimeout(12000);
  await page.evaluate(autodrive);
  await page.addStyleTag({ content: '#ui-fit, #ui-fit * { visibility: hidden !important; }' });
  await page.evaluate(s.before);
  await page.waitForTimeout(s.wait ?? 1500);
  if (s.then) await page.evaluate(s.then);
  for (let i = 0; i < (s.count ?? 6); i++) {
    await page.evaluate(([seconds, pace]) => { for (let k = 0; k < seconds * 30; k++) window.__step(k > seconds * 30 - 4, pace); }, [s.every ?? 1.7, s.pace ?? 0]);
    if (s.look) await page.evaluate(s.look, i);
    await page.screenshot({ path: `${out}/${name}-${i}.png` });
  }
  await page.close();
  console.log(name);
}
await browser.close();
