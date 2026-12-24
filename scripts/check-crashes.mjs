#!/usr/bin/env node
/**
 * Crashes. The taxi drives into a scooter, a car, a bus, a tree and a bin at chosen speeds, and what
 * both do afterwards is measured. Then two people are hurt one after the other, and in the end the
 * police follow a taxi that drives on.
 *
 * Usage: node scripts/check-crashes.mjs <url> [city] [crash,hurt,police]
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, city = 'tokyo_shibuya', parts = 'crash,hurt,police'] = process.argv;
let bad = 0;
const check = (name, ok, detail) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, JSON.stringify(detail)); };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function open() {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', e.message, (e.stack ?? '').split('\n')[1]); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low' });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  await page.waitForFunction(() => window.__sawariEngine.traffic.agents.filter((a) => !a.resting).every((a) => a.model), null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  await page.evaluate(autodrive);
  return page;
}

const CASES = [['scooter|motorcycle|bicycle', 90, 8], ['sedan|taxi_modern|hatchback', 60, 0], ['sedan|taxi_modern|hatchback', 60, 9], ['bus|garbage_truck|van', 60, 0], ['post', 80, 0], ['light', 50, 0]];
for (const [what, kmh, other] of parts.includes('crash') ? CASES : []) {
  const page = await open();
  const r = await page.evaluate(async ([what, kmh, other]) => {
    const e = window.__sawariEngine;
    const T = e.traffic;
    await e.spawnPlayerAtStart();
    e.setGameState('playing');
    for (let i = 0; i < 20; i++) window.__step(false, 0);
    // A street that is straight for as long as the crash takes: the starting one bends in Cairo, and the
    // car left the road there before anything could happen
    let line = null;
    for (const n of e.roadGraph.nodesById.values()) for (const d of e.roadGraph.adjacency.get(n.id) ?? []) {
      if (d.path.length < 110 || d.segment.width < 6.5) continue;
      const [p, q, m] = [15, 100, 55].map((s) => d.path.poseAt(s));
      const bend = Math.max(Math.abs(p.dirX * q.dirZ - p.dirZ * q.dirX), Math.abs(p.dirX * m.dirZ - p.dirZ * m.dirX));
      const away = Math.hypot(q.x - p.x - p.dirX * 85, q.z - p.z - p.dirZ * 85);
      if (!line || bend + away * 0.2 < line.off) line = { off: bend + away * 0.2, p, d };
    }
    const lane = line.d.segment.oneWay ? 0 : line.d.segment.width * 0.24 * (e.roadGraph.drivingSide === 'right' ? 1 : -1);
    let h = Math.atan2(line.p.dirX, line.p.dirZ);
    let [sin, cos] = [Math.sin(h), Math.cos(h)];
    const { x, z } = { x: line.p.x - cos * lane, z: line.p.z + sin * lane };
    e.physics.resetVehicleUpright(x, z, h);
    for (let i = 0; i < 20; i++) window.__step(false, 0);
    let a = null;
    let at = null;
    // Something light with a free line through it, in whatever direction that runs
    let small = null;
    if (what === 'light') {
      const near = e.cityWorld.furniture.filter((b) => b.halfW < 0.35 && b.halfL < 0.35 && e.cityWorld.isLight(b)).sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z));
      search: for (const b of near) for (let k = 0; k < 24; k++) {
        const t = (k * Math.PI) / 12;
        const free = [-27, -24, -20, -16, -12, -8, -3.5, 3.2, 7, 11, 15, 19, 23, 27, 31, 35, 39].every((d) => e.streets.ground.fits({ x: b.x + Math.sin(t) * d, z: b.z + Math.cos(t) * d, headingRad: t, halfW: 1, halfL: 2.1 }, 0));
        if (!free) continue;
        small = b;
        h = t;
        [sin, cos] = [Math.sin(h), Math.cos(h)];
        break search;
      }
    }
    // Straight ahead, without the help along the lane
    e.handSteering.step = () => 0;
    // Everybody else out of the way
    const update = T.update;
    if (what === 'post' || what === 'light') {
      const g = e.streets.ground;
      at = what === 'light' ? small : g.postsNear(x, z, 60).find((p) => p.radius >= 0.16 && p.radius < 0.3 && [6, 10, 14, 18, 22, 26].every((d) => g.fits({ x: p.x - sin * d, z: p.z - cos * d, headingRad: h, halfW: 0.9, halfL: 2 }, 0)));
      if (!at) return { none: true };
      e.physics.resetVehicleUpright(at.x - sin * 24 + (what === 'post' ? cos * 0.35 : 0), at.z - cos * 24 - (what === 'post' ? sin * 0.35 : 0), h);
    } else {
      a = T.agents.find((v) => !v.resting && v.model && new RegExp(what).test(v.spec.vehicleClass));
      if (!a) return { none: true };
      a.x = x + sin * 24;
      a.z = z + cos * 24;
      a.headingRad = h;
      a.speedMs = other;
    }
    for (const o of T.agents) if (o !== a) { o.x = o.z = 1e5; e.physics.syncTrafficBody(o.index, 1e5, 0, 1e5, 0); }
    T.update = function (dt, ...rest) {
      if (a?.slide || a?.fallen || a?.damagedTimer > 0) return T.slideOn.call(T, a, dt, e.physics, e.playerModel.root.position, false, false, e.roadGraph);
      if (!a) return undefined;
      a.x += sin * a.speedMs * dt;
      a.z += cos * a.speedMs * dt;
      a.model.root.position.set(a.x, 0, a.z);
      e.physics.syncTrafficBody(a.index, a.x, 0, a.z, a.headingRad);
      return rest && undefined;
    };
    for (let i = 0; i < 3; i++) window.__step(false, 0);
    e.physics.carryOn(sin * (kmh / 3.6), cos * (kmh / 3.6));
    let hit = null;
    const log = [];
    let dive = 0;
    let puffs = 0;
    const from = a && { x: a.x, z: a.z };
    for (let i = 0; i < 260; i++) {
      const before = e.speedKmh;
      window.__step(false, 0, 1 / 60, (k) => Object.assign(k, { throttle: 0.6, brake: 0, steer: 0, handbrake: false }));
      if (!hit && (e.trauma > 0.03 || a?.slide)) hit = { i, before, heading: e.getPlayerHeadingRad(), at: a && { x: a.x, z: a.z } };
      if (hit) {
        dive = Math.max(dive, Math.abs(e.bodyMotion.pitch));
        puffs = Math.max(puffs, e.puffs.group.children.filter((s) => s.visible).length);
        if ([0, 6, 30, 90].includes(i - hit.i)) log.push(Math.round(e.speedKmh));
      }
      // What it cost to drive over it, not what comes after without a hand on the wheel
      if (hit && i - hit.i === 40) hit.cost = e.saveData.ownedVehicles[e.saveData.selectedVehicleId].damage.front;
      if (hit && i - hit.i > 150) break;
    }
    T.update = update;
    const turn = hit && Math.abs(Math.atan2(Math.sin(e.getPlayerHeadingRad() - hit.heading), Math.cos(e.getPlayerHeadingRad() - hit.heading)));
    return { before: hit && Math.round(hit.before), after: log, cost: hit?.cost, moved: a && hit && +Math.hypot(a.x - hit.at.x, a.z - hit.at.z).toFixed(1), kind: a?.spec.vehicleClass, fallen: a?.fallen, turnDeg: turn && Math.round((turn * 180) / Math.PI), dive: +dive.toFixed(3), puffs, gone: small ? !e.cityWorld.furniture.includes(small) : undefined, ambulance: e.emergency.ambulanceState, lying: e.pedestrians.walkers.filter((w) => w.fallTimer > 1).length, damage: e.saveData.ownedVehicles[e.saveData.selectedVehicleId].damage.front, from: Boolean(from) };
  }, [what, kmh, other]);
  const [, , half] = r.after ?? [];
  const rules = {
    'scooter|motorcycle|bicycle': () => r.fallen !== 0 && half > 50 && r.lying >= 1 && r.ambulance !== 'idle' && r.moved > 3,
    'bus|garbage_truck|van': () => r.moved > 0.2 && half < 45,
    post: () => r.puffs > 0 && r.dive > 0.03 && r.damage > 10,
    light: () => r.gone && half > 38 && r.cost < 5,
  };
  check(`${kmh} km/h into ${what}${other ? ` that drives ${Math.round(other * 3.6)}` : ''}`, !r.none && r.before && (rules[what] ?? (() => r.moved > 1 && r.puffs > 0 && r.dive > 0.03))(), r);
  await page.close();
}

if (parts.includes('hurt')) { // ---- Two hurt, and the taxi drives on
  const page = await open();
  const r = await page.evaluate(async () => {
    const e = window.__sawariEngine;
    const P = e.pedestrians;
    const hurt = [];
    const hit = () => {
      const w = P.walkers.filter((v) => !v.resting && v.fallTimer <= 0 && !hurt.includes(v)).sort((p, q) => Math.hypot(p.worldX - e.lastPlayerX, p.worldZ - e.lastPlayerZ) - Math.hypot(q.worldX - e.lastPlayerX, q.worldZ - e.lastPlayerZ))[0];
      const i = P.walkers.indexOf(w);
      const at = P.handlePedestrianImpact(i, w.worldX - 1, w.worldZ, 8, e.physics);
      e.handlePedestrianAccidentResponse(i, at.x, at.z, e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad());
      hurt.push(w);
    };
    window.__run(1);
    e.acceptDispatchOffer();
    const taken = [];
    const done = P.evacuatePedestrianToAmbulance;
    let t = 0;
    P.evacuatePedestrianToAmbulance = function (i, g) { taken.push([Math.round(t), hurt.indexOf(P.walkers[i])]); return done.call(P, i, g); };
    hit();
    let far = 0;
    for (; t < 240 && taken.length < 2; t += 1 / 30) {
      if (t > 4 && hurt.length < 2) hit();
      if (document.body.dataset.state !== 'playing') e.setGameState('playing');
      e.skipScene();
      window.__step(false, 9);
      far = Math.max(far, Math.hypot(e.lastPlayerX - e.emergency.accidentX, e.lastPlayerZ - e.emergency.accidentZ));
      if (Math.round(t * 30) % 60 === 0) await new Promise((go) => setTimeout(go, 15));
      if (taken.length < 1 && hurt[0].fallTimer < 1) break;
    }
    return { taken, seconds: Math.round(t), far: Math.round(far), waiting: e.emergency.waiting.length, makeshift: e.emergency.makeshift };
  });
  check('two hurt, both are taken by the ambulance', r.taken.length === 2, r);
  await page.close();
}

if (parts.includes('police')) { // ---- The police and a taxi that drives on
  const page = await open();
  const r = await page.evaluate(async () => {
    const e = window.__sawariEngine;
    window.__run(1);
    const out = [];
    for (let n = 0; n < 4; n++) {
      e.emergency.triggerAccidentResponse({ accidentX: 0, accidentZ: 0, pedestrianIndex: -1, playerX: e.lastPlayerX, playerZ: e.lastPlayerZ, playerHeadingRad: e.getPlayerHeadingRad(), city: e.currentCity, textures: e.textures, isSoftwareGl: true }, e.getEmergencyCallbacks(), 'rules');
      let near = null;
      let stop = null;
      let glued = 0;
      for (let t = 0; t < 110; t += 1 / 30) {
        if (document.body.dataset.state !== 'playing') e.setGameState('playing');
        if (!e.jobs.activeJob) e.acceptDispatchOffer();
        // Drives on for half a minute, then slows down
        window.__step(false, t < 30 ? 9 : 2.5);
        const p = e.emergency.police;
        if (!p) { if (stop !== null) break; continue; }
        const d = Math.hypot(p.way.x - e.lastPlayerX, p.way.z - e.lastPlayerZ);
        if (near === null && d < 25) near = Math.round(t);
        if (e.emergency.policeState === 'chasing' && d < 4.2) glued += 1 / 30;
        if (stop === null && e.emergency.isStopSequenceActive()) stop = Math.round(t);
        if (Math.round(t * 30) % 60 === 0) await new Promise((go) => setTimeout(go, 5));
      }
      out.push({ near, stop, glued: +glued.toFixed(1) });
      window.__run(25, 6);
    }
    return out;
  });
  check('the police catch up and stop somebody who slows down', r.filter((k) => k.stop !== null && k.stop < 60).length >= 3 && r.every((k) => k.glued < 1), r);
  await page.close();
}
await browser.close();
console.log(bad ? `${bad} FAILED` : 'Crashes look like crashes, and everybody gets help.');
process.exit(bad ? 1 : 0);
