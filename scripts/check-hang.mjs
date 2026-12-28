#!/usr/bin/env node
/**
 * Nobody is left waiting after an accident. The taxi hits somebody on the road, on the pavement, in the corner of
 * houses and far from any street; half of the drivers stop at once, the others keep the foot down for a while.
 * Measured on the plainest step: how long the taxi stands before the scene begins, whether it ends and gives the
 * wheel back, and how long a single step of the game takes.
 *
 * Usage: node scripts/check-hang.mjs <url> [city,city] [accidents per city] [ms per picture]
 */
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, only, count = '25', ms = '140'] = process.argv;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
for (const city of only?.split(',') ?? ['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile']) {
  const page = await browser.newPage({ viewport: { width: 80, height: 40 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'lowest' });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  const r = await page.evaluate(async ([count, ms]) => {
    const e = window.__sawariEngine;
    e.renderer.setAnimationLoop(null);
    const real = performance.now.bind(performance);
    let now = real();
    performance.now = () => now;
    e.lastTimeMs = now;
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const g = e.streets.ground;
    const nodes = [...e.roadGraph.nodesById.values()].filter((n) => Math.abs(n.x) < 480 && Math.abs(n.z) < 480);
    const step = (input) => {
      now += ms;
      e.touchInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, ...input };
      const s = real();
      // Within a step the clock runs, because searches look at it
      performance.now = () => now + real() - s;
      e.advanceFrame(now);
      performance.now = () => now;
      return real() - s;
    };
    const kinds = ['road', 'pavement', 'corner', 'off the road'];
    const out = { accidents: 0, longestStandS: 0, neverBegan: 0, neverEnded: 0, longestS: 0, stepMs: 0, over3: 0, steps: 0, over15: 0, where: [] };
    for (let n = 0; n < count; n++) {
      const kind = kinds[n % 4];
      let spot = null;
      for (let i = 0; i < 4000 && !spot; i++) {
        const node = nodes[Math.floor(random() * nodes.length)];
        const h = random() * 6.28;
        const p = { x: node.x + (random() - 0.5) * 120, z: node.z + (random() - 0.5) * 120, headingRad: h, halfW: 0.95, halfL: 2.2 };
        if (!g.fits(p, 0.2)) continue;
        const off = g.offRoad(p);
        const wall = !g.clear(p.x, p.z, 3.4);
        const farOff = ![4, 8, 12].some((d) => [0, 1.57, 3.14, 4.71].some((a) => g.isRoad(p.x + Math.sin(a) * d, p.z + Math.cos(a) * d)));
        if (kind === 'road' ? off === 0 : kind === 'pavement' ? off === 1 && !farOff : kind === 'corner' ? off === 1 && wall : off === 1 && farOff) spot = p;
      }
      if (!spot) continue;
      out.accidents++;
      e.emergency.reset();
      e.physics.resetVehicleUpright(spot.x, spot.z, spot.headingRad);
      for (let i = 0; i < 4; i++) step({ brake: 1 });
      const [x, z, h] = [e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad()];
      const side = random() < 0.5 ? 1 : -1;
      const [px, pz] = [x + Math.sin(h) * 3.4 + Math.cos(h) * side, z + Math.cos(h) * 3.4 - Math.sin(h) * side];
      const who = e.pedestrians.casualty(px, pz, Math.sin(h) * 4, Math.cos(h) * 4);
      e.handlePedestrianAccidentResponse(who, px, pz, x, z, h);
      const gas = n % 8 < 4 ? 0 : 0.5 + random() * 5;
      let [began, ended, stood, stands, braked] = [false, -1, 0, 0, false];
      for (let t = 0; t < 70; t += ms / 1000) {
        const d = step(t < gas ? { throttle: 1, steer: Math.sin(n) * 0.5 } : { brake: e.speedKmh > 3 && !braked ? 1 : 0, handbrake: true });
        // The brake held on would drive it backwards
        braked ||= t >= gas && e.speedKmh <= 3;
        out.steps++;
        // The first half second belongs to being set down somewhere new, which no player ever is
        if (t > 0.5) out.stepMs = Math.max(out.stepMs, d);
        if (d > 3) out.over3++;
        if (d > 15 && t > 0.5) { out.over15++; if (out.where.length < 6) out.where.push(`${kind} ${t.toFixed(1)}s ${d.toFixed(0)}ms ${e.emergency.scenePlace}`); }
        began ||= e.emergency.isStopSequenceActive();
        stands = !began && e.speedKmh < 3 && t > gas ? stands + ms / 1000 : 0;
        stood = Math.max(stood, stands);
        if (began && !e.emergency.isStopSequenceActive() && !e.sceneBusy) { ended = t; break; }
        if (Math.round(t * 10) % 60 === 0) await new Promise((go) => setTimeout(go, 0));
      }
      if (!began) { out.neverBegan++; out.where.push(`never began: ${kind} ${spot.x.toFixed(0)},${spot.z.toFixed(0)} hurt ${who} ambulance ${e.emergency.ambulanceState} police ${e.emergency.policeState} ${e.speedKmh.toFixed(0)} km/h`); }
      else if (ended < 0) { out.neverEnded++; out.where.push(`never ended: ${kind} ${spot.x.toFixed(0)},${spot.z.toFixed(0)}`); }
      else out.longestS = Math.max(out.longestS, ended);
      if (began) out.longestStandS = Math.max(out.longestStandS, stood);
    }
    for (const k of ['longestStandS', 'longestS', 'stepMs']) out[k] = +out[k].toFixed(1);
    return out;
  }, [+count, +ms]);
  const ok = r.neverBegan === 0 && r.neverEnded === 0 && r.longestStandS <= 6 && r.stepMs < 60;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', city, `${ms} ms`, JSON.stringify(r));
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
