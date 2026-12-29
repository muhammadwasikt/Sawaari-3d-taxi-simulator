#!/usr/bin/env node
/**
 * Works out how each figure holds a few notes: the angles of its fingers, and where the notes lie in the hand.
 * Thumb above, fore and middle finger below, the other two curled; every point of the skin is kept out of the paper.
 *
 * It writes them into the files of the figures, beside the picture of each: nothing else in them is touched.
 *
 * Usage: node scripts/fit-grip.mjs <folder with the figures> [id ...]
 * Needs the same tools as build-humans.mjs, see there.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as THREE from 'three';

const need = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'));
const { NodeIO } = await import(need.resolve('@gltf-transform/core'));
const { ALL_EXTENSIONS } = await import(need.resolve('@gltf-transform/extensions'));
const { MeshoptDecoder } = await import(need.resolve('meshoptimizer'));
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

const DEG = Math.PI / 180;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** Half the length and width of a note, and half the thickness of all of them with a little air, in metres. */
const [LONG, WIDE, THICK] = [0.075, 0.035, 0.0011];
/** How far the notes reach into the hand: past the pad of the thumb, and past those of the two fingers. */
const BITE = [0.016, 0.034, 0.035];

async function figure(file) {
  const doc = await io.read(file);
  const mesh = doc.getRoot().listNodes().find((n) => n.getName() === 'person');
  const prim = mesh.getMesh().listPrimitives()[0];
  const skin = mesh.getSkin();
  const names = skin.listJoints().map((j) => j.getName());
  const at = {};
  const walk = (node, from) => { const p = from.clone().add(V(...node.getTranslation())); if (names.includes(node.getName())) at[node.getName()] = p; for (const c of node.listChildren()) walk(c, p); };
  for (const n of doc.getRoot().listScenes()[0].listChildren()) if (names.includes(n.getName())) walk(n, V());
  const inverse = names.map((_, i) => new THREE.Matrix4().fromArray(skin.getInverseBindMatrices().getElement(i, [])));
  const [P, N, J, W] = ['POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0'].map((a) => prim.getAttribute(a));
  // In the rest pose every bone is only moved, never turned
  const toRest = new THREE.Matrix4().makeTranslation(at.hips).multiply(inverse[names.indexOf('hips')]);
  const points = [];
  for (let i = 0; i < P.getCount(); i++) {
    const w = J.getElement(i, []).map((j, k) => [names[j], W.getElement(i, [])[k]]).filter(([, k]) => k > 0);
    points.push({ p: V(...P.getElement(i, [])).applyMatrix4(toRest), n: V(...N.getElement(i, [])).normalize(), w });
  }
  return { at, points };
}

/** The axes of a hand at rest: along the fingers, from the little finger to the forefinger, and out of the palm. */
function axes(at, s) {
  const ahead = at[`finger20_${s}`].clone().sub(at[`hand_${s}`]).normalize();
  const across = at[`finger10_${s}`].clone().sub(at[`finger40_${s}`]);
  across.addScaledVector(ahead, -across.dot(ahead)).normalize();
  const palm = ahead.clone().cross(across).multiplyScalar(s === 'l' ? 1 : -1);
  return { ahead, across, palm };
}

/** The turn of every bone of the fingers for a set of numbers, in degrees. */
function turns(at, s, x) {
  const { ahead, across, palm } = axes(at, s);
  const out = {};
  const q = (axis, deg) => new THREE.Quaternion().setFromAxisAngle(axis, deg * DEG);
  const bend = ahead.clone().cross(palm).normalize();
  const finger = (f, a, b, c, side) => {
    out[`finger${f}0_${s}`] = q(palm, side * (s === 'l' ? 1 : -1)).multiply(q(bend, a));
    out[`finger${f}1_${s}`] = q(bend, b);
    out[`finger${f}2_${s}`] = q(bend, c);
  };
  finger(1, ...x.slice(0, 4));
  finger(2, ...x.slice(4, 8));
  finger(3, ...x.slice(8, 11), 0);
  finger(4, ...x.slice(11, 14), 0);
  // The thumb swings over the palm, turns about its own line, and bends in two joints
  const line = at[`finger02_${s}`].clone().sub(at[`finger00_${s}`]).normalize();
  const m = s === 'l' ? 1 : -1;
  out[`finger00_${s}`] = q(across, x[14] * m).multiply(q(palm, x[15] * m)).multiply(q(line, x[16] * m));
  const pad = palm.clone().addScaledVector(across, -1).normalize();
  const hinge = line.clone().cross(pad).normalize();
  out[`finger01_${s}`] = q(hinge, x[17]);
  out[`finger02_${s}`] = q(hinge, x[18]);
  return out;
}

