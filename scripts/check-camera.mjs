#!/usr/bin/env node
/**
 * The driving camera. The taxi is put close to walls all over the city, and the chase camera must neither come nearer than 4.2 m
 * nor stand in a wall. Last, a hundred trunks and posts of every city are set right between the camera
 * and the taxi: it has to give way by itself.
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
    const g = e.streets.ground;
    const crowns = g.source.crowns ?? [];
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
    // ---- Trunks and posts between the chase camera and the taxi: standing, then on a drive past them
    const posts = { places: 0, covered: 0, most: 0, drive: 0, driveCovered: 0, fastest: 0, where: [] };
    e.settings.cameraMode = 'chase';
    const between = (c, at) => g.postsNear(at.x, at.z, 12).some((q) => {
      const [dx, dz] = [at.x - c.x, at.z - c.z];
      const t = ((q.x - c.x) * dx + (q.z - c.z) * dz) / (dx * dx + dz * dz);
      return t > 0.02 && t < 0.75 && Math.hypot(c.x + dx * t - q.x, c.z + dz * t - q.z) < q.radius + 0.1;
    });
    const all = g.source.posts.filter((q) => q.radius > 0.05 && q.radius < 0.8);
    const spec = e.getVehicleSpec(e.saveData.selectedVehicleId);
    for (let i = 0; i < all.length && posts.places < 100; i += Math.max(1, Math.floor(all.length / 400))) {
      const q = all[i];
      let spot = null;
      for (let h = (i % 7) * 0.9, n = 0; n < 8 && !spot; n++, h += 0.785) {
        const p = { x: q.x + Math.sin(h) * 3.8, z: q.z + Math.cos(h) * 3.8, headingRad: h, halfW: 0.95, halfL: 2.2 };
        if (g.fits(p, 0.1) && !g.isSolid(p.x - Math.sin(h) * 7, p.z - Math.cos(h) * 7)) spot = p;
      }
      if (!spot) continue;
      posts.places++;
      e.physics.resetVehicleUpright(spot.x, spot.z, spot.headingRad);
      for (let k = 0; k < 3; k++) window.__step(false, 0, 1 / 60, (o) => Object.assign(o, { throttle: 0, brake: 1, steer: 0, handbrake: true }));
      const at = e.playerModel.root.position.clone();
      const quat = e.playerModel.root.quaternion.clone();
      for (let k = 0; k < 90; k++) e.updateDrivingCamera(1 / 30, at, quat, 0, spec);
      if (between(e.camPos, at)) { posts.covered++; if (posts.where.length < 4) posts.where.push([+at.x.toFixed(1), +at.z.toFixed(1), +spot.headingRad.toFixed(1), +e.chaseAside.toFixed(2)]); }
      posts.most = Math.max(posts.most, Math.abs(e.chaseAside));
      // Off at 30 km/h with a bend, so that the camera passes what stood beside it
      const f = new V();
      for (let k = 0; k < 45; k++) {
        const was = e.chaseAside;
        const turn = Math.sin(k / 14) * 0.03 * (i % 2 ? 1 : -1);
        quat.premultiply(e.playerModel.root.quaternion.clone().setFromAxisAngle(new V(0, 1, 0), turn));
        f.set(0, 0, 1).applyQuaternion(quat);
        at.addScaledVector(f, 8.3 / 30);
        e.updateDrivingCamera(1 / 30, at, quat, 30, spec);
        posts.fastest = Math.max(posts.fastest, Math.abs(e.chaseAside - was) * 30);
        posts.drive++;
        if (between(e.camPos, at)) posts.driveCovered++;
      }
    }
    // ---- Leaves between camera and taxi, in the high view: the taxi in the road beside a tree
    const leaves = { places: 0, covered: 0, lowest: 9, where: [] };
    e.settings.cameraMode = 'far';
    for (let i = 0; i < crowns.length && leaves.places < 100; i += Math.max(1, Math.floor(crowns.length / 250))) {
      const c = crowns[i];
      let spot = null;
      for (let h = (i % 8) * 0.785, n = 0; n < 8 && !spot; n++, h += 0.785) for (const side of [1.5, -1.5, 0]) {
        const p = { x: c.x + Math.sin(h) * 6.5 + Math.cos(h) * side, z: c.z + Math.cos(h) * 6.5 - Math.sin(h) * side, headingRad: h, halfW: 0.95, halfL: 2.2 };
        if (!spot && g.fits(p, 0.1)) spot = p;
      }
      if (!spot) continue;
      leaves.places++;
      e.physics.resetVehicleUpright(spot.x, spot.z, spot.headingRad);
      for (let k = 0; k < 3; k++) window.__step(false, 0, 1 / 60, (o) => Object.assign(o, { throttle: 0, brake: 1, steer: 0, handbrake: true }));
      const at = e.playerModel.root.position.clone();
      for (let k = 0; k < 90; k++) e.updateDrivingCamera(1 / 30, at, e.playerModel.root.quaternion, 0, spec);
      const eye = e.camPos;
      leaves.lowest = Math.min(leaves.lowest, +eye.y.toFixed(2));
      let hit = false;
      for (let k = 0; k < 0.85 && !hit; k += 0.02) {
        const [x, y, z] = [eye.x + (at.x - eye.x) * k, eye.y + (at.y + 1 - eye.y) * k, eye.z + (at.z - eye.z) * k];
        hit = crowns.some((q) => y > q.from && Math.hypot(q.x - x, q.z - z) < q.radius);
      }
      if (hit) { leaves.covered++; if (leaves.where.length < 4) leaves.where.push([+at.x.toFixed(1), +at.z.toFixed(1), +eye.y.toFixed(2)]); }
    }
    posts.most = +posts.most.toFixed(2);
    posts.fastest = +posts.fastest.toFixed(2);
    return { chase, posts, leaves };
  });
  const ok = r.chase.below42 === 0 && r.chase.inWall === 0 && r.chase.jumps === 0 && r.posts.covered <= 2 && r.leaves.covered <= 2 && r.posts.driveCovered < r.posts.drive * 0.02;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', city, JSON.stringify(r));
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
