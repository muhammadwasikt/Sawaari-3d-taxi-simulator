#!/usr/bin/env node
/**
 * Floods the map from the taxi's start as water would run round the walls: nobody may reach
 * the rim of the map, or open water. Then stands the car on pavements in every city and
 * looks whether the camera is in a wall.
 *
 * Usage: node scripts/check-map.mjs <url of a running build>. Needs playwright.
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2].replace(/\/?$/, '/');
let bad = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
await Promise.all(['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile'].map(async (city) => {
 const p = await browser.newPage({ viewport: { width: 400, height: 225 }, serviceWorkers: 'block' });
 p.on('pageerror', (e) => { console.log(city, 'PAGE ERROR', e.message); bad++; });
 await p.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
 await p.addInitScript(pretendGpu, { graphicsQuality: 'low', trafficDensity: 0 });
 await p.goto(`${url}?debug=1&autostart=1&city=${city}`);
 await p.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 110000 });
 await p.waitForTimeout(2000);
 await p.evaluate(autodrive);
 const r = await p.evaluate(() => { const e = __sawariEngine; const w = e.cityWorld; // flood 1 m cells, blocked where a trimesh or cylinder wall lies between
  const H = 640, N = H * 2; const wall = new Uint8Array(N * N); const seg = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L * 3) + 1; for (let i = 0; i <= n; i++) { const x = Math.floor(ax + (bx - ax) * i / n + H), z = Math.floor(az + (bz - az) * i / n + H); if (x >= 0 && z >= 0 && x < N && z < N) wall[z * N + x] = 1; } };
  for (const c of w.staticColliders) if (c.kind === 'trimesh') { const v = c.vertices, ix = c.indices; for (let i = 0; i < ix.length; i += 3) { const y = [ix[i], ix[i + 1], ix[i + 2]].map((k) => v[k * 3 + 1]); if (Math.max(...y) < 1) continue; for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) seg(v[ix[i + a] * 3], v[ix[i + a] * 3 + 2], v[ix[i + b] * 3], v[ix[i + b] * 3 + 2]); } }
  for (const c of w.staticColliders) if (c.kind === 'box') { const [x, z] = [Math.cos(c.rotY ?? 0) * c.hx, -Math.sin(c.rotY ?? 0) * c.hx]; seg(c.x - x, c.z - z, c.x + x, c.z + z); }
  const seen = new Uint8Array(N * N); const q = []; const sp = e.playerModel.root.position; q.push(Math.floor(sp.z + H) * N + Math.floor(sp.x + H)); seen[q[0]] = 1; while (q.length) { const k = q.pop(), x = k % N, z = (k / N) | 0; for (const [a, b] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]) { if (a < 0 || b < 0 || a >= N || b >= N) continue; const m = b * N + a; if (seen[m] || wall[m]) continue; seen[m] = 1; q.push(m); } }
  let rim = 0, area = 0; for (let i = 0; i < N; i++) rim += seen[i] + seen[(N - 1) * N + i] + seen[i * N] + seen[i * N + N - 1]; for (const s of seen) area += s; window.__seen = seen; return { rim, areaHa: Math.round(area / 1e4) }; });
 // water polygons from the file
 const file = await (await fetch(`${url}assets/cities/${city}.json`)).json(); const pts = []; if (process.argv[3]) console.log(JSON.stringify(await p.evaluate(() => { const N = 1280, H = 640; const o = []; for (let i = 0; i < N; i += 20) { if (__seen[i]) o.push(['n', i - H]); if (__seen[(N - 1) * N + i]) o.push(['s', i - H]); if (__seen[i * N]) o.push(['w', i - H]); if (__seen[i * N + N - 1]) o.push(['e', i - H]); } return o.length; }))); for (const t of file.tiles) for (const poly of t.w ?? []) { const ring = poly[0].map((v) => v / 10); const xs = [], zs = []; for (let i = 0; i < ring.length; i += 2) { xs.push(ring[i]); zs.push(ring[i + 1]); } const inr = (x, z) => { let c = false; for (const rg of poly) { const R = rg.map((v) => v / 10); for (let i = 0, j = R.length - 2; i < R.length; j = i, i += 2) if ((R[i + 1] > z) !== (R[j + 1] > z) && x < ((R[j] - R[i]) * (z - R[i + 1])) / (R[j + 1] - R[i + 1]) + R[i]) c = !c; } return c; }; for (let x = Math.min(...xs) + 3; x < Math.max(...xs) - 2; x += 5) for (let z = Math.min(...zs) + 3; z < Math.max(...zs) - 2; z += 5) if (inr(x, z)) pts.push([Math.round(x), Math.round(z)]); }
 const wet = await p.evaluate((pts) => { const N = 1280, H = 640; const bad = pts.filter(([x, z]) => __seen[(z + H) * N + x + H]); return { points: pts.length, reachable: bad.length, first: bad.slice(0, 5) }; }, pts); 
 const camera = await p.evaluate(() => {
   const e = window.__sawariEngine;
   const inside = e.cityWorld.isInsideBuilding;
   const out = { places: 0, wall: 0, under: 0 };
   const paths = [...e.roadGraph.paths.values()].filter((q) => q.length > 30);
   for (let i = 0; out.places < 60 && i < paths.length * 3; i++) {
     const a = paths[(i * 7) % paths.length].poseAt(12 + (i % 5) * 4);
     const h = Math.atan2(a.dirX, a.dirZ);
     for (const side of [1, -1]) {
       // Out from the street until a house is a car's width away
       let d = 2;
       while (d < 16 && !inside(a.x + Math.cos(h) * side * (d + 1.6), a.z - Math.sin(h) * side * (d + 1.6))) d += 0.5;
       const [cx, cz] = [a.x + Math.cos(h) * side * d, a.z - Math.sin(h) * side * d];
       if (d >= 16 || [[0, 0], [1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4]].some(([x, z]) => inside(cx + x, cz + z))) continue;
       e.physics.resetVehicleUpright(a.x + Math.cos(h) * side * d, a.z - Math.sin(h) * side * d, h + (i % 4) * 0.8);
       for (let k = 0; k < 45; k++) window.__step(false);
       const c = e.camera.position;
       out.places++;
       if (inside(c.x, c.z)) out.wall++;
       else if (c.y > 2.3 && c.y < 4.2 && [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]].some(([x, z]) => inside(c.x + x, c.z + z))) out.under++;
     }
   }
   return out;
 });
 const ok = camera.places > 20 && r.rim === 0 && wet.reachable === 0 && camera.wall === 0 && camera.under <= 2;
 if (!ok) bad++;
 console.log(`${ok ? 'ok  ' : 'BAD '} ${city}: rim reached at ${r.rim} metres, water at ${wet.reachable} of ${wet.points} points, camera in a wall ${camera.wall} and under an awning ${camera.under} of ${camera.places} places`);
 await p.close();
}));
await browser.close();
process.exit(bad ? 1 : 0);
