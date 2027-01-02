#!/usr/bin/env node
/**
 * Nobody stays behind their own bones: in every picture, and in every look into a mirror, the points of each figure are
 * where they would be if everything were reckoned afresh. A figure that was moved without its bones is drawn where it
 * was before: the driver came out of the back of the car, and people were missing where they stood.
 *
 * Usage: node scripts/check-bones.mjs <url of a running build> [qualities]      Needs playwright.
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, qualities = 'lowest,low,medium'] = process.argv;
const MOST_M = 0.1;
const CARS = ['compact_hatch', 'classic_sedan', 'modern_taxi', 'urban_suv', 'city_van', 'utility_pickup', 'rubicon_4x4', 'gt_sport_coupe'];
const failures = [];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function drive(graphicsQuality, cars, city) {
  const name = `${graphicsQuality} ${city}`;
  const page = await browser.newPage({ viewport: { width: 240, height: 135 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => failures.push(`${name}: page error: ${e.message}`));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality, cameraMode: 'chase', trafficDensity: 0.5 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 200000 });
  await page.waitForTimeout(3000);
  await page.evaluate(autodrive);
  const r = await page.evaluate(async (cars) => {
    const e = window.__sawariEngine;
    const Vec = e.camera.position.constructor;
    const [was, now] = [new Vec(), new Vec()];
    let scene = '';
    const worst = {};
    let looks = 0;
    let figures = 0;
    /** The point as it was drawn: by the bones that went to the chip. */
    const drawn = (mesh, i, out) => {
      const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
      const from = new Vec().fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix);
      const m = mesh.matrixWorld.clone();
      out.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = skinWeight.getComponent(i, k);
        if (w) out.addScaledVector(now.copy(from).applyMatrix4(m.fromArray(mesh.skeleton.boneMatrices, skinIndex.getComponent(i, k) * 16)), w);
      }
      return out.applyMatrix4(mesh.bindMatrixInverse).applyMatrix4(mesh.matrixWorld);
    };
    const look = (camera) => {
      looks++;
      const found = [...seen];
      seen.clear();
      for (const mesh of found) {
        if (!mesh.skeleton.boneMatrices || !mesh.skeleton.bones.length) continue;
        figures++;
        const picks = [0, 0.3, 0.6, 0.9].map((k) => Math.floor(k * mesh.geometry.attributes.position.count));
        const old = picks.map((i) => drawn(mesh, i, new Vec()));
        // Afresh, and then everything as it was: the check must not mend what it looks for
        let top = mesh;
        while (top.parent && top.parent !== e.scene) top = top.parent;
        const kept = [];
        top.traverse((o) => kept.push([o, o.matrix.clone(), o.matrixWorld.clone(), o.matrixWorldNeedsUpdate, o.bindMatrixInverse?.clone()]));
        top.updateWorldMatrix(true, true);
        const inverse = mesh.matrixWorld.clone().invert();
        let off = 0;
        picks.forEach((i, k) => {
          const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
          const from = new Vec().fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix);
          was.set(0, 0, 0);
          for (let j = 0; j < 4; j++) {
            const w = skinWeight.getComponent(i, j);
            const b = skinIndex.getComponent(i, j);
            if (w) was.addScaledVector(now.copy(from).applyMatrix4(mesh.skeleton.bones[b].matrixWorld.clone().multiply(mesh.skeleton.boneInverses[b])), w);
          }
          was.applyMatrix4(inverse).applyMatrix4(mesh.matrixWorld);
          off = Math.max(off, was.distanceTo(old[k]));
        });
        for (const [o, m, w, needs, inv] of kept) {
          o.matrix.copy(m);
          o.matrixWorld.copy(w);
          o.matrixWorldNeedsUpdate = needs;
          if (inv) o.bindMatrixInverse.copy(inv);
        }
        const who = e.driver?.rig.root.getObjectById(mesh.id) ? 'the driver' : e.pedestrians.passenger?.rig.root.getObjectById(mesh.id) ? 'the passenger' : 'somebody';
        const key = `${scene}, ${camera === e.camera ? 'picture' : 'mirror'}, ${who}`;
        if (off > (worst[key] ?? 0)) worst[key] = off;
      }
    };
    const render = e.renderer.render;
    let on = false;
    /** Only who was really drawn: bones of those out of sight are not handed over. */
    const seen = new Set();
    const mark = function () {
      seen.add(this);
    };
    e.renderer.render = function (what, camera) {
      if (on) e.scene.traverse((o) => o.isSkinnedMesh && (o.onBeforeRender = mark));
      seen.clear();
      render.call(this, what, camera);
      if (on && what === e.scene && camera.isPerspectiveCamera) look(camera);
    };
    const rest = (ms = 0) => new Promise((go) => setTimeout(go, ms));
    const pictures = async (n, dt, pace, until) => {
      on = true;
      for (let i = 0; i < n && !until?.(); i++) {
        window.__step(true, pace, dt);
        await rest();
      }
      on = false;
    };
    const wear = async (car) => {
      if (e.saveData.selectedVehicleId === car) return;
      const s = structuredClone(e.saveData);
      s.ownedVehicles[car] = { ...Object.values(s.ownedVehicles)[0], id: car };
      s.selectedVehicleId = car;
      const before = e.playerModel;
      window.__sawariUi.onSaveUpdated(s);
      e.refreshPlayerAppearance(s);
      for (let i = 0; i < 100 && e.playerModel === before; i++) await rest(100);
      await rest(300);
    };
    const view = async (mode) => {
      e.settings.cameraMode = mode;
      for (let i = 0; i < 100 && (document.body.dataset.view === 'inside') !== (mode === 'inside'); i++) {
        window.__step(true, 9);
        await rest(50);
      }
    };
    for (const car of cars) {
      await wear(car);
      window.__run(2, 11);
      for (const mode of ['chase', 'inside']) {
        await view(mode);
        for (const dt of [1 / 30, 0.1, 0.2]) {
          scene = `${car} ${mode} ${dt.toFixed(2)} s`;
          await pictures(car === cars[0] ? 20 : 6, dt, 11);
        }
      }
    }
    // Getting in, riding along and paying, with both views taking turns
    await view('chase');
    const at = (x, z) => Math.hypot(x - e.lastPlayerX, z - e.lastPlayerZ);
    const near = () => { const j = e.jobs.activeJob; return !j || (j.state === 'EN_ROUTE_PICKUP' ? at(j.pickupX, j.pickupZ) : at(j.dropoffX, j.dropoffZ)) < 16; };
    const reached = [];
    e.acceptDispatchOffer();
    for (const leg of ['pickup', 'ride', 'dropoff']) {
      if (leg === 'ride') {
        for (const mode of ['chase', 'inside']) {
          await view(mode);
          for (const dt of [1 / 30, 0.1, 0.2]) {
            scene = `${leg} ${mode} ${dt.toFixed(2)} s`;
            await pictures(16, dt, 11, near);
          }
        }
        await view('chase');
        continue;
      }
      for (let i = 0; i < 400 && !near(); i++) {
        window.__run(0.5, 13, near);
        await rest();
      }
      if (!e.jobs.activeJob) break;
      scene = leg;
      let was = false;
      await pictures(260, 1 / 10, 7, () => {
        was ||= e.sceneBusy;
        return was && !e.sceneBusy;
      });
      if (was) reached.push(leg);
    }
    return { worst, looks, figures, reached };
  }, cars);
  const bad = Object.entries(r.worst).filter(([, m]) => m > MOST_M).sort((a, b) => b[1] - a[1]);
  console.log(`${name}: ${r.looks} looks, ${r.figures} figures in them, ${r.reached.join(' and ') || 'no stop'}; farthest from its bones ${(Math.max(0, ...Object.values(r.worst)) * 100).toFixed(1)} cm`);
  for (const [where, m] of bad) failures.push(`${name}: ${where}: ${m.toFixed(2)} m`);
  if (!Object.keys(r.worst).some((k) => k.includes('mirror')) && graphicsQuality !== 'lowest') failures.push(`${name}: nobody was seen in a mirror`);
  if (r.figures < 200) failures.push(`${name}: only ${r.figures} figures, too few to tell`);
  await page.close();
}

const jobs = qualities.split(',').flatMap((q) => [[q, CARS, 'metro_central'], [q, ['city_tuk_tuk'], 'cairo_nile']]);
await Promise.all([0, 1, 2].map(async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await drive(...job).catch((err) => failures.push(`${job[0]} ${job[2]}: ${err.message.slice(0, 200)}`));
}));
await browser.close();
for (const f of failures.slice(0, 60)) console.log(`FAIL ${f}`);
console.log(failures.length ? `${failures.length} faults` : 'everybody is where their bones are');
process.exit(failures.length ? 1 : 0);
