#!/usr/bin/env node
/**
 * The cars themselves, all nine in every city: each wheel stands on its own ground, also half on a
 * kerb; bands and pictures on a door move with it; and the outline that touches walls is the one
 * that is seen, mirrors included, also in traffic.
 *
 * Usage: node scripts/check-car.mjs <url> [city,city]
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, only] = process.argv;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
await Promise.all((only?.split(',') ?? ['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile']).map(async (city) => {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low', trafficDensity: 1 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 120000 });
  await page.waitForFunction(() => window.__sawariEngine.traffic.agents.filter((a) => !a.resting).every((a) => a.model), null, { timeout: 150000 });
  await page.waitForTimeout(2000);
  await page.evaluate(autodrive);
  const r = await page.evaluate(async () => {
    const e = window.__sawariEngine;
    const V = e.camera.position.constructor;
    const v = new V();
    const out = { cars: {}, traffic: {}, wheelOffCm: 0, bad: [] };
    /** Farthest seen points of a model in its own axes: to the side, ahead, behind. */
    const seen = (model) => {
      model.root.updateWorldMatrix(true, true);
      const back = model.root.matrixWorld.clone().invert();
      const s = { x: 0, front: 0, rear: 0 };
      model.root.traverse((o) => {
        if (!o.isMesh || o === model.contactShadow || !o.geometry?.attributes.position) return;
        for (let q = o; q && q !== model.root; q = q.parent) if (!q.visible || /^far|^driver|rider|helmet|figure/.test(q.name) || q.userData.figure) return;
        const p = o.geometry.attributes.position;
        for (let i = 0; i < p.count; i += 1) {
          v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).applyMatrix4(back);
          if (v.y < 0.12) continue;
          s.x = Math.max(s.x, Math.abs(v.x));
          s.front = Math.max(s.front, v.z);
          s.rear = Math.max(s.rear, -v.z);
        }
      });
      return s;
    };
    const solid = (body) => {
      const s = { x: 0, front: 0, rear: 0 };
      for (let i = 0; i < body.numColliders(); i++) {
        const pts = body.collider(i).vertices();
        const round = body.collider(i).roundRadius?.() ?? 0;
        for (let k = 0; k < pts.length; k += 3) {
          s.x = Math.max(s.x, Math.abs(pts[k]) + round);
          s.front = Math.max(s.front, pts[k + 2] + round);
          s.rear = Math.max(s.rear, -pts[k + 2] + round);
        }
      }
      return s;
    };
    const still = (k) => Object.assign(k, { throttle: 0, brake: 1, steer: 0, handbrake: true });
    const g = e.streets.ground;
    const spots = [];
    // Along the kerb, with two wheels up; and across it
    for (const n of e.roadGraph.nodesById.values()) {
      if (spots.length > 7) break;
      for (let r = 6; r < 30 && spots.length < 8; r += 1.5) for (let a = 0; a < 6.28; a += 0.3) {
        const [x, z, h] = [n.x + Math.sin(a) * r, n.z + Math.cos(a) * r, a + (spots.length % 2) * 1.2];
        const [s, c] = [Math.sin(h), Math.cos(h)];
        const up = [[0.75, 1.3], [-0.75, 1.3], [0.75, -1.3], [-0.75, -1.3]].filter(([p, q]) => !g.isRoad(x + c * p + s * q, z - s * p + c * q)).length;
        if ((up === 2 || up === 1 || up === 3) && g.fits({ x, z, headingRad: h, halfW: 1.1, halfL: 2.6 }, 0.2)) { spots.push([x, z, h]); break; }
      }
    }
    out.spots = spots.length;
    for (const [id, key] of Object.entries({ hatchback: 'compact_hatch', tuk_tuk: 'city_tuk_tuk', sedan: 'classic_sedan', taxi_modern: 'modern_taxi', suv: 'urban_suv', van: 'city_van', pickup: 'utility_pickup', jeep_4x4: 'rubicon_4x4', sport_coupe: 'gt_sport_coupe' })) {
      e.saveData.ownedVehicles[key] ??= structuredClone(Object.values(e.saveData.ownedVehicles)[0]);
      e.saveData.ownedVehicles[key].vehicleId = key;
      e.saveData.selectedVehicleId = key;
      // The file may still have to come; until then another body stands in
      for (let i = 0; i < 2; i++) {
        await e.spawnPlayerAtStart(true);
        await new Promise((go) => setTimeout(go, 1500));
      }
      e.setGameState('playing');
      const model = e.playerModel;
      const size = seen(model);
      const box = solid(e.physics.playerBody);
      const gap = Math.max(Math.abs(size.x - box.x), Math.abs(size.front - box.front), Math.abs(size.rear - box.rear));
      out.cars[id] = Math.round(gap * 100);
      if (gap > 0.12) out.bad.push([id, 'outline', size, box]);
      let worst = 0;
      for (const [x, z, h] of spots) {
        e.physics.resetVehicleUpright(x, z, h);
        for (let i = 0; i < 40; i++) window.__step(false, 0, 1 / 30, still);
        model.root.updateWorldMatrix(true, true);
        for (const w of model.wheels) {
          w.steerPivot.getWorldPosition(v);
          const low = v.y - w.restLocalY;
          // On the edge of a kerb both heights are right
          let off = 9;
          for (const [p, q] of [[0, 0], [0.06, 0], [-0.06, 0], [0, 0.06], [0, -0.06]]) off = Math.min(off, Math.abs(low - e.floorAt(v.x + p, v.z + q)));
          worst = Math.max(worst, off);
        }
      }
      out.wheelOffCm = Math.max(out.wheelOffCm, +(worst * 100).toFixed(1));
      if (worst > 0.06) out.bad.push([id, 'wheel', worst]);
      // What is painted on a door that opens
      for (const pivot of [model.driverDoorPivot, model.passengerDoorPivot]) {
        if (!pivot) continue;
        pivot.updateWorldMatrix(true, true);
        const at = model.chassisGroup.worldToLocal(pivot.getWorldPosition(new V()));
        let [rear, any] = [0, false];
        pivot.traverse((o) => {
          if (!o.isMesh) return;
          const p = o.geometry.attributes.position;
          for (let i = 0; i < p.count; i++) rear = Math.min(rear, v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).applyMatrix4(pivot.matrixWorld.clone().invert()).z);
          any = true;
        });
        if (!any) continue;
        let left = 0;
        const where = [];
        model.chassisGroup.traverse((o) => {
          if (!o.isMesh || !/taxi_stripe|livery/.test(o.material.name)) return;
          for (let q = o; q; q = q.parent) if (q === model.driverDoorPivot || q === model.passengerDoorPivot) return;
          const p = o.geometry.attributes.position;
          const inv = model.chassisGroup.matrixWorld.clone().invert();
          for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
            if (Math.sign(v.x) === Math.sign(at.x) && v.z < at.z - 0.06 && v.z > at.z + rear + 0.06 && Math.abs(v.z - model.wheels[0].steerPivot.position.z) > 0.55) where.push([v.y.toFixed(2), v.z.toFixed(2)].join()) && left++;
          }
        });
        if (left > 2) out.bad.push([id, 'paint left in the doorway', left, at.z, rear, where]);
      }
    }
    for (const a of e.traffic.agents) {
      const key = a.spec.model ?? a.spec.vehicleClass;
      if (!a.model || key in out.traffic || a.resting) continue;
      // From afar two wheels are a simpler figure
      if (/bicycle|motorcycle|scooter/.test(key) && !a.near) continue;
      const was = a.model.chassisGroup.visible;
      a.model.chassisGroup.visible = true;
      const size = seen(a.model);
      a.model.chassisGroup.visible = was;
      const box = solid(e.physics.trafficBodies[a.index]);
      const gap = Math.max(Math.abs(size.x - box.x), Math.abs(size.front - box.front), Math.abs(size.rear - box.rear));
      out.traffic[key] = Math.round(gap * 100);
      if (gap > 0.16) out.bad.push([key, 'outline in traffic', size, box]);
    }
    return out;
  });
  if (r.bad.length) bad++;
  console.log(r.bad.length ? 'FAIL' : 'ok  ', city, JSON.stringify(r));
  await page.close();
}));
await browser.close();
process.exit(bad ? 1 : 0);
