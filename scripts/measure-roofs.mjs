#!/usr/bin/env node
/**
 * Writes how high the roof is over the seats of the cars a player drives, into src/3d/vehicles/roofs.json: the outer
 * sheet from above, every five centimetres along the car, the lowest place across the width of a head. By it people
 * find out how they have to sit (src/sim/scenes/posture.ts).
 * Usage: node scripts/measure-roofs.mjs <url of a running build, .../play>
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';
import { roofs } from './lib/roof.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const CARS = ['compact_hatch', 'classic_sedan', 'modern_taxi', 'urban_suv', 'city_van', 'utility_pickup', 'rubicon_4x4', 'gt_sport_coupe', 'city_tuk_tuk'];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 320, height: 240 }, serviceWorkers: 'block' });
await page.route((u) => !['localhost', '127.0.0.1'].includes(u.hostname), (r) => r.abort());
await page.addInitScript(pretendGpu, { graphicsQuality: 'low', trafficDensity: 0, pedestrianDensity: 0 });
await page.goto(`${process.argv[2]}?debug=1&autostart=1&city=metro_central`);
await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
await page.waitForTimeout(2000);
await page.evaluate(autodrive);
await page.evaluate(roofs);
const out = {};
for (const car of CARS) {
  await page.evaluate((id) => {
    const e = window.__sawariEngine;
    const s = e.saveData;
    window.__model = e.playerModel;
    s.ownedVehicles[id] = { ...Object.values(s.ownedVehicles)[0], vehicleId: id };
    const next = { ...s, selectedVehicleId: id };
    window.__sawariUi.onSaveUpdated(next);
    e.refreshPlayerAppearance(next);
  }, car);
  await page.waitForFunction((id) => window.__sawariEngine.saveData.selectedVehicleId === id && window.__sawariEngine.playerModel !== window.__model && window.__sawariEngine.driver, car, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(500);
  Object.assign(out, await page.evaluate(() => {
    const { carFrame: f } = window.__sawariEngine;
    const roof = window.__roof();
    const line = (seat) => {
      const from = Math.round((seat.z - 0.4) * 20) / 20;
      const heights = Array.from({ length: 21 }, (_, i) => {
        let low = Infinity;
        for (let dx = -4; dx <= 4; dx++) for (const dz of [0, 1]) {
          const y = roof.get((Math.round(seat.x / 0.03) + dx) * 1000 + Math.round((from + i * 0.05) / 0.03) + dz);
          if (y !== undefined) low = Math.min(low, y);
        }
        return low === Infinity ? null : +low.toFixed(3);
      });
      return { from, heights };
    };
    return { [f.spec.model ?? f.spec.vehicleClass]: { driver: line(f.driverSeat), guest: line(f.rearSeat) } };
  }));
}
await browser.close();
const file = new URL('../src/3d/vehicles/roofs.json', import.meta.url);
fs.writeFileSync(file, `{\n${Object.entries(out).map(([k, v]) => `  "${k}": ${JSON.stringify(v)}`).join(',\n')}\n}\n`);
console.log(fs.readFileSync(file, 'utf8'));
