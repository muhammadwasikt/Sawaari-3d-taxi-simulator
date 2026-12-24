#!/usr/bin/env node
/**
 * Drives through every city and counts the vehicles and people around the taxi, and
 * whether any of them comes or goes in front of the player's eyes.
 *
 * Usage: node scripts/check-density.mjs <url of a running build> [minutes of game time] [quality,quality] [city,city] [traffic density]
 * Needs playwright. Game time is stepped, so it says nothing about speed.
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, minutes = '3', tiers = 'low', cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile', density] = process.argv;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
const jobs = tiers.split(',').flatMap((tier) => cities.split(',').map((city) => [tier, city]));
async function drive([tier, city]) {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { console.log('PAGE ERROR', city, e.message); bad++; });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: tier, ...(density ? { trafficDensity: +density, pedestrianDensity: +density } : {}) });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  await page.evaluate(autodrive);
  const r = await page.evaluate((minutes) => {
    const e = window.__sawariEngine;
    const T = e.traffic;
    const P = e.pedestrians;
    const seen = (x, z) => e.seenByPlayer(x, z);
    const sum = { n: 0, near: 0, sight: 0, ahead: 0, close: 0, noneClose: 0, people: 0, peopleSight: 0 };
    const nearList = [];
    const sightList = [];
    let [pops, peoplePops, worstJam, kinds] = [0, 0, 0, new Set()];
    const still = new Map();
    const examples = [];
    let ms = 0;
    let driven = 0;
    const real = Date.now;
    // An ambulance that cannot get through otherwise has one car taken out of its way, and that may be seen
    let cleared = 0;
    let clearing = false;
    const clear = T.clearAway.bind(T);
    T.clearAway = (...a) => { const at = T.agents.map((c) => c.x); clear(...a); if (T.agents.some((c, i) => c.x !== at[i])) { clearing = true; cleared++; } };
    // What was in the picture before the step; a turn of the camera is not somebody appearing
    const seenFrom = (camera, x, z) => { const now = e.camera; e.camera = camera; const r = seen(x, z); e.camera = now; return r; };
    for (let f = 0; f < minutes * 60 * 30; f++) {
      if (document.body.dataset.state !== 'playing') window.__sawariUi.setGameState?.('playing'), e.setGameState('playing');
      if (!e.jobs.activeJob) e.acceptDispatchOffer();
      const camera = e.camera.clone();
      camera.updateMatrixWorld(true);
      const old = T.agents.map((a) => [a.x, a.z, seen(a.x, a.z), a.resting]);
      const oldPeople = P.walkers.map((w) => [w.worldX, w.worldZ, w.resting]);
      const t0 = real();
      clearing = false;
      window.__step(false, 9);
      ms += real() - t0;
      const [x, z, h] = [e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad()];
      driven += e.speedKmh / 3.6 / 30;
      T.agents.forEach((a, i) => {
        const [ox, oz, was, rested] = old[i];
        if (Math.hypot(a.x - ox, a.z - oz) > 5 || rested !== a.resting) {
          const [wasSeen, isSeen] = [!rested && was, !a.resting && seen(a.x, a.z) && seenFrom(camera, a.x, a.z)];
          if ((wasSeen || isSeen) && !clearing) {
            pops++;
            if (examples.length < 4) examples.push(`${a.spec.id} ${wasSeen ? 'left' : ''}${isSeen ? 'came' : ''} at ${Math.round(Math.hypot((wasSeen ? ox : a.x) - x, (wasSeen ? oz : a.z) - z))} m, second ${Math.round(f / 30)}`);
          }
        }
        const t = !a.resting && a.speedMs < 0.3 ? (still.get(i) ?? 0) + 1 / 30 : 0;
        still.set(i, t);
        worstJam = Math.max(worstJam, t);
      });
      P.walkers.forEach((w, i) => {
        const [ox, oz, rested] = oldPeople[i];
        if (!rested && !w.resting && w.fallTimer <= 0 && Math.hypot(w.worldX - ox, w.worldZ - oz) > 5 && (Math.hypot(ox - x, oz - z) < 110 && seen(ox, oz) || Math.hypot(w.worldX - x, w.worldZ - z) < 110 && seen(w.worldX, w.worldZ) && seenFrom(camera, w.worldX, w.worldZ))) peoplePops++;
      });
      if (f % 15 || f < 60) continue;
      const cars = T.agents.filter((a) => !a.resting);
      const far = (a) => Math.hypot(a.x - x, a.z - z);
      const near = cars.filter((a) => far(a) < 120);
      near.forEach((a) => kinds.add(a.spec.id));
      const sight = near.filter((a) => seen(a.x, a.z) && (a.x - x) * Math.sin(h) + (a.z - z) * Math.cos(h) > 0).length;
      nearList.push(near.length);
      sightList.push(sight);
      sum.n++;
      sum.near += near.length;
      sum.sight += sight;
      const close = near.filter((a) => far(a) < 60 && seen(a.x, a.z) && (a.x - x) * Math.sin(h) + (a.z - z) * Math.cos(h) > 0).length;
      sum.close += close;
      sum.noneClose += close ? 0 : 1;
      sum.ahead += cars.filter((a) => { const f2 = (a.x - x) * Math.sin(h) + (a.z - z) * Math.cos(h); return far(a) < 100 && f2 > far(a) * 0.7; }).length;
      const folk = P.walkers.filter((w) => !w.resting && Math.hypot(w.worldX - x, w.worldZ - z) < 60);
      sum.people += folk.length;
      sum.peopleSight += folk.filter((w) => seen(w.worldX, w.worldZ)).length;
    }
    const avg = (k) => Math.round((sum[k] / sum.n) * 10) / 10;
    const part = (list, q) => [...list].sort((a, b) => a - b)[Math.floor(list.length * q)];
    return { cars: T.agents.length, active: T.agents.filter((a) => !a.resting).length, near120: avg('near'), near120low: part(nearList, 0.1), near120high: part(nearList, 0.9), sightAhead: avg('sight'), sightLow: part(sightList, 0.1), sightHigh: part(sightList, 0.9), close60: avg('close'), noneClose: `${Math.round((sum.noneClose / sum.n) * 100)} %`, people60: avg('people'), peopleSeen: avg('peopleSight'), pops, cleared, peoplePops, worstStand: Math.round(worstJam), kinds: kinds.size, metres: Math.round(driven), stepMs: Math.round((ms / (minutes * 1800)) * 100) / 100, examples };
  }, +minutes);
  const { examples, ...numbers } = r;
  console.log(tier.padEnd(7), city.padEnd(14), JSON.stringify(numbers));
  for (const x of examples) console.log('      ', x);
  if (!density && (r.near120 < 8 || r.near120 > 18 || r.sightAhead < 1.5 || r.pops > 0)) bad++;
  await page.close();
}
await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await drive(jobs.shift()); }));
await browser.close();
console.log(bad ? `${bad} NOT AS WANTED` : 'Streets are busy everywhere, and nobody comes out of nothing.');
process.exit(bad ? 1 : 0);
