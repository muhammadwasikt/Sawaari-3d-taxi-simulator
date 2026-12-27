#!/usr/bin/env node
/**
 * What the processor has to do for a picture while driving, with the browser slowed down like a weak phone:
 * simulation and drawing commands, middle, 95 and 99 of 100, and the worst. Drawing itself is not in it.
 *
 * The browser is slowed down by being halted again and again, which by itself makes single pictures two or three
 * times as long. Whether something really hitches is told by a run at 1: there the worst times six are the truth.
 * `slow` lists the eight longest pictures as [number, simulation, drawing].
 *
 * Usage: [LOOK=hd] node scripts/check-load.mjs <url of a running build> [cities] [seconds of driving] [times slower] [quality] [profile]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central', seconds = '30', slower = '6', quality = 'low', profile] = process.argv;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const city of cities.split(',')) {
  const page = await browser.newPage({ viewport: { width: 160, height: 74 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => console.log('FAIL', city, e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: quality });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}${process.env.LOOK ? `&look=${process.env.LOOK}` : ''}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  await page.evaluate(autodrive);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(slower) });
  if (profile) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 400 }); await cdp.send('Profiler.start'); }
  const r = await page.evaluate(async (seconds) => {
    const e = window.__sawariEngine;
    e.renderer.setAnimationLoop(null);
    const own = e.drawScene;
    let draw = 0;
    // `autodrive` has put a clock of its own in the place of this one
    const clock = () => Performance.prototype.now.call(performance);
    // `__step` of the autodrive calls the simulation; the picture is timed apart
    const [sim, pic, all] = [[], [], []];
    const gl = e.renderer.getContext();
    const px = new Uint8Array(4);
    let built = [];
    const frames = seconds * 30;
    for (let i = 0; i < frames; i++) {
      const a = clock();
      window.__step(false, 9);
      const b = clock();
      own.call(e);
      draw = clock() - b;
      sim.push(b - a); pic.push(draw); all.push(b - a + draw);
      built.push([i, +(b - a).toFixed(1), +draw.toFixed(1)]);
      // The software chip is let to catch up outside the measurement, and what loads in the background gets its turn
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      await new Promise((go) => setTimeout(go, 0));
    }
    const part = (list) => { const s = [...list].sort((x, y) => x - y); return [0.5, 0.95, 0.99, 1].map((k) => +s[Math.floor((s.length - 1) * k)].toFixed(1)); };
    const { calls, triangles } = e.renderer.info.render;
    return { sim: part(sim), draw: part(pic), all: part(all), calls, triangles, programs: e.renderer.info.programs.length, slow: built.sort((x, y) => y[1] + y[2] - x[1] - x[2]).slice(0, 8) };
  }, Number(seconds));
  console.log(city, quality, `x${slower}`, JSON.stringify(r));
  if (profile) {
    const { profile: p } = await cdp.send('Profiler.stop');
    fs.writeFileSync(profile, JSON.stringify(p));
  }
  await page.close();
}
await browser.close();
