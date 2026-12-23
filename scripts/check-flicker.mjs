#!/usr/bin/env node
/**
 * Drives with shadows and effects running and compares every picture with the next: nothing
 * may flash up and vanish again, and no quality step may make the street paler or darker.
 *
 * Usage: node scripts/check-flicker.mjs <url of a running build> [city] [drive,steps] [seconds] [folder for pictures]
 * "steps,night" tries only the night. Needs playwright. Seconds are seconds of the game (default 6).
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, city = 'metro_central', part = 'drive,steps', seconds = '6', shots] = process.argv;
const LOOKS = ['day', 'sunset', 'night'];
/**
 * Of 255. By day a change of 10 per cent passes. At night it depends on where the nearest lamp
 * stands: equal over a whole ride, but up to a quarter apart in a single place.
 */
const allowed = (mean, look) => Math.max(5, mean * (look === 'night' ? 0.25 : 0.1));
const failures = [];

if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function open(settings) {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, serviceWorkers: 'block' });
  // Drawing faults are only told to the console; a driver may then leave out whole streets
  page.on('console', (m) => /GL_INVALID|has been removed|Shader Error/.test(m.text()) && failures.push(`${settings.graphicsQuality} ${settings.cameraMode ?? ''}: ${m.text().slice(0, 160)}`));
  page.on('pageerror', (e) => failures.push(`page error: ${e.message}`));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { trafficDensity: 0.5, ...settings });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  if (settings.cameraMode === 'inside') await page.waitForFunction(() => document.body.dataset.view === 'inside', null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  await page.evaluate(autodrive);
  await page.evaluate(() => {
    const e = window.__sawariEngine;
    const [w, h] = [240, 135];
    const c = document.createElement('canvas');
    Object.assign(c, { width: w, height: h });
    const g = c.getContext('2d', { willReadFrequently: true });
    window.__look = () => {
      g.drawImage(e.renderer.domElement, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data;
      const out = new Float32Array(w * h);
      for (let i = 0; i < out.length; i++) out[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
      return out;
    };
    window.__mean = (a) => a.reduce((n, v) => n + v, 0) / a.length;
  });
  return page;
}

async function drive(graphicsQuality, cameraMode, timeOfDay = 'day') {
  const name = `${timeOfDay} ${graphicsQuality} ${cameraMode}`;
  const page = await open({ graphicsQuality, cameraMode, timeOfDay });
  const { film, ...r } = await page.evaluate(([seconds, keep]) => {
    // Large fields: a lamp post that passes close by fills a small one for one picture
    const [W, H, CX, CY] = [240, 135, 4, 3];
    window.__run(1);
    window.__sawariEngine.acceptDispatchOffer();
    window.__run(2.5, 11);
    const cells = (a) => {
      const out = new Float32Array(CX * CY);
      const [w, h] = [W / CX, H / CY];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[((y / h) | 0) * CX + ((x / w) | 0)] += a[y * W + x] / (w * h);
      return out;
    };
    // Up and down again within two pictures
    const blink = (p, q, r) => ((q - p) * (q - r) > 0 ? Math.min(Math.abs(q - p), Math.abs(q - r)) : 0);
    const worst = { jump: 0, flash: 0, flashAt: '', film: [], sparkle: 0, white: 0 };
    const last = [];
    for (let i = 0; i < seconds * 30; i++) {
      window.__step(true, 11);
      const px = window.__look();
      const shot = keep ? window.__sawariEngine.renderer.domElement.toDataURL('image/jpeg', 0.85) : '';
      last.push({ shot, px, cells: cells(px), mean: window.__mean(px) });
      if (last.length > 3) last.shift();
      if (last.length < 3) continue;
      worst.white = Math.max(worst.white, px.reduce((n, v) => n + (v > 238), 0) / px.length);
      const [a, b, c] = last;
      worst.jump = Math.max(worst.jump, Math.abs(c.mean - b.mean));
      for (let k = 0; k < b.cells.length; k++) {
        const f = blink(a.cells[k], b.cells[k], c.cells[k]);
        if (f > worst.flash) Object.assign(worst, { film: last.map((l) => l.shot), flash: f, flashAt: `picture ${i - 1}, column ${k % CX}, row ${(k / CX) | 0}` });
      }
    }
    const kmh = Math.round(window.__sawariEngine.speedKmh);
    // Then at walking pace, a finger's breadth a picture: what still blinks now is a fault of the drawing
    window.__run(3, 0.6);
    last.length = 0;
    for (let i = 0; i < 24; i++) {
      window.__step(true, 0.6);
      last.push(window.__look());
      if (last.length > 3) last.shift();
      if (last.length < 3) continue;
      const [a, b, c] = last;
      let n = 0;
      for (let k = 0; k < b.length; k++) if (blink(a[k], b[k], c[k]) > 30) n++;
      worst.sparkle = Math.max(worst.sparkle, n / b.length);
    }
    return { ...worst, kmh };
  }, [Number(seconds), Boolean(shots)]);
  if (shots) film.forEach((u, i) => fs.writeFileSync(`${shots}/${city}-${name.replaceAll(' ', '-')}-${i}.jpg`, Buffer.from(u.split(',')[1], 'base64')));
  console.log(`${city} ${name}: picture jump ${r.jump.toFixed(1)}, flash ${r.flash.toFixed(1)} (${r.flashAt}), blinking at walking pace ${(r.sparkle * 100).toFixed(2)} %, white at most ${(r.white * 100).toFixed(0)} %, reached ${r.kmh} km/h`);
  // At night a dark tree that leaves the picture beside the camera already makes 5 to 6; the haze round a lamp made 61
  if (r.jump > (timeOfDay === 'night' ? 8 : 4)) failures.push(`${name}: the whole picture jumped by ${r.jump.toFixed(1)}`);
  if (r.flash > 14) failures.push(`${name}: a flash of ${r.flash.toFixed(1)}`);
  if (r.sparkle > 0.008) failures.push(`${name}: ${(r.sparkle * 100).toFixed(1)} % of the picture blinks`);
  if (r.white > 0.3) failures.push(`${name}: ${(r.white * 100).toFixed(0)} % of the picture is white`);
  if (r.kmh < 15) failures.push(`${name}: the car did not drive`);
  await page.close();
}

async function steps(timeOfDay) {
  const page = await open({ graphicsQuality: 'auto', timeOfDay });
  const means = [];
  for (let i = 10; i >= 0; i--) {
    // The effects of the richest steps are fetched when first needed
    await page.evaluate((i) => {
      const e = window.__sawariEngine;
      e.adaptive.index = i;
      e.applyQualityToRenderer();
      e.settleLight();
      e.applyAtmosphere();
    }, i);
    if (i === 10) await page.waitForTimeout(3000);
    means.push(await page.evaluate(() => {
      const e = window.__sawariEngine;
      const P = e.playerModel.root.position;
      const h = e.getPlayerHeadingRad();
      // The lamps of the street are set as the game runs
      window.__run(0.4);
      let sum = 0;
      for (const turn of [0, 0.9, -0.9]) {
        e.camera.position.set(P.x - Math.sin(h + turn) * 7, 3, P.z - Math.cos(h + turn) * 7);
        e.camera.lookAt(P.x + Math.sin(h + turn) * 9, 2.2, P.z + Math.cos(h + turn) * 9);
        e.camera.updateMatrixWorld(true);
        for (let k = 0; k < 60; k++) e.cityWorld.updateStreaming(P.x, P.z, e.camera, e.getActiveChunkRadius());
        e.shadeAhead();
        e.drawScene();
        sum += window.__mean(window.__look()) / 3;
      }
      return sum;
    }));
  }
  console.log(`${city} ${timeOfDay}, richest step first: ${means.map((m) => m.toFixed(0)).join(' ')}`);
  for (let i = 1; i < means.length; i++) {
    const d = Math.abs(means[i] - means[i - 1]);
    if (d > allowed(means[i], timeOfDay)) failures.push(`${timeOfDay}: brightness ${means[i - 1].toFixed(0)} to ${means[i].toFixed(0)} from step ${11 - i} to ${10 - i}`);
  }
  await page.close();
}

const jobs = [];
if (part.includes('drive')) for (const q of ['medium', 'high']) for (const c of ['chase', 'inside']) jobs.push(() => drive(q, c));
// After dark the light moves from lamp to lamp
if (part.includes('drive')) for (const q of ['medium', 'high']) jobs.push(() => drive(q, 'chase', 'night'));
if (part.includes('steps')) for (const l of LOOKS.filter((l) => part.includes(l) || !LOOKS.some((k) => part.includes(k)))) jobs.push(() => steps(l));
await Promise.all([0, 1, 2].map(async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await job();
}));
await browser.close();
if (failures.length) {
  console.log(`\n${failures.length} problems\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log('\nNothing flashes, and every quality step is equally bright.');
