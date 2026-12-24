#!/usr/bin/env node
/**
 * Drives every car through the streets of every city, with frames of different lengths, and with
 * sudden turns, coasting and hard braking. Every impact that the game reports is compared with
 * what really stands or drives there: one with nothing beside the car is a fault.
 *
 * Usage: node scripts/check-damage.mjs <url of a running build> [city,city] [seconds for each car and frame length]
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile', seconds = '16'] = process.argv;
let bad = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
await Promise.all(cities.split(',').map(async (city) => {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { console.log(city, 'PAGE ERROR', e.message); bad++; });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'lowest', trafficDensity: 0.6, pedestrianDensity: 0.5 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 110000 });
  await page.waitForTimeout(1500);
  await page.evaluate(autodrive);
  await page.evaluate(() => {
    const e = window.__sawariEngine;
    const { staticColliders: solids, isInsideBuilding: house, isOutOfBounds: out } = e.cityWorld;
    const boxDistance = (px, pz, b) => {
      const [dx, dz, s, c] = [px - b.x, pz - b.z, Math.sin(b.h), Math.cos(b.h)];
      return Math.hypot(Math.max(0, Math.abs(dx * s + dz * c) - b.l), Math.max(0, Math.abs(dx * c - dz * s) - b.w));
    };
    /** Is anything solid within half a metre of the car's outline? */
    window.__pose = () => ({ ...e.physics.playerBody.translation(), h: e.getPlayerHeadingRad() });
    window.__beside = (spec, t) => {
      const { h } = t;
      const me = { x: t.x, z: t.z, h, w: spec.chassisWidth / 2, l: spec.chassisLength / 2 };
      const rim = [];
      for (let k = -1; k <= 1.001; k += 0.2) for (const [a, b] of [[k, 1], [k, -1], [1, k], [-1, k]]) {
        const [w, l] = [a * (me.w + 0.6), b * (me.l + 0.6)];
        rim.push([t.x + Math.sin(h) * l + Math.cos(h) * w, t.z + Math.cos(h) * l - Math.sin(h) * w]);
      }
      if (rim.some(([x, z]) => house(x, z) || house(x + 0.5, z) || house(x - 0.5, z) || house(x, z + 0.5) || house(x, z - 0.5))) return 'house';
      for (const s of solids) {
        if (s.kind === 'trimesh' || Math.hypot(s.x - t.x, s.z - t.z) > 14 + (s.hx ?? 0)) continue;
        if (s.kind === 'cylinder' || s.small ? boxDistance(s.x, s.z, me) < (s.radius ?? Math.hypot(s.hx, s.hz)) + 0.5 : rim.some(([x, z]) => boxDistance(x, z, { x: s.x, z: s.z, h: s.rotY ?? 0, w: s.hx, l: s.hz }) < 0.6)) return s.kind;
      }
      // Cars move on within the frame
      const cars = [...e.traffic.getTrafficColliders().map((c, i) => ({ x: c.x, z: c.z, h: c.headingRad, w: c.halfWidth + (e.traffic.agents[i].slide ? 2 : 0), l: c.halfLength + (e.traffic.agents[i].slide ? 2 : 0) })), ...e.emergency.boxes.map((b) => ({ x: b.x, z: b.z, h: b.headingRad, w: b.halfW, l: b.halfL }))];
      if (cars.some((c) => rim.some(([x, z]) => boxDistance(x, z, c) < 1.3))) return 'car';
      return rim.some(([x, z]) => out(x, z)) ? 'edge' : null;
    };
  });
  const cars = ['compact_hatch', 'city_tuk_tuk', 'classic_sedan', 'modern_taxi', 'urban_suv', 'city_van', 'utility_pickup', 'rubicon_4x4', 'gt_sport_coupe'];
  const total = {};
  const faults = [];
  for (const car of cars) {
    await page.evaluate((car) => {
      const e = window.__sawariEngine;
      const s = e.saveData;
      s.ownedVehicles[car] = { ...Object.values(s.ownedVehicles)[0], vehicleId: car, damage: { front: 0, rear: 0, left: 0, right: 0, windshield: 0, overallCondition: 100 } };
      const next = { ...s, selectedVehicleId: car };
      window.__sawariUi.onSaveUpdated(next);
      e.refreshPlayerAppearance(next);
    }, car);
    await page.waitForFunction((car) => window.__sawariEngine.saveData.selectedVehicleId === car && window.__sawariEngine.playerModel, car);
    await page.waitForTimeout(700);
    const r = await page.evaluate(([car, seconds]) => {
      const e = window.__sawariEngine;
      const spec = e.getVehicleSpec(car);
      const FRAMES = { 60: () => 1 / 60, 30: () => 1 / 30, 12: () => 1 / 12, 8: () => 1 / 8, uneven: (i) => [0.016, 0.034, 0.12, 0.05, 0.017, 0.09, 0.022][i % 7] };
      const res = { runs: {}, faults: [] };
      const { physics } = e;
      const step = physics.step.bind(physics);
      let last = [];
      const streets = e.roadGraph.segments.filter((s) => e.roadGraph.paths.get(s.id).length > 45);
      let way = null;
      let side = 0;
      let slow = 0;
      let next = 0;
      physics.step = (...a) => { const s = step(...a); last = s.impacts; return s; };
      for (const [name, frame] of Object.entries(FRAMES)) {
        const run = (res.runs[name] = { metres: 0, impacts: 0, wrong: 0 });
        const owned = e.saveData.ownedVehicles[car];
        for (let t = 0, i = 0; t < seconds; i++) {
          const dt = frame(i);
          t += dt;
          if (e.fuelPercent < 20) e.fillUp(80);
          const before = [e.lastPlayerX, e.lastPlayerZ, owned.damage.overallCondition];
          const k = t % 8;
          // Along one street after the other. At its end, or where traffic stands, a jump to the next one
          const p = way && way.project(e.lastPlayerX, e.lastPlayerZ, 30);
          slow = e.speedKmh < 4 ? slow + dt : 0;
          if (!p || p.along > way.length - 14 || slow > 2.5) {
            const s = streets[(next = (next + 7) % streets.length)];
            const path = e.roadGraph.paths.get(s.id);
            side = (e.roadGraph.drivingSide === 'right' ? -1 : 1) * (s.oneWay ? 0 : s.width / 4);
            way = path;
            const a = path.poseAt(4);
            e.physics.resetVehicleUpright(a.x + a.dirZ * side, a.z - a.dirX * side, Math.atan2(a.dirX, a.dirZ));
            const v = 3 + (next % 5) * 3;
            e.physics.playerBody.setLinvel({ x: a.dirX * v, y: 0, z: a.dirZ * v }, true);
            before[0] = a.x;
            before[1] = a.z;
            slow = 0;
          }
          const from = window.__pose();
          window.__step(false, 0, dt, (input) => {
            const at = way.project(e.lastPlayerX, e.lastPlayerZ, 30)?.along ?? 4;
            const g = way.poseAt(Math.min(way.length, at + 6 + e.speedKmh / 9));
            let da = Math.atan2(g.x + g.dirZ * side - e.lastPlayerX, g.z - g.dirX * side - e.lastPlayerZ) - e.getPlayerHeadingRad();
            da = Math.atan2(Math.sin(da), Math.cos(da));
            Object.assign(input, { throttle: e.speedKmh < 65 ? 1 : 0, brake: 0, steer: Math.max(-1, Math.min(1, da * 2.2)), handbrake: false });
            if (k > 3 && k < 4) Object.assign(input, { throttle: 0, brake: 0 });
            else if (k > 5 && k < 5.5) Object.assign(input, { throttle: 0, brake: 1 });
            else if (k > 6 && k < 6.35) input.steer = t % 16 > 8 ? 1 : -1;
          });
          run.metres += Math.min(8, Math.hypot(e.lastPlayerX - before[0], e.lastPlayerZ - before[1]));
          const hits = last.filter((h) => !h.isPedestrian);
          run.impacts += hits.length;
          // In a long frame the car may be metres past the place, so the way in between counts too
          const to = window.__pose();
          const way01 = [0, 0.25, 0.5, 0.75, 1].map((k) => ({ x: from.x + (to.x - from.x) * k, z: from.z + (to.z - from.z) * k, h: k < 0.5 ? from.h : to.h }));
          if (hits.length && !way01.some((pose) => window.__beside(spec, pose))) {
            run.wrong++;
            res.faults.push(`${car} at ${name}: ${hits[0].intensity.toFixed(1)} ${hits[0].zone} at ${e.lastPlayerX.toFixed(0)},${e.lastPlayerZ.toFixed(0)}, ${e.speedKmh.toFixed(0)} km/h`);
          }
          if (!last.length && owned.damage.overallCondition < before[2] && !e.emergency.boxes.length && !e.pedestrians.walkers.some((w) => w.hitCooldown > 0)) res.faults.push(`${car} at ${name}: damage without an impact`);
          last = [];
        }
      }
      physics.step = step;
      return res;
    }, [car, Number(seconds)]);
    for (const [name, run] of Object.entries(r.runs)) {
      const sum = (total[name] ??= { metres: 0, impacts: 0, wrong: 0 });
      for (const key of Object.keys(sum)) sum[key] += run[key];
    }
    faults.push(...r.faults);
  }
  const metres = Object.values(total).reduce((s, t) => s + t.metres, 0);
  // Without some kilometres this would say nothing
  if (metres < 4000) faults.push(`only ${metres.toFixed(0)} m driven`);
  if (faults.length) bad++;
  console.log(`${faults.length ? 'BAD ' : 'ok  '} ${city}: ${Object.entries(total).map(([name, t]) => `${name} fps ${(t.metres / 1000).toFixed(1)} km, ${t.impacts} impacts, ${t.wrong} with nothing there`).join('; ')}`);
  for (const f of faults.slice(0, 6)) console.log(`     ${f}`);
  await page.close();
}));
await browser.close();
console.log(bad ? 'DAMAGE WITHOUT A CRASH' : 'Damage comes only from crashes.');
process.exit(bad ? 1 : 0);
