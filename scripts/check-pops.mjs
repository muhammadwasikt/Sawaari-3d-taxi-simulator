#!/usr/bin/env node
/**
 * Does anything appear, vanish or jump before the player's eyes? Drives through every city and looks at
 * each picture from the camera: cars, parked cars, people, and the things that stand on the pavement.
 * What is hidden by a house or outside the picture does not count, nor does what is further than 80 m.
 *
 * Usage: node scripts/check-pops.mjs <url of a running build> [cities] [minutes] [quality]
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile', minutes = '5', quality = 'low'] = process.argv;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
await Promise.all(cities.split(',').map(async (city) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 300 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', city, e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: quality });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  await page.waitForTimeout(12000);
  await page.evaluate(autodrive);
  const r = await page.evaluate(async (minutes) => {
    const e = window.__sawariEngine;
    const { camera } = e;
    const NEAR = 80;
    /** In the picture and not behind a house. `wide` is the size of the thing in metres. */
    const seenBy = (camera, x, z, wide) => {
      const [dx, dz] = [x - camera.position.x, z - camera.position.z];
      const d = Math.hypot(dx, dz);
      if (d > NEAR || d < 0.5) return false;
      const f = camera.turn;
      const l = Math.hypot(f.x, f.z) || 1;
      const half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
      const off = Math.acos(Math.max(-1, Math.min(1, (dx * f.x + dz * f.z) / (d * l))));
      if (off > half + Math.atan(wide / d) * 0.5) return false;
      const n = Math.ceil(d / 0.8);
      for (let i = 1; i < n; i++) if (e.cityWorld.isInsideBuilding(camera.position.x + (dx * i) / n, camera.position.z + (dz * i) / n)) return false;
      return true;
    };
    const look = () => ({ position: camera.position.clone(), turn: camera.getWorldDirection(camera.position.clone()), fov: camera.fov, aspect: camera.aspect });
    let [before, after] = [look(), look()];
    /** The place itself was in this picture and in the last one: whoever comes round a corner does not count. */
    const seen = (x, z, wide) => seenBy(before, x, z, wide) && seenBy(after, x, z, wide);
    const found = {};
    const examples = [];
    const note = (kind, x, z, t) => {
      found[kind] = (found[kind] ?? 0) + 1;
      if (examples.length < 12) examples.push([+t.toFixed(1), kind, Math.round(Math.hypot(x - camera.position.x, z - camera.position.z))]);
    };
    /** Everything that is drawn now, by a name that stays. */
    const all = () => {
      const m = new Map();
      for (const a of e.traffic.agents) if (!a.resting && Math.hypot(a.x - e.lastPlayerX, a.z - e.lastPlayerZ) < 190) m.set(a, ['car', a.x, a.z, 3]);
      e.pedestrians.walkers.forEach((w) => { if (w.rig?.root.visible) m.set(w, ['person', w.worldX, w.worldZ, 0.6]); });
      const fleet = e.traffic.fleet;
      for (const c of fleet?.standing ?? []) m.set(c, ['parked car', c.x, c.z, 3]);
      for (const s of e.cityWorld.shownThings?.() ?? []) m.set(s, [`thing ${s.part}`, s.x, s.z, 1]);
      return m;
    };
    const dt = 1 / 15;
    let last = null;
    let shots = 0;
    for (let i = 0; i < (minutes * 60) / dt; i++) {
      if (!e.jobs.activeJob && e.jobs.pendingDispatchOffer) e.acceptDispatchOffer();
      if (e.gameState === 'ride_summary') e.setGameState('playing');
      const scene = e.shot !== null;
      const from = camera.position.clone();
      window.__step(false, 11, dt / 2);
      window.__step(false, 11, dt / 2);
      const now = all();
      [before, after] = [after, look()];
      // Across a cut nothing can be compared
      const cut = scene !== (e.shot !== null) || camera.position.distanceTo(from) > 4;
      if (last && !cut) {
        shots++;
        for (const [k, [kind, x, z, wide]] of now) {
          const was = last.get(k);
          if (!was) { if (seen(x, z, wide)) note(`${kind} appears`, x, z, i * dt); }
          else if (Math.hypot(x - was[1], z - was[2]) > 2.6) {
            if (seen(x, z, wide)) note(`${kind} jumps here`, x, z, i * dt);
            if (seen(was[1], was[2], wide)) note(`${kind} jumps away`, was[1], was[2], i * dt);
          }
        }
        for (const [k, [kind, x, z, wide]] of last) if (!now.has(k) && seen(x, z, wide)) note(`${kind} vanishes`, x, z, i * dt);
      }
      last = now;
      if (i % 60 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    return { found, examples, pictures: shots };
  }, Number(minutes));
  const n = Object.values(r.found).reduce((a, b) => a + b, 0);
  if (n) bad++;
  console.log(n ? 'FAIL' : 'ok  ', city, quality, JSON.stringify(r));
  await page.close();
}));
await browser.close();
console.log(bad ? 'Things appear or vanish in sight.' : 'Nothing appears, vanishes or jumps in sight.');
process.exit(bad ? 1 : 0);
