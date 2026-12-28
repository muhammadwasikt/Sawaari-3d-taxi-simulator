#!/usr/bin/env node
/**
 * Whether the taxi sits still in the picture. A careless player drives for a few minutes: gas mostly held, random
 * steering and braking, kerbs, walls. Measured is how far the camera is from the taxi (from its middle, in space),
 * how often that changes, how fast, whether the camera ever stands in a house, and how much the taxi moves in the picture.
 *
 * Usage: node scripts/check-steady.mjs <url> [city,city] [ms] [seconds] [mode]
 */
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, only, ms = '33', seconds = '180', mode = 'chase'] = process.argv;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
for (const city of only?.split(',') ?? ['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile']) {
  const page = await browser.newPage({ viewport: { width: 80, height: 40 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'lowest' });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  const r = await page.evaluate(async ([ms, seconds, mode]) => {
    const e = window.__sawariEngine;
    e.renderer.setAnimationLoop(null);
    e.settings.cameraMode = mode;
    const real = performance.now.bind(performance);
    let now = real();
    performance.now = () => now;
    e.lastTimeMs = now;
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const V = e.camera.position.constructor;
    const input = { throttle: 1, brake: 0, steer: 0, handbrake: false };
    let [change, last, near, pumps, fastest, inside, still, n, hidden] = [0, null, 99, 0, 0, 0, 0, 0, 0];
    let mark = null;
    let [flatMark, flats, steep, climb] = [null, 0, 0, 0];
    const times = [];
    for (let t = 0; t < seconds; t += ms / 1000) {
      if ((change -= ms / 1000) <= 0) {
        change = 0.4 + random() * 1.8;
        const k = random();
        Object.assign(input, { throttle: k < 0.72 ? 1 : 0, brake: k > 0.82 ? 1 : 0, steer: random() < 0.45 ? 0 : random() * 2 - 1 });
      }
      now += ms;
      e.touchInput = { ...input };
      e.advanceFrame(now);
      if (Math.floor(t * 10) % 40 === 0) await new Promise((g) => setTimeout(g, 0));
      if (e.sceneBusy || e.emergency.isStopSequenceActive()) { last = mark = flatMark = null; continue; }
      const at = e.playerModel.root.position;
      const c = e.camera.position;
      const d = Math.hypot(c.x - at.x, c.y - at.y - 1.2, c.z - at.z);
      e.camera.updateMatrixWorld();
      e.camera.matrixWorldInverse.copy(e.camera.matrixWorld).invert();
      const flat = Math.hypot(c.x - at.x, c.z - at.z);
      if (Math.asin((c.y - at.y - 1.2) / Math.max(1, d)) > 0.66) steep++;
      if (last && Math.hypot(at.x - last.x, at.z - last.z) < 4) climb = Math.max(climb, (Math.abs(c.y - at.y - last.up) / ms) * 1000);
      if (Math.abs(flat - (flatMark ??= flat)) > 1) { flats++; flatMark = flat; }
      const y = new V(at.x, at.y + 0.8, at.z).project(e.camera).y / 2;
      n++;
      near = Math.min(near, d);
      if (e.cityWorld.isInsideBuilding(c.x, c.z)) inside++;
      const w = e.getPlayerHeadingRad();
      if (last && Math.hypot(at.x - last.x, at.z - last.z) < 4) {
        fastest = Math.max(fastest, (Math.abs(d - last.d) / ms) * 1000);
        if (Math.abs(input.steer) < 0.05 && Math.abs(w - last.w) < 0.002) { still = Math.max(still, (Math.abs(y - last.y) / ms) * 100000); times.push((Math.abs(y - last.y) / ms) * 100000); }
      }
      last = { up: c.y - at.y, d, x: at.x, z: at.z, y, w };
      mark ??= d;
      if (Math.abs(d - mark) > 0.5) { pumps++; mark = d; }
    }
    times.sort((a, b) => a - b);
    return { pictures: n, inOrOutAMinute: +((pumps * 60000) / (n * ms)).toFixed(1), nearest: +near.toFixed(2), fastestMs: +fastest.toFixed(2), inAHouse: inside, flatAMinute: +((flats * 60000) / (n * ms)).toFixed(1), steepPercent: +((100 * steep) / n).toFixed(1), climbMs: +climb.toFixed(1), movesInPictureMedian: +(times[times.length >> 1] ?? 0).toFixed(2), moves95: +(times[Math.floor(times.length * 0.95)] ?? 0).toFixed(1) };
  }, [+ms, +seconds, mode]);
  const ok = r.inOrOutAMinute <= 1 && r.nearest >= 4.95 && r.fastestMs <= 1.5 && r.inAHouse === 0 && r.moves95 <= 3;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', city, `${ms} ms`, mode, JSON.stringify(r));
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
