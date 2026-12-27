#!/usr/bin/env node
/**
 * Weak devices do not draw what stands behind the houses. Nothing of what one can see may be missing: drives through
 * the streets, looks round in all directions, and compares each picture with the one in which everything is drawn.
 *
 * Usage: node scripts/check-insight.mjs <url> [cities] [places a city] [folder for pictures of the faults]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, cities = 'metro_central,london_thames,tokyo_shibuya,cairo_nile', places = '40', shots] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
for (const city of cities.split(',')) {
  const page = await browser.newPage({ viewport: { width: 480, height: 222 }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => { bad++; console.log('FAIL', city, e.message); });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'low', timeOfDay: 'day', weather: 'clear' });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  const r = await page.evaluate(async ([places, keep]) => {
    const e = window.__sawariEngine;
    const { renderer: g, camera: c, cityWorld: w } = e;
    g.setAnimationLoop(null);
    e.getTargetPixelRatio = () => 1;
    // The modelled parts of the streets come and go with the place; they would be mistaken for what is looked for here
    w.setStreetDetail?.(0);
    w.setStreetDetail = () => {};
    const gl = g.getContext();
    const [W, H] = [480, 222];
    const [a, b] = [new Uint8Array(W * H * 4), new Uint8Array(W * H * 4)];
    const edges = [...e.roadGraph.adjacency.values()].flat();
    const out = { pictures: 0, unknown: 0, faults: [], less: 0, shots: [] };
    const pieces = () => { let n = 0; e.cityWorld.worldGroup.traverse((o) => { if (o.isBatchedMesh) n += o._multiDrawCount; }); return n; };
    let [few, all] = [0, 0];
    for (let k = 0; k < places; k++) {
      const { path } = edges[(k * 7919) % edges.length];
      const p = path.poseAt(path.length * ((k * 0.37) % 1));
      const eye = [p.x + ((k % 5) - 2) * 1.7, k % 3 === 0 ? 1.25 : 2.95, p.z + ((k % 4) - 1.5) * 1.7];
      if (w.isInsideBuilding(eye[0], eye[2])) continue;
      c.position.set(...eye);
      w.updateStreaming(eye[0], eye[2], c, 1);
      for (let i = 0; i < 5 && !w.knows(eye[0], eye[2]); i++) await new Promise((go) => setTimeout(go, 40));
      if (!w.knows(eye[0], eye[2])) { out.unknown++; continue; }
      for (let q = 0; q < 6; q++) {
        c.position.set(...eye);
        c.fov = 62;
        c.updateProjectionMatrix();
        c.lookAt(eye[0] + Math.sin(q * 1.047 + k), eye[1] + 0.12, eye[2] + Math.cos(q * 1.047 + k));
        c.updateMatrixWorld(true);
        w.updateStreaming(eye[0], eye[2], c, 1);
        g.render(e.scene, c);
        few += pieces();
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, a);
        w.showBehind();
        g.render(e.scene, c);
        all += pieces();
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, b);
        out.pictures++;
        let n = 0;
        for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++;
        // Up to six of 106 560 pixels: a sliver of a house a kilometre off, in the haze
        if (n > 6) {
          out.faults.push([Math.round(eye[0]), Math.round(eye[2]), q, n]);
          if (keep && out.shots.length < 6) { const full = g.domElement.toDataURL('image/jpeg'); w.updateStreaming(eye[0], eye[2], c, 1); g.render(e.scene, c); out.shots.push([full, g.domElement.toDataURL('image/jpeg')]); }
        }
      }
    }
    out.less = Math.round((1 - few / all) * 100);
    return out;
  }, [Number(places), Boolean(shots)]);
  r.shots.forEach((s, i) => s.forEach((d, k) => fs.writeFileSync(`${shots}/${city}_${i}_${k ? 'less' : 'all'}.jpg`, Buffer.from(d.split(',')[1], 'base64'))));
  delete r.shots;
  const ok = r.faults.length === 0 && r.pictures > 0;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', city, `${r.pictures} pictures, ${r.less}% fewer pieces, ${r.unknown} places not known, ${r.faults.length} with something missing [x, z, direction, pixels]`, JSON.stringify(r.faults.slice(0, 12)));
  await page.close();
}
await browser.close();
console.log(bad ? 'Something one could see is missing.' : 'Only what nobody can see is left out.');
process.exit(bad ? 1 : 0);
