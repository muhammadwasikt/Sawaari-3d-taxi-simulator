#!/usr/bin/env node
/**
 * Does anything appear, vanish or jump before the player's eyes? Drives through every city and looks at
 * each picture from the camera: cars, parked cars, people, and the things that stand on the pavement.
 * What is hidden by a house or outside the picture does not count, nor does what is further than 80 m.
 * A hit also prints what moved the thing: the functions that did it, and its state before and after.
 *
 * Usage: node scripts/check-pops.mjs <url of a running build> [cities] [minutes] [quality]
 * HITS=50: somebody is run over every 50 s, so that police and ambulances come and go all the time.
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
  const r = await page.evaluate(async ([minutes, every]) => {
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
      for (const u of [e.emergency.police, e.emergency.ambulance]) if (u?.model) m.set(u, ['car', u.way.x, u.way.z, 3]);
      const fleet = e.traffic.fleet;
      for (const c of fleet?.standing ?? []) m.set(c, ['parked car', c.x, c.z, 3]);
      for (const s of e.cityWorld.shownThings?.() ?? []) m.set(s, [`thing ${s.part}`, s.x, s.z, 1]);
      return m;
    };
    const dt = 1 / 15;
    // Whoever is set down somewhere else keeps by whom: the last functions in the stack
    let clock = 0;
    const reset = e.physics.resetVehicleUpright;
    e.physics.resetVehicleUpright = function (...args) { window.__reset = new Error().stack.split('\n').slice(2, 6).map((l) => l.trim().slice(0, 60)).join(' < '); return reset.apply(this, args); };
    const log = (who, what) => (who.__moves = [...(who.__moves ?? []).slice(-3), what]);
    const watch = (owner, name, whoOf) => {
      const does = owner[name];
      if (typeof does !== 'function') return;
      owner[name] = function (...args) {
        const who = whoOf(args);
        const from = who && [who.x ?? who.worldX, who.z ?? who.worldZ];
        const seenNow = who && owner.view?.seen(from[0], from[1]);
        const hidden = who?.hidden;
        const did = does.apply(this, args);
        if (who && did !== false) {
          const by = new Error().stack.split('\n').slice(2, 6).map((l) => l.trim().replace(/^at /, '').replace(/\(?https?:\S*?(:\d+:\d+)\)?/, '$1')).join(' < ');
          log(who, `${clock.toFixed(2)} s ${name}(${args.slice(2).map(String).join()}) ${from.map((q) => q.toFixed(1))} -> ${[who.x ?? who.worldX, who.z ?? who.worldZ].map((q) => q.toFixed(1))} flag hidden ${hidden}, engine sees ${seenNow}, by ${by}`);
        }
        return did;
      };
    };
    watch(e.traffic, 'settle', (a) => a[0]);
    watch(e.pedestrians, 'place', (a) => a[0]);
    watch(e.pedestrians, 'settle', (a) => e.pedestrians.walkers[a[0]]);
    watch(e.pedestrians, 'walkOnto', (a) => a[0]);
    watch(e.pedestrians, 'rejoin', (a) => a[0]);
    watch(e.pedestrians, 'turnBack', (a) => a[0]);
    watch(e.pedestrians, 'getUp', (a) => a[0]);
    const stateOf = (k) => Object.fromEntries(Object.entries(k).filter(([n, v]) => n !== '__moves' && (typeof v === 'number' || typeof v === 'boolean')).map(([n, v]) => [n, typeof v === 'number' ? +v.toFixed(2) : v]).concat([['rig', Boolean(k.rig ?? k.model)]]));
    let states = new Map();
    const units = () => { const m = e.emergency; return `police ${m.policeState}${m.police ? ` ${m.police.way.x.toFixed(1)},${m.police.way.z.toFixed(1)}` : ''}, ambulance ${m.ambulanceState}${m.ambulance ? ` ${m.ambulance.way.x.toFixed(1)},${m.ambulance.way.z.toFixed(1)}` : ''}, picture ${e.shot ? e.shotPlace || 'yes' : 'driving'}`; };
    let unitsWere = '';
    const hits = [];
    const tell = (k, what, t) => {
      const [was, is] = [states.get(k) ?? {}, stateOf(k)];
      const changed = Object.keys(is).filter((n) => is[n] !== was[n]).map((n) => `${n} ${was[n]} -> ${is[n]}`);
      const c = camera.position;
      if (hits.length < 12) hits.push(`${t.toFixed(2)} s ${what}\n    taxi ${e.lastPlayerX.toFixed(1)},${e.lastPlayerZ.toFixed(1)} camera ${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(1)} job ${e.jobs.activeJob?.state ?? '-'}${e.sceneBusy ? ' scene' : ''}\n    before: ${unitsWere}\n    after:  ${units()}\n    changed: ${changed.join(', ')}\n    moves: ${(k.__moves ?? ['none']).join('\n           ')}`);
    };
    let last = null;
    let shots = 0;
    for (let i = 0; i < (minutes * 60) / dt; i++) {
      if (!e.jobs.activeJob && e.jobs.pendingDispatchOffer) e.acceptDispatchOffer();
      if (e.gameState === 'ride_summary') e.setGameState('playing');
      if (every && i % Math.round(every / dt) === Math.round(20 / dt) && e.emergency.policeState === 'idle' && e.emergency.ambulanceState === 'idle' && !e.sceneBusy) {
        const h = e.getPlayerHeadingRad();
        const [x, z] = [e.lastPlayerX, e.lastPlayerZ];
        const [px, pz] = [x + Math.sin(h) * 5 + Math.cos(h) * 1.4, z + Math.cos(h) * 5 - Math.sin(h) * 1.4];
        e.handlePedestrianAccidentResponse(e.pedestrians.casualty(px, pz, 1, 0), px, pz, x, z, h);
        last = null;
      }
      const scene = e.shot !== null;
      const age = e.shotAge;
      const from = camera.position.clone();
      const [taxiX, taxiZ] = [e.lastPlayerX, e.lastPlayerZ];
      clock = i * dt;
      unitsWere = units();
      states = new Map([...e.traffic.agents, ...e.pedestrians.walkers].map((k) => [k, stateOf(k)]));
      window.__step(false, 11, dt / 2);
      window.__step(false, 11, dt / 2);
      if (Math.hypot(e.lastPlayerX - taxiX, e.lastPlayerZ - taxiZ) > 3) { note('taxi jumps', taxiX, taxiZ, i * dt); hits.push(`${(i * dt).toFixed(2)} s taxi jumps ${taxiX.toFixed(1)},${taxiZ.toFixed(1)} -> ${e.lastPlayerX.toFixed(1)},${e.lastPlayerZ.toFixed(1)}\n    before: ${unitsWere}\n    after:  ${units()}\n    game ${e.gameState}, job ${e.jobs.activeJob?.state ?? '-'}, moved by ${window.__reset ?? '?'}`); }
      const now = all();
      [before, after] = [after, look()];
      // Across a cut nothing can be compared
      const cut = scene !== (e.shot !== null) || (e.shot && e.shotAge < age) || camera.position.distanceTo(from) > 4;
      if (last && !cut) {
        shots++;
        // A patrol car that goes on as the police of an accident is another thing in the program, but the same car in the picture
        const sameCar = (k, list, x, z) => [...list].some(([o, [kind, ox, oz]]) => o !== k && kind === 'car' && Math.hypot(ox - x, oz - z) < 1.5);
        for (const [k, [kind, x, z, wide]] of now) {
          const was = last.get(k);
          // Who is thrown off a motorbike sat on it before
          if (!was && kind === 'person' && k.fallTimer > 0) continue;
          if (!was) { if (seen(x, z, wide) && !(kind === 'car' && sameCar(k, last, x, z))) { note(`${kind} appears`, x, z, i * dt); tell(k, `${kind} appears`, i * dt); } }
          else if (Math.hypot(x - was[1], z - was[2]) > 2.6) {
            const [here, away] = [seen(x, z, wide), seen(was[1], was[2], wide) && !(kind === 'car' && sameCar(k, now, was[1], was[2]))];
            if (here) note(`${kind} jumps here`, x, z, i * dt);
            if (away) note(`${kind} jumps away`, was[1], was[2], i * dt);
            if (here || away) tell(k, `${kind} jumps ${was[1].toFixed(1)},${was[2].toFixed(1)} -> ${x.toFixed(1)},${z.toFixed(1)}`, i * dt);
          }
        }
        for (const [k, [kind, x, z, wide]] of last) if (!now.has(k) && seen(x, z, wide) && !(kind === 'car' && sameCar(k, now, x, z))) { note(`${kind} vanishes`, x, z, i * dt); tell(k, `${kind} vanishes`, i * dt); }
      }
      last = now;
      if (i % 60 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    return { found, examples, pictures: shots, hits };
  }, [Number(minutes), Number(process.env.HITS ?? 0)]);
  const { hits } = r;
  delete r.hits;
  const n = Object.values(r.found).reduce((a, b) => a + b, 0);
  if (n) bad++;
  console.log(n ? 'FAIL' : 'ok  ', city, quality, JSON.stringify(r));
  for (const h of hits) console.log(`  ${h}`);
  await page.close();
}));
await browser.close();
console.log(bad ? 'Things appear or vanish in sight.' : 'Nothing appears, vanishes or jumps in sight.');
process.exit(bad ? 1 : 0);
