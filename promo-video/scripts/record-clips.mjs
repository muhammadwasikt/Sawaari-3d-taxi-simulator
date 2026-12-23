#!/usr/bin/env node
/**
 * Records the clips of the gameplay video from the running game, picture by picture on a
 * clock of its own, so that a slow machine gives the same smooth clips as a fast one.
 *
 * Usage: node promo-video/scripts/record-clips.mjs <url of a running build> <out folder> [clip,clip]
 * Needs playwright and ffmpeg. About a second for every picture without a graphics card.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, out, only] = process.argv;
const FPS = 30;

/** Runs in the page: a driver who follows the arrows on the road, and a clock that only moves with `__step`. */
function helpers() {
  const e = window.__sawariEngine;
  e.renderer.setAnimationLoop(null);
  e.stopSoftwareGlLoop?.();
  e.startSoftwareGlLoop = () => {};
  let now = performance.now();
  performance.now = () => now;
  let points = [];
  let n = 0;
  window.__drive = (pace) => {
    const j = e.jobs.activeJob;
    if (!j || !/EN_ROUTE/.test(j.state)) return;
    const pick = j.state === 'EN_ROUTE_PICKUP';
    const [tx, tz] = pick ? [j.pickupX, j.pickupZ] : [j.dropoffX, j.dropoffZ];
    const [x, z, h] = [e.lastPlayerX, e.lastPlayerZ, e.getPlayerHeadingRad()];
    const m = e.pedestrians.routeArrowMesh;
    const a = m.instanceMatrix.array;
    if (m.visible) for (let i = 0; i < Math.min(5, m.count); i++) points.push([a[i * 16 + 12], a[i * 16 + 14], n]);
    points = points.filter((q) => n - q[2] < 260);
    const v = e.speedKmh / 3.6;
    const look = 4.5 + v * 0.42;
    let [gx, gz, best] = [tx, tz, 1e9];
    for (const q of points) {
      const [dx, dz] = [q[0] - x, q[1] - z];
      const d = Math.hypot(dx, dz);
      if (d < look - 1.2 || dx * Math.sin(h) + dz * Math.cos(h) < -1 || Math.abs(d - look) >= best) continue;
      best = Math.abs(d - look);
      [gx, gz] = q;
    }
    let da = Math.atan2(gx - x, gz - z) - h;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    const want = Math.abs(da) > 0.35 ? 4 : Math.abs(da) > 0.15 ? 7 : pace;
    const blocked = e.traffic.agents.some((c) => {
      const [dx, dz] = [c.x - x, c.z - z];
      const f = dx * Math.sin(h) + dz * Math.cos(h);
      return f > 0 && f < 9 + v && Math.abs(dx * Math.cos(h) - dz * Math.sin(h)) < 1.9;
    });
    const steer = Math.max(-1, Math.min(1, da * 2.2));
    const c = window.__sawariUi.controls;
    e.touchInput = { throttle: !blocked && v < want ? 0.8 : 0, brake: blocked && v > 0.4 ? 1 : v > want + 1.5 ? 0.6 : 0, steer, handbrake: false };
    if (c.visible && window.__sawariUi.settings.steeringMode === 'wheel') {
      // The wheel is turned as a thumb would turn it
      e.touchInput.steer = 0;
      c.wheel.held || c.wheel.grab(1, { x: -1, y: 0 });
      const goal = Math.sign(-steer) * Math.abs(steer) ** 0.8 * Math.PI;
      c.wheel.angle += Math.max(-0.16, Math.min(0.16, goal - c.wheel.angle));
      c.step(1 / 30);
    }
  };
  window.__step = (draw, pace) => {
    now += 1000 / 30;
    n++;
    if (pace) window.__drive(pace);
    e.stepSimulation(1 / 30, now);
    if (draw) e.drawScene();
  };
  window.__run = (seconds, pace, until) => {
    for (let i = 0; i < seconds * 30; i++) {
      window.__step(false, pace);
      if (until?.()) return true;
    }
    return false;
  };
}

