#!/usr/bin/env node
/**
 * Pictures for the start page's film, one after the other as the game draws them: a few seconds of driving in each
 * city, and a passenger who gets in. Nothing is added; only the buttons over the picture are left out.
 * ffmpeg makes the two films from a list of them (24 a second): `-c:v libx264 -preset slow -crf 31 -pix_fmt yuv420p
 * -movflags +faststart` for computers, and with `-crf 30 -vf crop=576:720:352:0` for phones. The first picture is the poster.
 *
 * Usage: node scripts/film-home.mjs <url of the game> <folder> [shot,shot] [quality]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, folder, only, quality = 'high'] = process.argv;
const FPS = 24;
const SHOTS = {
  tokyo: { city: 'tokyo_shibuya', time: 'day', seconds: 3, lead: 3 },
  boards: { city: 'cairo_nile', time: 'day', seconds: 3.4, boards: true },
  london: { city: 'london_thames', time: 'sunset', seconds: 2.8, lead: 4 },
  newyork: { city: 'metro_central', time: 'day', seconds: 2.8, lead: 4 },
  night: { city: 'tokyo_shibuya', time: 'night', weather: 'rain', seconds: 2.8, lead: 5 },
};
fs.mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const name of only?.split(',') ?? Object.keys(SHOTS)) {
  const shot = SHOTS[name];
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => console.log(name, 'ERROR', e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: quality, trafficDensity: 0.8 });
  await page.goto(`${url}?debug=1&autostart=1&city=${shot.city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  await page.waitForTimeout(6000);
  await page.evaluate(autodrive);
  await page.evaluate(async (shot) => {
    const e = window.__sawariEngine;
    Object.assign(e.settings, { timeOfDay: shot.time, weather: shot.weather ?? 'clear', cameraMode: 'chase' });
    e.applyAtmosphere();
    if (!shot.boards) {
      await e.spawnPlayerAtStart();
      window.__run(0.3, 0);
      // With a passenger far off, so that the arrows on the road lead somewhere
      const far = (j) => Math.hypot(j.pickupX - e.lastPlayerX, j.pickupZ - e.lastPlayerZ);
      const nodes = [...e.roadGraph.nodesById.values()];
      const jobs = nodes.filter((_, i) => i % 9 === 0).flatMap((n) => e.jobs.generateOffers(e.roadGraph, n.x, n.z, 1)).sort((a, b) => far(b) - far(a));
      e.jobs.availableJobs = [jobs[0]];
      e.acceptJob(jobs[0].id);
      window.__run(shot.lead, 11);
      return;
    }
    const still = (k) => Object.assign(k, { throttle: 0, brake: 1, steer: 0, handbrake: true });
    const job = e.jobs.generateOffers(e.roadGraph, 0, 0, 3)[0];
    e.physics.resetVehicleUpright(job.pickupX, job.pickupZ, job.pickupHeadingRad);
    e.jobs.availableJobs = [job];
    e.acceptJob(job.id);
    e.physics.resetVehicleUpright(job.pickupX, job.pickupZ, job.pickupHeadingRad);
    for (let k = 0; k < 900 && !/BOARDING/.test(e.jobs.activeJob?.state ?? ''); k++) window.__step(false, 0, 1 / 30, still);
    for (let k = 0; k < 20; k++) window.__step(false, 0, 1 / 30, still);
  }, shot);
  await page.waitForTimeout(1500);
  const n = Math.round(shot.seconds * FPS);
  for (let i = 0; i < n; i++) {
    const data = await page.evaluate(([dt, stands]) => {
      const e = window.__sawariEngine;
      window.__step(false, stands ? 0 : 12, dt, stands ? (k) => Object.assign(k, { throttle: 0, brake: 1, steer: 0, handbrake: true }) : undefined);
      e.drawScene();
      return e.renderer.domElement.toDataURL('image/jpeg', 0.95);
    }, [1 / FPS, Boolean(shot.boards)]);
    fs.writeFileSync(`${folder}/${name}_${String(i).padStart(3, '0')}.jpg`, Buffer.from(data.split(',')[1], 'base64'));
  }
  console.log(name, n);
  await page.close();
}
await browser.close();
