#!/usr/bin/env node
/**
 * Is any part of a car missing? Looks at every car of the player and of the traffic,
 * from sixteen sides and three heights, doors shut and open, and counts the places where the eye meets the
 * back of a surface: there something is drawn from one side only, and in the game one looks through it.
 *
 * Usage: node scripts/check-panels.mjs <url of a running build> [folder for pictures of the faults]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, shots] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
const CARS = ['compact_hatch', 'classic_sedan', 'modern_taxi', 'urban_suv', 'city_van', 'utility_pickup', 'rubicon_4x4', 'gt_sport_coupe', 'city_tuk_tuk'];
/** Share of the car's picture that may be the back of something, in per mille: the edge of a mat, a belt. */
const MOST = 27;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
const page = await browser.newPage({ viewport: { width: 480, height: 300 }, serviceWorkers: 'block' });
page.on('pageerror', (e) => { bad++; console.log('FAIL', e.message); });
await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
await page.addInitScript(pretendGpu, { graphicsQuality: 'high', trafficDensity: 1 });
await page.goto(`${url}?debug=1&autostart=1&city=cairo_nile`);
await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
await page.waitForFunction(() => window.__sawariEngine.traffic.agents.filter((a) => !a.resting).every((a) => a.model), null, { timeout: 150000 });
await page.evaluate(() => {
  const e = window.__sawariEngine;
  e.renderer.setAnimationLoop(null);
  const V = e.camera.position.constructor;
  let Mat = null;
  e.scene.traverse((o) => { if (!Mat && o.isMesh && o.material?.type === 'MeshStandardMaterial') Mat = o.material.constructor; });
  window.__sides = (model, far, open) => {
    const { root } = model;
    const all = [];
    e.scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isSprite || o.isLine) all.push(o); });
    const own = new Set();
    root.traverse((o) => own.add(o));
    const kept = new Map(all.map((o) => [o, [o.visible, o.material, o.onBeforeRender]]));
    // First the backs, a hair further off, then the fronts over them: a sheet with two faces counts as whole
    const marks = (back, both) => {
      const m = new Mat();
      m.side = back ? 1 : both ? 2 : 0;
      if (back) Object.assign(m, { polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 8 });
      m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', `gl_FragColor = ${back ? 'false' : 'true'} ? vec4(0.0, 1.0, 0.0, 1.0) : vec4(1.0, 0.0, 0.0, 1.0);`); };
      m.customProgramCacheKey = () => `sides${back}`;
      return m;
    };
    const [mark, fine, wrong] = [marks(false), marks(false, true), marks(true)];
    const wear = (back) => { for (const o of worn) o.material = back ? wrong : o.userData.twoSided ? fine : mark; };
    const worn = [];
    const within = (o, top) => { for (let q = o; q; q = q.parent) if (q === top) return true; return false; };
    const farRoot = model.farModel;
    for (const o of all) {
      const m = o.material;
      const seeThrough = [m].flat().some((x) => x.transparent || x.opacity < 1 || x.alphaTest > 0);
      const isFar = farRoot ? within(o, farRoot) : false;
      const person = (() => { for (let q = o; q && q !== root; q = q.parent) if (/driver|rider|figure/i.test(q.name) || q.userData.figure || q.isSkinnedMesh) return true; return false; })();
      o.visible = own.has(o) && !seeThrough && !person && !o.isPoints && o !== model.contactShadow && isFar === far;
      // What is meant to be seen from both sides has no wrong one
      o.userData.twoSided = [m].flat().every((x) => x.side === 2);
      if (o.visible) worn.push(o);
    }
    const shown = [];
    root.traverse((o) => { shown.push([o, o.visible]); if (!o.isMesh) o.visible = true; });
    if (farRoot) farRoot.visible = far;
    const doors = [];
    model.chassisGroup.traverse((o) => { if (/^(rear_)?door_/.test(o.name) && !o.isMesh) doors.push([o, o.rotation.y]); });
    root.updateWorldMatrix(true, true);
    if (open) for (const [d] of doors) {
      const w = root.worldToLocal(d.getWorldPosition(new V()));
      d.rotation.y = (w.x > 0 ? -1 : 1) * 1.1 * (/^rear_/.test(d.name) ? -1 : 1);
    }
    root.updateWorldMatrix(true, true);
    const { background, fog } = e.scene;
    e.scene.background = null;
    e.scene.fog = null;
    const cam = [e.camera.position.clone(), e.camera.quaternion.clone(), e.camera.fov];
    const tone = e.renderer.toneMapping;
    e.renderer.toneMapping = 0;
    const [w, h] = [480, 300];
    const c = document.createElement('canvas');
    [c.width, c.height] = [w, h];
    const g = c.getContext('2d', { willReadFrequently: true });
    const long = model.length ?? 4.6;
    let worst = { share: 0 };
    let sum = 0;
    let n = 0;
    for (const high of [0.75, 1.55, 3.4]) for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = 3.1 + (window.__long ?? long) * 0.42;
      e.camera.position.copy(new V(Math.sin(a) * r, high, Math.cos(a) * r).applyMatrix4(root.matrixWorld));
      e.camera.fov = 48;
      e.camera.updateProjectionMatrix();
      e.camera.lookAt(new V(0, 0.75, 0).applyMatrix4(root.matrixWorld));
      e.camera.updateMatrixWorld(true);
      g.clearRect(0, 0, w, h);
      wear(true);
      e.renderer.autoClear = true;
      e.renderer.render(e.scene, e.camera);
      wear(false);
      e.renderer.autoClear = false;
      e.renderer.render(e.scene, e.camera);
      e.renderer.autoClear = true;
      g.drawImage(e.renderer.domElement, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data;
      let [good, back] = [0, 0];
      for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 100) { if (d[k + 1] > 180 && d[k] < 90) good++; else if (d[k] > 180 && d[k + 1] < 90) back++; }
      const share = (1000 * back) / Math.max(1, good + back);
      sum += share;
      n++;
      if (share > worst.share) worst = { share, at: `${i * 22}deg ${high}m`, picture: e.renderer.domElement.toDataURL('image/png') };
    }
    for (const [d, y] of doors) d.rotation.y = y;
    for (const [o, v] of shown) o.visible = v;
    for (const [o, [v, m]] of kept) [o.visible, o.material] = [v, m];
    [e.scene.background, e.scene.fog, e.renderer.toneMapping] = [background, fog, tone];
    e.camera.position.copy(cam[0]);
    e.camera.quaternion.copy(cam[1]);
    e.camera.fov = cam[2];
    return { mean: +(sum / n).toFixed(1), worst: +worst.share.toFixed(1), at: worst.at, picture: worst.picture, doors: doors.length };
  };
});
const tell = (name, r, most = MOST) => {
  const ok = r.worst <= most;
  if (!ok) {
    bad++;
    if (shots && r.picture) fs.writeFileSync(`${shots}/${name.replaceAll(' ', '_')}.png`, Buffer.from(r.picture.split(',')[1], 'base64'));
  }
  delete r.picture;
  console.log(ok ? 'ok  ' : 'FAIL', name, JSON.stringify(r));
};
for (const car of CARS) {
  await page.evaluate((id) => {
    const e = window.__sawariEngine;
    const s = e.saveData;
    window.__model = e.playerModel;
    s.ownedVehicles[id] = { ...Object.values(s.ownedVehicles)[0], vehicleId: id, damage: { front: 0, rear: 0, left: 0, right: 0, windshield: 0, overallCondition: 100 } };
    const next = { ...s, selectedVehicleId: id };
    window.__sawariUi.onSaveUpdated(next);
    e.refreshPlayerAppearance(next);
  }, car);
  await page.waitForFunction((id) => window.__sawariEngine.saveData.selectedVehicleId === id && window.__sawariEngine.playerModel !== window.__model, car, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(300);
  for (const open of [false, true]) {
    const r = await page.evaluate((o) => window.__sides(window.__sawariEngine.playerModel, false, o), open);
    if (!open || r.doors) tell(`${car} ${open ? 'open' : 'shut'}`, r);
  }
}
const kinds = await page.evaluate(() => [...new Map(window.__sawariEngine.traffic.agents.filter((a) => a.model).map((a) => [a.spec.vehicleClass, a.index]))]);
for (const [kind, index] of kinds) {
  const r = await page.evaluate((i) => {
    const a = window.__sawariEngine.traffic.agents.find((q) => q.index === i);

    window.__long = a.spec.chassisLength;
    return window.__sides(a.model, false, false);
  }, index);

  if (r) tell(`traffic ${kind}`, r);
}
await browser.close();
console.log(bad ? 'Something is missing on a car.' : 'Every car is whole from every side.');
process.exit(bad ? 1 : 0);