/** Where the bones of a hand are for these turns, relative to the hand's own joint. */
function posed(at, s, turn) {
  const m = { [`hand_${s}`]: new THREE.Matrix4() };
  for (let f = 0; f < 5; f++) for (let k = 0; k < 3; k++) {
    const [name, parent] = [`finger${f}${k}_${s}`, k ? `finger${f}${k - 1}_${s}` : `hand_${s}`];
    m[name] = m[parent].clone().multiply(new THREE.Matrix4().compose(at[name].clone().sub(at[parent]), turn[name], V(1, 1, 1)));
  }
  for (const [name, q] of Object.entries(m)) q.multiply(new THREE.Matrix4().makeTranslation(at[`hand_${s}`].clone().sub(at[name])));
  return m;
}

const START = [
  // Fore, middle, ring and little finger: three joints each, the first two also sideways
  34, 30, 8, 0, 36, 32, 10, 0, 50, 58, 30, 56, 62, 32,
  // Thumb
  0, 0, 0, 12, 14,
];
const FREE = [16, 16, 8, 3, 16, 16, 8, 3, 8, 8, 6, 8, 8, 6, 26, 26, 26, 14, 14];

function fit(fig, s) {
  const { at } = fig;
  const { ahead, across, palm } = axes(at, s);
  const root = at[`hand_${s}`];
  const own = fig.points.filter(({ w }) => w.some(([n, k]) => k > 0.25 && (n === `hand_${s}` || (n.startsWith('finger') && n.endsWith(s))))).map(({ p, n, w }) => {
    const top = w.slice().sort((a, b) => b[1] - a[1])[0][0];
    const known = w.filter(([b]) => b === `hand_${s}` || b.startsWith('finger'));
    const sum = known.reduce((a, b) => a + b[1], 0);
    return { p: p.clone().sub(root), n, w: known.map(([b, k]) => [b, k / sum]), finger: top.startsWith('finger') ? Number(top[6]) : -1, tip: top.startsWith('finger') && top[7] === '2' };
  });
  const first = new THREE.Matrix4();
  {
    // To begin with, the paper goes on along the bent forefinger
    const e = ahead.clone().multiplyScalar(0.75).addScaledVector(palm, 0.66).normalize();
    const up = ahead.clone().multiplyScalar(-0.6).addScaledVector(palm, 0.35).addScaledVector(across, 0.55);
    up.addScaledVector(e, -up.dot(e)).normalize();
    first.makeBasis(e, up, e.clone().cross(up));
  }
  const frame = (x) => {
    const r = V(x[22], x[23], x[24]).multiplyScalar(DEG);
    const q = new THREE.Quaternion().setFromAxisAngle(r.clone().normalize(), r.length()).multiply(new THREE.Quaternion().setFromRotationMatrix(first));
    return { q, o: V(x[19], x[20], x[21]).multiplyScalar(0.001) };
  };
  const [a, b] = [V(), V()];
  const measure = (x) => {
    const m = posed(at, s, turns(at, s, x));
    const { q, o } = frame(x);
    const back = q.clone().invert();
    const e = Object.fromEntries(Object.entries(m).map(([n, k]) => [n, k]));
    const best = { 0: [9, null], 1: [9, null], 2: [9, null] };
    const near = [0, 1, 2].map(() => [0, V()]);
    let inside = 0, deepest = 0;
    for (const v of own) {
      a.set(0, 0, 0); b.set(0, 0, 0);
      for (const [n, k] of v.w) { a.addScaledVector(V().copy(v.p).applyMatrix4(e[n]), k); b.addScaledVector(V().copy(v.n).transformDirection(e[n]), k); }
      a.sub(o).applyQuaternion(back); b.applyQuaternion(back);
      if (v.tip && v.finger < 3) { near[v.finger][0]++; near[v.finger][1].add(a); }
      // The paper lies from x = 0 on; y is up, to the thumb
      // The curled fingers stay clear of its corners as well
      const rim = v.finger > 2 ? 0.009 : 0.005;
      if (a.x < -rim || Math.abs(a.z) > WIDE + rim) continue;
      const up = v.finger === 0 ? 1 : -1;
      const h = a.y * up - THICK;
      if (h < 0.0002) { const d = (0.0002 - h) * 1000; inside += Math.min(d, 12) ** 2; deepest = Math.max(deepest, d); }
      if (v.tip && v.finger >= 0 && v.finger < 3 && h < best[v.finger][0]) best[v.finger] = [h, a.clone(), -b.y * up];
    }
    return { best, inside, deepest, q, o, near: near.map(([n, p]) => p.divideScalar(n)) };
  };
  const cost = (x) => {
    const { best, inside, q, near } = measure(x);
    let c = inside * 0.6;
    for (const f of [0, 1, 2]) {
      const [h, at2, facing] = best[f];
      if (!at2) { c += 300 + near[f].distanceTo(V(BITE[f], f === 0 ? 0.008 : -0.008, 0)) * 4000; continue; }
      c += ((h * 1000 - 0.5) ** 2) * 3 + Math.max(0, 0.93 - facing) ** 2 * 260;
      c += ((at2.x - BITE[f]) * 1000) ** 2 * (f === 0 ? 0.3 : 0.12);
      // The thumb over the gap between the two fingers
      const side = s === 'l' ? 1 : -1;
      c += ((at2.z - [0, 0.0085 * side * zSide, -0.0085 * side * zSide][f]) * 1000) ** 2 * 0.25;
    }
    for (let i = 0; i < START.length; i++) c += ((x[i] - START[i]) / FREE[i]) ** 2 * 0.8;
    // The notes go on where the hand points, a little towards its palm
    const e = V(1, 0, 0).applyQuaternion(q);
    c += (Math.max(0, Math.acos(e.dot(ahead)) / DEG - 40) / 5) ** 2 + (Math.asin(e.dot(across)) / DEG / 14) ** 2;
    // Joints of fingers do not bend backwards
    for (const i of [0, 1, 2, 4, 5, 6, 17, 18]) c += Math.max(0, 2 - x[i]) ** 2;
    c += Math.abs(x[0] - x[4]) * 0.02 + Math.abs(x[1] - x[5]) * 0.02;
    return c;
  };
  // The forefinger lies to the thumb's side of the hand: on which side of the paper is worked out once
  const zAxis = V(0, 0, 1).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(first));
  const zSide = Math.sign(zAxis.dot(across)) * (s === 'l' ? 1 : -1);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const step = [...FREE, 8, 8, 8, 16, 16, 16];
  let winner = null;
  for (let round = 0; round < 10; round++) {
    const m = posed(at, s, turns(at, s, START));
    const tip = at[`finger12_${s}`].clone().sub(root).applyMatrix4(m[`finger12_${s}`]);
    let x = [...START, ...tip.multiplyScalar(1000).toArray(), 0, 0, 0].map((v, i) => v + gauss() * step[i] * 0.5);
    let c = cost(x);
    let size = 0.6;
    for (let n = 0; n < 7000; n++) {
      const few = n % 3 === 0;
      const y = x.map((v, i) => v + (few && rnd() > 0.2 ? 0 : gauss() * step[i] * size));
      const d = cost(y);
      if (d < c) { x = y; c = d; size = Math.min(1, size * 1.25); } else size = Math.max(0.002, size * 0.985);
      if (size <= 0.0021 && n % 500 === 0) size = 0.1;
    }
    if (!winner || c < winner.c) winner = { x, c };
  }
  const { x, c } = winner;
  const { best, deepest, q, o } = measure(x);
  const turn = turns(at, s, x);
  const mm = [0, 1, 2].map((f) => `${(best[f][0] * 1000).toFixed(1)}mm facing ${best[f][2]?.toFixed(2)} at ${best[f][1]?.toArray().map((v) => (v * 1000).toFixed(0))}`);
  console.error(`${s}: cost ${c.toFixed(1)}, deepest ${deepest.toFixed(1)} mm, ${mm.join('; ')}\n   ${x.map((v) => v.toFixed(0)).join(' ')}`);
  const short = (list) => list.map((v) => Number(v.toFixed(4)));
  // The middle of the paper, seen from the hand
  const middle = V(LONG, 0, 0).applyQuaternion(q).add(o);
  const flat = (t) => [0, 1, 2, 3, 4].flatMap((f) => [0, 1, 2].flatMap((k) => short(t[`finger${f}${k}_${s}`].toArray())));
  // Open, for the moment before and after: the fingers a little straighter, the thumb as far off the paper as it goes with ease
  const judge = (y) => {
    // On the whole way between the two no finger may touch the paper
    const gaps = [0.2, 0.4, 0.6, 0.8, 1].map((k) => { const m = measure(x.map((v, n) => v + (y[n] - v) * k)); return [m.inside, m.best[0][0], Math.min(m.best[1][0], m.best[2][0])]; });
    const [, thumb, below] = gaps[4];
    const inside = gaps.reduce((a, g) => a + g[0], 0);
    const far = y.reduce((a, v, n) => a + (n < 19 ? ((v - x[n]) / FREE[n]) ** 2 : 0), 0);
    return { y, thumb, below, inside, score: Math.min(30, thumb * 1000) + Math.min(18, below * 1000) - inside * 5 - far * 0.8 };
  };
  let open = judge(x.map((v, n) => v + ({ 0: -8, 1: -14, 4: -8, 5: -14, 8: -8, 9: -14, 11: -8, 12: -14, 17: -8 }[n] ?? 0)));
  for (let n = 0; n < 900; n++) {
    const next = judge(open.y.map((v, k) => (k < 19 && ![3, 7].includes(k) && rnd() < 0.3 ? v + gauss() * 5 : v)));
    if (next.score > open.score) open = next;
  }
  console.error(`   open: thumb ${(open.thumb * 1000).toFixed(0)} mm above, fingers ${(open.below * 1000).toFixed(0)} mm below, inside ${open.inside.toFixed(2)}`);
  const rest = turns(at, s, [16, 24, 12, 0, 20, 28, 14, 0, 25, 32, 16, 29, 34, 18, 0, -8, -6, 6, 10, ...x.slice(19)]);
  return { rest: flat(rest), open: flat(turns(at, s, open.y)), grip: flat(turn), at: short(middle.toArray()), turn: short(q.toArray()) };
}

/** Puts the numbers into the header of a GLB; the meshes and pictures behind it stay byte for byte. */
function label(file, hands) {
  const b = fs.readFileSync(file);
  const n = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + n).toString());
  json.scenes[0].extras = { hands };
  let head = Buffer.from(JSON.stringify(json));
  head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 0x20)]);
  const out = Buffer.concat([b.subarray(0, 20), head, b.subarray(20 + n)]);
  out.writeUInt32LE(head.length, 12);
  out.writeUInt32LE(out.length, 8);
  fs.writeFileSync(file, out);
}

const [, , dir, ...only] = process.argv;
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.glb')).sort()) {
  if (only.length && !only.includes(file.replace('.glb', ''))) continue;
  console.error(file);
  const fig = await figure(path.join(dir, file));
  label(path.join(dir, file), { l: fit(fig, 'l'), r: fit(fig, 'r') });
}
