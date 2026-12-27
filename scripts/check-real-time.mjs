#!/usr/bin/env node
/**
 * Scenes as a player lives through them: the game's own `advanceFrame` with 33, 50 and 100 ms for
 * every picture, times in the player's seconds. All other checks step at a fixed 1/30 s and so never
 * noticed that a slow phone was shown a slow game.
 *
 * For an accident: when something is seen, how long each part takes, when the taxi is the player's
 * again. For Skip: how long until everything is over. For getting in and out: how long, and how far
 * the camera swings. Everywhere: does the camera fly between two pictures, is it inside anything?
 *
 * Usage: node scripts/check-real-time.mjs <url of a running build> [cities] [ms,ms] [folder for pictures]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';
import { realTime } from './lib/realTime.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile', frames = '33,50,100', shots] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open(city) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', city, e.message, (e.stack ?? '').split('\n')[1]); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low', trafficDensity: 1 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  await page.waitForFunction(() => window.__sawariEngine.emergency.stock.police && window.__sawariEngine.emergency.stock.ambulance, null, { timeout: 60000 });
  await page.evaluate(autodrive);
  await page.evaluate(realTime);
  return page;
}

for (const city of cities.split(',')) {
  const page = await open(city);
  const say = (ok, what, r) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', city, what, JSON.stringify(r)); };
  const calm = (w) => w.swing < 0.6 && w.fly === 0 && Object.keys(w.inside).length === 0;
  for (const ms of frames.split(',').map(Number)) {
    // ---- An accident, watched to its end
    const r = await page.evaluate(async ({ ms, pictures }) => {
      const e = window.__sawariEngine;
      for (let i = 0; i < 40; i++) window.__frame(ms);
      window.__hit();
      window.__fresh();
      const parts = {};
      const lines = [];
      const out = [];
      let [t, seen] = [0, null];
      for (; t < 60 && (t < 0.3 || !window.__free()); t += ms / 1000) {
        window.__frame(ms);
        const s = e.emergency;
        const part = s.show?.part ?? 'before';
        parts[part] = +((parts[part] ?? 0) + ms / 1000).toFixed(2);
        if (seen === null && e.shot) seen = +t.toFixed(2);
        if (s.stopLine && lines.at(-1) !== s.stopLine) lines.push(s.stopLine);
        if (!s.stopLine && !window.__free()) lines.push('NOTHING SAID');
        if (pictures && Math.floor(t / 0.9) !== Math.floor((t - ms / 1000) / 0.9)) { e.drawScene(); out.push(e.renderer.domElement.toDataURL('image/jpeg', 0.8)); }
      }
      return { seen, parts, total: +t.toFixed(2), lines, watch: window.__watch, out };
    }, { ms, pictures: Boolean(shots) && ms === 100 });
    if (shots) for (const [i, d] of r.out.entries()) fs.writeFileSync(`${shots}/${city}-${String(i).padStart(2, '0')}.jpg`, Buffer.from(d.split(',')[1], 'base64'));
    delete r.out;
    const rescue = (r.parts.rescue ?? 0) + (r.parts.away ?? 0);
    say(r.seen !== null && r.seen <= 3 && rescue > 3 && rescue <= 12.2 && r.parts.police > 2 && r.parts.police <= 8 && r.total <= 20 && !r.lines.includes('NOTHING SAID') && calm(r.watch), `accident at ${ms} ms`, r);

    // ---- Skip, at every moment
    const skips = await page.evaluate(async (ms) => {
      const e = window.__sawariEngine;
      const out = [];
      for (const at of [0.1, 0.8, 1.6, 4, 7, 10.5, 12, 15]) {
        window.__hit();
        let t = 0;
        for (; t < at && !(t > 0.3 && window.__free()); t += ms / 1000) window.__frame(ms);
        e.skipScene();
        let s = 0;
        while (!window.__free() && s < 5) { window.__frame(ms); s += ms / 1000; }
        // Nothing of it comes back
        let again = false;
        for (let i = 0; i < 6000 / ms; i++) { window.__frame(ms); again ||= !window.__free(); }
        out.push([at, +s.toFixed(2), again]);
      }
      return out;
    }, ms);
    say(skips.every(([, s, again]) => s <= Math.max(0.3, ms / 500) && !again), `skip at ${ms} ms [after, seconds, comes back]`, skips);

    // ---- In and out
    const ride = await page.evaluate(async (ms) => {
      const e = window.__sawariEngine;
      e.emergency.reset();
      const out = {};
      for (let i = 0; i < 2000 && !e.jobs.pendingDispatchOffer; i++) window.__frame(ms);
      e.acceptDispatchOffer();
      for (const [name, state, next] of [['in', 'BOARDING', 'EN_ROUTE_DROPOFF'], ['out', 'EXITING', null]]) {
        window.__sawariTestWarp();
        // Set down by this check, not driven there: the camera belongs behind it at once
        e.snapChase = true;
        let i = 0;
        for (; i < 400 && e.jobs.activeJob?.state !== state; i++) window.__frame(ms);
        window.__fresh();
        let t = 0;
        for (; t < 30 && (next ? e.jobs.activeJob?.state !== next : e.gameState !== 'ride_summary'); t += ms / 1000) window.__frame(ms);
        out[name] = { seconds: +t.toFixed(2), ...window.__watch };
        delete out[name].p;
        if (next) for (let i = 0; i < 1000 / ms; i++) window.__frame(ms);
      }
      e.setGameState('playing');
      return out;
    }, ms);
    say(ride.in.seconds <= 4.6 && ride.out.seconds <= 6.3 && ride.in.swing < 0.45 && ride.out.swing < 0.45 && calm(ride.in) && calm(ride.out), `in and out at ${ms} ms`, ride);
  }
  // ---- Driving, backwards, against walls, in every view
  const views = await page.evaluate(async () => {
    const e = window.__sawariEngine;
    e.emergency.reset();
    const out = {};
    for (const mode of ['chase', 'far', 'hood', 'inside']) {
      window.__sawariUi.onSettings?.({ ...e.settings, cameraMode: mode });
      e.updateSettings({ ...e.settings, cameraMode: mode });
      for (let i = 0; i < 40 && mode === 'inside' && !e.cockpit; i++) await new Promise((r) => setTimeout(r, 250));
      window.__fresh();
      for (let i = 0; i < 1400; i++) {
        if (!e.jobs.activeJob && e.jobs.pendingDispatchOffer) e.acceptDispatchOffer();
        if (e.gameState !== 'playing') e.setGameState('playing');
        e.emergency.skipStop();
        // Now and then into whatever stands beside the road, and out of it backwards
        const phase = i % 350;
        if (phase < 210) { window.__drive(12); window.__frame(50, e.touchInput); }
        else if (phase < 270) window.__frame(50, { throttle: 1, steer: i % 700 < 350 ? 0.8 : -0.8 });
        else window.__frame(50, { brake: 1, steer: 0.3 });
        if (i % 100 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      out[mode] = window.__watch.inside;
    }
    return out;
  });
  say(Object.values(views).every((v) => Object.keys(v).length === 0), 'driving, pictures from inside something', views);
  await page.close();
}
await browser.close();
console.log(bad ? `${bad} FAILED` : 'Every scene is short, still and over at a touch.');
process.exit(bad ? 1 : 0);
