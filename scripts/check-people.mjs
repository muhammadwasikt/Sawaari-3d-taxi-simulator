#!/usr/bin/env node
/**
 * People are solid. Drives through each city and looks in every step where everybody is: walkers, the
 * passenger, the officer, the driver outside the car, the paramedics. Nobody may be inside a house, a
 * tree, a post, a bench, a vehicle or somebody else, and nobody walks along the road. Then a car passes
 * people at small distances: only a touch is a hit. In the end boardings and drop-offs all over the city.
 *
 * Usage: node scripts/check-people.mjs <url> [minutes] [scenes per city] [city,city]
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, minutes = '2', scenes = '12', only] = process.argv;
const CITIES = only?.split(',') ?? ['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile'];
let bad = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

/** In the page: who is inside what. */
function witness() {
  const e = window.__sawariEngine;
  const box = (b, x, z) => {
    const [dx, dz, s, c] = [x - b.x, z - b.z, Math.sin(b.headingRad), Math.cos(b.headingRad)];
    return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - b.halfW), Math.max(0, Math.abs(dx * s + dz * c) - b.halfL));
  };
  const all = () => {
    const P = e.pedestrians;
    const out = P.walkers.filter((w) => !w.resting && w.fallTimer <= 0 && Math.hypot(w.worldX - e.lastPlayerX, w.worldZ - e.lastPlayerZ) < 95).map((w, i) => ({ who: 'walker', id: i, w, x: w.worldX, z: w.worldZ, road: true }));
    const job = e.jobs.activeJob?.state;
    const step = P.boarding?.timeline.step ?? P.alighting?.timeline.step;
    const seated = (!step && /BOARDING|EXITING/.test(job ?? '')) || job === 'EN_ROUTE_DROPOFF' || ['enter', 'sit', 'swing', 'grasp', 'close', 'open', 'stand', 'aside'].includes(step);
    if (P.passenger?.rig.root.visible && !seated && P.passengerFallTimer <= 0) out.push({ who: `passenger ${job ?? ''} ${step ?? ''}`, x: P.passenger.position.x, z: P.passenger.position.z });
    for (const s of e.emergency.staff()) out.push({ who: 'staff', x: s.worldX, z: s.worldZ });
    return out;
  };
  window.__faults = {};
  window.__count = 0;
  window.__roadN = 0;
  window.__walkN = 0;
  window.__examples = [];
  const fault = (kind, p) => {
    window.__faults[kind] = (window.__faults[kind] ?? 0) + 1;
    if (window.__examples.filter((x) => x.startsWith(kind)).length < 2) window.__examples.push(`${kind} at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
  };
  window.__look = () => {
    const g = e.streets.ground;
    const cars = [...e.traffic.boxesNear(e.lastPlayerX, e.lastPlayerZ, 110), ...e.emergency.boxes, e.taxiBox(e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad())];
    const people = all();
    for (const p of people) {
      window.__count++;
      if (g.isSolid(p.x, p.z)) fault(`${p.who} in a house`, p);
      if (g.postsNear(p.x, p.z, 1).some((q) => Math.hypot(q.x - p.x, q.z - p.z) < q.radius + 0.1)) fault(`${p.who} in a tree or post`, p);
      if (!p.w?.stay?.seat && !(p.w?.rises > 0) && g.thingsNear(p.x, p.z, 0.3).some((b) => box(b, p.x, p.z) < 0.07)) fault(`${p.who} in furniture`, p);
      // The officer and the paramedics get out of their own cars
      const inside = cars.findIndex((b) => !(p.who === 'staff' && e.emergency.boxes.some((k) => k.x === b.x && k.z === b.z)) && box(b, p.x, p.z) < 0.08);
      if (inside >= 0) fault(`${p.who} in ${inside === cars.length - 1 ? 'the taxi' : 'a vehicle'}`, p);
      if (p.road) {
        window.__walkN++;
        if (g.isRoad(p.x, p.z) && !(p.w.along > p.w.roadFrom - 0.5 && p.w.along < p.w.roadTo + 0.5) && p.w.evade <= 0) window.__roadN++;
      }
    }
    for (let i = 0; i < people.length; i++) for (let j = 0; j < i; j++) if (Math.hypot(people[i].x - people[j].x, people[i].z - people[j].z) < 0.24) fault(`${people[j].who} in ${people[i].who}`, people[i]);
  };
}

async function open(city) {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, serviceWorkers: 'block' });
  page.on('pageerror', (err) => { bad++; console.log('FAIL', city, err.message, (err.stack ?? '').split('\n')[1]); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low' });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  await page.evaluate(autodrive);
  await page.evaluate(witness);
  return page;
}

async function look(city) {
  const page = await open(city);
  let t0 = Date.now();
  // ---- The street
  const street = await page.evaluate(async (seconds) => {
    const e = window.__sawariEngine;
    let moved = 0;
    let time = 0;
    const last = new Map();
    for (let i = 0; i < seconds * 30; i++) {
      if (document.body.dataset.state !== 'playing') e.setGameState('playing');
      if (!e.jobs.activeJob) e.acceptDispatchOffer();
      window.__step(false, 9);
      window.__look();
      for (const w of e.pedestrians.walkers) {
        if (w.resting) continue;
        const p = last.get(w);
        if (p) { const d = Math.hypot(w.worldX - p[0], w.worldZ - p[1]); if (d < 0.5) { moved += d; time += 1 / 30; } else if (!w.hidden && w.fallTimer <= 0 && d < 60 && Math.hypot(w.worldX - e.lastPlayerX, w.worldZ - e.lastPlayerZ) < 95 && w.placedSec > 0.1) window.__faults.jumps = (window.__faults.jumps ?? 0) + 1; }
        last.set(w, [w.worldX, w.worldZ]);
      }
      if (i % 200 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    return { looks: window.__count, faults: window.__faults, road: `${((window.__roadN / Math.max(1, window.__walkN)) * 100).toFixed(1)} %`, roadShare: window.__roadN / Math.max(1, window.__walkN), pace: (moved / time).toFixed(2), examples: window.__examples, crowd: e.pedestrians.walkers.filter((w) => !w.resting).length };
  }, Number(minutes) * 60);
  // Once in a hundred thousand looks somebody is pushed clear of a car by half a metre
  const { jumps = 0, 'walker in walker': brush = 0, ...inside } = street.faults;
  const streetBad = Object.values(inside).reduce((a, b) => a + b, 0) > 0 || jumps > 2 || brush > 3 || street.roadShare > 0.01 || Number(street.pace) < 0.6;
  if (streetBad) bad++;
  console.log(streetBad ? 'FAIL' : 'ok  ', city, 'street', JSON.stringify(street), `${((Date.now() - t0) / 1000).toFixed(0)} s`);

  // ---- Near misses and touches
  const hits = await page.evaluate(async () => {
    const e = window.__sawariEngine;
    const out = [];
    e.traffic.update = () => {};
    e.traffic.getTrafficColliders = () => [];
    for (const a of e.traffic.agents) { a.x = a.z = 1e5; e.physics.syncTrafficBody(a.index, 1e5, 0, 1e5, 0); }
    const spec = e.getVehicleSpec(e.saveData.selectedVehicleId);
    for (const [gap, kmh] of [[0.45, 30], [0.32, 30], [-0.15, 30], [-0.15, 4], [0.32, 60], [-0.1, 60]]) {
      await e.spawnPlayerAtStart();
      e.setGameState('playing');
      for (let i = 0; i < 20; i++) window.__step(false, 0);
      const { x, z } = e.playerModel.root.position;
      const h = e.getPlayerHeadingRad();
      const w = e.pedestrians.walkers.find((v) => !v.resting && v.fallTimer <= 0);
      // Stands still beside the way, and does not jump
      const update = e.pedestrians.updateSidewalkWalkers;
      e.pedestrians.updateSidewalkWalkers = () => {};
      const side = spec.chassisWidth / 2 + 0.2 + gap;
      const at = 9;
      w.worldX = x + Math.sin(h) * at + Math.cos(h) * side;
      w.worldZ = z + Math.cos(h) * at - Math.sin(h) * side;
      w.hitCooldown = 0;
      const before = e.emergency.offenseCount ?? 0;
      let hit = false;
      const answer = e.handlePedestrianAccidentResponse;
      e.handlePedestrianAccidentResponse = () => { hit = true; };
      // Straight ahead, without the help along the lane
      e.handSteering.step = () => 0;
      const idx = e.pedestrians.walkers.indexOf(w);
      for (let i = 0; i < 400 && !hit; i++) {
        e.physics.syncPedestrianBody(idx, w.worldX, 0.16, w.worldZ, true);
        window.__step(false, 0, 1 / 60, (k) => Object.assign(k, { throttle: e.speedKmh < kmh ? 0.7 : 0, brake: e.speedKmh > kmh + 1 ? 0.3 : 0, steer: 0, handbrake: false }));
        const gone = (e.lastPlayerX - x) * Math.sin(h) + (e.lastPlayerZ - z) * Math.cos(h);
        if (gone > at + 8) break;
      }
      e.handlePedestrianAccidentResponse = answer;
      delete e.handSteering.step;
      e.pedestrians.updateSidewalkWalkers = update;
      w.fallTimer = 0;
      w.hitCooldown = 0;
      void before;
      out.push([gap, kmh, hit, Math.round(e.speedKmh), Math.round((e.lastPlayerX - x) * Math.sin(h) + (e.lastPlayerZ - z) * Math.cos(h)), Math.round(((e.lastPlayerX - x) * Math.cos(h) - (e.lastPlayerZ - z) * Math.sin(h)) * 100) / 100]);
      for (let i = 0; i < 60; i++) window.__step(false, 0, 1 / 30, (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true }));
    }
    return out;
  });
  const wrong = hits.filter(([gap, kmh, hit]) => hit !== (gap < 0 && kmh > 5));
  if (wrong.length) bad++;
  console.log(wrong.length ? 'FAIL' : 'ok  ', city, 'hits [gap between car and body, km/h, hit]', JSON.stringify(hits));
  await page.close();

  // ---- Getting in and out, all over the city
  const again = await open(city);
  t0 = Date.now();
  const ride = await again.evaluate(async (many) => {
    const e = window.__sawariEngine;
    const seen = { rides: 0, blocked: 0, stuck: 0, why: [] };
    const stuck = (where) => {
      seen.stuck++;
      seen.why.push([where, e.jobs.activeJob?.state, e.pedestrians.boarding?.timeline.step, 'blocked ' + e.isDoorBlocked(), Math.round(e.speedKmh), e.emergency.policeState, 'down ' + e.pedestrians.passengerDown].join(' '));
    };
    for (let n = 0; n < many; n++) {
      if (document.body.dataset.state !== 'playing') e.setGameState('playing');
      // The taxi is set down here and there, and must not have hurt anybody by that
      e.emergency.clear();
      window.__run(60, 0, () => e.jobs.pendingDispatchOffer);
      e.acceptDispatchOffer();
      window.__run(0.3);
      const watched = (seconds, done) => { for (let i = 0; i < seconds * 30; i++) { window.__step(false, 0); window.__look(); if (done()) return true; } return false; };
      window.__sawariTestWarp();
      if (e.isDoorBlocked()) seen.blocked++;
      if (!watched(25, () => e.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF')) { stuck('getting in'); e.jobs.cancelActiveJob(); continue; }
      window.__sawariTestWarp();
      if (e.isDoorBlocked()) seen.blocked++;
      if (!watched(25, () => document.body.dataset.state === 'ride_summary')) { stuck('getting out'); e.jobs.cancelActiveJob(); continue; }
      seen.rides++;
      e.setGameState('playing');
      watched(6, () => false);
      await new Promise((r) => setTimeout(r, 0));
    }
    return { ...seen, faults: window.__faults, examples: window.__examples };
  }, Number(scenes));
  const { 'walker in walker': brush2 = 0, ...inside2 } = ride.faults;
  const rideBad = brush2 > 3 || Object.values(inside2).reduce((a, b) => a + b, 0) > 0 || ride.stuck > 0;
  if (rideBad) bad++;
  console.log(rideBad ? 'FAIL' : 'ok  ', city, 'rides', JSON.stringify(ride), `${((Date.now() - t0) / 1000).toFixed(0)} s`);
  await again.close();
}
const queue = [...CITIES];
await Promise.all([1, 2].map(async () => { while (queue.length) await look(queue.shift()); }));
await browser.close();
console.log(bad ? `${bad} FAILED` : 'Nobody walks through anything.');
process.exit(bad ? 1 : 0);
