#!/usr/bin/env node
/**
 * Does any part of a person go through the car? For all nine cars, the driver sitting, over kerbs and
 * with the body leaning, a passenger who gets in, rides and gets out: arms, hands, legs, trunk and head
 * against doors, walls, roof and floor, in every picture, with two centimetres allowed. And a door may
 * only move while a hand is on it.
 *
 * Usage: node scripts/check-limbs.mjs <url of a running build> [cars] [folder for pictures] [city]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';
import { realTime } from './lib/realTime.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cars = 'compact_hatch,classic_sedan,modern_taxi,urban_suv,city_van,utility_pickup,rubicon_4x4,gt_sport_coupe,city_tuk_tuk', shots, city = 'metro_central'] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });

function limbs() {
  const e = window.__sawariEngine;
  const V = e.camera.position.constructor;
  const CELL = 0.03;
  /** The outer skin of a part of the car, seen from the side: for each place (z, y) how far out it is. */
  const skinOf = (top, skip, side) => {
    const back = top.matrixWorld.clone().invert();
    const cells = new Map();
    const [a, b, c] = [new V(), new V(), new V()];
    const halfW = e.carFrame.halfW + 0.03;
    top.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || !o.geometry.index) return;
      for (let q = o; q && q !== top; q = q.parent) if (skip(q)) return;
      const names = [o.material].flat().map((m) => m.name).join();
      if (!/paint|trim|glass|canopy/.test(names)) return;
      const p = o.geometry.attributes.position;
      const ix = o.geometry.index.array;
      const m = back.clone().multiply(o.matrixWorld);
      for (let i = 0; i < ix.length; i += 3) {
        a.fromBufferAttribute(p, ix[i]).applyMatrix4(m);
        b.fromBufferAttribute(p, ix[i + 1]).applyMatrix4(m);
        c.fromBufferAttribute(p, ix[i + 2]).applyMatrix4(m);
        const area = (b.z - a.z) * (c.y - a.y) - (b.y - a.y) * (c.z - a.z);
        if (Math.abs(area) < 1e-7) continue;
        const [z0, z1] = [Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z)];
        const [y0, y1] = [Math.min(a.y, b.y, c.y), Math.max(a.y, b.y, c.y)];
        for (let zi = Math.ceil(z0 / CELL); zi <= z1 / CELL; zi++) for (let yi = Math.ceil(y0 / CELL); yi <= y1 / CELL; yi++) {
          const [z, y] = [zi * CELL, yi * CELL];
          const u = ((z - a.z) * (c.y - a.y) - (y - a.y) * (c.z - a.z)) / area;
          const v = ((b.z - a.z) * (y - a.y) - (b.y - a.y) * (z - a.z)) / area;
          if (u < -0.01 || v < -0.01 || u + v > 1.01) continue;
          const x = (a.x + (b.x - a.x) * u + (c.x - a.x) * v) * side;
          if (top === e.playerModel.chassisGroup && (x > halfW || x < halfW * (y < e.carFrame.cabin.base ? 0.86 : 0.72))) continue;
          const key = zi * 1000 + yi;
          if (!(cells.get(key) >= x)) cells.set(key, x);
        }
      }
    });
    return cells;
  };
  window.__shells = () => {
    const m = e.playerModel;
    m.root.updateWorldMatrix(true, true);
    const f = e.carFrame;
    const doors = [f.rearDoor, f.driverDoor].filter(Boolean);
    const isDoor = (q) => doors.some((d) => d.pivot === q) || /mirror|sign|^pane_/.test(q.name);
    return [
      ...[1, -1].map((side) => ({ name: 'body', top: m.chassisGroup, side, cells: skinOf(m.chassisGroup, isDoor, side), thick: 0.05 })),
      ...doors.map((d) => { const side = Math.sign(m.chassisGroup.worldToLocal(d.pivot.getWorldPosition(new V())).x) || 1; return { name: d === f.rearDoor ? 'rear door' : 'front door', door: d, top: d.pivot, side, cells: skinOf(d.pivot, (q) => /^pane_/.test(q.name), side), thick: 0.05 }; }),
    ];
  };
  const CHAINS = [['arm_l', 'forearm_l', 0.045], ['forearm_l', 'hand_l', 0.035], ['arm_r', 'forearm_r', 0.045], ['forearm_r', 'hand_r', 0.035], ['thigh_l', 'shin_l', 0.06], ['shin_l', 'foot_l', 0.045], ['thigh_r', 'shin_r', 0.06], ['shin_r', 'foot_r', 0.045], ['hips', 'chest', 0.11], ['chest', 'neck', 0.1], ['neck', 'head', 0.07]];
  /** Centimetres by which somebody is in something, by limb. */
  window.__through = (actor, shells) => {
    const out = {};
    const [p, q, w, l] = [new V(), new V(), new V(), new V()];
    const parts = CHAINS.map(([a, b, r]) => [`${a.replace(/_.$/, '')}`, actor.bone(a), actor.bone(b), r, null]);
    for (const s of ['l', 'r']) {
      parts.push(['hand', actor.bone(`hand_${s}`), null, 0.02, [s === 'l' ? 0.02 : -0.02, -0.11, 0.02]]);
      parts.push(['foot', actor.bone(`foot_${s}`), null, 0.03, null]);
    }
    actor.rig.root.updateWorldMatrix(true, true);
    const floor = e.carFrame.cabin.floor;
    for (const [name, a, b, r, tip] of parts) {
      if (!a) continue;
      a.getWorldPosition(p);
      if (b) b.getWorldPosition(q);
      else if (tip) a.localToWorld(q.set(...tip));
      else q.copy(p);
      const n = Math.max(1, Math.ceil(p.distanceTo(q) / 0.015));
      for (let i = 0; i <= n; i++) {
        w.lerpVectors(p, q, i / n);
        for (const s of shells) {
          l.copy(w);
          s.top.worldToLocal(l);
          const x = s.cells.get(Math.round(l.z / CELL) * 1000 + Math.round(l.y / CELL));
          if (x === undefined) continue;
          const at = l.x * s.side;
          // Depth of the limb's surface in the sheet between outer skin and lining
          const depth = Math.min(x - (at - r), at + r - (x - s.thick));
          if (depth > 0.02) { const k = `${name} in ${s.name}`; out[k] = Math.max(out[k] ?? 0, +(depth * 100).toFixed(1)); }
        }
        // Inside the outline of the car nobody is lower than the floor
        l.copy(w);
        e.playerModel.chassisGroup.worldToLocal(l);
        if (Math.abs(l.x) < e.carFrame.halfW - 0.12 && Math.abs(l.z) < e.carFrame.halfL && l.y < floor - 0.02) out[`${name} under the floor`] = Math.max(out[`${name} under the floor`] ?? 0, +((floor - l.y) * 100).toFixed(1));
      }
    }
    return out;
  };
}

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
const page = await browser.newPage({ viewport: { width: 640, height: 400 }, serviceWorkers: 'block' });
page.on('pageerror', (e) => { bad++; console.log('FAIL', e.message, (e.stack ?? '').split('\n')[1]); });
await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
await page.addInitScript(pretendGpu, { graphicsQuality: 'low', trafficDensity: 0, pedestrianDensity: 0 });
await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
await page.waitForTimeout(3000);
await page.evaluate(autodrive);
await page.evaluate(limbs);
for (const car of cars.split(',')) {
  await page.evaluate((id) => {
    const e = window.__sawariEngine;
    if (e.gameState !== 'playing') e.setGameState('playing');
    if (e.jobs.activeJob) e.cancelJob();
    const s = e.saveData;
    window.__model = e.playerModel;
    s.ownedVehicles[id] = { ...Object.values(s.ownedVehicles)[0], vehicleId: id, damage: { front: 0, rear: 0, left: 0, right: 0, windshield: 0, overallCondition: 100 } };
    const next = { ...s, selectedVehicleId: id };
    window.__sawariUi.onSaveUpdated(next);
    e.refreshPlayerAppearance(next);
  }, car);
  await page.waitForFunction((id) => window.__sawariEngine.saveData.selectedVehicleId === id && window.__sawariEngine.playerModel !== window.__model && window.__sawariEngine.driver, car, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(400);
  const r = await page.evaluate(async (pictures) => {
    const e = window.__sawariEngine;
    const V = e.camera.position.constructor;
    const shells = window.__shells();
    const found = {};
    const add = (who, o) => { for (const [k, v] of Object.entries(o)) { const n = `${who}: ${k}`; found[n] ??= { cm: 0, pictures: 0 }; found[n].cm = Math.max(found[n].cm, v); found[n].pictures++; } };
    const pics = [];
    const shoot = (name) => {
      const f = e.carFrame;
      const m = e.playerModel.root;
      e.camera.position.copy(new V(f.kerb * 2.7, 1.5, -1.9).applyMatrix4(m.matrixWorld));
      e.camera.fov = 45;
      e.camera.updateProjectionMatrix();
      e.camera.lookAt(new V(f.kerb * 0.5, 0.8, -0.2).applyMatrix4(m.matrixWorld));
      e.camera.updateMatrixWorld(true);
      e.drawScene();
      pics.push([name, e.renderer.domElement.toDataURL('image/jpeg', 0.85)]);
    };
    // The driver: standing, driving with sharp turns and braking, over kerbs
    for (let i = 0; i < 270; i++) {
      window.__step(true, i % 140 < 90 ? 12 : 0);
      if (i % 3 === 0) add('driver', window.__through(e.driver, shells));
    }
    // A ride from the next kerb to the one after
    const states = [];
    let last = '';
    let unheld = 0;
    let was = null;
    let step = 0;
    for (let i = 0; i < 30 * 400; i++) {
      if (!e.jobs.activeJob) { if (e.jobs.pendingDispatchOffer) e.acceptDispatchOffer(); else e.jobs.scheduleNextAutoOffer?.(e.playMs, 10); }
      if (e.gameState === 'ride_summary') break;
      const job = e.jobs.activeJob;
      const st = job?.state ?? 'none';
      if (st !== last) { states.push(st); last = st; }
      if (/EN_ROUTE/.test(st) && !e.sceneBusy) {
        // Straight to the kerb: the way there is not what is looked at
        const [x, z] = st === 'EN_ROUTE_PICKUP' ? [job.pickupX, job.pickupZ] : [job.dropoffX, job.dropoffZ];
        if (Math.hypot(e.lastPlayerX - x, e.lastPlayerZ - z) > 3) {
          const edges = [...e.roadGraph.adjacency.values()].flat();
          let best = null;
          for (const g of edges) for (let s = 0; s < g.path.length; s += 2) { const p = g.path.poseAt(s); const d = Math.hypot(p.x - x, p.z - z); if (!best || d < best.d) best = { d, p }; }
          e.physics.resetVehicleUpright(x, z, Math.atan2(best.p.dirX, best.p.dirZ));
        }
      }
      window.__step(false, 0);
      const { pedestrians: P, carFrame: f } = e;
      const scene = P.boarding ?? P.alighting;
      const who = P.passenger;
      if (scene && who) {
        const name = P.boarding ? 'getting in' : 'getting out';
        const at = [...['walk', 'reach', 'open', 'enter', 'sit', 'swing', 'close', 'stand', 'aside', 'window', 'offer', 'pay', 'thanks', 'leave']].find((n) => scene.timeline.is(n));
        add(`${name}, ${at}`, window.__through(who, shells));
        // A door that moves without a hand on it
        if (f.rearDoor) {
          const y = f.rearDoor.pivot.rotation.y;
          if (was !== null && Math.abs(y - was) > 0.004) {
const D = f.rearDoor;
            const held = (p) => {
              const l = D.pivot.worldToLocal(p.clone());
              // Along the outside from the handle to the free edge, or on the pull inside
              const u = Math.max(0, Math.min(1, (D.handle.z - l.z) / 0.2));
              return Math.min(l.distanceTo(D.pull), Math.hypot(Math.abs(l.x - D.handle.x) < 0.07 ? 0 : l.x - D.handle.x, l.y - D.handle.y - 0.13 * u, l.z - D.handle.z + 0.2 * u));
            };
            const d = Math.min(held(who.hand('l')), held(who.hand('r')));
            if (d > 0.09) { unheld++; add(`${name}, ${at}`, { 'door moves without a hand, cm': +(d * 100).toFixed(1) }); }
          }
          was = y;
        }
        if (pictures && step++ % 4 === 0) shoot(`${name.replace(' ', '_')}_${String(step).padStart(3, '0')}_${at}`);
      } else if (st === 'EN_ROUTE_DROPOFF' && who) add('riding', window.__through(who, shells));
      if (i % 90 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    return { states, found, unheld, pics };
  }, Boolean(shots));
  r.pics.forEach(([n, d]) => fs.writeFileSync(`${shots}/${car}_${n}.jpg`, Buffer.from(d.split(',')[1], 'base64')));
  const faults = Object.entries(r.found);
  const done = r.states.includes('EXITING') || r.states.includes('BOARDING');
  if (faults.length || !done) bad++;
  console.log(faults.length || !done ? 'FAIL' : 'ok  ', car, done ? '' : `ride did not happen: ${r.states}`);
  for (const [k, v] of faults) console.log(`       ${k}: ${v.cm} cm, ${v.pictures} pictures`);
}
await browser.close();
process.exit(bad ? 1 : 0);
