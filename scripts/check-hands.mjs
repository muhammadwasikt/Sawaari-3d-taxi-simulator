#!/usr/bin/env node
/**
 * Money from hand to hand, looked at in every picture of the scene: no skin of either hand goes through the notes,
 * thumb and forefinger lie on them while a hand holds them, the two hands never touch, no wrist turns further than
 * one can, and the notes come and go only down at a pocket. For the fare in the nine cars, and for a fine.
 *
 * Usage: node scripts/check-hands.mjs <url of a running build> [city] [cars] [folder for pictures]
 * Needs playwright. PARTS=fare,police runs only one of them; EVERY=4 looks at every fourth picture,
 * FIGURE=3 lets the figure with that number (0 to 5) ride.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, city = 'metro_central', cars = 'compact_hatch,classic_sedan,modern_taxi,urban_suv,city_van,utility_pickup,rubicon_4x4,gt_sport_coupe,city_tuk_tuk', shots] = process.argv;
const parts = process.env.PARTS ?? 'fare,police';
if (shots) fs.mkdirSync(shots, { recursive: true });

function look() {
  const e = window.__sawariEngine;
  const V = e.camera.position.constructor;
  const Q = e.camera.quaternion.constructor;
  const known = new Map();
  /** The points of the skin of a hand, its edges, and which of them belong to which finger. */
  const skinOf = (actor, side) => {
    let mesh;
    actor.rig.root.traverse((o) => { if (o.isSkinnedMesh && o.name !== 'person_far') mesh ??= o; });
    const key = `${mesh.uuid}${side}${mesh.skeleton.bones.at(-1).name}`;
    if (known.has(key)) return known.get(key);
    const { skinIndex: J, skinWeight: W } = mesh.geometry.attributes;
    const names = mesh.skeleton.bones.map((b) => b.name);
    const own = new Map();
    for (let i = 0; i < J.count; i++) {
      let [sum, best, name] = [0, 0, ''];
      for (let k = 0; k < 4; k++) {
        const n = names[J.getComponent(i, k)];
        const w = W.getComponent(i, k);
        if (!new RegExp(`^(hand|finger\\d\\d)_${side}$`).test(n)) continue;
        sum += w;
        if (w > best) [best, name] = [w, n];
      }
      if (sum > 0.5) own.set(i, name);
    }
    const ix = mesh.geometry.index.array;
    const edges = new Map();
    for (let i = 0; i < ix.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const [p, q] = [ix[i + a], ix[i + b]].sort((x, y) => x - y);
      if (own.has(p) && own.has(q)) edges.set(p * 65536 + q, [p, q]);
    }
    const r = { mesh, own, edges: [...edges.values()] };
    known.set(key, r);
    return r;
  };
  const pointsOf = ({ mesh, own }) => {
    // The longer update: it also tells the skin where it hangs now
    mesh.updateMatrixWorld(true);
    mesh.skeleton.update();
    const out = new Map();
    for (const i of own.keys()) out.set(i, mesh.localToWorld(mesh.getVertexPosition(i, new V())));
    return out;
  };
  /** Height of the paper over its own plane along its length: the sheet in the middle. */
  const paperOf = (note) => {
    const p = note.geometry.attributes.position;
    const steps = (p.count / 6 - 2) / 2;
    if (!Number.isInteger(steps) || steps < 4) return { long: 0.1, wide: 0.0475, at: () => 0.005 };
    const from = 2 * (steps + 1) * 2;
    const row = Array.from({ length: steps + 1 }, (_, i) => (p.getY(from + i * 2) + p.getY(from + i * 2 + 1)) / 2);
    return { long: 0.075, wide: 0.035, at: (x) => { const t = Math.max(0, Math.min(steps - 1e-6, (x / 0.15 + 0.5) * steps)); const i = Math.floor(t); return row[i] + (row[i + 1] - row[i]) * (t - i); } };
  };
  /** How far the skin of the hand is turned against that of the forearm next to it, in degrees. */
  const wrist = (actor, side) => {
    const [fore, hand] = [actor.bone(`forearm_${side}`), actor.bone(`hand_${side}`)];
    const cuff = fore.getObjectByName(`twist2_${side}`);
    const line = hand.position.clone().normalize();
    const about = (q) => { const t = 2 * Math.atan2(q.x * line.x + q.y * line.y + q.z * line.z, q.w); return Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) * 57.3; };
    const rel = (cuff ? cuff.quaternion.clone() : new Q()).invert().multiply(hand.quaternion);
    return { cuff: about(rel), all: about(hand.quaternion), bend: 2 * Math.acos(Math.min(1, Math.abs(rel.w))) * 57.3 };
  };
  window.__hands = (deal, driver, other) => {
    if (!deal.note.visible) return null;
    const { note } = deal;
    note.updateWorldMatrix(true, false);
    const paper = paperOf(note);
    const out = { through: 0, deep: 0, hold: [], twist: 0, all: 0, bend: 0, apart: null, at: note.position.y - e.carFrame.model.root.position.y };
    const clouds = [];
    for (const [actor, side] of [[driver, deal.driverHand], [other, deal.otherHand]]) {
      const skin = skinOf(actor, side);
      const world = pointsOf(skin);
      const local = new Map([...world].map(([i, p]) => [i, note.worldToLocal(p.clone())]));
      const inside = (x, z) => Math.abs(x) < paper.long && Math.abs(z) < paper.wide;
      for (const [a, b] of skin.edges) {
        const [p, q] = [local.get(a), local.get(b)];
        const [h, k] = [p.y - paper.at(p.x), q.y - paper.at(q.x)];
        if (h * k >= 0) continue;
        const t = h / (h - k);
        if (inside(p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t)) { out.through++; const d = Math.min(Math.abs(h), Math.abs(k)) * 1000; if (d > out.deep) { out.deep = d; out.where = `${skin.own.get(a)}-${skin.own.get(b)} ${((p.x + (q.x - p.x) * t) * 1000).toFixed(0)},${((p.z + (q.z - p.z) * t) * 1000).toFixed(0)}`; } }
      }
      // Nearest point of thumb and forefinger to the paper
      const near = (f) => Math.min(...[...local].filter(([i]) => skin.own.get(i).startsWith(`finger${f}`)).map(([, p]) => Math.hypot(Math.max(0, Math.abs(p.x) - paper.long), p.y - paper.at(p.x), Math.max(0, Math.abs(p.z) - paper.wide)) * 1000));
      out.hold.push([near(0), near(1)]);
      const w = wrist(actor, side);
      out.twist = Math.max(out.twist, w.cuff); out.all = Math.max(out.all, w.all); out.bend = Math.max(out.bend, w.bend);
      clouds.push([...world.values()]);
    }
    let least = 9;
    for (const p of clouds[0]) for (const q of clouds[1]) { const d = p.distanceToSquared(q); if (d < least) least = d; }
    out.apart = Math.sqrt(least) * 100;
    return out;
  };
  /** A picture from near by, of whatever is at the notes. */
  window.__near = (deal, k) => {
    const { note } = deal;
    const c = e.camera;
    const keep = [c.position.clone(), c.quaternion.clone(), c.fov, c.near];
    const car = e.carFrame;
    const s = deal.side;
    const p = note.position;
    const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
    const eye = [[-0.12 * s, 0.1, 0.36], [-0.3 * s, 0.3, 0.12], [0.02 * s, -0.12, 0.42]][k];
    c.clearViewOffset();
    c.position.set(p.x + cos * eye[0] + sin * eye[2], p.y + eye[1], p.z - sin * eye[0] + cos * eye[2]);
    c.lookAt(p.x, p.y, p.z);
    c.fov = 50; c.near = 0.05;
    c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) e.drawScene();
    const pic = e.renderer.domElement.toDataURL('image/jpeg', 0.92);
    c.position.copy(keep[0]); c.quaternion.copy(keep[1]); c.fov = keep[2]; c.near = keep[3];
    c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    return pic;
  };
}

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const failures = [];
const list = cars.split(',').flatMap((car) => parts.split(',').map((part) => [car, part]));

