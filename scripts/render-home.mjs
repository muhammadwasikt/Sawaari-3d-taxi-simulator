#!/usr/bin/env node
/**
 * The pictures of the start page and of the guides, taken from the running game: a ride from the offer to the bill with
 * the buttons as a player sees them, an accident, one street of every city, the tuk-tuk and the view from the seat.
 * Those of the guides are cut for messengers as well (public/social), and so are the four of `render-screens.mjs`.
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
  // The one city with rickshaws: from in front, so that it can be told what it is
  'city-cairo': { city: 'cairo_nile', time: 'day', street: true, car: 'city_tuk_tuk', offer: 1, front: true },
  'new-york-taxi-game': { city: 'metro_central', time: 'day', guide: 7 },
  'london-taxi-game': { city: 'london_thames', time: 'day', guide: 7 },
  'tokyo-taxi-game': { city: 'tokyo_shibuya', time: 'day', guide: 4 },
  'cairo-taxi-game': { city: 'cairo_nile', time: 'day', guide: 5 },
  'tuk-tuk-driving-game-cairo': { city: 'cairo_nile', time: 'day', guide: 7, car: 'city_tuk_tuk', offer: 1 },
  'tuk-tuk-cabin-view': { city: 'cairo_nile', time: 'day', guide: 3, car: 'city_tuk_tuk', offer: 1, settings: { cameraMode: 'inside' } },
  'tokyo-night-driver-seat': { city: 'tokyo_shibuya', time: 'night', guide: 5, settings: { cameraMode: 'inside' } },
  'touch-steering-wheel-on-phone': { city: 'metro_central', time: 'day', guide: 6, touch: true, settings: { cameraMode: 'inside', steeringMode: 'wheel' } },
  'passenger-pays-rickshaw-driver': { city: 'cairo_nile', time: 'day', guide: 0, car: 'city_tuk_tuk', offer: 1, as: 'pays' },
  'police-officer-and-taxi-driver': { city: 'metro_central', time: 'day', guide: 0, as: 'police' },
};
for (const folder of ['640', 'social']) fs.mkdirSync(`${out}/${folder}`, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const name of only?.split(',') ?? Object.keys(PICTURES)) {
  const { city, time, street, guide, car, touch, settings = {}, as, offer, front } = PICTURES[name];
  // Without motion the bill shows its sums at once
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block', reducedMotion: 'reduce', hasTouch: Boolean(touch), isMobile: Boolean(touch) });
  page.on('pageerror', (e) => console.log(name, 'ERROR', e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'high', trafficDensity: 0.8, ...settings });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}${process.env.MORE ?? ''}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  await page.waitForTimeout(6000);
  await page.evaluate(autodrive);
  if (car) {
    await page.evaluate((v) => {
      const ui = window.__sawariUi;
      const save = ui.saveData;
      ui.onSaveUpdated({ ...save, selectedVehicleId: v, ownedVehicles: { ...save.ownedVehicles, [v]: { ...Object.values(save.ownedVehicles)[0], id: v, paintHex: window.__sawariEngine.getVehicleSpec(v).defaultPaintHex } } });
      window.__sawariEngine.refreshPlayerAppearance(ui.saveData);
    }, car);
    await page.waitForFunction((v) => window.__sawariEngine.carFrame?.spec.id === v, car, { timeout: 30000 });
  }
  const note = await page.evaluate(async ([name, time, street, guide, cameraMode, offer, front]) => {
    const e = window.__sawariEngine;
    Object.assign(e.settings, { timeOfDay: time, weather: 'clear', cameraMode });
    e.applyAtmosphere();
    const still = (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true });
    const wait = (n, until) => { for (let k = 0; k < n && !until?.(); k++) window.__step(false, 0, 1 / 30, still); };
    const state = () => e.jobs.activeJob?.state ?? '';
    await e.spawnPlayerAtStart();
    window.__run(0.3, 0);
    const [x, z] = [e.lastPlayerX, e.lastPlayerZ];
    // Another offer is another passenger
    let job = e.jobs.generateOffers(e.roadGraph, x, z, 3)[Number(new URLSearchParams(location.search).get('offer') ?? offer ?? (name === 'pays' ? 2 : 0))];
    if (street || guide || name === 'drive') {
      e.jobs.availableJobs = [job];
      e.acceptJob(job.id);
      // A ride that begins with a turn on the spot leads over the pavement: then the next one is taken
      for (let k = 0; !front && k < 8; k++) {
        window.__run(guide || (name === 'drive' ? 13 : 6), 11);
        if (e.cityWorld.isRoad(e.lastPlayerX, e.lastPlayerZ)) break;
        e.cancelJob();
        await e.spawnPlayerAtStart();
        window.__run(0.3, 0);
        const offers = e.jobs.generateOffers(e.roadGraph, x, z, 3);
        job = offers[k % 3];
        e.jobs.availableJobs = [job];
        e.acceptJob(job.id);
      }
    } else if (name === 'offer') {
      for (let k = 0; k < 3000 && !e.jobs.pendingDispatchOffer; k++) window.__step(false, 0, 1 / 30, still);
      wait(20);
    } else if (name === 'accident' || name === 'police') {
      const h = e.getPlayerHeadingRad();
      const [px, pz] = [x + Math.sin(h) * 5 + Math.cos(h) * 1.4, z + Math.cos(h) * 5 - Math.sin(h) * 1.4];
      e.handlePedestrianAccidentResponse(e.pedestrians.casualty(px, pz, 1, 0), px, pz, x, z, h);
      wait(600, () => e.emergency.scenePlace.includes('care'));
      // They lift the patient, and the stretcher hides nobody
      wait(Number(new URLSearchParams(location.search).get('wait') ?? 150));
      if (name === 'police') {
        wait(1500, () => /police $/.test(e.emergency.scenePlace));
        wait(300, () => e.emergency.stop?.timeline.is('take') && e.emergency.stop.timeline.k > 0.45);
      }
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
        // Both have hold of the notes
        if (name === 'pays') wait(600, () => e.pedestrians.alighting?.timeline.is('pay') && e.pedestrians.alighting.timeline.k > 0.8);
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
  }, [as ?? name, time, Boolean(street), guide, settings.cameraMode ?? 'chase', offer, Boolean(front)]);
  if (street || name === 'accident' || as === 'police') await page.addStyleTag({ content: '#ui-fit{visibility:hidden!important}' });
  // The cabin of a car that has just been chosen is still being loaded
  if (settings.cameraMode === 'inside') await page.waitForFunction(() => { window.__step(true, 0, 1 / 60, (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true })); return document.body.dataset.view === 'inside'; }, null, { timeout: 60000, polling: 500 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { for (let i = 0; i < 3; i++) window.__step(true, 0, 1 / 60, (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true })); });
  if (front) await page.evaluate(() => {
    const e = window.__sawariEngine;
    const p = e.playerModel.root.position;
    const h = e.getPlayerHeadingRad();
    const a = h + 0.5;
    e.camera.clearViewOffset();
    e.camera.fov = 48;
    e.camera.position.set(p.x + Math.sin(a) * 6, 1.5, p.z + Math.cos(a) * 6);
    e.camera.lookAt(p.x + Math.sin(a + Math.PI / 2) * 0.7, 1.5, p.z + Math.cos(a + Math.PI / 2) * 0.7);
    e.camera.updateProjectionMatrix();
    e.camera.updateMatrixWorld(true);
    // Nobody stands before the lens
    for (const o of e.traffic.agents) if (Math.hypot(o.x - e.camera.position.x, o.z - e.camera.position.z) < 11) {
      if (o.model) o.model.root.visible = false;
      e.traffic.fleet?.place(o, false);
    }
    const by = (o) => Math.hypot(o.x - e.camera.position.x, o.z - e.camera.position.z);
    e.traffic.fleet?.park(e.traffic.parked.filter((o) => by(o) > 11 && by(o) < 90));
    e.cityWorld.setAllRound?.(true);
    for (let i = 0; i < 90; i++) e.cityWorld.updateStreaming(p.x, p.z, e.camera, 2);
    for (let i = 0; i < 3; i++) e.drawScene();
  });
  await page.waitForTimeout(400);
  const shot = await page.screenshot();
  const file = guide === undefined ? `home-${name}` : name;
  await sharp(shot).webp({ quality: 78, effort: 6 }).toFile(`${out}/${file}.webp`);
  await sharp(shot).resize(640).webp({ quality: 74, effort: 6 }).toFile(`${out}/640/${file}.webp`);
  if (guide !== undefined) await sharp(shot).resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 80, mozjpeg: true }).toFile(`${out}/social/${file}.jpg`);
  console.log(name, note);
  await page.close();
}
await browser.close();
