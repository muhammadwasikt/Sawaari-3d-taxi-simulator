#!/usr/bin/env node
/**
 * The pictures of the start page, taken from the running game: a ride from the offer to the bill with the buttons as
 * a player sees them, an accident, and one street of every city.
 *
 * Usage: node scripts/render-home.mjs <url of the game> <folder> [picture,picture]      Needs playwright and sharp (TOOLS_DIR).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const sharp = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'))('sharp');
const [, , url, out, only] = process.argv;
const PICTURES = {
  offer: { city: 'metro_central', time: 'day' },
  pickup: { city: 'london_thames', time: 'day' },
  drive: { city: 'tokyo_shibuya', time: 'day' },
  pays: { city: 'metro_central', time: 'day' },
  bill: { city: 'metro_central', time: 'day' },
  accident: { city: 'tokyo_shibuya', time: 'day' },
  'city-new-york': { city: 'metro_central', time: 'day', street: true },
  'city-london': { city: 'london_thames', time: 'day', street: true },
  'city-tokyo': { city: 'tokyo_shibuya', time: 'day', street: true },
  'city-cairo': { city: 'cairo_nile', time: 'day', street: true },
};
fs.mkdirSync(`${out}/640`, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const name of only?.split(',') ?? Object.keys(PICTURES)) {
  const { city, time, street } = PICTURES[name];
  // Without motion the bill shows its sums at once
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  page.on('pageerror', (e) => console.log(name, 'ERROR', e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'high', trafficDensity: 0.8 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}${process.env.MORE ?? ''}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  await page.waitForTimeout(6000);
  await page.evaluate(autodrive);
  const note = await page.evaluate(async ([name, time, street]) => {
    const e = window.__sawariEngine;
    Object.assign(e.settings, { timeOfDay: time, weather: 'clear', cameraMode: 'chase' });
    e.applyAtmosphere();
    const still = (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true });
    const wait = (n, until) => { for (let k = 0; k < n && !until?.(); k++) window.__step(false, 0, 1 / 30, still); };
    const state = () => e.jobs.activeJob?.state ?? '';
    await e.spawnPlayerAtStart();
    window.__run(0.3, 0);
    const [x, z] = [e.lastPlayerX, e.lastPlayerZ];
    // Another offer is another passenger
    const job = e.jobs.generateOffers(e.roadGraph, x, z, 3)[Number(new URLSearchParams(location.search).get('offer') ?? (name === 'pays' ? 2 : 0))];
    if (street || name === 'drive') {
      e.jobs.availableJobs = [job];
      e.acceptJob(job.id);
      window.__run(name === 'drive' ? 13 : 6, 11);
    } else if (name === 'offer') {
      for (let k = 0; k < 3000 && !e.jobs.pendingDispatchOffer; k++) window.__step(false, 0, 1 / 30, still);
      wait(20);
    } else if (name === 'accident') {
      const h = e.getPlayerHeadingRad();
      const [px, pz] = [x + Math.sin(h) * 5 + Math.cos(h) * 1.4, z + Math.cos(h) * 5 - Math.sin(h) * 1.4];
      e.handlePedestrianAccidentResponse(e.pedestrians.casualty(px, pz, 1, 0), px, pz, x, z, h);
      wait(600, () => e.emergency.scenePlace.includes('care'));
      // They lift the patient, and the stretcher hides nobody
      wait(Number(new URLSearchParams(location.search).get('wait') ?? 150));
    } else {
      e.jobs.availableJobs = [job];
      e.acceptJob(job.id);
      e.physics.resetVehicleUpright(job.pickupX, job.pickupZ, job.pickupHeadingRad);
      wait(900, () => /BOARDING/.test(state()));
      if (name === 'pickup') wait(62);
      else {
        wait(900, () => state() === 'EN_ROUTE_DROPOFF');
        e.physics.resetVehicleUpright(job.dropoffX, job.dropoffZ, job.dropoffHeadingRad);
        wait(900, () => /EXITING/.test(state()));
        if (name === 'pays') wait(110);
        else {
          wait(1200, () => document.querySelector('.result'));
          // The sums count up while pictures are drawn
          for (let k = 0; k < 60; k++) {
            window.__step(false, 0, 0.1, still);
            await new Promise((go) => setTimeout(go, 30));
          }
        }
      }
    }
    window.__step(true, 0, 1 / 30, still);
    return [state(), document.body.dataset.state, e.emergency.scenePlace].join(' ');
  }, [name, time, Boolean(street)]);
  if (street || name === 'accident') await page.addStyleTag({ content: '#ui-fit{visibility:hidden!important}' });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { for (let i = 0; i < 3; i++) window.__step(true, 0, 1 / 60, (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true })); });
  await page.waitForTimeout(400);
  const shot = await page.screenshot();
  await sharp(shot).webp({ quality: 78, effort: 6 }).toFile(`${out}/home-${name}.webp`);
  await sharp(shot).resize(640).webp({ quality: 74, effort: 6 }).toFile(`${out}/640/home-${name}.webp`);
  console.log(name, note);
  await page.close();
}
await browser.close();
