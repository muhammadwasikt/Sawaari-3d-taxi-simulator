#!/usr/bin/env node
/**
 * Rain starts and ends while the game runs: how long until everybody on foot has an umbrella, a hood or
 * runs, does anybody stay on a bench, does an umbrella stick in a house or in another one, are they all put
 * away again when it is dry.
 *
 * Usage: node scripts/check-rain.mjs <url of a running build> [cities] [quality]
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,cairo_nile', quality = 'low'] = process.argv;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
for (const city of cities.split(',')) {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', city, e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: quality, trafficDensity: 0.4, weather: 'clear' });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing' && window.__sawariEngine.pedestrians.walkers.filter((w) => w.rig).length > 11, null, { timeout: 300000 });
  await page.evaluate(autodrive);
  const r = await page.evaluate(() => {
    const e = window.__sawariEngine;
    const P = e.pedestrians;
    P.walkers.forEach((w) => { w.fresh = false; });
    const out = { covered: null, dry: null, sitting: 0, houses: 0, crossed: 0, looks: 0 };
    const seen = () => P.walkers.filter((w) => !w.resting && w.rig?.root.visible && w.fallTimer <= 0 && !w.stay?.seat);
    window.__run(3);
    e.updateSettings({ ...e.settings, weather: 'rain' });
    let t = 0;
    for (; t < 12; t += 1 / 30) { window.__step(false, 0); if (out.covered === null && seen().every((w) => w.cover > 0.95)) out.covered = +t.toFixed(1); }
    for (; t < 60; t += 1 / 30) {
      window.__step(true, 6);
      if (t < 16) continue;
      out.sitting = Math.max(out.sitting, P.walkers.filter((w) => !w.resting && w.stay?.seat).length);
      const u = P.wear.umbrellas;
      const spots = [];
      const m = u.matrix.clone();
      for (let i = 0; i < u.count; i++) { u.getMatrixAt(i, m); const x = m.elements; spots.push([x[12] + x[4] * 0.8, x[13] + x[5] * 0.8, x[14] + x[6] * 0.8, Math.hypot(x[0], x[1], x[2]) * 0.5]); }
      for (const [i, a] of spots.entries()) {
        out.looks++;
        if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => e.cityWorld.isInsideBuilding(a[0] + dx * a[3] * 0.9, a[2] + dz * a[3] * 0.9))) out.houses++;
        for (const b of spots.slice(i + 1)) if (Math.hypot(a[0] - b[0], a[2] - b[2]) < (a[3] + b[3]) * 0.9 && Math.abs(a[1] - b[1]) < 0.06) out.crossed++;
      }
    }
    e.updateSettings({ ...e.settings, weather: 'clear' });
    for (t = 0; t < 12 && out.dry === null; t += 1 / 30) { window.__step(false, 0); if (P.walkers.every((w) => w.resting || w.cover < 0.05)) out.dry = +t.toFixed(1); }
    return out;
  });
  const ok = r.covered !== null && r.covered <= 5 && r.dry !== null && r.dry <= 5 && r.sitting === 0 && r.houses < r.looks * 0.01 && r.crossed < r.looks * 0.02;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', city, quality, JSON.stringify(r));
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
