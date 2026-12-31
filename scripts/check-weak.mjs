#!/usr/bin/env node
/**
 * What the game works out for a picture on a very weak phone, part by part. Such a phone has shown so few pictures in the
 * first minutes that the browser has not yet made fast code of anything: so the browser is told not to (COLD=0 leaves it alone),
 * and pictures are 150 ms apart by the game's clock. Standing beside the road and driving, drawing apart.
 *
 * Usage: [COLD=0] [PARTS=0] [CAMERA=inside] node scripts/check-weak.mjs <url> [city] [pictures] [quality]
 */
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, city = 'tokyo_shibuya', pictures = '120', quality = 'auto'] = process.argv;
const { COLD, PARTS, CAMERA = 'chase' } = process.env;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...(COLD === '0' ? [] : ['--js-flags=--no-opt --no-maglev --liftoff-only'])] });
const page = await browser.newPage({ viewport: { width: 160, height: 74 }, serviceWorkers: 'block', hasTouch: true });
page.on('pageerror', (e) => console.log('FAIL', e.message));
await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
await page.addInitScript(pretendGpu, { graphicsQuality: quality, cameraMode: CAMERA });
// A phone with little memory begins on the first step of all
await page.addInitScript(() => {
  Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 });
  localStorage.setItem('sawari_auto_quality_v1', 'lowest');
  localStorage.setItem('sawari_auto_step_v2', '0');
});
await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 280000 });
await page.waitForTimeout(3000);
const r = await page.evaluate(async ([pictures, parts]) => {
  const e = window.__sawariEngine;
  e.renderer.setAnimationLoop(null);
  const real = () => performance.now();
  let now = real();
  e.lastTimeMs = now;
  let sums = {};
  const stack = [];
  const wrap = (o, name, label) => {
    const own = o?.[name];
    if (typeof own !== 'function') return;
    o[name] = function (...a) {
      stack.push(0);
      const s = real();
      const out = own.apply(this, a);
      const ms = real() - s;
      const inner = stack.pop();
      if (stack.length) stack[stack.length - 1] += ms;
      sums[label] = (sums[label] ?? 0) + ms - inner;
      return out;
    };
  };
  if (parts) {
    for (const [o, group] of [[e, 'engine'], [e.physics, 'physics'], [e.physics.world, 'rapier'], [e.traffic, 'traffic'], [e.traffic.fleet, 'fleet'], [e.pedestrians, 'people'], [e.emergency, 'emergency'], [e.cityWorld, 'city'], [e.callbacks, 'hud'], [e.jobs, 'jobs'], [e.stance, 'stance'], [e.atmosphere, 'light'], [e.nightLights, 'lamps'], [e.sound, 'sound'], [e.crowd, 'crowd'], [e.rules, 'rules'], [e.closedCar, 'closedCar'], [e.wipers, 'wipers'], [e.driver, 'driver'], [e.renderer, 'renderer']]) {
      if (!o) continue;
      const names = new Set();
      for (let p = o; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) for (const n of Object.getOwnPropertyNames(p)) { const d = Object.getOwnPropertyDescriptor(p, n); if (n !== 'constructor' && typeof d.value === 'function') names.add(n); }
      for (const n of names) if (!['getContext', 'addEventListener', 'compileAsync'].includes(n)) try { wrap(o, n, `${group}.${n}`); } catch { /* fixed */ }
    }
  }
  const out = [];
  for (const how of ['stands', 'beside', 'drives']) {
    const setOff = () => {
      const edge = [...e.roadGraph.adjacency.values()].flat().sort((a, b) => b.path.length - a.path.length)[0];
      const q = edge.path.poseAt(10);
      e.physics.resetVehicleUpright(q.x, q.z, Math.atan2(q.dirX, q.dirZ));
      e.emergency.reset();
      e.keysHeld.add('ArrowUp');
    };
    const [sim, draw, each] = [[], [], []];
    for (let i = 0; i < pictures; i++) {
      now += 150;
      // On the pavement, as somebody does who takes a photograph of the numbers
      if (how === 'beside' && i === 0) {
        const [x, z, h] = [e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad()];
        const s = e.currentCity.drivingSide === 'left' ? 1 : -1;
        for (let d = 2; d < 14; d += 0.5) {
          const [px, pz] = [x + Math.cos(h) * d * s, z - Math.sin(h) * d * s];
          if (e.cityWorld.isRoad(px, pz) || !e.streets.ground.fits({ x: px, z: pz, headingRad: h, halfW: 1, halfL: 2.3 })) continue;
          e.physics.resetVehicleUpright(px, pz, h);
          break;
        }
      }
      // Down the same long street again and again, before anything is run over
      if (how === 'drives' && i % 40 === 0) setOff();
      sums = {};
      if (how === 'drives') e.keysHeld[e.speedKmh < 42 ? 'add' : 'delete']('ArrowUp');
      const s = real();
      e.advanceFrame(now);
      const m = real();
      e.drawScene();
      sim.push(m - s);
      each.push(sums);
      draw.push(real() - m);
      if (i % 4 === 0) await new Promise((go) => setTimeout(go, 0));
    }
    const at = (l, k) => +[...l].sort((a, b) => a - b)[Math.floor((l.length - 1) * k)].toFixed(2);
    out.push({ how, kmh: Math.round(e.speedKmh), sim: [at(sim, 0.5), at(sim, 0.95), at(sim, 1)], draw: [at(draw, 0.5), at(draw, 0.95), at(draw, 1)], calls: e.renderer.info.render.calls, tris: e.renderer.info.render.triangles, step: JSON.stringify(e.quality), 
      // The middle of every part, and the parts of the three pictures that took the game longest
      parts: [...new Set(each.flatMap((o) => Object.keys(o)))].map((k) => [k, at(each.map((o) => o[k] ?? 0), 0.5)]).sort((a, b) => b[1] - a[1]).slice(0, 26),
      worst: sim.map((ms, i) => [ms, i]).sort((a, b) => b[0] - a[0]).slice(0, 4).map(([ms, i]) => `picture ${i}: ${ms.toFixed(1)} ms = ${Object.entries(each[i]).filter(([k]) => !k.startsWith('renderer')).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')}`) });
  }
  return out;
}, [Number(pictures), PARTS !== '0']);
for (const o of r) {
  console.log(`${o.how} (${o.kmh} km/h): game ${o.sim.join(' / ')} ms, drawing ${o.draw.join(' / ')} ms, ${o.calls} calls, ${Math.round(o.tris / 1000)}k triangles, ${o.step}`);
  if (PARTS !== '0') console.log('   ' + o.parts.map(([k, v]) => `${k} ${v.toFixed(3)}`).join('\n   ') + '\n   ' + o.worst.join('\n   '));
}
await browser.close();
