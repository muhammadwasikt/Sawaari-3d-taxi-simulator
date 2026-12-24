#!/usr/bin/env node
/**
 * Nothing in the cabin may glare: measures how bright its brightest places are, without screens,
 * instruments, mirrors, hands, the printed horn and the painted frame of the rickshaw, in every vehicle, by day, at dusk and by night, standing and at 80 km/h.
 *
 * Usage: node scripts/check-cabin.mjs <url> [folder for pictures] [cities] [qualities] [vehicles]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, folder, cities = 'metro_central', tiers = 'low,high', only] = process.argv;
if (folder) fs.mkdirSync(folder, { recursive: true });
/** Brightest allowed, 0 to 255: the 99.7th part of a hundred of the cabin's pixels. */
const MOST = { day: 150, sunset: 140, night: 80 };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
await Promise.all(cities.split(',').flatMap((city) => tiers.split(',').map(async (tier) => {
  const page = await browser.newPage({ viewport: { width: 800, height: 360 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: tier, trafficDensity: 0.4, cameraMode: 'inside' });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  await page.evaluate(autodrive);
  const all = ['compact_hatch', 'classic_sedan', 'modern_taxi', 'urban_suv', 'city_van', 'utility_pickup', 'rubicon_4x4', 'gt_sport_coupe', ...(city === 'cairo_nile' ? ['city_tuk_tuk'] : [])];
  for (const id of only?.split(',') ?? all) {
    await page.evaluate((v) => {
      const ui = window.__sawariUi;
      const save = ui.saveData;
      ui.onSaveUpdated({ ...save, selectedVehicleId: v, ownedVehicles: { ...save.ownedVehicles, [v]: { ...Object.values(save.ownedVehicles)[0], id: v } } });
      window.__sawariEngine.refreshPlayerAppearance(ui.saveData);
    }, id);
    await page.waitForFunction((v) => window.__sawariEngine.carFrame?.spec.id === v, id, { timeout: 30000 });
    for (let i = 0; i < 60; i++) {
      if (await page.evaluate(() => { window.__step(true, 0, 1 / 30, (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true })); return window.__sawariEngine.cockpit?.shown; })) break;
      await page.waitForTimeout(120);
    }
    for (const time of ['day', 'sunset', 'night']) for (const kmh of [0, 80]) {
      const r = await page.evaluate(async ([t, v]) => {
        const e = window.__sawariEngine;
        e.handSteering.step = () => 0;
        e.emergency.clear();
        Object.assign(e.settings, { timeOfDay: t, weather: 'clear', cameraMode: 'inside' });
        e.applyAtmosphere();
        await e.spawnPlayerAtStart();
        const h = e.getPlayerHeadingRad();
        const keys = (k) => Object.assign(k, { throttle: v ? 0.5 : 0, brake: 0, steer: 0, handbrake: !v });
        if (v) e.physics.carryOn(Math.sin(h) * v / 3.6, Math.cos(h) * v / 3.6);
        for (let k = 0; k < 14; k++) window.__step(true, 0, 1 / 30, keys);
        const { renderer: gl, scene, camera, cockpit } = e;
        const c = document.createElement('canvas');
        const size = [c.width, c.height] = [800, 360];
        const ctx = c.getContext('2d', { willReadFrequently: true });
        const read = () => { ctx.drawImage(gl.domElement, 0, 0, ...size); return ctx.getImageData(0, 0, ...size).data; };
        e.drawScene();
        const picture = read();
        const shot = c.toDataURL('image/jpeg', 0.85);
        // Where the cabin is: its solid parts in white, screens and all else in black
        const changed = [];
        const hidden = [];
        for (const o of scene.children) if (o !== e.playerModel.root && o.visible) { o.visible = false; hidden.push(o); }
        const Basic = Object.values(e.nightLights).find((x) => x?.isMeshBasicMaterial).constructor;
        const [white, black] = [0xffffff, 0].map((color) => new Basic({ color, fog: false, toneMapped: false, polygonOffset: color === 0, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
        const hands = new Set();
        for (const x of cockpit.hands) for (const g of [x.grip, x.arm]) g.traverse((o) => hands.add(o));
        cockpit.group.traverse((o) => {
          if (!o.isMesh || !o.visible) return;
          const m = o.material;
          if (m.transparent && m.opacity < 0.9 && o.name !== 'horn_mark') { o.visible = false; hidden.push(o); return; }
          changed.push([o, m]);
          o.material = m.isMeshStandardMaterial && !m.map && o.name !== 'horn_mark' && !hands.has(o) && Math.max(m.color.r, m.color.g, m.color.b) - Math.min(m.color.r, m.color.g, m.color.b) < 0.3 && !(m.emissiveIntensity > 0.6 && m.emissive.getHex()) ? white : black;
        });
        const { background, fog } = scene;
        scene.background = null;
        scene.fog = null;
        const clear = gl.getClearColor(white.color.clone());
        gl.setClearColor(0, 1);
        const parts = [];
        e.playerModel.root.traverse((o) => { if (o.isMesh && !changed.some(([x]) => x === o) && o.visible) { parts.push([o, o.material]); o.material = black; } });
        gl.setRenderTarget(null);
        gl.render(scene, camera);
        const mask = read();
        for (const [o, m] of [...changed, ...parts]) o.material = m;
        for (const o of hidden) o.visible = true;
        Object.assign(scene, { background, fog });
        gl.setClearColor(clear);
        const levels = [];
        const W = size[0];
        let where = [0, 0, 0];
        for (let i = W + 1; i < W * (size[1] - 1) - 1; i++) {
          if (![0, 1, -1, W, -W].every((d) => mask[(i + d) * 4] > 250)) continue;
          const l = picture[i * 4] * 0.2126 + picture[i * 4 + 1] * 0.7152 + picture[i * 4 + 2] * 0.0722;
          levels.push(l);
          if (l > where[0]) where = [l, i % W, Math.floor(i / W)];
        }
        levels.sort((a, b) => a - b);
        const at = (q) => Math.round(levels[Math.floor(levels.length * q)] ?? 0);
        return { share: +(levels.length / (W * size[1])).toFixed(2), middle: at(0.5), high: at(0.997), brightest: where.map(Math.round), kmh: Math.round(e.speedKmh), shot };
      }, [time, kmh]);
      const { shot, ...numbers } = r;
      if (folder) fs.writeFileSync(`${folder}/${city}_${tier}_${id}_${time}_${kmh}.jpg`, Buffer.from(shot.split(',')[1], 'base64'));
      // Open on all sides, the rickshaw has the sun itself or a street lamp on its bars
      const ok = r.share > 0.03 && r.high <= MOST[time] + (id === 'city_tuk_tuk' ? 35 : 0);
      if (!ok) bad++;
      console.log(ok ? 'ok  ' : 'FAIL', city, tier, id, time, kmh, JSON.stringify(numbers));
    }
  }
  await page.close();
})));
await browser.close();
console.log(bad ? `${bad} FAILED` : 'Nothing in the cabin glares.');
process.exit(bad ? 1 : 0);
