#!/usr/bin/env node
/**
 * Does the taxi make the turn while the gas is held the whole time? Comes along a street at 30, 40 and 60 km/h, steers
 * 8 to 12 m before the corner, lets go of the steering (never of the gas) when it points down the new street, a
 * little late as a hand is, and looks where it ends: in the right street, without a knock, and how far over the kerb.
 *
 * ANY=1 takes every pair of streets that meet at 60 to 120 degrees, odd junctions too, and steers late as well:
 * from 4 m after the stop line to 12 m before it.
 *
 * Usage: [STEER=wheel] [ANY=1] [SHOW=1] node scripts/check-corners.mjs <url> [cities] [corners a city] [ms a picture, comma separated] [car]
 */
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile', corners = '30', pictures = '33,130', car = ''] = process.argv;
const { STEER = 'keys', SHOW, ANY } = process.env;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const total = { n: 0, ok: 0 };
await Promise.all(cities.split(',').map(async (city) => {
  const page = await browser.newPage({ viewport: { width: 120, height: 60 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => console.log('FAIL', city, e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'lowest', trafficDensity: 0, pedestrianDensity: 0 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(async ([corners, pictures, car, steer, any]) => {
    const e = window.__sawariEngine;
    e.renderer.setAnimationLoop(null);
    if (car) { const s = e.saveData; s.ownedVehicles[car] ??= { ...s.ownedVehicles.compact_hatch, id: car }; e.refreshPlayerAppearance({ ...s, selectedVehicleId: car }); await new Promise((go) => setTimeout(go, 2500)); }
    let now = performance.now();
    performance.now = () => now;
    e.lastTimeMs = now;
    e.jobs.scheduleNextAutoOffer?.(e.playMs, 1e9);
    e.watchRules && (e.rules.update = () => null);
    for (const a of e.traffic.agents) { a.resting = true; a.x = a.z = 1e5; }
    e.traffic.update = () => {};
    e.pedestrians.walkers.length = 0;
    let knocks = 0;
    const own = e.callbacks.onDamageChanged;
    e.callbacks.onDamageChanged = (d, i) => { knocks = Math.max(knocks, i ?? 0); own(d, i); };
    const { roadGraph: g, cityWorld: w } = e;
    const spec = e.getVehicleSpec(e.saveData.selectedVehicleId);
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const dirOf = (p) => Math.atan2(p.dirX, p.dirZ);
    const laneOf = (q) => e.traffic.laneFor(g, q);
    const ways = [];
    for (const list of g.adjacency.values()) for (const q of list) {
      const lane = laneOf(q);
      // Where the street bends before the place at which this test begins to steer, somebody else would have to steer
      if (any ? lane.length < 12 : lane.length < 34 || Math.abs(wrap(dirOf(lane.poseAt(lane.length - 8)) - dirOf(lane.poseAt(lane.length - 29)))) > 0.2) continue;
      for (const out of g.adjacency.get(q.toNodeId) ?? []) {
        if (out.toNodeId === q.fromNodeId || laneOf(out).length < (any ? 6 : 14)) continue;
        const turn = wrap(dirOf(laneOf(out).poseAt(0)) - dirOf(lane.poseAt(lane.length)));
        if (any ? Math.abs(turn) > 1.047 && Math.abs(turn) < 2.095 : Math.abs(turn) > 0.85 && Math.abs(turn) < 2.2) ways.push({ q, lane, out, turn });
      }
    }
    // As many to the left as to the right, spread over the city
    const pick = (list, n) => Array.from({ length: Math.min(n, list.length) }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / Math.min(n, list.length))]);
    const chosen = [...pick(ways.filter((k) => k.turn > 0), corners / 2), ...pick(ways.filter((k) => k.turn < 0), corners / 2)];
    const over = () => {
      const p = e.playerModel.root.position;
      const h = e.getPlayerHeadingRad();
      let worst = 0;
      for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const [a, b] = [sx * spec.trackWidth * 0.5, sz * spec.wheelbase * 0.5];
        const [x, z] = [p.x + Math.cos(h) * a + Math.sin(h) * b, p.z - Math.sin(h) * a + Math.cos(h) * b];
        if (w.isRoad(x, z)) continue;
        let near = 3;
        for (let r = 0.25; r < 3 && near === 3; r += 0.25) for (let k = 0; k < 12; k++) if (w.isRoad(x + Math.sin(k / 1.91) * r, z + Math.cos(k / 1.91) * r)) near = r;
        worst = Math.max(worst, near);
      }
      return worst;
    };
    const out = [];
    for (const ms of pictures) for (const kmh of [30, 40, 60]) for (const [i, way] of chosen.entries()) {
      const { lane, turn } = way;
      const press = any ? [-4, -2, 0, 2, 4, 6, 8, 10, 12][i % 9] : 8 + (i % 5);
      const run = Math.max(1, Math.min(lane.length - (any ? 1 : 3), Math.max(0, press) + 6 + (kmh / 3.6) * 0.5));
      const from = lane.poseAt(lane.length - run);
      const h = dirOf(from);
      e.emergency.reset();
      e.physics.resetVehicleUpright(from.x, from.z, h);
      e.handSteering.reset();
      e.turnGuide?.reset();
      e.analogSteer = 0;
      for (let k = 0; k < 4; k++) { now += 33; e.touchInput = { throttle: 0, brake: 0, steer: 0, handbrake: false }; e.advanceFrame(now); }
      e.physics.carryOn(Math.sin(h) * (kmh / 3.6), Math.cos(h) * (kmh / 3.6));
      knocks = 0;
      let [held, done, kerb, after, slowest, late, first] = [false, false, 0, 0, 99, 0, 0];
      const target = laneOf(way.out);
      const mouth = lane.poseAt(lane.length);
      const end = dirOf(target.poseAt(Math.min(3, target.length)));
      for (let t = 0; t < 7 && after < 1.3; t += ms / 1000) {
        const p = e.playerModel.root.position;
        const at = lane.project(p.x, p.z, 6);
        const passed = (p.x - mouth.x) * mouth.dirX + (p.z - mouth.z) * mouth.dirZ;
        if (!held && !done && press <= 0 && passed >= -press) held = true;
        if (!held && !done && press > 0 && at && lane.length - at.along <= press + (e.speedKmh / 3.6) * 0.03) held = true;
        // The hand is 0.15 s behind the eye
        if (held && Math.abs(wrap(end - e.getPlayerHeadingRad())) < 0.3) late += ms / 1000;
        if (held && late > 0.15) [held, done] = [false, true];
        if (done) after += ms / 1000;
        const s = held ? Math.sign(turn) : 0;
        e.touchInput = { throttle: 1, brake: 0, steer: steer === 'keys' ? s : 0, handbrake: false };
        if (steer !== 'keys') e.analogSteer += Math.max(-ms / 250, Math.min(ms / 250, s * 0.8 - e.analogSteer));
        now += ms;
        e.advanceFrame(now);
        if (held) { slowest = Math.min(slowest, e.speedKmh); first ||= t; }
        kerb = Math.max(kerb, over());
      }
      const p = e.playerModel.root.position;
      const path = g.paths.get(way.out.segment.id);
      const hit = path.project(p.x, p.z, way.out.segment.width / 2 + 1);
      const straight = hit && Math.abs(Math.sin(e.getPlayerHeadingRad() - dirOf(path.poseAt(hit.along)))) < 0.6;
      const why = !done ? 'never round' : !hit ? 'not in the street' : !straight ? 'askew' : knocks > 0 ? 'knock' : kerb > 0.5 ? 'kerb' : '';
      out.push({ ms, kmh, side: turn > 0 ? 'left' : 'right', why, kerb, slowest: Math.round(slowest), press, at: [Math.round(from.x), Math.round(from.z), Math.round(turn * 57)] });
      if (out.length % 5 === 0) await new Promise((go) => setTimeout(go, 0));
    }
    return out;
  }, [Number(corners), pictures.split(',').map(Number), car, STEER, Boolean(ANY)]);
  for (const ms of pictures.split(',').map(Number)) for (const kmh of [30, 40, 60]) {
    const part = r.filter((x) => x.ms === ms && x.kmh === kmh);
    const ok = part.filter((x) => !x.why).length;
    const whys = {};
    for (const x of part) if (x.why) whys[x.why] = (whys[x.why] ?? 0) + 1;
    total.n += part.length;
    total.ok += ok;
    console.log(city, `${ms} ms ${kmh} km/h`, `${ok} of ${part.length}`, `slowest ${[...part].map((x) => x.slowest).sort((a, b) => a - b)[part.length >> 1]} km/h`, JSON.stringify(whys));
    if (SHOW) for (const x of part) if (x.why) console.log('     ', JSON.stringify(x));
  }
  await page.close();
}));
await browser.close();
const share = (100 * total.ok) / total.n;
console.log(`${total.ok} of ${total.n} turns made, ${share.toFixed(1)} %`);
process.exit(share >= 95 ? 0 : 1);
