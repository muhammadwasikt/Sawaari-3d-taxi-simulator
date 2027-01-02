#!/usr/bin/env node
/**
 * Draws every picture of a drive and looks for what is there, or gone, in one or two pictures only:
 *  - parts of the picture that change and are back at once, compared with the pictures before and after;
 *  - things near the camera that are drawn, or not drawn, for so short a time.
 * During the drive the camera changes, the car gets a dent, the quality and the size of the picture change, and a
 * passenger gets in and pays.
 *
 * Usage: node scripts/check-blink.mjs <url of a running build> [folder for pictures] [only these, e.g. "lowest inside"] [seconds]
 * Needs playwright.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, shots = '', only = '', seconds = '60'] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
/** quality, view, car, time, weather */
const DRIVES = [
  ['lowest', 'inside', 'city_tuk_tuk', 'day', 'clear'],
  ['lowest', 'inside', 'compact_hatch', 'night', 'rain'],
  ['lowest', 'chase', 'city_tuk_tuk', 'night', 'clear'],
  ['lowest', 'chase', 'classic_sedan', 'day', 'rain'],
  ['low', 'inside', 'classic_sedan', 'day', 'clear'],
  ['low', 'inside', 'city_tuk_tuk', 'night', 'rain'],
  ['low', 'chase', 'compact_hatch', 'night', 'clear'],
  ['medium', 'inside', 'compact_hatch', 'day', 'rain'],
  ['medium', 'chase', 'city_tuk_tuk', 'day', 'clear'],
  ['auto', 'inside', 'compact_hatch', 'day', 'clear'],
  ['auto', 'chase', 'classic_sedan', 'night', 'clear'],
];
const wanted = DRIVES.filter((d) => only.split(' ').every((w) => !w || d.includes(w) || d.join(' ').includes(w)));
let failures = 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function drive([graphicsQuality, cameraMode, car, timeOfDay, weather]) {
  const name = [graphicsQuality, cameraMode, car, timeOfDay, weather].join(' ');
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, serviceWorkers: 'block' });
  const say = (text) => {
    failures++;
    console.log(`FAIL ${name}: ${text}`);
  };
  page.on('console', (m) => /GL_INVALID|has been removed|Shader Error|shader was not/.test(m.text()) && say(m.text().slice(0, 200)));
  page.on('pageerror', (e) => say(`page error: ${e.message}`));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality, cameraMode: 'chase', timeOfDay, weather, trafficDensity: 0.5 });
  await page.goto(`${url}?debug=1&autostart=1&city=${car === 'city_tuk_tuk' ? 'cairo_nile' : 'metro_central'}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 200000 });
  await page.evaluate(async (car) => {
    const e = window.__sawariEngine;
    if (e.saveData.selectedVehicleId === car) return;
    const s = structuredClone(e.saveData);
    s.ownedVehicles[car] = { ...Object.values(s.ownedVehicles)[0], id: car, damage: structuredClone(Object.values(s.ownedVehicles)[0].damage) };
    const before = e.playerModel;
    s.selectedVehicleId = car;
    // The page keeps the save, and hands it to the game again with every ride
    window.__sawariUi.onSaveUpdated(s);
    e.refreshPlayerAppearance(s);
    for (let i = 0; i < 200 && e.playerModel === before; i++) await new Promise((go) => setTimeout(go, 200));
  }, car);
  await page.evaluate(autodrive);
  const found = await page.evaluate(async ([view, seconds, auto, keep]) => {
    const e = window.__sawariEngine;
    const [W, H, B] = [240, 135, 15];
    const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const g = canvas.getContext('2d', { willReadFrequently: true });
    const look = () => {
      g.drawImage(e.renderer.domElement, 0, 0, W, H);
      return g.getImageData(0, 0, W, H).data;
    };
    /** Whatever the camera itself draws, by name, with its size in the picture. */
    const names = new Map();
    const nameOf = (o) => {
      if (names.has(o)) return names.get(o);
      const path = [];
      for (let p = o; p && p !== e.scene; p = p.parent) path.unshift(p.name || p.type);
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      names.set(o, `${path.slice(-3).join('/')}:${m?.name || m?.type || ''}#${o.id}`);
      return names.get(o);
    };
    let drawn = new Map();
    const box = e.camera.position.clone();
    const things = () => {
      drawn = new Map();
      const visit = (o) => {
        if (!o.visible) return;
        if ((o.isMesh || o.isSprite || o.isPoints) && o.layers.test(e.camera.layers) && (!Array.isArray(o.material) ? o.material.visible : true)) {
          if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
          const r = (o.geometry.boundingSphere?.radius ?? 1) * o.matrixWorld.getMaxScaleOnAxis();
          const d = box.copy(o.geometry.boundingSphere?.center ?? box.set(0, 0, 0)).applyMatrix4(o.matrixWorld).distanceTo(e.camera.position);
          if (d < 14 && r > 0.05) drawn.set(o, o.isInstancedMesh ? Math.min(1, o.count) : 1);
        }
        for (const c of o.children) visit(c);
      };
      visit(e.scene);
      return drawn;
    };
    const rest = () => new Promise((go) => setTimeout(go, 0));
    const last = [];
    const out = { patches: [], things: [], drawn: 0 };
    const note = [];
    const block = (d, x, y) => {
      let [r, gr, b] = [0, 0, 0];
      for (let j = y; j < y + B; j++) for (let i = x; i < x + B; i++) {
        const k = (j * W + i) * 4;
        r += d[k];
        gr += d[k + 1];
        b += d[k + 2];
      }
      return [r / B / B, gr / B / B, b / B / B];
    };
    const blocks = (d) => {
      const all = [];
      for (let y = 0; y < H; y += B) for (let x = 0; x < W; x += B) all.push(block(d, x, y));
      return all;
    };
    const far = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
    const picture = async (pace) => {
      window.__step(true, pace);
      out.drawn++;
      const shot = { n: out.drawn, cells: blocks(look()), things: new Set(things().keys()), url: keep ? e.renderer.domElement.toDataURL('image/jpeg', 0.8) : '', what: note.splice(0).join(', '), v: e.speedKmh, view: document.body.dataset.view, scene: e.sceneBusy };
      last.push(shot);
      if (last.length > 4) last.shift();
      for (const gap of [1, 2]) {
        if (last.length < gap + 2) continue;
        const [a, c] = [last.at(-gap - 2), last.at(-1)];
        const mid = last.slice(-gap - 1, -1);
        if (a.view !== c.view) continue;
        const bad = [];
        a.cells.forEach((p, k) => {
          const away = Math.min(...mid.map((m) => Math.min(far(m.cells[k], p), far(m.cells[k], c.cells[k]))));
          if (away > 22 && far(p, c.cells[k]) < away * 0.3) bad.push(Math.round(away));
        });
        if (bad.length >= 3) out.patches.push({ n: c.n, gap, blocks: bad.length, most: Math.max(...bad), v: Math.round(c.v), scene: c.scene, what: last.map((l) => l.what).filter(Boolean).join(', '), film: last.slice(-gap - 2).map((l) => l.url) });
        const moved = new Set();
        for (const o of mid[0].things) if (!a.things.has(o) && !c.things.has(o) && mid.every((m) => m.things.has(o))) moved.add(`+${nameOf(o)}`);
        for (const o of a.things) if (c.things.has(o) && mid.every((m) => !m.things.has(o))) moved.add(`-${nameOf(o)}`);
        if (moved.size) out.things.push({ n: c.n, gap, moved: [...moved].slice(0, 6), count: moved.size, what: last.map((l) => l.what).filter(Boolean).join(', '), film: last.slice(-gap - 2).map((l) => l.url) });
      }
      await rest();
    };
    const pictures = async (s, pace) => {
      for (let i = 0; i < s * 30; i++) await picture(pace);
    };
    const run = async (s, pace, until) => {
      for (let i = 0; i < s * 30; i++) {
        window.__step(false, pace);
        if (i % 10 === 0) await rest();
        if (until?.()) return true;
      }
      return false;
    };
    const say = (what) => note.push(what);
    const camera = (mode) => {
      say(mode);
      e.settings.cameraMode = mode;
    };
    const part = seconds / 60;
    await pictures(3 * part, 11);
    if (view === 'inside') {
      camera('inside');
      for (let i = 0; i < 200 && document.body.dataset.view !== 'inside'; i++) {
        await picture(11);
        await new Promise((go) => setTimeout(go, 100));
      }
    }
    last.length = 0;
    e.acceptDispatchOffer();
    await pictures(14 * part, 11);
    // There and back: what was joined or hidden for one view has to be there in the other
    camera(view === 'inside' ? 'chase' : 'inside');
    await pictures(4 * part, 11);
    camera(view);
    await pictures(4 * part, 11);
    say('dent');
    const own = e.saveData.ownedVehicles[e.saveData.selectedVehicleId];
    own.damage = { ...own.damage, front: 42, left: 30, overallCondition: 70 };
    e.refreshPlayerAppearance(e.saveData);
    await pictures(5 * part, 11);
    if (auto) {
      const from = e.adaptive.index;
      for (const step of [from - 1, from - 2, 2, 0, 1, 4, 5, 6]) {
        if (step < 0) continue;
        say(`step ${step}`);
        e.adaptive.index = step;
        e.applyQualityToRenderer();
        e.applyAtmosphere();
        await pictures(1.5 * part, 11);
      }
    } else {
      const ratio = e.getTargetPixelRatio;
      for (const k of [0.7, 1.2]) {
        say(`ratio ${k}`);
        e.getTargetPixelRatio = () => k;
        await pictures(part, 11);
      }
      e.getTargetPixelRatio = ratio;
      await pictures(part, 11);
    }
    // The passenger gets in, and pays at the end
    const at = (x, z) => Math.hypot(x - e.lastPlayerX, z - e.lastPlayerZ);
    const near = () => { const j = e.jobs.activeJob; return !j || (j.state === 'EN_ROUTE_PICKUP' ? at(j.pickupX, j.pickupZ) : at(j.dropoffX, j.dropoffZ)) < 16; };
    if (!e.jobs.activeJob) e.acceptDispatchOffer();
    const reached = [];
    for (const leg of ['pickup', 'dropoff']) {
      if (!(await run(150, 13, near)) || !e.jobs.activeJob) break;
      last.length = 0;
      say(leg);
      await pictures(3 * part, 7);
      let was = false;
      for (let i = 0; i < 26 * 30 * part; i++) {
        await picture(7);
        if (e.sceneBusy) was = true;
        if (was && !e.sceneBusy) break;
      }
      if (was) reached.push(leg);
      await pictures(2 * part, 11);
    }
    return { ...out, reached, car: e.saveData.selectedVehicleId };
  }, [cameraMode, Number(seconds), graphicsQuality === 'auto', Boolean(shots)]);
  if (found.car !== car) say(`this was the ${found.car}`);
  console.log(`${name}: ${found.drawn} pictures, ${found.patches.length} patches and ${found.things.length} things blink; seen: ${found.reached.join(', ') || 'no stop'}`);
  const file = `${name.replaceAll(' ', '-')}`;
  for (const [kind, list] of Object.entries({ patch: found.patches, thing: found.things })) list.slice(0, 40).forEach((f, i) => {
    failures++;
    console.log(`  ${kind} ${i}: picture ${f.n}, for ${f.gap}${kind === 'patch' ? `, ${f.blocks} fields by up to ${f.most}, ${f.v} km/h${f.scene ? ', scene' : ''}` : `, ${f.count}: ${f.moved.join(' ')}`}${f.what ? ` (${f.what})` : ''}`);
    if (shots) f.film.forEach((u, k) => fs.writeFileSync(`${shots}/${file}-${kind}${i}-${k}.jpg`, Buffer.from(u.split(',')[1], 'base64')));
  });
  await page.close();
}

const jobs = [...wanted];
await Promise.all([0, 1, 2].map(async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await drive(job).catch((err) => {
    failures++;
    console.log(`FAIL ${job.join(' ')}: ${err.message.slice(0, 300)}`);
  });
}));
await browser.close();
console.log(failures ? `\n${failures} to look at` : '\nNothing blinks.');
process.exit(failures ? 1 : 0);
