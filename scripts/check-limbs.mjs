#!/usr/bin/env node
/**
 * Does any part of a person go through the car? For all nine cars, the driver sitting, over kerbs and
 * with the body leaning, a passenger who gets in, rides and gets out: arms, hands, legs, trunk and head
 * against doors, walls, roof and floor, in every picture, with two centimetres allowed. The skin of trunk and legs
 * against seats and backrests, legs against thin panels and arms against the own chest, for driver and passengers, with
 * the same two centimetres; and whoever gets in or out has a foot on the ground or the floor until the hips sit. Of head, hair and back
 * every point is measured: two centimetres of air under the outer sheet of the roof, and no more than two in a
 * post or a wall. No foot goes into a wheel. And a door may
 * only move while a hand is on it. And while somebody gets in or out, both hands of the driver stay on
 * the wheel until the driver takes the fare; and half a second to get there. The middle
 * of a palm lies four to five centimetres beside the rim it holds, so six are allowed.
 *
 * A fault counts when it lasts four pictures or more (0.13 s at 30 a second), or is deeper than eight centimetres. What
 * is shorter and smaller nobody sees; it is printed as a note, never left out. Too little air under the roof counts always.
 *
 * Usage: [SEEDS=0,1] node scripts/check-limbs.mjs <url of a running build> [cars] [folder for pictures] [city]
 * All six figures of the street ride in every car, for they differ in height and length of arm; SEEDS chooses some.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';
import { limbs } from './lib/limbs.mjs';
import { bodies } from './lib/body.mjs';
import { roofs } from './lib/roof.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cars = 'compact_hatch,classic_sedan,modern_taxi,urban_suv,city_van,utility_pickup,rubicon_4x4,gt_sport_coupe,city_tuk_tuk', shots, city = 'metro_central'] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });

const seeds = (process.env.SEEDS ?? '0,1,2,3,4,5').split(',').map(Number);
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
await page.evaluate(roofs);
await page.evaluate(bodies);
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
  const r = await page.evaluate(async ({ pictures, seeds }) => {
    const e = window.__sawariEngine;
    const V = e.camera.position.constructor;
    const shells = window.__shells();
    const roof = window.__roof();
    const wheels = window.__wheels();
    const cabin = window.__cabin();
    if (cabin.cells < 1000) throw new Error('no seats found to measure against');
    /** Trunk and legs in the seats, arms in the own chest, and nobody in the air. */
    const body = (who, actor, every, stands = 0) => {
      const note = (k, cm, at) => { (window.__where ??= {})[k] = at; add(who, { [k]: cm }, every); };
      for (const [k, v] of Object.entries(window.__inSeats(actor, cabin))) note(k, v.cm, v.at);
      const self = window.__inSelf(actor);
      if (self.cm > 2) note('arm in the own chest', self.cm, [self.at]);
      if (!stands) return;
      const f = window.__stands(actor);
      if (!f.sits && f.cm > 4) note('neither foot stands', f.cm, [`k ${stands.toFixed(2)}`]);
    };
    /** Head, hair and back of somebody, and the least air under the roof. */
    const least = {};
    const whole = (who, actor, every) => {
      const h = window.__head(actor, roof, shells);
      const cm = h.gap * 100;
      if (cm < (least[who]?.cm ?? Infinity)) least[who] = { cm: +cm.toFixed(1), seed: window.__seed };
      if (cm < 2) { (window.__where ??= {})['too little air under the roof'] = h.at; add(who, { 'too little air under the roof': +(2 - cm).toFixed(1) }, every); }
      if (h.deep > 2) { (window.__where ??= {})['head, hair or back in a wall'] = h.where; add(who, { 'head, hair or back in a wall': +h.deep.toFixed(1) }, every); }
      const foot = window.__inWheel(actor, wheels);
      if (foot > 2) add(who, { 'foot in a wheel': +foot.toFixed(1) }, every);
    };
    const found = {};
    // How long each fault has gone on, over the steps of a scene; `every`: pictures between two looks
    let tick = 0;
    const runs = {};
    const add = (who, o, every = 1) => { for (const [k, v] of Object.entries(o)) { const n = `${who}: ${k}`; found[n] ??= { cm: 0, pictures: 0, long: 0 };
      const run = (runs[`${who.split(',')[0]}: ${k}`] ??= { from: -99, last: -99 });
      if (tick - run.last > every) run.from = tick;
      run.last = tick;
      found[n].long = Math.max(found[n].long, tick - run.from + every);
      if (v > found[n].cm) Object.assign(found[n], { cm: v, seed: window.__seed, at: window.__where?.[k]?.join(' ') }); found[n].pictures++; } };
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
      // Nothing is drawn: the bones move with the step, and only they are measured
      window.__step(false, i % 140 < 90 ? 12 : 0);
      tick++;
      if (i % 3 === 0) { add('driver', window.__through(e.driver, shells), 3); if (i > 30) { whole('driver', e.driver, 3); if (i % 9 === 0) body('driver', e.driver, 9); } }
    }
    // A ride from the next kerb to the one after
    const states = [];
    const slow = [];
    let last = '';
    let unheld = 0;
    let was = null;
    let step = 0;
    let alone = 0;
    let wheel = 0;
    let wheelAt = '';
    for (const seed of seeds) {
    if (e.gameState !== 'playing') e.setGameState('playing');
    if (e.jobs.activeJob) e.cancelJob();
    let doorS = 0;
    let waits = 0;
    let rides = 0;
    window.__seed = seed;
    for (let i = 0; i < 30 * 400; i++) {
      if (!e.jobs.activeJob) { if (e.jobs.pendingDispatchOffer) e.acceptDispatchOffer(); else e.jobs.scheduleNextAutoOffer?.(e.playMs, 10); }
      if (e.gameState === 'ride_summary') break;
      const job = e.jobs.activeJob;
      if (job && job.state === 'EN_ROUTE_PICKUP' && job.passengerSeed !== seed) job.passengerSeed = seed;
      const st = job?.state ?? 'none';
      if (st !== last) { states.push(st); last = st; }
      // The figure has to be here before the taxi is, or another one stands in for it
      if (st === 'EN_ROUTE_PICKUP' && !e.sceneBusy && (e.pedestrians.passengerSeed !== seed || !e.pedestrians.passenger) && waits++ < 400) { window.__step(false, 0); await new Promise((r) => setTimeout(r, 15)); continue; }
      if (/EN_ROUTE/.test(st) && !e.sceneBusy) {
        // Straight to the kerb: the way there is not what is looked at. First the arms come to rest, or a hand would
        // reach back for where the taxi has been
        if (st === 'EN_ROUTE_DROPOFF' && rides++ < 45) { window.__step(false, 0); tick++; add('riding', window.__through(e.pedestrians.passenger, shells)); if (rides > 5) whole('riding', e.pedestrians.passenger, 1); if (rides > 5 && rides % 8 === 0) body('riding', e.pedestrians.passenger, 8); continue; }
        const [x, z] = st === 'EN_ROUTE_PICKUP' ? [job.pickupX, job.pickupZ] : [job.dropoffX, job.dropoffZ];
        if (Math.hypot(e.lastPlayerX - x, e.lastPlayerZ - z) > 3) {
          const edges = [...e.roadGraph.adjacency.values()].flat();
          let best = null;
          for (const g of edges) for (let s = 0; s < g.path.length; s += 2) { const p = g.path.poseAt(s); const d = Math.hypot(p.x - x, p.z - z); if (!best || d < best.d) best = { d, p }; }
          e.physics.resetVehicleUpright(x, z, Math.atan2(best.p.dirX, best.p.dirZ));
        }
      }
      window.__step(false, 0);
      tick++;
      const { pedestrians: P, carFrame: f } = e;
      const scene = P.boarding ?? P.alighting;
      const who = P.passenger;
      if (scene && who) {
        const name = P.boarding ? 'getting in' : 'getting out';
        const at = [...['walk', 'reach', 'open', 'enter', 'sit', 'swing', 'grasp', 'close', 'rest', 'stand', 'aside', 'window', 'offer', 'pay', 'away', 'thanks', 'leave']].find((n) => scene.timeline.is(n));
        add(`${name}, ${at}`, window.__through(who, shells));
        if (step % 2 === 0) { whole(`${name}, ${at}`, who, 2); body(`${name}, ${at}`, who, 2, /enter|sit|stand|swing|aside/.test(at) ? scene.timeline.k + 1e-6 : 0); body(`driver while ${name}, ${at}`, e.driver, 2); }
        step++;
        // The driver's hands: the targets are asked from the game itself, so that the bar of the rickshaw is meant too
        if (P.window?.actsDriver) alone = 0;
        else if (++alone > 15) {
          const D = e.driver;
          const wanted = {};
          e.holdWheel({ reach: (side, p) => { wanted[side] = p.clone(); } });
          for (const side of ['l', 'r']) {
            const off = D.hand(side).distanceTo(wanted[side]) * 100;
            if (off > wheel) { wheel = off; wheelAt = `${name}, ${at}, ${side}, picture ${alone}`; }
          }
        }
        if (scene.timeline.is('open', 'close')) doorS += 1 / 30;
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
        if (pictures && step % 4 === 0) shoot(`${name.replace(' ', '_')}_${String(step).padStart(3, '0')}_${at}`);
      } else if (st === 'EN_ROUTE_DROPOFF' && who) add('riding', window.__through(who, shells));
      if (i % 90 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    // Four movements of the door: opened, shut, opened, shut
    slow.push(+doorS.toFixed(1));
    }
    const air = ['driver', 'riding'].map((w) => `${w} ${least[w]?.cm ?? '-'}`).join(', ');
    return { states, air, found, unheld, pics, slow, wheel: +wheel.toFixed(1), wheelAt };
  }, { pictures: Boolean(shots), seeds });
  r.pics.forEach(([n, d]) => fs.writeFileSync(`${shots}/${car}_${n}.jpg`, Buffer.from(d.split(',')[1], 'base64')));
  const counts = ([k, v]) => v.long >= 4 || v.cm > 8 || /under the roof/.test(k);
  const faults = Object.entries(r.found).filter(counts);
  const notes = Object.entries(r.found).filter((f) => !counts(f));
  const done = r.states.includes('EXITING') || r.states.includes('BOARDING');
  if (r.wheel > 6) faults.push(['driver: hand off the wheel while a passenger gets in or out', { cm: r.wheel, pictures: '-', at: r.wheelAt }]);
  if (faults.length || !done) bad++;
  console.log(faults.length || !done ? 'FAIL' : 'ok  ', car, done ? `doors move for ${r.slow.join(', ')} s, driver's hands within ${r.wheel} cm of the wheel, air over the hair in cm: ${r.air}` : `ride did not happen: ${r.states}`);
  for (const [k, v] of faults) console.log(`       ${k}: ${v.cm} cm, ${v.pictures} pictures, ${v.long ?? '-'} in a row, figure ${v.seed ?? '-'}, ${v.at ?? ''}`);
  for (const [k, v] of notes) console.log(`       note, too short to count: ${k}: ${v.cm} cm, ${v.long} in a row, figure ${v.seed ?? '-'}, ${v.at ?? ''}`);
}
await browser.close();
process.exit(bad ? 1 : 0);
