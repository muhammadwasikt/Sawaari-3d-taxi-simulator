#!/usr/bin/env node
/**
 * A slow picture must not make the next one slower: with a clock of its own this lets pictures take 33, 66, 100 and 232 ms
 * and measures what the game itself has to work out for each, drawing left out. Median, 95 of 100 and the worst, and the dearest parts.
 *
 * Usage: [LOOK=hd] node scripts/check-step.mjs <url> [cities] [quality] [runs] [most ms for a picture]
 */
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'tokyo_shibuya', quality = 'lowest', runs = '1', most = '1'] = process.argv;
const { LOOK, PARTS } = process.env;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
for (const city of cities.split(',')) for (let run = 0; run < Number(runs); run++) {
  const page = await browser.newPage({ viewport: { width: 160, height: 74 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', city, e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: quality });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}${LOOK ? `&look=${LOOK}` : ''}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  await page.waitForTimeout(3000);
  const r = await page.evaluate(async (parts) => {
    const e = window.__sawariEngine;
    e.renderer.setAnimationLoop(null);
    const real = performance.now.bind(performance);
    let now = real();
    performance.now = () => now;
    e.lastTimeMs = now;
    // Down a long street with a steady foot
    const drive = () => {
      const edge = [...e.roadGraph.adjacency.values()].flat().sort((a, b) => b.path.length - a.path.length)[0];
      const q = edge.path.poseAt(10);
      const h = Math.atan2(q.dirX, q.dirZ);
      e.emergency.reset();
      e.physics.resetVehicleUpright(q.x, q.z, h);
      e.physics.carryOn(Math.sin(h) * 8, Math.cos(h) * 8);
    };
    let sums = {};
    if (parts) {
      const wrap = (o, name, label = name) => {
        const own = o?.[name];
        if (typeof own !== 'function') return;
        o[name] = function (...a) { const s = real(); const out = own.apply(this, a); sums[label] = (sums[label] ?? 0) + real() - s; return out; };
      };
      for (const n of ['updateParticles', 'gatherControlInput', 'updateDriver', 'updateDrivingCamera', 'updateInsideCamera', 'watchRules', 'syncPassengerForJob', 'shadeAhead', 'carsNear', 'lookBehind', 'runningFare', 'isBacking', 'getEmergencyCallbacks']) wrap(e, n);
      wrap(e.physics, 'step', 'physics'); wrap(e.physics.world, 'step', '  rapier'); wrap(e.physics.world, 'castRay', '  wheel rays'); wrap(e.physics, 'moveBound', '  moveBound'); wrap(e.physics, 'feel', '  feel'); wrap(e.physics, 'refreshPosts', '  posts');
      wrap(e.traffic, 'update', 'traffic'); for (const n of ['showParked', 'flow', 'isResting', 'mayEnter', 'stopsFor', 'sweptOver', 'getTrafficColliders', 'settle']) wrap(e.traffic, n, `  t.${n}`);
      wrap(e.traffic.fleet, 'place', '  t.fleet');
      wrap(e.pedestrians, 'updateSidewalkWalkers', 'walkers'); for (const n of ['flow', 'watchCars', 'carComes', 'isFree', 'keepOut', 'paceOf', 'place', 'walkOnto', 'roadBusy']) wrap(e.pedestrians, n, `  w.${n}`);
      wrap(e.pedestrians, 'syncPassengerForJob', 'passenger'); wrap(e.emergency, 'update', 'emergency'); wrap(e.cityWorld, 'updateStreaming', 'streaming'); wrap(e.callbacks, 'onTelemetry', 'hud');
      wrap(e.jobs, 'tickAutoDispatch', 'jobs'); wrap(e.stance, 'settle', 'stance'); wrap(e.atmosphere, 'follow', 'sun'); wrap(e.sound, 'updateEngine', 'sound');
    }
    const out = [];
    for (const ms of [33.3, 66, 100, 232]) {
      drive();
      sums = {};
      const list = [];
      const n = Math.max(40, Math.round(12000 / ms));
      for (let i = 0; i < n; i++) {
        now += ms;
        e.keys && (e.keys.up = true);
        const s = real();
        e.advanceFrame(now);
        list.push(real() - s);
        if (i % 4 === 0) await new Promise((go) => setTimeout(go, 0));
      }
      list.sort((a, b) => a - b);
      const at = (k) => +list[Math.floor((list.length - 1) * k)].toFixed(2);
      out.push({ ms, half: at(0.5), most: at(0.95), worst: at(1), kmh: Math.round(e.speedKmh), parts: Object.entries(sums).map(([k, v]) => [k, v / n]).sort((a, b) => b[1] - a[1]).slice(0, 26).map(([k, v]) => `${k} ${v.toFixed(3)}`) });
    }
    return out;
  }, Boolean(PARTS));
  for (const o of r) {
    const ok = o.half <= Number(most);
    if (!ok) bad++;
    console.log(ok ? 'ok  ' : 'FAIL', city, quality, `picture ${o.ms} ms: game ${o.half} / ${o.most} / ${o.worst} ms`, PARTS ? `\n     ${o.parts.join('  ')}` : '');
  }
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
