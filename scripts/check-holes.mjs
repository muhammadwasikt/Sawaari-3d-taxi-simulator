#!/usr/bin/env node
/**
 * Looks at every vehicle of the player, whole and with a badly damaged front, from the bonnet
 * camera and from outside, before a background in a marker colour. The colour may surround the
 * car but never show through it.
 *
 * Usage: node scripts/check-holes.mjs <url of a running build> [folder for pictures]
 * Needs playwright. CARS=compact_hatch,urban_suv for some of them only.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, shots] = process.argv;
const CARS = process.env.CARS?.split(',') ?? ['compact_hatch', 'classic_sedan', 'modern_taxi', 'urban_suv', 'city_van', 'utility_pickup', 'rubicon_4x4', 'gt_sport_coupe', 'city_tuk_tuk'];
if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const jobs = [...CARS];
await Promise.all([0, 1, 2].map(async () => {
  if (!jobs.length) return;
  const page = await browser.newPage({ viewport: { width: 640, height: 320 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); bad++; });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low', cameraMode: 'hood', trafficDensity: 0, pedestrianDensity: 0 });
  await page.goto(`${url}?debug=1&parts=1&autostart=1&city=metro_central`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  for (let car = jobs.shift(); car; car = jobs.shift()) {
    const whole = {};
    for (const front of [0, 30, 60, 100]) {
      await page.evaluate(([car, front]) => {
        const e = window.__sawariEngine;
        const s = e.saveData;
        window.__model = e.playerModel;
        s.ownedVehicles[car] = { ...Object.values(s.ownedVehicles)[0], vehicleId: car, paintHex: '#f2a60c', damage: { front, rear: 0, left: 0, right: 0, windshield: 0, overallCondition: 100 - front / 2 } };
        const next = { ...s, selectedVehicleId: car };
        window.__sawariUi.onSaveUpdated(next);
        e.refreshPlayerAppearance(next);
      }, [car, front]);
      await page.waitForFunction(([car, front]) => {
        const e = window.__sawariEngine;
        return e.saveData.selectedVehicleId === car && (front > 0 || e.playerModel !== window.__model) && e.playerModel.lastDamageKey?.startsWith(`${front}:`);
      }, [car, front], { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(500);
      const views = await page.evaluate(() => {
        const e = window.__sawariEngine;
        const { scene, renderer, camera, playerModel } = e;
        const inCar = new Set();
        playerModel.root.traverse((o) => inCar.add(o));
        const hidden = [];
        scene.traverseVisible((o) => { if ((o.isMesh || o.isPoints || o.isSprite || o.isLine) && !inCar.has(o)) hidden.push(o); });
        hidden.push(playerModel.contactShadow);
        for (const o of hidden) o.visible = false;
        // Whoever looks through a window sees the street, as he should
        const glass = [];
        playerModel.root.traverse((o) => { if (o.isMesh && o.material.transparent && o.visible) glass.push([o, o.material]); });
        const { background, fog } = scene;
        const solid = glass.length ? playerModel.paintMaterial : null;
        for (const [o] of glass) o.material = solid;
        scene.fog = null;
        scene.background = playerModel.paintMaterial.color.clone().setRGB(1, 0, 1);
        const saved = [camera.position.clone(), camera.quaternion.clone(), camera.fov];
        const [w, h] = [640, 320];
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d', { willReadFrequently: true });
        const look = (fromBelow) => {
          camera.updateMatrixWorld(true);
          renderer.render(scene, camera);
          g.drawImage(renderer.domElement, 0, 0, w, h);
          const d = g.getImageData(0, 0, w, h).data;
          const open = new Uint8Array(w * h);
          const world = (k) => d[k * 4] > 200 && d[k * 4 + 1] < 70 && d[k * 4 + 2] > 200;
          const todo = [];
          const visit = (k) => { if (!open[k] && world(k)) { open[k] = 1; todo.push(k); } };
          for (let x = 0; x < w; x++) { visit(x); if (fromBelow) visit((h - 1) * w + x); }
          for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
          while (todo.length) {
            const k = todo.pop();
            const x = k % w;
            if (x > 0) visit(k - 1);
            if (x < w - 1) visit(k + 1);
            if (k >= w) visit(k - w);
            if (k < w * (h - 1)) visit(k + w);
          }
          let holes = 0;
          for (let k = 0; k < w * h; k++) if (!open[k] && world(k)) holes++;
          return { holes, picture: c.toDataURL('image/jpeg', 0.8) };
        };
        const out = { bonnet: look(false) };
        const to = (x, y, z) => playerModel.root.localToWorld(camera.position.clone().set(x, y, z));
        camera.fov = 40;
        camera.updateProjectionMatrix();
        for (const [name, from, at] of [['ahead', [0.9, 1.7, 5.4], [0, 0.7, 1]], ['side', [4.6, 1.4, 2.6], [0, 0.7, 0.9]], ['above', [1.6, 3.4, 3.6], [0, 0.8, 1.2]]]) {
          camera.position.copy(to(...from));
          camera.lookAt(to(...at));
          out[name] = look(true);
        }
        camera.position.copy(saved[0]);
        camera.quaternion.copy(saved[1]);
        camera.fov = saved[2];
        camera.updateProjectionMatrix();
        scene.background = background;
        scene.fog = fog;
        for (const o of hidden) o.visible = true;
        for (const [o, m] of glass) o.material = m;
        return out;
      });
      for (const [view, { holes, picture }] of Object.entries(views)) {
        if (front === 0) whole[view] = holes;
        // Between mirror arm and door there may be street, also on a whole car
        const more = holes - whole[view];
        const ok = more < 90 && !(view === 'bonnet' && holes > 60);
        if (!ok) bad++;
        if (!ok) console.log(`HOLE ${car} front ${front} ${view}: ${holes} pixels, whole ${whole[view]}`);
        if (shots && (front === 0 || front === 100 || !ok)) fs.writeFileSync(`${shots}/${car}-${view}-${front}.jpg`, Buffer.from(picture.split(',')[1], 'base64'));
      }
    }
    console.log(`looked at ${car}`);
  }
  await page.close();
}));
await browser.close();
console.log(bad ? `${bad} problems` : 'No street shows through any car.');
process.exit(bad ? 1 : 0);
