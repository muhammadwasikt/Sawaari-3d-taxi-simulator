#!/usr/bin/env node
/**
 * The same places at the same times, for comparing the light of two builds or of ?look=old with now:
 * the starting street by day, at dusk, by night dry and in rain, and a street that runs across it at dusk.
 *
 * Usage: node scripts/film-look.mjs <url> <folder> <name> [cities] [qualities] [query, such as "&look=old"]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, folder, name, cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile', tiers = 'high,low', query = ''] = process.argv;
fs.mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const city of cities.split(',')) for (const tier of tiers.split(',')) {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => console.log(city, tier, 'ERROR', e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: tier, trafficDensity: 0.8 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}${query}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 150000 });
  await page.waitForTimeout(3500);
  await page.addStyleTag({ content: '#hud,.hud,#hud *,.hint{visibility:hidden!important}' });
  await page.evaluate(autodrive);
  for (const [shot, time, weather, across] of [['day', 'day', 'clear', false], ['dusk', 'sunset', 'clear', false], ['cross', 'sunset', 'clear', true], ['night', 'night', 'clear', false], ['rain', 'night', 'rain', false]]) {
    await page.evaluate(async ([t, w, cross]) => {
      const e = window.__sawariEngine;
      Object.assign(e.settings, { timeOfDay: t, weather: w, cameraMode: 'chase' });
      e.applyAtmosphere();
      await e.spawnPlayerAtStart();
      window.__run(0.3, 0);
      if (cross) {
        // The longest street near by that runs across the starting one
        const [x, z, h] = [e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad()];
        let best = null;
        for (const n of e.roadGraph.nodesById.values()) for (const d of e.roadGraph.adjacency.get(n.id) ?? []) {
          if (Math.hypot(n.x - x, n.z - z) > 220 || d.against) continue;
          const p = d.path.poseAt(d.path.length * 0.3);
          if (Math.abs(p.dirX * Math.sin(h) + p.dirZ * Math.cos(h)) < 0.35 && (!best || d.distance > best.d.distance)) best = { d, p };
        }
        if (best) {
          const { p, d } = best;
          const q = (d.segment.width / 4) * (e.roadGraph.drivingSide === 'right' ? 1 : -1);
          e.physics.resetVehicleUpright(p.x - p.dirZ * q, p.z + p.dirX * q, Math.atan2(p.dirX, p.dirZ));
        }
      }
      window.__run(4, 0);
      for (let i = 0; i < 4; i++) window.__step(true, 0, 1 / 30, (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true }));
    }, [time, weather, across]);
    await page.waitForTimeout(1200);
    await page.evaluate(() => { for (let i = 0; i < 2; i++) window.__step(true, 0, 1 / 30, (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true })); });
    await page.screenshot({ path: `${folder}/${name}_${city}_${tier}_${shot}.png` });
  }
  await page.close();
}
await browser.close();
