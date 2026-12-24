#!/usr/bin/env node
/**
 * By night the headlights have to be at the nose of the car that is drawn, never behind it: a lamp
 * one frame late shines on the dashboard. Every vehicle, 30 to 100 km/h, short and very long frames.
 *
 * Usage: node scripts/check-headlights.mjs <url of a running build>
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 320, height: 180 }, serviceWorkers: 'block' });
let bad = 0;
page.on('pageerror', (e) => { bad++; console.log('FAIL', e.message); });
await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
await page.addInitScript(pretendGpu, { graphicsQuality: 'medium', trafficDensity: 0, timeOfDay: 'night', cameraMode: 'inside' });
await page.goto(`${process.argv[2]}?debug=1&autostart=1&city=cairo_nile`);
await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
await page.waitForTimeout(3000);
await page.evaluate(autodrive);
for (const id of ['compact_hatch', 'city_tuk_tuk', 'classic_sedan', 'modern_taxi', 'urban_suv', 'city_van', 'utility_pickup', 'rubicon_4x4', 'gt_sport_coupe']) {
  await page.evaluate((v) => {
    const ui = window.__sawariUi;
    const save = ui.saveData;
    ui.onSaveUpdated({ ...save, selectedVehicleId: v, ownedVehicles: { ...save.ownedVehicles, [v]: { ...Object.values(save.ownedVehicles)[0], id: v } } });
    window.__sawariEngine.refreshPlayerAppearance(ui.saveData);
  }, id);
  await page.waitForFunction((v) => window.__sawariEngine.carFrame?.spec.id === v, id, { timeout: 30000 });
  const r = await page.evaluate(() => {
    const e = window.__sawariEngine;
    const out = { least: 99, most: 0, lit: 0, frames: 0, fastest: 0 };
    e.handSteering.step = () => 0;
    const draw = e.renderer.render.bind(e.renderer);
    e.renderer.render = (scene, camera) => {
      if (camera === e.camera) {
        const root = e.playerModel.root;
        for (const spot of e.nightLights.headlights) {
          if (!spot.visible || !spot.intensity) continue;
          out.lit++;
          const [dx, dz, h] = [spot.position.x - root.position.x, spot.position.z - root.position.z, root.rotation.y];
          const ahead = dx * Math.sin(h) + dz * Math.cos(h) - e.carFrame.halfL;
          out.least = Math.min(out.least, ahead);
          out.most = Math.max(out.most, ahead);
        }
        out.frames++;
      }
      return draw(scene, camera);
    };
    for (const kmh of [30, 60, 100]) for (const dt of [1 / 60, 0.1, 0.125]) {
      // The longest free street from here
      const g = e.streets.ground;
      let best = null;
      for (const n of e.roadGraph.nodesById.values()) for (const t of e.roadGraph.adjacency.get(n.id) ?? []) if (!best || t.distance > best.distance) best = t;
      const p = best.path.poseAt(12);
      const h = Math.atan2(p.dirX, p.dirZ);
      e.physics.resetVehicleUpright(p.x, p.z, h);
      void g;
      window.__step(false, 0, 1 / 60, (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: false }));
      e.physics.carryOn(Math.sin(h) * kmh / 3.6, Math.cos(h) * kmh / 3.6);
      for (let k = 0; k < 6; k++) {
        window.__step(true, 0, dt, (o) => Object.assign(o, { throttle: 0.6, brake: 0, steer: 0, handbrake: false }));
        out.fastest = Math.max(out.fastest, e.speedKmh);
      }
    }
    e.renderer.render = draw;
    for (const k of ['least', 'most', 'fastest']) out[k] = +out[k].toFixed(2);
    return out;
  });
  const ok = r.lit > 0 && r.least > 0 && r.most < 0.6;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', id, JSON.stringify(r));
}
await browser.close();
process.exit(bad ? 1 : 0);
