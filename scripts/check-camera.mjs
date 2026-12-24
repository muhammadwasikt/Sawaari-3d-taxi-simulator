#!/usr/bin/env node
/**
 * The cameras. A hundred real stops of every city are looked at from the place the scene camera
 * takes there, and the lines to the people are followed past every house, tree, post and stall. Then the taxi is
 * put close to walls all over the city, and the chase camera must neither come nearer than 4.2 m
 * nor stand in a wall.
 *
 * Usage: node scripts/check-camera.mjs <url> [city,city]
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, only] = process.argv;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
for (const city of only?.split(',') ?? ['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile']) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low', trafficDensity: 0 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  await page.evaluate(autodrive);
  const r = await page.evaluate(async () => {
    const e = window.__sawariEngine;
    const V = e.camera.position.constructor;
    const nodes = [...e.roadGraph.nodesById.values()];
    const stops = new Map();
    for (let i = 0; i < 2500 && stops.size < 100; i++) {
      const node = nodes[(i * 7) % nodes.length];
      for (const job of e.jobs.generateOffers(e.roadGraph, node.x, node.z, 3)) for (const k of ['pickup', 'dropoff']) stops.set(`${Math.round(job[`${k}X`])},${Math.round(job[`${k}Z`])}`, { x: job[`${k}X`], z: job[`${k}Z`], h: job[`${k}HeadingRad`] });
    }
    const g = e.streets.ground;
    const crowns = g.source.crowns ?? [];
    const free = (a, b) => {
      // Told by the outlines of what stands there, in steps of five centimetres
      const n = Math.ceil(a.distanceTo(b) / 0.05);
      const things = g.thingsNear(a.x, a.z, 14).filter((t) => (t.height ?? 1) > 1.1);
      const posts = g.postsNear(a.x, a.z, 14);
      for (let i = 1; i < n; i++) {
        const p = a.clone().lerp(b, i / n);
        if (g.isSolid(p.x, p.z)) return 'wall';
        for (const t of things) {
          const [dx, dz, s, c] = [p.x - t.x, p.z - t.z, Math.sin(t.headingRad), Math.cos(t.headingRad)];
          if (p.y < t.height && Math.abs(dx * c - dz * s) < t.halfW && Math.abs(dx * s + dz * c) < t.halfL) return 'stall';
        }
        for (const q of posts) if (Math.hypot(q.x - p.x, q.z - p.z) < q.radius) return 'post';
        for (const q of crowns) if (p.y > q.from && Math.hypot(q.x - p.x, q.z - p.z) < q.radius * 0.8) return 'leaves';
      }
      return null;
    };
    const scenes = { all: 0, free: 0, faded: 0, hidden: [] };
    for (const s of [...stops.values()].slice(0, 100)) {
      e.physics.resetVehicleUpright(s.x, s.z, s.h);
      for (let i = 0; i < 4; i++) window.__step(false, 0, 1 / 60, (k) => Object.assign(k, { throttle: 0, brake: 1, steer: 0, handbrake: true }));
      const stage = e.sceneStage();
      e.shot = null;
      e.shotCuts = 0;
      // The whole scene of five seconds
      let worst = null;
      let fades = false;
      for (let t = 0; t < 5; t += 1 / 30) {
        e.updateSceneCamera(1 / 30, 'kerb');
        if (t < 1.6) continue;
        for (const q of e.stagePeople(stage)) {
          const what = free(e.camera.position, new V(q.x, q.head, q.z));
          if (what === 'wall') worst = what;
          else if (what) fades = true;
        }
      }
      scenes.all++;
      if (worst) scenes.hidden.push([worst, Math.round(s.x), Math.round(s.z)]);
      else if (fades) scenes.faded++;
      else scenes.free++;
      e.shot = null;
    }
    // ---- The chase camera, close to walls
    const chase = { places: 0, nearest: 99, inWall: 0, inCar: 0, jumps: 0, below42: 0 };
    let last = null;
    for (const mode of ['chase', 'far', 'cinematic']) {
      e.settings.cameraMode = mode;
      for (const node of nodes.filter((_, i) => i % Math.ceil(nodes.length / 60) === 0)) {
        for (const h of [0.4, 2, 3.6, 5.2]) {
          // As near to a house as the car fits, turned any way
          let spot = null;
          for (let r = 2; r < 26 && !spot; r += 1) for (let a = 0; a < 6.28 && !spot; a += 0.5) {
            const p = { x: node.x + Math.sin(a) * r, z: node.z + Math.cos(a) * r, headingRad: h, halfW: 0.95, halfL: 2.2 };
            if (g.fits(p, 0.3) && !g.clear(p.x - Math.sin(h) * 4, p.z - Math.cos(h) * 4, 0.5)) spot = p;
          }
          if (!spot) continue;
          chase.places++;
          e.physics.resetVehicleUpright(spot.x, spot.z, h);
          for (let i = 0; i < 3; i++) window.__step(false, 0, 1 / 60, (k) => Object.assign(k, { throttle: 0, brake: 1, steer: 0, handbrake: true }));
          const at = e.playerModel.root.position;
          last = null;
          for (let i = 0; i < 150; i++) {
            e.updateDrivingCamera(1 / 30, at, e.playerModel.root.quaternion, 0, e.getVehicleSpec(e.saveData.selectedVehicleId));
            const c = e.camPos;
            if (last && i > 60 && last.distanceTo(c) > 0.6) chase.jumps++;
            last = c.clone();
          }
          const c = e.camPos;
          const d = c.distanceTo(at);
          chase.nearest = Math.min(chase.nearest, d);
          if (d < 4.15) chase.below42++;
          if (e.cityWorld.isInsideBuilding(c.x, c.z)) { chase.inWall++; (chase.where ??= []).push([mode, +at.x.toFixed(1), +at.z.toFixed(1), h, +c.x.toFixed(1), +c.y.toFixed(1), +c.z.toFixed(1), e.cityWorld.isInsideBuilding(at.x, at.z)]); }
        }
      }
    }
    chase.nearest = +chase.nearest.toFixed(2);
    return { scenes, chase };
  });
  const ok = r.scenes.hidden.length <= 1 && r.chase.below42 === 0 && r.chase.inWall === 0 && r.chase.jumps === 0;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', city, JSON.stringify(r));
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