async function one([car, part]) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  page.on('pageerror', (e) => failures.push(`${car} ${part}: ${e.message}`));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: shots ? 'high' : 'low', trafficDensity: 0.3 });
  await page.goto(`${url}?debug=1&autostart=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
  await page.waitForTimeout(5000);
  await page.evaluate(autodrive);
  await page.evaluate((v) => {
    const ui = window.__sawariUi;
    const save = ui.saveData;
    ui.onSaveUpdated({ ...save, selectedVehicleId: v, ownedVehicles: { ...save.ownedVehicles, [v]: { ...Object.values(save.ownedVehicles)[0], id: v, paintHex: window.__sawariEngine.getVehicleSpec(v).defaultPaintHex } } });
    window.__sawariEngine.refreshPlayerAppearance(ui.saveData);
  }, car);
  await page.waitForFunction((v) => window.__sawariEngine.carFrame?.spec.id === v, car, { timeout: 60000 });
  await page.evaluate(look);
  const r = await page.evaluate(async ([part, pictures, every, which, who]) => {
    const e = window.__sawariEngine;
    Object.assign(e.settings, { timeOfDay: 'day', weather: 'clear', cameraMode: 'chase' });
    e.applyAtmosphere();
    const still = (k) => Object.assign(k, { throttle: 0, brake: 0, steer: 0, handbrake: true });
    const step = () => window.__step(false, 0, 1 / 30, still);
    const wait = (n, until) => { for (let k = 0; k < n; k++) { if (until?.()) return true; step(); } return !until; };
    const state = () => e.jobs.activeJob?.state ?? '';
    await e.spawnPlayerAtStart();
    window.__run(0.3, 0);
    const [x, z] = [e.lastPlayerX, e.lastPlayerZ];
    let scene;
    if (part === 'fare') {
      const job = e.jobs.generateOffers(e.roadGraph, x, z, 5)[which];
      if (who >= 0) job.passengerSeed = who;
      e.jobs.availableJobs = [job];
      e.acceptJob(job.id);
      for (let k = 0; who >= 0 && k < 400 && !(e.pedestrians.passengerSeed === who && e.pedestrians.passenger); k++) { step(); await new Promise((q) => setTimeout(q, 15)); }
      e.physics.resetVehicleUpright(job.pickupX, job.pickupZ, job.pickupHeadingRad);
      wait(900, () => /BOARDING/.test(state()));
      wait(900, () => state() === 'EN_ROUTE_DROPOFF');
      e.physics.resetVehicleUpright(job.dropoffX, job.dropoffZ, job.dropoffHeadingRad);
      if (!wait(1500, () => e.pedestrians.alighting)) return { none: `no scene: ${state()}` };
      scene = () => { const a = e.pedestrians.alighting; return a && [a.deal, a.driver, a.actor, a.timeline]; };
    } else {
      const h = e.getPlayerHeadingRad();
      const [px, pz] = [x + Math.sin(h) * 5 + Math.cos(h) * 1.4, z + Math.cos(h) * 5 - Math.sin(h) * 1.4];
      e.handlePedestrianAccidentResponse(e.pedestrians.casualty(px, pz, 1, 0), px, pz, x, z, h);
      if (!wait(6000, () => e.emergency.stop)) return { none: `no police: ${e.emergency.scenePlace}` };
      scene = () => { const s = e.emergency.stop; return s && [s.deal, s.driver, s.officer, s.timeline]; };
    }
    const all = [];
    const pics = [];
    let last = '';
    for (let i = 0; i < 1200 && scene(); i++) {
      step();
      const now = scene();
      if (!now) break;
      const [deal, driver, other, t] = now;
      const m = i % every === 0 ? window.__hands(deal, driver, other) : null;
      if (m) all.push({ ...m, step: t.step, k: +t.k.toFixed(2) });
      const mark = `${t.step} ${Math.floor(t.k * 3)}`;
      if (pictures && deal.note.visible && mark !== last) {
        last = mark;
        const near = [0, 1, 2].map((k) => window.__near(deal, k));
        for (let n = 0; n < 2; n++) e.drawScene();
        pics.push([mark, e.renderer.domElement.toDataURL('image/jpeg', 0.92), ...near]);
      }
      if (i % 60 === 0) await new Promise((go) => setTimeout(go, 0));
    }
    return { all, pics };
  }, [part, Boolean(shots), Number(process.env.EVERY ?? 1), Number(process.env.WHO ?? 2), Number(process.env.FIGURE ?? -1)]);
  const name = `${car} ${part}`;
  const fail = (what) => failures.push(`${name}: ${what}`);
  if (r.none) fail(r.none);
  else {
    const { all } = r;
    if (all.length < 8) fail(`the notes are seen in only ${all.length} pictures`);
    const most = (f) => all.reduce((a, b) => (f(b) > f(a) ? b : a), all[0]);
    const at = (m) => `${m.step} ${m.k}`;
    const through = all.filter((m) => m.deep > 0.25);
    if (through.length) fail(`skin through the notes in ${through.length} of ${all.length} pictures, up to ${most((m) => m.deep).deep.toFixed(1)} mm at ${at(most((m) => m.deep))}`);
    // Somebody holds them at any time
    const loose = (m) => Math.min(...m.hold.map(([a, b]) => Math.max(a, b)));
    if (loose(most(loose)) > 5) fail(`nobody holds the notes: thumb or forefinger ${loose(most(loose)).toFixed(1)} mm away at ${at(most(loose))}`);
    const both = all.filter((m) => m.hold.every(([a, b]) => Math.max(a, b) < 5));
    if (both.length < 2) fail(`both hold them in only ${both.length} pictures`);
    const close = most((m) => -m.apart);
    if (close.apart < 1) fail(`hands ${close.apart.toFixed(1)} cm from each other at ${at(close)}`);
    if (most((m) => m.twist).twist > 15) fail(`wrist wrung by ${most((m) => m.twist).twist.toFixed(0)} degrees at ${at(most((m) => m.twist))}`);
    if (most((m) => m.all).all > 80) fail(`forearm turned by ${most((m) => m.all).all.toFixed(0)} degrees at ${at(most((m) => m.all))}`);
    if (most((m) => m.bend).bend > 62) fail(`wrist bent by ${most((m) => m.bend).bend.toFixed(0)} degrees at ${at(most((m) => m.bend))}`);
    console.log(`${name}: ${all.length} pictures, through ${most((m) => m.deep).deep.toFixed(1)} mm, held within ${loose(most(loose)).toFixed(1)} mm, both ${both.length}, apart ${close.apart.toFixed(1)} cm, wrist ${most((m) => m.twist).twist.toFixed(0)}, forearm ${most((m) => m.all).all.toFixed(0)}, bend ${most((m) => m.bend).bend.toFixed(0)} (${at(most((m) => m.bend))})`);
    if (process.env.LIST) for (const m of all) console.log(`  ${at(m)}: through ${m.deep.toFixed(1)}, hold ${m.hold.flat().map((v) => v.toFixed(1))}, apart ${m.apart.toFixed(1)}, all ${m.all.toFixed(0)}, bend ${m.bend.toFixed(0)} ${m.where ?? ''}`);
    if (shots) r.pics.forEach(([mark, ...four], i) => four.forEach((d, k) => fs.writeFileSync(`${shots}/${car}-${part}-${String(i).padStart(2, '0')}-${mark.replace(' ', '')}-${'gabc'[k]}.jpg`, Buffer.from(d.split(',')[1], 'base64'))));
  }
  await page.close();
}

await Promise.all([0, 1].map(async () => {
  for (let job = list.shift(); job; job = list.shift()) await one(job).catch((e) => failures.push(`${job.join(' ')}: ${e.message.split('\n')[0]}`));
}));
await browser.close();
if (failures.length) {
  console.log(`\n${failures.length} problems\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log('\nThe money goes from hand to hand.');
