#!/usr/bin/env node
/**
 * Is the motion even when the pictures come unevenly, as on a phone? Drives along straight streets with
 * several patterns of picture times and looks at what is drawn: the speed of the taxi, of the camera and of
 * the cars round it, the distance from camera to taxi, the turning of wheels.
 * A picture is judged against its neighbours, so speeding up and braking count little.
 *
 * Usage: node scripts/check-smooth.mjs <url of a running build> [cities]
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';
import { realTime } from './lib/realTime.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,cairo_nile'] = process.argv;
const PATTERNS = { phone: [45, 80, 50, 66, 40, 85, 60], mixed: [22, 50, 28, 36, 45, 24, 33], sixty: [16.7, 16.7, 16.7, 33.3, 16.7], ninety: [11.1, 11.1, 22.2, 11.1], thirty: [33.3, 33.3, 33.3, 50, 33.3] };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
await Promise.all(cities.split(',').map(async (city) => {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', city, e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low' });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}${process.env.LOOK ? `&look=${process.env.LOOK}` : ''}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  await page.waitForTimeout(4000);
  await page.evaluate(autodrive);
  await page.evaluate(realTime);
  for (const [name, pattern] of Object.entries(PATTERNS)) {
    const r = await page.evaluate(async (pattern) => {
      const e = window.__sawariEngine;
      const edge = [...e.roadGraph.adjacency.values()].flat().sort((a, b) => b.path.length - a.path.length)[0];
      const q = edge.path.poseAt(12);
      const h = Math.atan2(q.dirX, q.dirZ);
      e.emergency.reset();
      e.physics.resetVehicleUpright(q.x, q.z, h);
      for (let i = 0; i < 20; i++) window.__frame(50);
      e.physics.carryOn(Math.sin(h) * 12, Math.cos(h) * 12);
      const rows = [];
      let t = 0;
      for (let i = 0; t < Math.min(5000, (edge.path.length - 40) * 70); i++) {
        const ms = pattern[i % pattern.length];
        // A steady foot, so that only the drawing can be uneven
        window.__frame(ms, { throttle: 0.35 });
        t += ms;
        if (t < 1200) continue;
        const p = e.playerModel.root.position;
        const c = e.camera.position;
        const cars = new Map(e.traffic.agents.filter((a) => !a.resting && !a.hidden && a.speedMs > 5 && a.placedSec > 1 && Math.hypot(a.x - p.x, a.z - p.z) < 90).map((a) => [a.index, [a.x, a.z]]));
        const people = new Map(e.pedestrians.walkers.map((w, k) => [k, w]).filter(([, w]) => !w.resting && !w.hidden && !w.stay && w.fallTimer <= 0 && w.placedSec > 1 && Math.hypot(w.worldX - p.x, w.worldZ - p.z) < 60).map(([k, w]) => [k, [w.worldX, w.worldZ]]));
        // Whoever runs into something may stop at once
        if (rows.length && e.speedKmh / 3.6 < rows[rows.length - 1].true - 0.6) break;
        // The gap counts from the middle of the taxi, round which the camera swings
        // After a knock the game holds the whole picture for a moment, on purpose: only the way to the next picture is left out
        rows.push({ held: e.hitstopTimer > 0, s: ms / 1000, car: [p.x, p.z], cam: [c.x, c.z], gap: Math.hypot(c.x - p.x, c.y - p.y - 1.2, c.z - p.z), spin: e.playerModel.wheels[0].spinMesh.rotation.x, cars, people, true: e.speedKmh / 3.6 });
      }
      const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      /** Uneven share of a row of speeds, each against the mean of its two neighbours: the 95th of a hundred. */
      const uneven = (v) => {
        const out = [];
        for (let i = 1; i < v.length - 1; i++) if (v[i - 1] !== null && v[i] !== null && v[i + 1] !== null) out.push(Math.abs(v[i] - (v[i - 1] + v[i + 1]) / 2) / Math.max(0.8, v[i]));
        out.sort((a, b) => a - b);
        return out.length ? +(100 * out[Math.floor(out.length * 0.95)]).toFixed(1) : 0;
      };
      const speeds = (get) => rows.slice(1).map((r, i) => { const [a, b] = [get(rows[i]), get(r)]; return a && b && !rows[i].held ? d(a, b) / r.s : null; });
      /** On a corner the straight line between two pictures is shorter than the way: that is not a jerk. */
      const turns = (get) => { const at = rows.map(get); return at.slice(1).map((b, i) => { const [a, z] = [at[i], at[i + 2]]; const w = at[i - 1]; const bend = (p, q, s) => p && q && s ? Math.abs(Math.atan2((q[0] - p[0]) * (s[1] - q[1]) - (q[1] - p[1]) * (s[0] - q[0]), (q[0] - p[0]) * (s[0] - q[0]) + (q[1] - p[1]) * (s[1] - q[1]))) : 0; return bend(a, b, z) > 0.12 || bend(w, a, b) > 0.12; }); };
      const many = (key) => {
        const ids = new Set(rows.flatMap((r) => [...r[key].keys()]));
        return Math.max(0, ...[...ids].map((id) => uneven(speeds((r) => r[key].get(id)).map((v, i, l) => (key === 'people' && turns((r) => r[key].get(id))[i] ? null : v)))).sort((a, b) => a - b).slice(0, Math.ceil(ids.size * 0.9)));
      };
      const gaps = rows.slice(1, -1).map((r, i) => rows[i].held || r.held ? 0 : Math.abs(r.gap - (rows[i].gap + rows[i + 2].gap) / 2)).sort((a, b) => a - b);
      const way = speeds((r) => r.car);
      return {
        'taxi %': uneven(way), 'camera %': uneven(speeds((r) => r.cam)), 'wheels %': uneven(rows.slice(1).map((r, i) => (rows[i].held ? null : (r.spin - rows[i].spin) / r.s))),
        'cars %': many('cars'), 'people %': many('people'),
        'gap cm': +(100 * gaps[Math.floor(gaps.length * 0.95)]).toFixed(2),
        'speed drawn of true': +(way.reduce((a, b, i) => a + b * rows[i + 1].s, 0) / rows.slice(1).reduce((a, r) => a + r.true * r.s, 0)).toFixed(3),
        pictures: rows.length,
      };
    }, pattern);
    const ok = r['taxi %'] < 3 && r['camera %'] < 3 && r['wheels %'] < 3 && r['cars %'] < 3 && r['people %'] < 3 && r['gap cm'] < 0.5 && Math.abs(r['speed drawn of true'] - 1) < 0.02;
    if (!ok) bad++;
    console.log(ok ? 'ok  ' : 'FAIL', city, name, JSON.stringify(r));
  }
  await page.close();
}));
await browser.close();
console.log(bad ? 'The motion is uneven.' : 'The motion is even at every pattern.');
process.exit(bad ? 1 : 0);
