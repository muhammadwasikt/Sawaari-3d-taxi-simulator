#!/usr/bin/env node
/**
 * Drives into everything at full speed: from the ends of the streets and from bridges, in 24
 * directions, with the fastest and the heaviest car, in small and in large steps of time.
 * No car may end up behind the fence, on the water or in a house.
 *
 * Usage: node scripts/check-walls.mjs <url of a running build> [city,city] [starts per city]. Needs playwright.
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile', starts = '14'] = process.argv;
let bad = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
await Promise.all(cities.split(',').map(async (city) => {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { console.log(city, 'PAGE ERROR', e.message); bad++; });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'lowest', trafficDensity: 0, pedestrianDensity: 0 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 110000 });
  await page.waitForTimeout(1500);
  await page.evaluate(autodrive);
  for (const car of ['gt_sport_coupe', 'city_van']) {
    await page.evaluate((car) => {
      const e = window.__sawariEngine;
      const s = e.saveData;
      s.ownedVehicles[car] = { ...Object.values(s.ownedVehicles)[0], vehicleId: car, upgrades: { engine: 3, handling: 0, durability: 0 } };
      const next = { ...s, selectedVehicleId: car };
      window.__sawariUi.onSaveUpdated(next);
      e.refreshPlayerAppearance(next);
    }, car);
    await page.waitForTimeout(1500);
    const r = await page.evaluate((count) => {
      const e = window.__sawariEngine;
      const { isOutOfBounds: out, isInsideBuilding: house } = e.cityWorld;
      const nodes = [...e.roadGraph.nodesById.values()];
      // The outermost corners and those near water come first
      const wet = (n) => { for (let a = 0; a < 6.28; a += 0.4) for (const d of [15, 30]) if (out(n.x + Math.sin(a) * d, n.z + Math.cos(a) * d)) return 1; return 0; };
      nodes.sort((a, b) => wet(b) - wet(a) || Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z));
      const step = Math.max(1, Math.floor(nodes.filter(wet).length / count));
      const res = { runs: 0, top: 0, faults: [] };
      for (let i = 0; i < count; i++) {
        const n = nodes[i * step];
        if (!n || out(n.x, n.z)) continue;
        for (let k = 0; k < 24; k++) {
          const h = (k * Math.PI) / 12;
          const dt = k % 2 ? 1 / 8 : 1 / 30;
          e.physics.resetVehicleUpright(n.x, n.z, h);
          const body = e.physics.playerBody;
          body.setLinvel({ x: Math.sin(h) * 42, y: 0, z: Math.cos(h) * 42 }, true);
          let p = null;
          for (let t = 0; t < 4; t += dt) {
            p = e.physics.step(dt, { throttle: 1, brake: 0, steer: 0, handbrake: false });
            res.top = Math.max(res.top, p.speedKmh);
          }
          res.runs++;
          const { x, z } = p.position;
          if (out(x, z) || (house(x, z) && house(x + 0.8, z) && house(x - 0.8, z) && house(x, z + 0.8) && house(x, z - 0.8))) res.faults.push(`from ${Math.round(n.x)},${Math.round(n.z)} heading ${k * 15} to ${Math.round(x)},${Math.round(z)} ${out(x, z) ? 'outside' : 'in a house'}`);
        }
      }
      return res;
    }, Number(starts));
    if (r.faults.length || r.runs < 100) bad++;
    console.log(`${r.faults.length ? 'BAD ' : 'ok  '} ${city} ${car}: ${r.runs} crashes at up to ${Math.round(r.top)} km/h, ${r.faults.length} got through`);
    for (const f of r.faults.slice(0, 5)) console.log(`     ${f}`);
  }
  await page.close();
}));
await browser.close();
process.exit(bad ? 1 : 0);
