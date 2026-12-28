#!/usr/bin/env node
/**
 * Traffic keeps to the signals, its side, the limit and gives signs; and the player is told
 * about broken rules, but never without a reason.
 *
 * Usage: node scripts/check-rules.mjs <url of a running build> [city,city] [traffic,player,rides,police]. Needs playwright.
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile'] = process.argv;
let bad = 0;
const check = (city, what, ok, detail = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${city}: ${what} ${detail}`);
};
const browser = await chromium.launch();
async function open(city, density, settings = {}) {
  const page = await browser.newPage({ viewport: { width: 640, height: 320 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => check(city, 'no page error', false, e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript((s) => { localStorage.setItem('sawari_first_ride_done_v1', '1'); localStorage.setItem('sawari_settings_v1', JSON.stringify({ graphicsQuality: 'high', limitFps: false, ...s })); }, { trafficDensity: density, ...settings });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 110000 });
  await page.waitForTimeout(1000);
  return page;
}
async function traffic(city) {
  const page = await open(city, 1.4);
  const r = await page.evaluate(() => {
    const e = window.__sawariEngine;
    e.stopSoftwareGlLoop();
    const T = e.traffic;
    const S = T.signals;
    const pos = e.playerModel.root.position;
    const right = e.roadGraph.drivingSide === 'right' ? 1 : -1;
    const o = { cars: T.agents.length, crossed: 0, red: 0, over: 0, side: 0, noSign: 0, turns: 0, still: 0, frames: 0, longest: 0 };
    const was = T.agents.map(() => ({ inTurn: false, still: 0, toLine: 0, redAtLine: 0 }));
    for (let f = 0; f < 60 * 180; f++) {
      T.update(1 / 60, e.roadGraph, e.physics, [], pos, false, []);
      T.agents.forEach((a, i) => {
        const w = was[i];
        const node = e.roadGraph.nodesById.get(a.edge.toNodeId);
        const toLine = a.inTurn ? -9 : a.lane.length - a.along - a.spec.chassisLength / 2;
        if (toLine > 0 && !a.inTurn) w.redAtLine = 0;
        else if (w.toLine > 0 && !a.inTurn && node.hasTrafficLight) {
          const end = a.lane.poseAt(a.lane.length);
          w.redAtLine = S.redFor(Math.abs(end.dirX * Math.sin(node.signalAxisRad ?? 0) + end.dirZ * Math.cos(node.signalAxisRad ?? 0)) >= Math.SQRT1_2);
        }
        w.toLine = toLine;
        if (a.inTurn && !w.inTurn) {
          if (node.hasTrafficLight) {
            o.crossed++;
            // What counts is the colour when the nose came over the line
            const end = a.lane.poseAt(a.lane.length);
            const now = S.redFor(Math.abs(end.dirX * Math.sin(node.signalAxisRad ?? 0) + end.dirZ * Math.cos(node.signalAxisRad ?? 0)) >= Math.SQRT1_2);
            // Between the halves of a double crossing nobody stops a second time
            if (w.redAtLine > 0.3 && now > 0.3 && a.lane.length >= 14) o.red++;
          }
          if (a.turnSignal) o.turns++;
        }
        w.inTurn = a.inTurn;
        o.frames++;
        if (a.speedMs * 3.6 > a.edge.segment.speedLimitKmh * 1.03 && a.along > 3) { o.over++; o.fast = `${a.spec.id} ${(a.speedMs * 3.6).toFixed(0)} of ${a.edge.segment.speedLimitKmh} at ${a.along.toFixed(0)}`; }
        if (!a.inTurn && !a.edge.segment.oneWay && a.edge.segment.width >= 5.5 && a.along > 12 && a.lane.length - a.along > 12) {
          const hit = a.edge.path.project(a.x, a.z);
          const p = a.edge.path.poseAt(hit.along);
          if ((-(a.x - p.x) * p.dirZ + (a.z - p.z) * p.dirX) * right < 0.2) o.side++;
        }
        w.still = a.speedMs < 0.2 && !a.waitsAtLight ? w.still + 1 : 0;
        o.longest = Math.max(o.longest, w.still / 60);
        if (a.speedMs < 0.2) o.still++;
      });
    }
    o.still = Math.round((o.still / o.frames) * 100);
    return o;
  });
  check(city, 'traffic', r.crossed > 20 && r.red === 0 && r.over === 0 && r.side === 0 && r.still < 65, `${r.cars} vehicles, 3 minutes: ${r.crossed} times over a stop line, ${r.red} at red, ${r.over} pictures too fast ${r.fast ?? ''}, ${r.side} on the wrong side, standing ${r.still} % of the time, longest without a red light ${r.longest.toFixed(0)} s`);
  await page.close();
}
async function player(city) {
  const page = await open(city, 0);
  await page.evaluate(autodrive);
  const r = await page.evaluate(() => {
    const e = window.__sawariEngine;
    e.saveData.totalRidesCompleted = 9;
    const events = [];
    const rule = e.callbacks.onRule;
    e.callbacks.onRule = (kind, offence, fine) => { events.push(`${kind} ${offence}`); rule(kind, offence, fine); };
    const right = e.roadGraph.drivingSide === 'right' ? 1 : -1;
    const long = [...e.roadGraph.segments].map((s) => [s, e.roadGraph.paths.get(s.id)]).sort((a, b) => b[1].length - a[1].length);
    const two = long.find(([s]) => !s.oneWay && s.width >= 7);
    const one = long.find(([s]) => s.oneWay);
    const wallet = () => window.__sawariUi.saveData.wallet;
    /** Holds the car on a line along a street at a steady speed. */
    const hold = (path, back, off, kmh, seconds, from = 25, stop = () => false) => {
      e.rules.newRide(); e.rules.forgive(0.1); e.rules.quiet = {}; events.length = 0;
      e.emergency.clear();
      let d = from;
      const q = back ? path.reversed() : path;
      const money = wallet();
      for (let t = 0; t < seconds; t += 1 / 30) {
        if (d > q.length - 24) { d = from; e.rules.lastLine = null; }
        const p = q.poseAt(d);
        const [x, z] = [p.x - p.dirZ * off, p.z + p.dirX * off];
        e.physics.resetVehicleUpright(x, z, Math.atan2(p.dirX, p.dirZ));
        e.physics.playerBody.setLinvel({ x: (p.dirX * kmh) / 3.6, y: 0, z: (p.dirZ * kmh) / 3.6 }, true);
        window.__step(false);
        d += kmh / 3.6 / 30;
        if (stop()) break;
      }
      return { events: [...events], paid: money - wallet() };
    };
    const lane = right * (two[0].width / 4);
    const limit = two[0].speedLimitKmh;
    const out = {};
    out.fine = hold(two[1], false, lane, limit - 4, 14);
    out.fast = hold(two[1], false, lane, limit + 24, 14);
    out.side = hold(two[1], false, -lane, 28, 12);
    out.oneway = one ? hold(one[1], true, 0, 14, 14) : null;
    // Over a line at red
    const lit = long.find(([s, p]) => e.roadGraph.nodesById.get(s.to).hasTrafficLight && p.length > 45);
    if (lit) {
      const [s, p] = lit;
      const node = e.roadGraph.nodesById.get(s.to);
      const end = p.poseAt(p.length);
      const along = Math.abs(end.dirX * Math.sin(node.signalAxisRad ?? 0) + end.dirZ * Math.cos(node.signalAxisRad ?? 0)) >= Math.SQRT1_2;
      const run = (red) => {
        for (let i = 0; i < 2000 && !(red ? e.traffic.signals.redFor(along) > 1 && e.traffic.signals.redFor(along) < 2 : e.traffic.signals.colour(along) === 'green' && e.traffic.signals.redFor(along) === 0 && (e.traffic.signals.time % 13.4) < 1); i++) e.traffic.signals.update(0.05);
        e.rules.newRide(); e.rules.quiet = {}; e.rules.graceS = 0; e.rules.lastLine = null; events.length = 0;
        const off = s.oneWay ? 0 : right * (s.width / 4);
        for (let d = p.length - 24; d < p.length + 1; d += 0.3) {
          const q = p.poseAt(Math.min(d, p.length));
          e.physics.resetVehicleUpright(q.x - q.dirZ * off, q.z + q.dirX * off, Math.atan2(q.dirX, q.dirZ));
          e.physics.playerBody.setLinvel({ x: q.dirX * 9, y: 0, z: q.dirZ * 9 }, true);
          window.__step(false);
        }
        return [...events];
      };
      // Also in the very first ride: a word, then the fine, however often
      const rides = e.saveData.totalRidesCompleted;
      e.saveData.totalRidesCompleted = 0;
      const newRide = e.rules.newRide;
      out.firstRed = [run(true)];
      e.rules.newRide = () => {};
      out.firstRed.push(run(true), run(true), run(true));
      e.rules.newRide = newRide;
      e.saveData.totalRidesCompleted = rides;
      out.red = run(true);
      out.green = run(false);
    }
    // The first ride only gets words
    e.saveData.totalRidesCompleted = 0;
    out.first = hold(two[1], false, lane, limit + 24, 14);
    e.saveData.totalRidesCompleted = 9;
    e.settings.trafficRules = 'warn';
    out.words = hold(two[1], false, lane, limit + 24, 14);
    e.settings.trafficRules = 'full';
    return out;
  });
  const has = (x, ...want) => want.every((w) => x.events.includes(w));
  check(city, 'careful driving stays unspoken', r.fine.events.length === 0, JSON.stringify(r.fine));
  check(city, 'too fast: a word, then a fine', has(r.fast, 'warn speed', 'fine speed') && r.fast.paid === 15, JSON.stringify(r.fast));
  check(city, 'wrong side: a word, then a fine', has(r.side, 'warn side', 'fine side'), JSON.stringify(r.side));
  if (r.oneway) check(city, 'against a one-way street', has(r.oneway, 'warn oneway', 'fine oneway'), JSON.stringify(r.oneway));
  if (r.red) check(city, 'red is noticed, green is not', r.red.join() === 'warn red' && r.green.length === 0, JSON.stringify([r.red, r.green]));
  if (r.firstRed) check(city, 'red lights cost money in the first ride too', r.firstRed.map((x) => x.join()).join(' | ') === 'warn red | fine red | fine red | fine red', JSON.stringify(r.firstRed));
  check(city, 'speeding in the first ride and "warnings only" cost nothing', r.first.paid === 0 && r.words.paid === 0 && !/fine|police/.test([...r.first.events, ...r.words.events].join()), JSON.stringify([r.first, r.words]));
  await page.close();
}
/** A driver who keeps the rules takes rides in ordinary traffic: nothing may be said. */
async function rides(city) {
  const page = await open(city, 0.75);
  await page.evaluate(autodrive);
  const r = await page.evaluate(() => {
    const e = window.__sawariEngine;
    e.saveData.totalRidesCompleted = 9;
    const events = [];
    e.callbacks.onRule = (kind, offence) => (offence === 'pavement' && !e.cityWorld.isRoad(e.lastPlayerX, e.lastPlayerZ) ? ++deserved : 0) || events.push(`${kind} ${offence} at ${Math.round(e.lastPlayerX)},${Math.round(e.lastPlayerZ)} ${Math.round(e.speedKmh)} km/h ${e.place?.segmentId}`);
    const lawful = window.__drive;
    window.__drive = () => {
      const limit = (e.place?.limitKmh ?? 30) / 3.6;
      lawful(limit * 0.93);
      const p = e.place;
      const v = e.speedKmh / 3.6;
      if (p && p.toLine !== null && p.signal !== 'green' && p.toLine > 0 && p.toLine < (v * v) / 7 + 5) window.__halt = true;
      const [hx, hz] = [Math.sin(e.getPlayerHeadingRad()), Math.cos(e.getPlayerHeadingRad())];
      if (e.pedestrians.getWalkers().some((w) => { const [dx, dz] = [w.worldX - e.lastPlayerX, w.worldZ - e.lastPlayerZ]; const a = dx * hx + dz * hz; return a > 0 && a < 8 + v * 1.6 && Math.abs(dx * hz - dz * hx) < 2.2 && e.cityWorld.isRoad(w.worldX, w.worldZ); })) window.__halt = true;
      if (window.__halt) e.touchInput = { ...e.touchInput, throttle: 0, brake: v > 0.3 ? 1 : 0 };
      window.__halt = false;
    };
    let deserved = 0;
    let knocks = 0;
    const bump = e.jobs.recordCollisionDuringRide.bind(e.jobs);
    e.jobs.recordCollisionDuringRide = (s) => { if (e.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF') knocks++; bump(s); };
    let done = 0;
    let metres = 0;
    let clean = 0;
    const fare = e.callbacks.onRideCompleted;
    e.callbacks.onRideCompleted = (f) => { done++; clean += f.cleanBonus > 0 ? 1 : 0; fare(f); };
    const t0 = Date.now();
    let still = 0;
    for (let t = 0; t < 900 && done < 3 && Date.now() - t0 < 240000; t += 1 / 30) {
      if (document.body.dataset.state !== 'playing') e.setGameState('playing');
      if (e.jobs.pendingDispatchOffer) e.acceptDispatchOffer();
      window.__step(false, 1);
      metres += e.speedKmh / 3.6 / 30;
      still = e.speedKmh < 1 && !e.sceneBusy ? still + 1 / 30 : 0;
      if (still > 40) { e.returnToRoad(); still = 0; }
    }
    return { knocks, events, deserved, done, km: (metres / 1000).toFixed(1), clean };
  });
  check(city, 'a lawful driver', r.done > 0 && r.events.length === 0, `${r.done} rides, ${r.km} km, ${r.clean} with the bonus for a clean drive, ${r.knocks} knocks with a passenger on board, ${r.deserved} for really leaving the road, ${r.events.length} without reason ${r.events.slice(0, 5).join('; ')}`);
  await page.close();
}
/** The third fine brings the police: the whole stop, with a passenger waiting at the kerb and one on board. */
async function police(city) {
  const page = await open(city, 0);
  await page.evaluate(autodrive);
  await page.waitForTimeout(2500);
  const r = await page.evaluate(async () => {
    const e = window.__sawariEngine;
    e.saveData.totalRidesCompleted = 9;
    const wallet = () => window.__sawariUi.saveData.wallet;
    window.__sawariUi.onSaveUpdated({ ...window.__sawariUi.saveData, wallet: 5000 });
    const heard = [];
    const out = [];
    const rule = e.callbacks.onRule;
    e.callbacks.onRule = (k, o, f) => { heard.push(`${k} ${o}`); rule(k, o, f); };
    // People and the police car come over the network
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    for (const at of ['EN_ROUTE_PICKUP', 'EN_ROUTE_DROPOFF']) {
      window.__run(2);
      for (let i = 0; i < 40 && !e.jobs.activeJob; i++) { e.acceptDispatchOffer(); window.__run(0.5); }
      if (at === 'EN_ROUTE_DROPOFF' && e.jobs.activeJob?.state !== at) { window.__sawariTestWarp(); window.__run(25, 0, () => e.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF'); }
      const before = wallet();
      e.rules.fines = 2;
      e.rules.warned.add('speed');
      e.rules.quiet = {};
      e.rules.graceS = 0;
      heard.length = 0;
      const place = e.place;
      // Somebody who races on although two fines are paid
      const event = e.rules.update({ dt: 9, speedKmh: 90, place: { ...place, limitKmh: 40, toLine: null }, onPavement: false, personAhead: false, excused: false });
      e.callbacks.onRule(event.kind, event.offence, 0);
      e.emergency.triggerAccidentResponse({ accidentX: 0, accidentZ: 0, pedestrianIndex: -1, playerX: e.lastPlayerX, playerZ: e.lastPlayerZ, playerHeadingRad: e.getPlayerHeadingRad(), city: e.currentCity, textures: e.textures, isSoftwareGl: true }, e.getEmergencyCallbacks(), 'rules');
      // Right beside the kerb where the passenger waits, the worst moment for the police to come
      if (at === 'EN_ROUTE_PICKUP') window.__sawariTestWarp();
      const lines = new Set();
      let mixed = 0;
      let stopped = 0;
      let ambulance = false;
      for (let t = 0; t < 120; t += 1 / 30) {
        window.__step(false);
        if (Math.round(t * 30) % 60 === 0) await wait(20);
        const stop = e.emergency.isStopSequenceActive();
        if (stop) stopped += 1 / 30;
        if (stop && /BOARDING|EXITING/.test(e.jobs.activeJob?.state ?? '')) mixed++;
        if (e.emergency.stopLine) lines.add(e.emergency.stopLine);
        ambulance ||= Boolean(e.emergency.ambulance);
        if (stopped > 1 && !stop && e.emergency.policeState !== 'chasing') break;
      }
      window.__run(1);
      const hips = e.driver?.position;
      out.push({ at, event: event.kind, stopped: +stopped.toFixed(1), mixed, ambulance, lines: [...lines], paid: before - wallet(), side: e.currentCity.drivingSide, driverIn: hips ? Math.hypot(hips.x - e.lastPlayerX, hips.z - e.lastPlayerZ) < 1.3 : null, state: document.body.dataset.state });
      window.__run(30, 0, () => e.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF');
    }
    return out;
  });
  for (const s of r) check(city, `police, ${s.at}`, s.event === 'police' && s.stopped > 4 && s.stopped <= 9 && s.lines.includes('fineIs') && s.mixed === 0 && !s.ambulance && s.lines.includes('sayRules') && !s.lines.includes('sayHit') && s.paid === 80 && s.driverIn && s.state === 'playing', JSON.stringify(s));
  await page.close();
}
const parts = process.argv[4] ?? 'traffic,player,rides,police';
const jobs = cities.split(',').flatMap((c) => [traffic, player, rides, police].filter((f) => parts.includes(f.name)).map((f) => () => f(c)));
await Promise.all([0, 1, 2].map(async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await job().catch((e) => check('?', 'check ran through', false, e.message.split('\n')[0]));
}));
await browser.close();
console.log(bad ? `${bad} FAILED` : 'The rules hold.');
process.exit(bad ? 1 : 0);