/** name: city, settings, preparation in the page, seconds, pace of the driver in m/s. */
const CLIPS = {
  newyork: { city: 'metro_central', sec: 4.5, pace: 13, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(5, 13); } },
  offer: { city: 'london_thames', sec: 6, pace: 11, before: () => { __run(8, 0, () => __sawariEngine.jobs.pendingDispatchOffer); __run(0.3); }, at: { 1.7: () => __sawariEngine.acceptDispatchOffer() } },
  boarding: { city: 'london_thames', car: 'classic_sedan', sec: 5.5, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __sawariTestWarp(); __run(0.9); } },
  inside: { city: 'tokyo_shibuya', settings: { cameraMode: 'inside', timeOfDay: 'night' }, sec: 5, pace: 11, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(4, 11); } },
  wheel: { city: 'metro_central', touch: true, settings: { cameraMode: 'inside', steeringMode: 'wheel' }, sec: 5, pace: 9, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(60, 11, () => __sawariEngine.jobs.activeJob && Math.abs(__sawariUi.controls.wheel.angle) > 0.5); } },
  cairo: { city: 'cairo_nile', sec: 4.5, pace: 11, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(3.5, 11); } },
  paying: { city: 'cairo_nile', car: 'city_tuk_tuk', sec: 5.5, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __sawariTestWarp(); __run(14, 0, () => __sawariEngine.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF'); __run(0.5); __sawariTestWarp(); __run(0.4); } },
  garage: { city: 'metro_central', title: true, sec: 5, before: () => document.querySelector('[data-open-modal=garage]').click(), at: { 1.6: () => __sawariUi.garage.step(2), 3.3: () => __sawariUi.garage.step(3) } },
  accident: { city: 'london_thames', car: 'classic_sedan', sec: 7, before: () => {
    __run(1);
    const e = __sawariEngine;
    const P = e.playerModel.root.position;
    const h = e.getPlayerHeadingRad();
    const w = e.pedestrians.walkers[0];
    const q = w.path.poseAt(w.along);
    w.worldX = P.x + Math.sin(h) * 5;
    w.worldZ = P.z + Math.cos(h) * 5;
    w.knockOffsetX = w.worldX - q.x;
    w.knockOffsetZ = w.worldZ - q.z;
    w.fallTimer = w.hitCooldown = 3;
    e.handlePedestrianAccidentResponse(0, w.worldX, w.worldZ, P.x, P.z, h);
  }, settle: 3500, then: () => __run(25, 0, () => __sawariEngine.emergency.rescue?.timeline.is('lift')), at: { 3.6: () => { __run(40, 0, () => __sawariEngine.emergency.stop?.timeline.is('accuse')); } } },
  rain: { city: 'metro_central', settings: { timeOfDay: 'night', weather: 'rain' }, car: 'gt_sport_coupe', sec: 4.5, pace: 14, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(4, 14); } },
};

fs.mkdirSync(out, { recursive: true });
for (const [name, clip] of Object.entries(CLIPS).filter(([n]) => !only || only.split(',').includes(n))) {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: Boolean(clip.touch), isMobile: Boolean(clip.touch), serviceWorkers: 'block' });
  page.on('pageerror', (e) => console.log(name, 'PAGE ERROR', e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript((settings) => {
    // The game leaves out shadows where it finds no graphics card; the video shows what a player with one sees
    const read = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (n) { return n === 37446 ? 'Recording' : read.call(this, n); };
    localStorage.setItem('sawari_first_ride_done_v1', '1');
    localStorage.setItem('sawari_settings_v1', JSON.stringify({ graphicsQuality: 'high', limitFps: false, trafficDensity: 1, pedestrianDensity: 1, ...settings }));
  }, clip.settings ?? {});
  await page.goto(`${url}?debug=1${clip.title ? '' : '&autostart=1'}&city=${clip.city}`);
  await page.waitForFunction((s) => window.__sawariEngine && document.body.dataset.state === s, clip.title ? 'title' : 'playing', { timeout: 180000 });
  if (clip.car) await page.evaluate((car) => {
    const s = window.__sawariEngine.saveData;
    s.ownedVehicles[car] ??= { ...s.ownedVehicles.compact_hatch, vehicleId: car, paintHex: '#f2a60c' };
    const next = { ...s, selectedVehicleId: car };
    window.__sawariUi.onSaveUpdated(next);
    window.__sawariEngine.refreshPlayerAppearance(next);
  }, clip.car);
  if (clip.settings?.cameraMode === 'inside') await page.waitForFunction(() => document.body.dataset.view === 'inside', null, { timeout: 60000 });
  await page.waitForTimeout(clip.title ? 3000 : 12000);
  if (!clip.title) await page.evaluate(helpers);
  await page.evaluate(clip.before);
  await page.waitForTimeout(clip.settle ?? 1500);
  if (clip.then) await page.evaluate(clip.then);
  const dir = path.join(out, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const events = Object.entries(clip.at ?? {}).map(([t, fn]) => [Math.round(Number(t) * FPS), fn]);
  const began = Date.now();
  for (let i = 0; i < clip.sec * FPS; i++) {
    for (const [t, fn] of events) if (t === i) await page.evaluate(fn);
    if (clip.title) await page.waitForTimeout(1);
    else await page.evaluate((pace) => window.__step(true, pace), clip.pace ?? 0);
    await page.screenshot({ path: path.join(dir, `${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 93 });
  }
  await browser.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, '%04d.jpg'), '-c:v', 'libx264', '-crf', '15', '-pix_fmt', 'yuv420p', path.join(out, `${name}.mp4`)]);
  console.log(name, `${((Date.now() - began) / 1000).toFixed(0)} s`);
}
