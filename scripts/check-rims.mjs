#!/usr/bin/env node
/**
 * Does every wheel show its rim to the outside, on the left and on the right? Measures the rims as they are drawn: all
 * nine cars of the player whole and with a damaged front, on the plainest and on the high step, and everything in traffic.
 *
 * Usage: node scripts/check-rims.mjs <url of a running build> [quality,quality]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, tiers = 'lowest,high'] = process.argv;
const palette = Object.keys(JSON.parse(fs.readFileSync(new URL('../src/3d/vehicles/trimPalette.json', import.meta.url))));
const CARS = process.env.CARS?.split(',') ?? ['compact_hatch', 'classic_sedan', 'modern_taxi', 'urban_suv', 'city_van', 'utility_pickup', 'rubicon_4x4', 'gt_sport_coupe', 'city_tuk_tuk'];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
// The steps beside each other: one waits for the joined car most of the time
await Promise.all(tiers.split(',').map(async (tier) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 320 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: tier });
  await page.goto(`${url}?debug=1&autostart=1&city=metro_central`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  await page.evaluate(autodrive);
  await page.evaluate(([colours, alloy, cap]) => {
    const V = window.__sawariEngine.camera.position.constructor;
    /** How far the rim, or else the cap of the hub, stands out from the middle of the wheel, in centimetres; more than nothing is right. */
    window.__rims = (model) => {
      const { root } = model;
      root.updateWorldMatrix(true, true);
      const back = root.matrixWorld.clone().invert();
      const drawn = [];
      root.traverse((o) => o.isInstancedMesh && o.visible && o.count === model.wheels.length && drawn.push(o));
      const first = model.wheels[0].spinMesh.children.find((o) => o.isMesh);
      // The rickshaw's wheels have their colours in the points: how much of the rim's circle is closed by faces that look at one.
      // The front wheel is open to view from both sides
      if (first?.geometry.getAttribute('color')) return model.wheels.flatMap((w) => {
        const mesh = w.spinMesh.children.find((o) => o.isMesh), p = mesh.geometry.getAttribute('position'), index = mesh.geometry.index;
        const at = mesh.matrixWorld.clone().premultiply(back), middle = root.worldToLocal(w.steerPivot.getWorldPosition(new V()));
        const [a, b, c] = [new V(), new V(), new V()];
        const closed = { 1: 0, [-1]: 0 };
        for (let i = 0; i < index.count; i += 3) {
          [a, b, c].forEach((q, k) => q.fromBufferAttribute(p, index.getX(i + k)).applyMatrix4(at));
          if (Math.hypot((a.y + b.y + c.y) / 3 - middle.y, (a.z + b.z + c.z) / 3 - middle.z) > 0.12) continue;
          const x = b.sub(a).cross(c.sub(a)).x / 2;
          closed[Math.sign(x) || 1] += Math.abs(x);
        }
        const share = (side) => (closed[side] / (Math.PI * 0.12 ** 2) > 0.85 ? 1 : -1);
        return Math.abs(middle.x) < 0.2 ? [share(1), share(-1)] : [share(Math.sign(middle.x))];
      });
      if (!first?.geometry.getAttribute('uv')) return null;
      return model.wheels.map((w, i) => {
        const own = w.spinMesh.children.find((o) => o.isMesh);
        const shared = drawn[0];
        const mesh = shared ? first : own;
        const at = own.matrixWorld.clone();
        if (shared) { shared.getMatrixAt(i, at); at.premultiply(shared.matrixWorld); }
        at.premultiply(back);
        const middle = root.worldToLocal(w.steerPivot.getWorldPosition(new V()));
        if (Math.abs(middle.x) < 0.2) return null;
        const p = mesh.geometry.getAttribute('position'), uv = mesh.geometry.getAttribute('uv');
        for (const colour of [alloy, cap]) {
          let sum = 0, n = 0;
          for (let k = 0; k < p.count; k++) if (Math.floor(uv.getX(k) * colours) === colour) { sum += (new V().fromBufferAttribute(p, k).applyMatrix4(at).x - middle.x) * Math.sign(middle.x); n++; }
          if (n && Math.abs(sum / n) > 0.004) return Math.round((sum / n) * 1000) / 10;
        }
        return null;
      });
    };
  }, [palette.length, palette.indexOf('alloy'), palette.indexOf('plastic')]);
  for (const car of CARS) for (const front of [0, 60]) {
    await page.evaluate(([id, front]) => {
      const e = window.__sawariEngine, ui = window.__sawariUi, s = ui.saveData;
      window.__model = s.selectedVehicleId === id ? null : e.playerModel;
      ui.onSaveUpdated({ ...s, selectedVehicleId: id, ownedVehicles: { ...s.ownedVehicles, [id]: { ...Object.values(s.ownedVehicles)[0], id, damage: { front, rear: 0, left: 0, right: 0, windshield: 0, overallCondition: 100 - front / 2 } } } });
      e.refreshPlayerAppearance(ui.saveData);
    }, [car, front]);
    await page.waitForFunction((id) => window.__sawariEngine.carFrame?.spec.id === id && window.__sawariEngine.playerModel !== window.__model, car, { timeout: 30000 });
    const rims = await page.evaluate(async (whole) => {
      const e = window.__sawariEngine;
      // A whole car is joined to a few shapes after a while; its wheels are one of them
      const joined = () => { let is = false; e.playerModel.root.traverse((o) => { is ||= o.isInstancedMesh && o.visible; }); return is; };
      for (const end = Date.now() + 25000; whole && !joined() && Date.now() < end;) { window.__step(false, 0, 1 / 30, (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true })); e.drawScene(); await new Promise((done) => setTimeout(done, 20)); }
      if (whole && !joined()) return 'never joined';
      for (let i = 0; i < 20; i++) { window.__step(false, 0, 1 / 30, (k) => Object.assign(k, { throttle: 0.4, brake: 0, steer: 0.2, handbrake: false })); e.drawScene(); }
      return window.__rims(e.playerModel);
    }, !front);
    const ok = Array.isArray(rims) && rims.every((r) => r === null || r > 0);
    if (!ok) bad++;
    if (!ok || process.env.ALL) console.log(ok ? 'ok  ' : 'FAIL', tier, car, front ? 'damaged' : 'whole', JSON.stringify(rims));
  }
  const seen = await page.evaluate(() => {
    const out = {};
    for (const a of window.__sawariEngine.traffic.agents) if (a.model?.wheels?.length > 2) out[a.spec.model ?? a.spec.vehicleClass] ??= window.__rims(a.model);
    return out;
  });
  for (const [kind, rims] of Object.entries(seen)) {
    const ok = !rims || rims.every((r) => r === null || r > 0);
    if (!ok) bad++;
    if (!ok || process.env.ALL) console.log(ok ? 'ok  ' : 'FAIL', tier, 'traffic', kind, JSON.stringify(rims));
  }
  await page.close();
}));
await browser.close();
console.log(bad ? `${bad} with a fault` : 'Every rim looks outwards.');
process.exit(bad ? 1 : 0);
