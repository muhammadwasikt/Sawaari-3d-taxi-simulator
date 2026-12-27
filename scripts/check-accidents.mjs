#!/usr/bin/env node
/**
 * Accidents all over the cities, on crossings, in narrow streets, before walls: does each one tell its
 * story within half a minute, can the people be seen, do the vehicles stand in nothing?
 *
 * Usage: node scripts/check-accidents.mjs <url of a running build> [cities] [accidents per city] [ms per picture] [folder for pictures]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';
import { realTime } from './lib/realTime.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile', count = '20', ms = '50', shots] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const city of cities.split(',')) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', city, e.message, (e.stack ?? '').split('\n')[1]); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low', trafficDensity: 1 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}${process.env.LOOK ? `&look=${process.env.LOOK}` : ''}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  await page.waitForFunction(() => window.__sawariEngine.emergency.stock.police && window.__sawariEngine.emergency.stock.ambulance, null, { timeout: 60000 });
  await page.evaluate(autodrive);
  await page.evaluate(realTime);
  let faulty = 0;
  let n = 0;
  const totals = [];
  const away = {};
  for (let k = 0; k < Number(count); k++) {
    const r = await page.evaluate(async ({ k, ms, pictures }) => {
      const e = window.__sawariEngine;
      const edges = [...e.roadGraph.adjacency.values()].flat();
      const edge = edges[(k * 7919 + 13) % edges.length];
      // In the middle of a street, close to its end, and across it
      const q = edge.path.poseAt(edge.path.length * [0.5, 0.12, 0.85][k % 3]);
      const h = Math.atan2(q.dirX, q.dirZ) + (k % 5 === 4 ? 1.2 : 0);
      e.emergency.reset();
      e.physics.resetVehicleUpright(q.x, q.z, h);
      for (let i = 0; i < 1200 / ms; i++) window.__frame(ms);
      if (Math.hypot(e.lastPlayerX - q.x, e.lastPlayerZ - q.z) > 3) return null;
      window.__hit();
      window.__fresh();
      const box = (b, x, z) => {
        const [dx, dz, s, c] = [x - b.x, z - b.z, Math.sin(b.headingRad), Math.cos(b.headingRad)];
        return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - b.halfW), Math.max(0, Math.abs(dx * s + dz * c) - b.halfL));
      };
      const corners = (b) => [-1, 0, 1].flatMap((u) => [-1, 0, 1].map((v) => [b.x + Math.cos(b.headingRad) * u * (b.halfW - 0.1) + Math.sin(b.headingRad) * v * (b.halfL - 0.1), b.z - Math.sin(b.headingRad) * u * (b.halfW - 0.1) + Math.cos(b.headingRad) * v * (b.halfL - 0.1)]));
      const faults = {};
      const held = {};
      const add = (f) => (faults[f] = (faults[f] ?? 0) + 1);
      const parts = {};
      const out = [];
      let [t, first, looks, clear] = [0, null, 0, 0];
      let place = '';
      for (; t < 40 && (t < 0.3 || !window.__free()); t += ms / 1000) {
        window.__frame(ms);
        const m = e.emergency;
        const part = m.show?.part ?? 'before';
        parts[part] = (parts[part] ?? 0) + ms / 1000;
        if (part === 'rescue' || part === 'bare') {
          const how = window.__patient();
          // In the last step the doors shut behind the stretcher
          if (how && how !== 'seen' && m.rescue?.timeline.past('unload') && !(m.rescue?.timeline.past('strap') && !m.rescue.timeline.is('load'))) add(`patient ${how}`);
        }
        if (first === null && e.shot) first = t;
        const taxi = e.taxiBox(e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad());
        for (const b of m.boxes) {
          if (corners(b).some(([x, z]) => e.cityWorld.isInsideBuilding(x, z))) add('vehicle in a house');
          if (corners(b).some(([x, z]) => box(taxi, x, z) < 0.05)) add('vehicle in the taxi');
        }
        // Hands are where they work: on the patient, the bed, the doors
        if (m.rescue) for (const a of m.medics ?? []) for (const s of ['l', 'r']) {
          const q = a.reaches[s];
          if (q.wanted === 1 && q.weight > 0.93 && q.exact) (held[m.rescue.timeline.step] ??= []).push(a.hand(s).distanceTo(q.target) * 100);
        }
        // What the picture is about is really in it: from the lens to head or chest, past houses and vehicles
        const people = m.picture?.people.filter((p) => (p.weight ?? 1) > 0.6) ?? [];
        if (e.shot && people.length && part !== 'away') {
          const eye = e.camera.position;
          const boxes = [{ ...taxi }, ...m.boxes, ...e.traffic.boxesNear(eye.x, eye.z, 14)];
          const free = people.filter((p) => [p.head, p.body].some((y) => {
            const v = eye.clone().set(p.x, y, p.z).project(e.camera);
            if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || v.z > 1) return false;
            for (let i = 1; i < 40; i++) {
              const [x, yy, z] = [eye.x + ((p.x - eye.x) * i) / 42, eye.y + ((y - eye.y) * i) / 42, eye.z + ((p.z - eye.z) * i) / 42];
              if (e.cityWorld.isInsideBuilding(x, z) || boxes.some((b) => yy < (b.height ?? 1.5) - 0.1 && box(b, x, z) < 0.01)) return false;
            }
            return true;
          }));
          looks++;
          if (free.length >= people.length / 2) clear++;
        }
        if (pictures && e.shot && place !== e.shotPlace) { place = e.shotPlace; e.drawScene(); out.push(e.renderer.domElement.toDataURL('image/jpeg', 0.8)); }
      }
      // Nothing of it stays behind
      for (let i = 0; i < 2000 / ms; i++) window.__frame(ms);
      if ((window.__watch.glide ?? 0) > 1.5) add(`camera glides ${window.__watch.glide.toFixed(1)} m/s after a cut`);
      if (window.__watch.jolts) add(`jolt ${JSON.stringify(window.__watch.jolts)}`);
      const m = e.emergency;
      if ((m.medics ?? []).some((a) => a.rig.root.visible) || m.stretcher?.group.visible || m.officer?.actor.rig.root.visible) add('people left behind');
      if (m.police || m.ambulance || m.policeState !== 'idle' || m.ambulanceState !== 'idle') add('vehicle left behind');
      return { at: [Math.round(q.x), Math.round(q.z)], first, total: +t.toFixed(1), parts: Object.fromEntries(Object.entries(parts).map(([a, b]) => [a, +b.toFixed(1)])), seen: looks ? clear / looks : 0, faults, inside: window.__watch.inside, fly: window.__watch.fly, jumps: window.__watch.jumps, held: Object.fromEntries(Object.entries(held).map(([k, v]) => [k, Math.round(v.sort((a, b) => a - b)[Math.floor(v.length * 0.8)])])), out };
    }, { k, ms: Number(ms), pictures: Boolean(shots) });
    if (!r) continue;
    n++;
    totals.push(r.total);
    r.out.forEach((d, i) => fs.writeFileSync(`${shots}/${city}-${String(k).padStart(2, '0')}-${i}.jpg`, Buffer.from(d.split(',')[1], 'base64')));
    delete r.out;
    for (const [step, cm] of Object.entries(r.held)) away[step] = Math.max(away[step] ?? 0, cm);
    delete r.held;
    const ok = r.first !== null && r.first <= 3 && r.total <= 31 && r.parts.rescue > 15 && r.parts.rescue + r.parts.away <= 22 && r.parts.police > 4 && r.seen > 0.8 && !Object.keys(r.faults).length && !Object.keys(r.inside).length && !r.fly;
    if (!ok) { faulty++; console.log(city, `#${k}`, JSON.stringify(r)); }
  }
  bad += faulty;
  console.log(faulty ? 'FAIL' : 'ok  ', city, `${n} accidents, ${faulty} with a fault, longest ${Math.max(...totals)} s, hands off by at most cm ${JSON.stringify(away)}`);
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
