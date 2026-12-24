#!/usr/bin/env node
/**
 * How well somebody without practice drives with the arrow keys. The driver sees everything 0.35 s
 * late, knows only left, right and nothing, and holds a key a little too long. Counted are kerbs
 * touched and knocks per kilometre, on the same rides in every build.
 *
 * Usage: node scripts/check-handling.mjs <url> [seconds] [city,city] [most kerbs per km]
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, seconds = '240', only, most] = process.argv;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
await Promise.all((only?.split(',') ?? ['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile']).map(async (city) => {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low', trafficDensity: 0 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  await page.evaluate(autodrive);
  const r = await page.evaluate(async (seconds) => {
    const e = window.__sawariEngine;
    const g = e.streets.ground;
    const graph = e.roadGraph;
    const spec = e.getVehicleSpec(e.saveData.selectedVehicleId);
    let seed = 7;
    const dice = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    e.pedestrians.update = () => ({ impacts: [] });
    const out = { km: 0, kerbs: 0, knocks: 0, onPavementS: 0, runs: 0 };
    let was = false;
    let cleanS = 9;
    let before = null;
    let knocked = false;
    for (let t = 0; t < seconds;) {
      // A stretch of the city: down a street, over junctions, wherever the way goes on
      let node = graph.segments[Math.floor(dice() * graph.segments.length)];
      const edges = [];
      let edge = graph.adjacency.get(node.from)?.find((q) => q.segment.id === node.id);
      while (edge && edges.length < 7) {
        edges.push(edge);
        const next = (graph.adjacency.get(edge.toNodeId) ?? []).filter((q) => q.toNodeId !== edge.fromNodeId);
        edge = next[Math.floor(dice() * next.length)];
      }
      const side = graph.drivingSide === 'right' ? 1 : -1;
      const line = [];
      for (const q of edges) {
        const forward = q.fromNodeId === q.segment.from;
        const path = graph.paths.get(q.segment.id);
        const off = q.segment.oneWay ? 0 : (q.segment.width / 4) * side;
        for (let d = 3; d < path.length - 3; d += 2) {
          const p = path.poseAt(forward ? d : path.length - d);
          const [dx, dz] = forward ? [p.dirX, p.dirZ] : [-p.dirX, -p.dirZ];
          line.push([p.x - dz * off, p.z + dx * off, Math.atan2(dx, dz)]);
        }
      }
      if (line.length < 40) continue;
      out.runs++;
      for (const c of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) e.keysHeld.delete(c);
      e.physics.resetVehicleUpright(line[0][0], line[0][1], line[0][2]);
      window.__step(false, 0);
      before = null;
      let at = 0;
      const seen = [];
      let key = 0;
      let holdS = 0;
      for (let k = 0; k < 30 * 45 && t < seconds; k++, t += 1 / 30) {
        const [x, z, h] = [e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad()];
        const v = e.speedKmh / 3.6;
        while (at < line.length - 1 && Math.hypot(line[at + 1][0] - x, line[at + 1][1] - z) < Math.hypot(line[at][0] - x, line[at][1] - z) + 0.4) at++;
        if (at > line.length - 8 || Math.hypot(line[at][0] - x, line[at][1] - z) > 6) break;
        const aim = line[Math.min(line.length - 1, at + Math.round((5 + v * 0.7) / 2))];
        const da = Math.atan2(aim[0] - x, aim[1] - z) - h;
        const err = Math.atan2(Math.sin(da), Math.cos(da));
        const far = line[Math.min(line.length - 1, at + Math.round((8 + v * 1.6) / 2))];
        const bend = Math.abs(Math.atan2(Math.sin(far[2] - h), Math.cos(far[2] - h)));
        seen.push([err, bend]);
        const [late, bent] = seen[Math.max(0, seen.length - 11)];
        holdS -= 1 / 30;
        if (holdS <= 0) {
          const want = late > 0.09 ? 1 : late < -0.09 ? -1 : 0;
          if (want !== key) holdS = 0.12;
          key = want;
        }
        for (const c of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) e.keysHeld.delete(c);
        if (key) e.keysHeld.add(key > 0 ? 'ArrowLeft' : 'ArrowRight');
        const pace = bent > 0.5 ? 5.5 : bent > 0.2 ? 8 : 12.5;
        if (v < pace) e.keysHeld.add('ArrowUp');
        else if (v > pace + 1.5) e.keysHeld.add('ArrowDown');
        if (document.body.dataset.state !== 'playing') e.setGameState('playing');
        e.emergency.clear();
        window.__step(false, 0);
        const now = [e.lastPlayerX, e.lastPlayerZ];
        if (before) out.km += Math.min(3, Math.hypot(now[0] - before[0], now[1] - before[1])) / 1000;
        before = now;
        const hh = e.getPlayerHeadingRad();
        const [s, c] = [Math.sin(hh), Math.cos(hh)];
        const off = [[1, 1], [-1, 1], [1, -1], [-1, -1]].some(([a, b]) => !g.isRoad(now[0] + (c * a * spec.trackWidth) / 2 + (s * b * spec.wheelbase) / 2, now[1] - (s * a * spec.trackWidth) / 2 + (c * b * spec.wheelbase) / 2));
        // The same kerb once, until all wheels have been on the road for a second
        cleanS = off ? 0 : cleanS + 1 / 30;
        if (off && !was) out.kerbs++;
        if (off) out.onPavementS += 1 / 30;
        was = off || (was && cleanS < 1);
        const hit = e.trauma > 0.12;
        if (hit && !knocked) out.knocks++;
        knocked = hit;
        // Stuck against something: the ride ends
        if (k > 120 && v < 0.4) break;
      }
    }
    return { ...out, km: +out.km.toFixed(2), onPavementS: Math.round(out.onPavementS), kerbsPerKm: +(out.kerbs / out.km).toFixed(2), knocksPerKm: +(out.knocks / out.km).toFixed(2) };
  }, Number(seconds));
  const ok = !most || r.kerbsPerKm <= Number(most);
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', city, JSON.stringify(r));
  await page.close();
}));
await browser.close();
process.exit(bad ? 1 : 0);
