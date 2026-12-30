#!/usr/bin/env node
/**
 * Records the clips of the gameplay video from the running game, picture by picture on a
 * clock of its own, so that a slow machine gives the same smooth clips as a fast one.
 *
 * Usage: node promo-video/scripts/record-clips.mjs <url of a running build> <out folder> [clip,clip]
 * Needs playwright and ffmpeg. About a second for every picture without a graphics card.
 * SIZE=1920x1080 records larger; the default is 1280x720. Every clip carries the game's own sound,
 * see scripts/lib/gameSound.mjs. The video in src/SawariStreets.tsx mutes it and plays music.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

import { autodrive, pretendGpu } from '../../scripts/lib/autodrive.mjs';
import { startSound, takeSound } from '../../scripts/lib/gameSound.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, out, only] = process.argv;
const FPS = 30;
const [width, height] = (process.env.SIZE ?? '1280x720').split('x').map(Number);

/** name: city, settings, preparation in the page, seconds, pace of the driver in m/s. */
const CLIPS = {
  newyork: { city: 'metro_central', sec: 4.2, pace: 10.4, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __clearAhead(120); __run(4, 10.4); }, ready: () => __sawariEngine.speedKmh > 33 && __ahead(4, 26) === 0 && __oncoming() > 0 },
  offer: { city: 'london_thames', sec: 5, pace: 8.3, before: () => { __run(8, 0, () => __sawariEngine.jobs.pendingDispatchOffer); __run(0.3); }, at: { 1.4: () => __sawariEngine.acceptDispatchOffer() } },
  boarding: { city: 'london_thames', settings: { cameraDistance: 0.75 }, sec: 5, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __sawariTestWarp(); __run(0.1); } },
  inside: { city: 'tokyo_shibuya', settings: { cameraMode: 'inside', timeOfDay: 'night' }, sec: 4, pace: 7.9, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __clearAhead(120); __run(2, 7.9); }, ready: () => __turnIn() > 45 && __sawariEngine.speedKmh > 24 },
  wheel: { city: 'tokyo_shibuya', touch: true, settings: { cameraMode: 'inside', steeringMode: 'wheel' }, sec: 4, pace: 9, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(2, 9); }, ready: () => __turnIn() < 16 && __turnIn() > 9 && __sawariEngine.speedKmh > 20 && __ahead(5, 30) === 0 },
  // Backwards towards a car that stands behind the taxi, with a passenger on the back seat
  reversing: { city: 'metro_central', car: 'urban_suv', settings: { cameraMode: 'inside' }, sec: 3.7, settle: 4000, keys: { throttle: 0, brake: 0.4, steer: 0, handbrake: false }, before: () => {
    __run(1);
    const e = __sawariEngine;
    e.acceptDispatchOffer();
    __sawariTestWarp();
    __run(20, 0, () => e.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF');
    __run(5, 9);
    for (let i = 0; i < 90 && Math.abs(e.speedKmh) > 1; i++) __step(false, 7, 1 / 30, (k) => Object.assign(k, { throttle: 0, brake: 0, handbrake: true }));
    // What was said on the way here is gone by then
    for (let i = 0; i < 150; i++) __step(false, 0, 1 / 30, (k) => Object.assign(k, { throttle: 0, brake: 0, handbrake: true }));
    const P = e.playerModel.root.position;
    const h = e.getPlayerHeadingRad();
    const a = e.traffic.agents.find((x) => x.model && !x.resting && x.spec.vehicleClass === 'sedan') ?? e.traffic.agents.find((x) => x.model && !x.resting && !x.model.isTwoWheeler);
    e.traffic.update = () => {};
    const d = e.playerModel.root.userData.size.halfL + 10 + a.spec.chassisLength / 2;
    a.x = P.x - Math.sin(h) * d;
    a.z = P.z - Math.cos(h) * d;
    a.headingRad = h;
    for (const o of e.traffic.agents) if (o !== a && Math.hypot(o.x - P.x, o.z - P.z) < 45 && (o.x - P.x) * Math.sin(h) + (o.z - P.z) * Math.cos(h) < 0) {
      o.x = o.z = 1e5;
      if (o.model) o.model.root.visible = false;
      e.traffic.fleet?.place(o, false);
      e.physics.syncTrafficBody(o.index, o.x, 0, o.z, 0);
    }
    a.model.root.position.set(a.x, 0, a.z);
    a.model.root.rotation.set(0, h, 0);
    a.model.root.visible = a.model.chassisGroup.visible = true;
    if (a.model.farModel) a.model.farModel.visible = false;
    e.traffic.fleet?.place(a, false);
    e.physics.syncTrafficBody(a.index, a.x, 0, a.z, h);
    for (const w of a.model.wheels) w.steerPivot.visible = true;
  }, stopAt: 1.2 },
  // Only for the pages of the site
  tuktuk: { city: 'cairo_nile', car: 'city_tuk_tuk', sec: 1.4, pace: 9, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(5, 9); } },
  tuktukinside: { city: 'cairo_nile', car: 'city_tuk_tuk', settings: { cameraMode: 'inside' }, sec: 1.4, pace: 9, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(3, 9); } },
  shibuya: { city: 'tokyo_shibuya', sec: 0.4, pace: 9, before: () => {
    __run(1);
    const e = __sawariEngine;
    e.acceptDispatchOffer();
    // A moment with others on the street, for the picture
    const ahead = () => {
      const P = e.playerModel.root.position;
      const h = e.getPlayerHeadingRad();
      return e.traffic.agents.filter((a) => {
        const along = (a.x - P.x) * Math.sin(h) + (a.z - P.z) * Math.cos(h);
        return along > 9 && along < 45 && Math.abs((a.x - P.x) * Math.cos(h) - (a.z - P.z) * Math.sin(h)) < 9;
      }).length;
    };
    __run(1.5, 9);
    __run(25, 9, () => ahead() > 0 && e.speedKmh > 20);
  } },
  cairo: { city: 'cairo_nile', sec: 4.6, pace: 10.4, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __run(3, 10.4); }, ready: () => __sawariEngine.speedKmh > 33 },
  paying: { city: 'cairo_nile', car: 'city_tuk_tuk', sec: 5, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __sawariTestWarp(); __run(14, 0, () => __sawariEngine.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF'); __run(0.5); __sawariTestWarp(); __run(0.4); } },
  garage: { city: 'metro_central', title: true, sec: 4.4, before: () => document.querySelector('[data-open-modal=garage]').click(), at: {
    // The table turns by the clock of the video, not by that of this computer, and shows the cars from in front
    ...Object.fromEntries(Array.from({ length: 132 }, (_, i) => [(i / 30).toFixed(3), () => { const s = __sawariEngine.showroom; window.__yaw ??= s.wanted.yaw; s.wanted.yaw = window.__yaw += 0.0035; s.idle = 0; }])),
    1.4: () => __sawariUi.garage.step(1), 2.9: () => __sawariUi.garage.step(5),
  } },
  accident: { city: 'london_thames', car: 'classic_sedan', sec: 6, before: () => {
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
  }, settle: 3500, then: () => __run(25, 0, () => __sawariEngine.emergency.rescue?.timeline.is('lift')), at: { 3.1: () => { __run(40, 0, () => __sawariEngine.emergency.stop?.timeline.is('say')); } } },
  rain: { city: 'metro_central', settings: { timeOfDay: 'night', weather: 'rain' }, car: 'gt_sport_coupe', sec: 4.2, pace: 10.4, before: () => { __run(1); __sawariEngine.acceptDispatchOffer(); __clearAhead(120); __run(4, 10.4); }, ready: () => __sawariEngine.speedKmh > 33 && __ahead(4, 26) === 0 && __oncoming() > 0 },
};

/** In the page: who is in front, and whether anything happens that a good driver would not show. */
function watchDriver() {
  const e = window.__sawariEngine;
  const place = (a) => {
    const [dx, dz, h] = [a.x - e.lastPlayerX, a.z - e.lastPlayerZ, e.getPlayerHeadingRad()];
    return [dx * Math.sin(h) + dz * Math.cos(h), dx * Math.cos(h) - dz * Math.sin(h)];
  };
  const count = (wide, near, far, same) => e.traffic.agents.filter((a) => {
    const [along, aside] = place(a);
    const faces = Math.cos(a.headingRad - e.getPlayerHeadingRad());
    return !a.resting && along > near && along < far && Math.abs(aside) < wide && (same ? true : faces < -0.7);
  }).length;
  window.__ahead = (wide, far) => count(wide, 0, far, true);
  window.__oncoming = () => count(12, 12, 70, false);
  /** Whoever would hold the taxi up in its own lane drives somewhere else. */
  window.__clearAhead = (far) => {
    for (const a of e.traffic.agents) {
      const [along, aside] = place(a);
      if (along > 0 && along < far && Math.abs(aside) < 5 && Math.cos(a.headingRad - e.getPlayerHeadingRad()) > 0.7) e.traffic.clearAway({ x: a.x, z: a.z, headingRad: a.headingRad, halfW: 1, halfL: 2 }, e.roadGraph);
    }
  };
  let tick = 0;
  let bad = -1e9;
  window.__why = '';
  let told = null;
  const tell = e.callbacks.onTelemetry;
  e.callbacks.onTelemetry = (t) => ((told = t), tell(t));
  /** Metres to the next corner to turn at. */
  window.__turnIn = () => (/left|right/.test(told?.navInstruction?.maneuver ?? '') ? told.navInstruction.distanceToTurnM : Infinity);
  const rule = e.callbacks.onRule;
  e.callbacks.onRule = (...x) => ((bad = tick), (window.__why = `rule ${x[1]}`), rule(...x));
  /** Before a signal that is not green it waits near the corner. */
  const drive = window.__drive;
  window.__drive = (pace) => {
    drive(pace);
    if (window.__free()) return;
    const v = Math.abs(e.speedKmh) / 3.6;
    let near = Infinity;
    for (const node of e.roadGraph.nodesById.values()) {
      const [along, aside] = place(node);
      if (along > 0 && Math.abs(aside) < 9) near = Math.min(near, along);
    }
    if (near < 13 + v * 1.3) Object.assign(e.touchInput, { throttle: 0, brake: v > 0.2 ? 0.8 : 0, handbrake: v < 0.5 });
  };
  const step = window.__step;
  window.__step = (...x) => {
    step(...x);
    tick++;
    if (document.querySelector('#hud-limit.over:not([hidden])')) (bad = tick), (window.__why = 'too fast');
  };
  /** The signal ahead, if there is one, is green. */
  window.__free = () => {
    const s = document.getElementById('hud-signal');
    return s.hidden || s.dataset.colour === 'green';
  };
  /** Nothing to be ashamed of for the last `seconds`. */
  /** A take begins at the beginning of a green, as long as every other. */
  window.__freshGreen = () => {
    const s = document.getElementById('hud-signal');
    if (!s.hidden && s.dataset.colour === 'green') e.traffic.signals.reset(e.traffic.signals.colour(true) === 'green' ? 0 : 14.2);
  };
  window.__clean = (seconds) => tick - bad > seconds * 30;
}

fs.mkdirSync(out, { recursive: true });
for (const [name, clip] of Object.entries(CLIPS).filter(([n]) => !only || only.split(',').includes(n))) {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: Boolean(clip.touch), isMobile: Boolean(clip.touch), serviceWorkers: 'block' });
  page.on('pageerror', (e) => console.log(name, 'PAGE ERROR', e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  // The game leaves out shadows where it finds no graphics card; the video shows what a player with one sees
  await page.addInitScript(pretendGpu, { graphicsQuality: 'high', trafficDensity: 1, pedestrianDensity: 1, ...clip.settings });
  await page.goto(`${url}?debug=1${clip.title ? '' : '&autostart=1'}&city=${clip.city}`);
  await page.waitForFunction((s) => window.__sawariEngine && document.body.dataset.state === s, clip.title ? 'title' : 'playing', { timeout: 180000 });
  if (clip.car) await page.evaluate((car) => {
    const s = window.__sawariEngine.saveData;
    s.ownedVehicles[car] ??= { ...s.ownedVehicles.compact_hatch, id: car, paintHex: window.__sawariEngine.getVehicleSpec(car).defaultPaintHex };
    const next = { ...s, selectedVehicleId: car };
    window.__sawariUi.onSaveUpdated(next);
    window.__sawariEngine.refreshPlayerAppearance(next);
  }, clip.car);
  if (clip.settings?.cameraMode === 'inside') await page.waitForFunction(() => document.body.dataset.view === 'inside', null, { timeout: 60000 });
  await page.waitForTimeout(clip.title ? 3000 : 12000);
  if (!clip.title) {
    await page.evaluate(autodrive);
    await page.evaluate(watchDriver);
  }
  await page.evaluate(clip.before);
  await page.waitForTimeout(clip.settle ?? 1500);
  if (clip.then) await page.evaluate(clip.then);
  const dir = path.join(out, name);
  const events = Object.entries(clip.at ?? {}).map(([t, fn]) => [Math.round(Number(t) * FPS), fn]);
  const began = Date.now();
  const pictures = Math.round(clip.sec * FPS);
  // A drive in which a rule is broken, or the limit, is thrown away and the next one taken
  for (let take = 1; ; take++) {
    if (clip.ready) {
      const there = await page.evaluate(([pace, ready]) => {
        const good = (0, eval)(ready);
        const there = window.__run(150, pace, () => window.__clean(8) && window.__free() && good());
        window.__freshGreen();
        return there;
      }, [clip.pace, String(clip.ready)]);
      if (!there) console.log(name, 'no good moment found');
    }
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    await page.evaluate(startSound, [pictures / FPS, FPS]);
    let spoilt = '';
    for (let i = 0; i < pictures && !spoilt; i++) {
      await page.evaluate((i) => window.__sound.at(i), i);
      for (const [t, fn] of events) if (t === i) await page.evaluate(fn);
      if (clip.title) await page.waitForTimeout(1);
      else spoilt = await page.evaluate(([pace, keys, stopAt, strict]) => {
        if (!keys) window.__step(true, pace);
        else {
          const { behindM } = window.__sawariEngine.cockpitState;
          if (behindM !== null && behindM < stopAt + 0.8) window.__halt = true;
          window.__step(true, pace, 1 / 30, (k) => Object.assign(k, keys, window.__halt ? { brake: 0, handbrake: true } : {}));
        }
        return strict && !window.__clean(0.05) ? window.__why : '';
      }, [clip.pace ?? 0, clip.keys, clip.stopAt, Boolean(clip.pace)]);
      await page.evaluate(() => window.__sound.go());
      await page.screenshot({ path: path.join(dir, `${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 93 });
    }
    if (!spoilt) break;
    console.log(name, `take ${take}: ${spoilt}`);
    if (take === 8 || !clip.ready) throw new Error(`${name}: no clean take`);
  }
  const wav = path.join(out, `${name}.wav`);
  fs.writeFileSync(wav, Buffer.from(await page.evaluate(takeSound), 'base64'));
  await browser.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, '%04d.jpg'), '-i', wav, '-c:a', 'aac', '-b:a', '160k', '-c:v', 'libx264', '-crf', '15', '-pix_fmt', 'yuv420p', path.join(out, `${name}.mp4`)]);
  console.log(name, `${((Date.now() - began) / 1000).toFixed(0)} s`);
}
