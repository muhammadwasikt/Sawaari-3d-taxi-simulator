#!/usr/bin/env node
/**
 * Lets the traffic of every city run for some minutes and looks for vehicles that stand
 * inside each other, with their real outlines rather than the distance of their middles.
 *
 * Usage: node scripts/check-traffic.mjs <url of a running build> [minutes] [-v] [--dense]. Needs playwright.
 * The same start gives the same minutes again: SKEW=1, 2, 3 … lets some uneven steps go first, for others.
 * `--dense` fills the streets far beyond what the game itself does.
 */
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const minutes = Number(process.argv.slice(3).find((a) => Number(a) > 0) ?? 3);
const verbose = process.argv.includes('-v');
const dense = process.argv.includes('--dense');
const browser = await chromium.launch();
let bad = 0;
await Promise.all(['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile'].map(async (city) => {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.on('pageerror', (e) => console.log(city, 'PAGE ERROR', e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  if (dense) await page.addInitScript(() => localStorage.setItem('sawari_settings_v1', JSON.stringify({ graphicsQuality: 'high', trafficDensity: 1.6 })));
  await page.goto(`${process.argv[2]}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 90000 });
  const r = await page.evaluate(([minutes, skew]) => {
    const e = window.__sawariEngine;
    e.stopSoftwareGlLoop();
    const T = e.traffic;
    const P = e.pedestrians;
    const pos = e.playerModel.root.position;
    const dt = 1 / 60;
    /** How deep two outlines lie in each other, in metres, or 0. */
    const depth = (a, b) => {
      let least = Infinity;
      for (const h of [a.headingRad, a.headingRad + Math.PI / 2, b.headingRad, b.headingRad + Math.PI / 2]) {
        const [x, z] = [Math.sin(h), Math.cos(h)];
        const half = (o) => {
          const along = Math.abs(Math.sin(o.headingRad) * x + Math.cos(o.headingRad) * z);
          const across = Math.abs(Math.cos(o.headingRad) * x - Math.sin(o.headingRad) * z);
          return (o.spec.chassisLength / 2) * along + (o.spec.chassisWidth / 2) * across;
        };
        const gap = half(a) + half(b) - Math.abs((b.x - a.x) * x + (b.z - a.z) * z);
        if (gap <= 0) return 0;
        least = Math.min(least, gap);
      }
      return least;
    };
    const events = new Map();
    let frames = 0;
    let near = 0;
    const travelled = T.agents.map(() => 0);
    let moved = 0;
    for (let f = 0; f < skew * 40; f++) {
      T.update(1 / (31 + ((f * skew) % 29)), e.roadGraph, e.physics, [], pos, false, P.getWalkers());
      P.updateSidewalkWalkers(1 / 40, e.roadGraph, pos, 0, e.physics, T.getTrafficColliders());
    }
    for (let f = 0; f < minutes * 3600; f++) {
      const before = T.agents.map((a) => [a.x, a.z]);
      T.update(dt, e.roadGraph, e.physics, [], pos, false, P.getWalkers());
      P.updateSidewalkWalkers(dt, e.roadGraph, pos, 0, e.physics, T.getTrafficColliders());
      T.agents.forEach((a, i) => {
        const d = Math.hypot(a.x - before[i][0], a.z - before[i][1]);
        if (d < 5) travelled[i] += d;
        else moved++;
        for (let j = 0; j < i; j++) {
          const b = T.agents[j];
          const far = Math.hypot(a.x - b.x, a.z - b.z);
          if (far < 2) near++;
          if (far > 12) continue;
          const d2 = depth(a, b);
          if (d2 < 0.12) continue;
          frames++;
          const key = `${i}-${j}`;
          const ev = events.get(key);
          const way = Math.cos(a.headingRad - b.headingRad);
          if (!ev || f - ev.last > 60) events.set(`${ev ? key + ':' + f : key}`, { last: f, first: f, depth: d2, a: a.spec.id, b: b.spec.id, way: way > 0.7 ? 'same way' : way < -0.7 ? 'oncoming' : 'crossing', turn: `${a.inTurn}/${b.inTurn}`, push: `${a.pushThroughSec > 0}/${b.pushThroughSec > 0}`, speed: `${a.speedMs.toFixed(1)}/${b.speedMs.toFixed(1)}`, seen: Math.hypot(a.x - pos.x, a.z - pos.z) < 165 });
          else Object.assign(ev, { last: f, depth: Math.max(ev.depth, d2) });
        }
      });
    }
    return { vehicles: T.agents.length, overlapFrames: frames, overlaps: events.size, closeButClear: near, median: Math.round(travelled.sort((x, y) => x - y)[travelled.length >> 1]), moved, events: [...events.values()].sort((x, y) => y.last - y.first - x.last + x.first).slice(0, 14).map((v) => `${v.way} ${v.a} ${v.b} ${((v.last - v.first) / 60).toFixed(1)}s ${v.depth.toFixed(1)}m turn ${v.turn} push ${v.push} v ${v.speed} seen ${v.seen}`) };
  }, [minutes, Number(process.env.SKEW ?? 0)]);
  bad += r.overlaps;
  // Standing traffic cannot collide and proves nothing
  if (!(r.median > 0)) bad++;
  console.log(city, JSON.stringify({ ...r, events: undefined }));
  if (verbose) for (const v of r.events) console.log('   ', v);
  await page.close();
}));
await browser.close();
process.exit(bad ? 1 : 0);
