#!/usr/bin/env node
/**
 * The ambulances' rear doors must be solid: with both leaves open, at least 90 percent of the outline of each
 * leaf has to be covered by something one cannot see through, from behind and from both sides. The closed side
 * walls and the distant model are held to the same.
 *
 * Usage: node scripts/check-ambulance.mjs <url of a running build> [cities, comma separated] [folder for pictures]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,tokyo_shibuya,cairo_nile', shots] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
for (const city of cities.split(',')) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'high', trafficDensity: 0.1, timeOfDay: 'day', weather: 'clear' });
  await page.goto(`${url}?debug=1&parts=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => document.body.dataset.state === 'playing' && window.__sawariEngine?.emergency.stock.ambulance, null, { timeout: 180000 });
  const out = await page.evaluate(() => {
    const e = window.__sawariEngine;
    e.renderer.setAnimationLoop(null);
    const V = e.camera.position.constructor;
    const model = e.emergency.stock.ambulance;
    const { root } = model;
    e.scene.add(root);
    root.position.copy(e.playerModel.root.position);
    root.quaternion.copy(e.playerModel.root.quaternion);
    root.visible = model.chassisGroup.visible = true;
    e.playerModel.root.visible = false;
    if (e.driver) e.driver.rig.root.visible = false;
    e.getTargetPixelRatio = () => 1;
    const near = (on) => {
      model.chassisGroup.visible = on;
      model.farModel.visible = !on;
      for (const w of model.wheels) w.steerPivot.visible = on;
    };
    let Basic = null;
    e.scene.traverse((o) => { if (!Basic && o.isMesh && o.material?.type === 'MeshBasicMaterial') Basic = o.material.constructor; });
    const { renderer: r, camera: c } = e;
    e.drawScene();
    const [W, H] = [r.domElement.width, r.domElement.height];
    const gl = r.getContext();
    const px = new Uint8Array(W * H * 4);
    const doors = ['rear_door_l', 'rear_door_r'].map((n) => root.getObjectByName(n));
    const look = (at, to) => {
      root.updateWorldMatrix(true, true);
      c.position.copy(new V(...at).applyMatrix4(root.matrixWorld));
      c.fov = 45;
      c.updateProjectionMatrix();
      c.lookAt(new V(...to).applyMatrix4(root.matrixWorld));
      c.updateMatrixWorld(true);
    };
    /** Share of the box's outline, as one sees it, that opaque faces of `part` cover. */
    const cover = (part, min, max) => {
      const corners = [];
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
        const p = new V(x, y, z).applyMatrix4(part.matrixWorld).project(c);
        corners.push([(p.x / 2 + 0.5) * W, (p.y / 2 + 0.5) * H]);
      }
      const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      corners.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const half = (list) => list.reduce((h, p) => { while (h.length > 1 && cross(h.at(-2), h.at(-1), p) <= 0) h.pop(); h.push(p); return h; }, []).slice(0, -1);
      const hull = [...half(corners), ...half([...corners].reverse())];
      const kept = [];
      e.scene.traverse((o) => {
        if (!(o.isMesh || o.isPoints || o.isSprite || o.isLine)) return;
        let own = false;
        for (let q = o; q; q = q.parent) if (q === part) own = true;
        const m = [o.material].flat()[0];
        kept.push([o, o.material, o.layers.mask]);
        if (own && !m.transparent && m.opacity === 1) o.material = new Basic({ color: 0x00ff00, side: m.side, fog: false, toneMapped: false });
        else o.layers.set(30);
      });
      r.setRenderTarget(null);
      r.setClearColor(0, 1);
      r.clear();
      const sky = e.scene.background;
      e.scene.background = null;
      r.render(e.scene, c);
      e.scene.background = sky;
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (const [o, m, mask] of kept) { o.material = m; o.layers.mask = mask; }
      let all = 0, full = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (!hull.every((a, i) => cross(a, hull[(i + 1) % hull.length], [x + 0.5, y + 0.5]) > 0)) continue;
        all++;
        if (px[(y * W + x) * 4 + 1] > 100) full++;
      }
      return all > 60 ? Math.round((full / all) * 100) : null;
    };
    const boxOf = (part) => {
      const [min, max] = [new V(1e9, 1e9, 1e9), new V(-1e9, -1e9, -1e9)];
      part.updateWorldMatrix(true, true);
      const back = part.matrixWorld.clone().invert();
      part.traverse((o) => {
        // The panel and its panes make the outline; handles and hinges stick out of it
        if (!o.isMesh || !o.visible || o.material.name === 'trim') return;
        const p = o.geometry.getAttribute('position');
        const m = back.clone().multiply(o.matrixWorld);
        for (let i = 0; i < p.count; i++) { const v = new V(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m); min.min(v); max.max(v); }
      });
      return [min, max];
    };
    const result = {};
    const pictures = [];
    const views = { behind: [[0, 1.6, -6.5], [0, 1.4, -2]], left: [[5, 1.6, -4.6], [0, 1.4, -3]], right: [[-5, 1.6, -4.6], [0, 1.4, -3]] };
    near(true);
    for (const [open, angle] of [['shut', 0], ['open', 1.9]]) {
      doors.forEach((d) => { d.rotation.y = -Math.sign(d.position.x) * angle; });
      for (const [name, [at, to]] of Object.entries(views)) {
        look(at, to);
        doors.forEach((d, i) => { result[`${open} ${name} ${i ? 'right' : 'left'} leaf`] = cover(d, ...boxOf(d)); });
        e.drawScene();
        pictures.push([`${open}_${name}`, r.domElement.toDataURL('image/jpeg', 0.9)]);
      }
    }
    doors.forEach((d) => { d.rotation.y = 0; });
    // The wall of the ward, from the back of the cab to the rear, in a strip above the belt
    for (const far of [false, true]) {
      near(!far);
      for (const s of [1, -1]) {
        look([s * 6, 1.6, -1.2], [0, 1.6, -1.2]);
        const part = far ? model.farModel : model.chassisGroup;
        part.updateWorldMatrix(true, true);
        const lift = new V().setFromMatrixPosition(part.matrixWorld).y - root.position.y;
        result[`${far ? 'distant' : 'near'} wall ${s > 0 ? 'left' : 'right'}`] = cover(part, new V(s * 0.95, 1.3 - lift, -2.6), new V(s * 0.96, 2.1 - lift, 0.1));
      }
      look([-3, 1.7, -6], [0, 1.25, -1.2]);
      e.drawScene();
      pictures.push([far ? 'distant' : 'near', r.domElement.toDataURL('image/jpeg', 0.9)]);
    }
    return { result, pictures };
  });
  if (shots) for (const [name, data] of out.pictures) fs.writeFileSync(`${shots}/${city}_${name}.jpg`, Buffer.from(data.split(',')[1], 'base64'));
  const seen = Object.entries(out.result).filter(([, v]) => v !== null);
  const thin = seen.filter(([, v]) => v < 90);
  if (thin.length || seen.length < 10) bad++;
  console.log(thin.length || seen.length < 10 ? 'FAIL' : 'ok  ', city, `least ${Math.min(...seen.map(([, v]) => v))}% of ${seen.length} views`, thin.map((t) => t.join(' ')).join(', '));
  await page.close();
}
await browser.close();
console.log(bad ? `${bad} faults` : 'The ambulances are solid.');
process.exit(bad ? 1 : 0);
