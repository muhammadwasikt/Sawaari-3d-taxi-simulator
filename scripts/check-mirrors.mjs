#!/usr/bin/env node
/**
 * From the driver's seat: is the inside mirror free of the game's cards and buttons, does it
 * show a picture and the passenger's face, is the mirror on the driver's side whole and free,
 * and does the rear camera come while the car reverses and go again?
 *
 * Usage: node scripts/check-mirrors.mjs <url of a running build>. Needs playwright.
 * CARS=compact_hatch,urban_suv and QUALITY=low for less than everything.
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2];
const CARS = process.env.CARS?.split(',') ?? ['compact_hatch', 'classic_sedan', 'modern_taxi', 'urban_suv', 'city_van', 'utility_pickup', 'rubicon_4x4', 'gt_sport_coupe', 'city_tuk_tuk'];
const SIZES = [[640, 360], [800, 360], [915, 412], [1024, 768]];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
await Promise.all([['tokyo_shibuya', 'low'], ['metro_central', 'lowest']].filter(([, q]) => !process.env.QUALITY || process.env.QUALITY === q).map(async ([city, quality]) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const fail = (what) => { bad++; console.log(`FAIL ${city} ${quality}: ${what}`); };
  page.on('pageerror', (e) => fail(e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: quality, cameraMode: 'inside', trafficDensity: 0, pedestrianDensity: 0 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.view === 'inside', null, { timeout: 120000 });
  await page.waitForTimeout(4000);
  await page.evaluate(autodrive);
  // A passenger on board
  await page.evaluate(() => { const e = window.__sawariEngine; window.__run(1); e.acceptDispatchOffer(); window.__sawariTestWarp(); window.__run(25, 0, () => e.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF'); window.__run(1); });
  // Every car is looked at on the same level piece of road; left on a kerb by the one before, it leans and so does the view
  await page.evaluate(() => { const e = window.__sawariEngine; const { x, z } = e.playerModel.root.position; window.__level = [x, z, e.getPlayerHeadingRad()]; });
  for (const car of CARS) {
    await page.evaluate((car) => {
      const e = window.__sawariEngine;
      const q = e.playerModel.root.quaternion;
      window.__left = [q.x, q.z].map((v) => Math.round((v * 360) / Math.PI));
      const s = e.saveData;
      // The old car stays until the new one is there
      window.__before = s.selectedVehicleId === car ? null : e.playerModel;
      s.ownedVehicles[car] ??= { ...s.ownedVehicles.compact_hatch, vehicleId: car };
      const next = { ...s, selectedVehicleId: car };
      window.__sawariUi.onSaveUpdated(next);
      if (s.selectedVehicleId !== car) e.refreshPlayerAppearance(next);
    }, car);
    // The clock only moves when it is told to
    for (let i = 0; i < 200; i++) {
      if (await page.evaluate((car) => { window.__step(false, 0); const { cockpit, playerModel } = window.__sawariEngine; return cockpit?.shown && playerModel !== window.__before && cockpit.model === playerModel && cockpit.isTuk === (car === 'city_tuk_tuk'); }, car)) break;
      await page.waitForTimeout(250);
    }
    const left = await page.evaluate(() => { window.__sawariEngine.physics.resetVehicleUpright(...window.__level); for (let i = 0; i < 40; i++) window.__step(false, 0, 1 / 30, (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true })); return window.__left; });
    if (left.some((v) => Math.abs(v) > 1)) console.log(`the car before ${car} stood at a slant: ${left} degrees`);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(250);
      const r = await page.evaluate(() => {
        const e = window.__sawariEngine;
        for (let i = 0; i < 12; i++) window.__step(true, 0, 0.05);
        const c = e.cockpit;
        const W = innerWidth, H = innerHeight;
        const V = () => e.camera.position.clone();
        const place = (m) => {
          const [w, h] = [m.plane.geometry.parameters.width ?? m.plane.geometry.parameters.radius * 2, m.plane.geometry.parameters.height ?? m.plane.geometry.parameters.radius * 2];
          const xs = [], ys = [];
          for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = m.plane.localToWorld(V().set((i * w) / 2, (j * h) / 2, 0)).project(e.camera); xs.push((0.5 + p.x / 2) * W); ys.push((0.5 - p.y / 2) * H); }
          return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
        };
        const cards = [...document.querySelectorAll('#ui-fit button, .trip, .offer, .nav, .purse, #hud-minimap, .dash, .toast, .alerts p')].filter((x) => !x.hidden && x.getBoundingClientRect().width > 0 && getComputedStyle(x).visibility !== 'hidden');
        const covered = (q) => {
          const area = (q.r - q.l) * (q.b - q.t);
          let most = 0;
          let by = '';
          for (const el of cards) {
            const b = el.getBoundingClientRect();
            const part = (Math.max(0, Math.min(q.r, b.right) - Math.max(q.l, b.left)) * Math.max(0, Math.min(q.b, b.bottom) - Math.max(q.t, b.top))) / area;
            if (part > most) [most, by] = [part, `${el.className || el.id} (${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}, ${[b.left, b.top, b.right, b.bottom].map(Math.round)})`];
          }
          return { part: Math.round(most * 100), by };
        };
        const off = (q) => Math.round((1 - (Math.max(0, Math.min(q.r, W) - Math.max(q.l, 0)) * Math.max(0, Math.min(q.b, H) - Math.max(q.t, 0))) / ((q.r - q.l) * (q.b - q.t))) * 100);
        const picture = (m) => {
          const { width, height } = m.target;
          const buffer = new Uint16Array(width * height * 4);
          e.renderer.readRenderTargetPixels(m.target, 0, 0, width, height, buffer);
          return new Set(buffer.filter((_, i) => i % 37 === 0)).size;
        };
        const { side } = c;
        const inside = c.mirrors.find((m) => m.inside);
        const own = c.mirrors.filter((m) => !m.inside).sort((a, b) => b.at.x * side - a.at.x * side)[0];
        const head = c.model.chassisGroup.localToWorld(e.carFrame.rearSeat.clone().setY(e.carFrame.rearSeat.y + 1.1));
        head.copy(e.carFrame.rearSeat).setY(e.carFrame.rearSeat.y + 1.1).applyMatrix4(inside.camera.matrix.clone().invert()).applyMatrix4(inside.camera.projectionMatrix);
        const q = place(inside);
        return { inside: { ...covered(q), off: off(q), wide: Math.round(q.r - q.l), colours: picture(inside) }, own: { ...covered(place(own)), off: off(place(own)), colours: picture(own) }, head: [head.x, head.y].map((v) => Math.round(v * 100) / 100), passenger: e.jobs.activeJob?.state };
      });
      const name = `${car} ${width}x${height}`;
      if (r.inside.part > 4 || r.inside.off > 2) fail(`${name}: inside mirror ${r.inside.part} % under ${r.inside.by}, ${r.inside.off} % outside`);
      if (r.inside.wide < width * 0.1) fail(`${name}: inside mirror only ${r.inside.wide} px wide`);
      if (r.own.part > 12 || r.own.off > 2) fail(`${name}: the driver's own mirror ${r.own.part} % under ${r.own.by}, ${r.own.off} % outside`);
      if (r.inside.colours < 25 || r.own.colours < 25) fail(`${name}: a mirror without a picture (${r.inside.colours}, ${r.own.colours} colours)`);
      // In the coupe the guest sits beside the driver
      if (!/coupe/.test(name) && (Math.abs(r.head[0]) > 0.85 || Math.abs(r.head[1]) > 0.9)) fail(`${name}: passenger's face not in the mirror (${r.head})`);
    }
    // Backwards and forwards again
    const back = await page.evaluate(() => {
      const e = window.__sawariEngine;
      const go = (seconds, input) => { for (let i = 0; i < seconds * 30; i++) window.__step(i % 3 === 0, 0, 1 / 30, (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0.4, handbrake: false }, input)); };
      // It may come up against a wall; what counts is what is seen while it goes backwards
      let [shown, gear] = [false, ''];
      for (let i = 0; i < 9; i++) {
        go(0.2, { brake: 1 });
        if (e.cockpitState.gear === 'R') [gear, shown] = ['R', shown || (e.cockpit.rear.shown && e.cockpit.rear.drawn)];
      }
      const yaw = e.look.yaw;
      // Standing still it stays for about three seconds, with the pedal held for as long as that is
      const on = () => e.cockpit.rear.shown && e.cockpitState.behindM === e.behindM;
      go(0.1, { brake: 1 });
      go(2, { handbrake: true });
      const stays = on();
      go(3.5, { handbrake: true });
      const leaves = !e.cockpit.rear.shown;
      e.physics.step = ((step) => (dt, input, ...rest) => Object.assign(step.call(e.physics, dt, { ...input, brake: 0, handbrake: true }, ...rest), { forwardSpeedMs: 0, gear: 'N' }))(e.__step ??= e.physics.step);
      go(6, { brake: 1 });
      const blocked = on() && e.cockpitState.gear === 'N';
      e.physics.step = e.__step;
      go(0.7, { throttle: 1 });
      const gone = !e.cockpit.rear.shown;
      // A heavy car first has to roll out, and the tablet takes half a second to go back
      for (let i = 0; i < 20 && e.cockpitState.gear === 'R'; i++) go(0.3, { throttle: 1 });
      go(1.2, { throttle: 1 });
      return { stands: [stays, leaves, blocked, gone], shown, yaw, gear, after: e.cockpit.rear.shown, gearAfter: e.cockpitState.gear };
    });
    if (back.gear !== 'R' || !back.shown || Math.abs(back.yaw) > 0.05) fail(`${car}: rear camera while reversing ${JSON.stringify(back)}`);
    if (back.stands.includes(false)) fail(`${car}: standing after reversing [stays 2 s, leaves after 3, stays with the pedal held against something, goes with the accelerator] ${JSON.stringify(back.stands)}`);
    if (back.after && back.gearAfter !== 'R') fail(`${car}: rear camera stays on going forward`);
    console.log(`looked round in ${car}, ${city} ${quality}`);
  }
  await page.close();
}));
await browser.close();
console.log(bad ? `${bad} FAILED` : 'Every mirror is free and shows what is behind.');
process.exit(bad ? 1 : 0);
