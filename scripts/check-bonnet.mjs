#!/usr/bin/env node
/**
 * Looks from the driver's seat of every vehicle and fails when the world shows through the
 * car: below the upper edge of the bonnet, between the pillars, there may be only car.
 *
 * Usage: node scripts/check-bonnet.mjs <url of a running build> [folder for pictures] [WxH,WxH]
 * Needs playwright. London and New York, for both sides of the driver.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, shots, sizes = '568x320,825x360,844x362'] = process.argv;
const CARS = process.env.CARS?.split(',') ?? ['compact_hatch', 'classic_sedan', 'modern_taxi', 'urban_suv', 'city_van', 'utility_pickup', 'rubicon_4x4', 'gt_sport_coupe', 'city_tuk_tuk'];
if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
await Promise.all((process.env.CITIES ?? 'metro_central,london_thames').split(',').map(async (city) => {
  const page = await browser.newPage({ viewport: { width: 825, height: 360 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); bad++; });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low', cameraMode: 'inside', trafficDensity: 0.1 });
  if (process.env.MAP) await page.addInitScript(() => { window.__map = true; });
  await page.goto(`${url}?debug=1&parts=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.view === 'inside' && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  for (const car of CARS) {
    for (const front of (process.env.FRONT ?? '0,30,60,100').split(',').map(Number)) {
      await page.evaluate(([car, front]) => {
        const e = window.__sawariEngine;
        const s = e.saveData;
        s.ownedVehicles[car] = { ...Object.values(s.ownedVehicles)[0], vehicleId: car, paintHex: '#f2a60c', damage: { front, rear: 0, left: 0, right: 0, windshield: 0, overallCondition: 100 - front / 2 } };
        const next = { ...s, selectedVehicleId: car };
        window.__sawariUi.onSaveUpdated(next);
        e.refreshPlayerAppearance(next);
      }, [car, front]);
      await page.waitForTimeout(front === 0 ? 1500 : 200);
      await page.waitForFunction((car) => window.__sawariEngine.cockpit?.shown && window.__sawariEngine.cockpit.model === window.__sawariEngine.playerModel && window.__sawariEngine.cockpit.isTuk === (car === 'city_tuk_tuk') && window.__sawariEngine.saveData.selectedVehicleId === car, car, { timeout: 30000 });
      const worst = await page.evaluate((sizes) => {
        const e = window.__sawariEngine;
        const { scene, renderer, camera, cockpit, playerModel } = e;
        const inCar = new Set();
        playerModel.chassisGroup.traverse((o) => inCar.add(o));
        const hidden = [];
        scene.traverseVisible((o) => { if ((o.isMesh || o.isPoints || o.isSprite || o.isLine) && !inCar.has(o)) hidden.push(o); });
        for (const o of hidden) o.visible = false;
        const glass = [];
        cockpit.group.traverse((o) => { if (o.isMesh && o.material.transparent && o.visible) glass.push(o); });
        for (const o of glass) o.visible = false;
        const { background, fog } = scene;
        scene.fog = null;
        scene.background = playerModel.paintMaterial.color.clone().setRGB(1, 0, 1);
        const paint = [];
        const rest = [];
        playerModel.chassisGroup.traverse((o) => { if (o.isMesh && o.visible) (o.material === playerModel.paintMaterial || o.name === 'under_bonnet' ? paint : rest).push(o); });
        const eye = camera.position.clone();
        const turn = camera.quaternion.clone();
        const { aspect } = camera;
        const old = renderer.getSize({ set(x, y) { this.x = x; this.y = y; return this; }, copy(v) { return this.set(v.x, v.y); }, floor() { return this; } });
        const c = document.createElement('canvas');
        const g = c.getContext('2d', { willReadFrequently: true });
        const look = (w, h) => {
          c.width = w;
          c.height = h;
          renderer.render(scene, camera);
          g.drawImage(renderer.domElement, 0, 0, w, h);
          return g.getImageData(0, 0, w, h).data;
        };
        const world = (d, i) => d[i] > 200 && d[i + 1] < 60 && d[i + 2] > 200;
        let worst = { share: 0, at: '' };
        for (const size of sizes) {
          const [w, h] = size.split('x').map(Number);
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          for (const [dx, dy, dz, yaw, pitch] of [[0, 0, 0, 0, 0], [0.035, 0.01, 0.045, 0, 0], [-0.035, -0.01, -0.035, 0, -0.06], [0, 0, 0, 0.5, 0], [0, 0, 0, -0.5, 0], [0, 0, 0, 0, -0.3]]) {
            const v = eye.clone().set(dx, dy, dz).applyQuaternion(playerModel.root.quaternion);
            camera.position.copy(eye).add(v);
            camera.quaternion.copy(turn);
            camera.rotateY(yaw);
            camera.rotateX(pitch);
            camera.updateMatrixWorld(true);
            for (const o of rest) o.visible = false;
            const only = look(w, h);
            for (const o of rest) o.visible = true;
            const all = look(w, h);
            // Between the feet of the pillars; outside them one looks past the car
            const foot = (playerModel.root && cockpit.isTuk ? [-0.6, 0.6] : [-0.96, 0.96]).map((u) => ((playerModel.chassisGroup.localToWorld(cockpit.screenPoint(u, 0)).project(camera).x + 1) / 2) * w);
            const [from, to] = [Math.max(0, Math.ceil(Math.min(...foot))), Math.min(w, Math.floor(Math.max(...foot)))];
            let holes = 0;
            for (let x = from; x < to; x++) {
              let y = 0;
              while (y < h && world(only, (y * w + x) * 4)) y++;
              for (y += 2; y < h; y++) if (world(all, (y * w + x) * 4)) holes++;
            }
            if (holes / (w * h) > worst.share) worst = { map: window.__map ? (() => { const im = g.getImageData(0, 0, w, h); for (let x = from; x < to; x++) { let y = 0; while (y < h && world(only, (y * w + x) * 4)) y++; for (y += 2; y < h; y++) if (world(all, (y * w + x) * 4)) im.data.set([0, 255, 0, 255], (y * w + x) * 4); } g.putImageData(im, 0, 0); return c.toDataURL(); })() : '', share: holes / (w * h), at: `${size} head ${dx},${dy},${dz} turn ${yaw},${pitch}` };
          }
        }
        camera.position.copy(eye);
        camera.quaternion.copy(turn);
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        renderer.setSize(old.x, old.y, false);
        scene.background = background;
        scene.fog = fog;
        for (const o of [...hidden, ...glass]) o.visible = true;
        return worst;
      }, sizes.split(','));
      if (process.env.MAP && worst.map) fs.writeFileSync(`${shots}/map-${city}-${car}-${front}.png`, Buffer.from(worst.map.split(',')[1], 'base64'));
      const ok = worst.share < 0.003;
      if (!ok) bad++;
      if (!ok || front === 0) console.log(`${ok ? 'ok  ' : 'HOLE'} ${city} ${car} front ${front}: ${(worst.share * 100).toFixed(2)} % ${worst.at}`);
      if (shots && (front === 0 || front === 100)) {
        await page.evaluate(() => { document.getElementById('ui-fit').style.visibility = 'hidden'; window.__sawariEngine.drawScene(); });
        await page.screenshot({ path: `${shots}/${city}-${car}-${front}.png` });
      }
    }
  }
}));
await browser.close();
console.log(bad ? `${bad} problems` : 'No road shows through any car.');
process.exit(bad ? 1 : 0);
