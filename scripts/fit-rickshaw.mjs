#!/usr/bin/env node
/**
 * Makes the rickshaw of the game from the model that was built in Blender (scripts/blender/rickshaw): takes out what
 * nobody can see, thins it, gives the parts the names that src/3d/vehicleBuilder.ts looks for, and makes the simple
 * shape for traffic from the same outline.
 *
 * Usage: node scripts/fit-rickshaw.mjs <rickshaw.glb> <out-dir>      Needs the tools of build-cars.mjs and sharp (TOOLS_DIR).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { driverOf } from './cars/parts.mjs';
import { join, solid } from './cars/mesh.mjs';

const need = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'));
const sharp = need('sharp');
const { MeshoptSimplifier, MeshoptEncoder } = await import(need.resolve('meshoptimizer'));
const { Document, NodeIO, VertexLayout } = await import(need.resolve('@gltf-transform/core'));
const { EXTMeshoptCompression, KHRMeshQuantization, EXTTextureWebP } = await import(need.resolve('@gltf-transform/extensions'));
const { quantize, reorder } = await import(need.resolve('@gltf-transform/functions'));
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const [, , from, outDir] = process.argv;
const PALETTE = Object.keys(JSON.parse(fs.readFileSync(new URL('../src/3d/vehicles/trimPalette.json', import.meta.url))));
const swatch = (name) => [(PALETTE.indexOf(name) + 0.5) / PALETTE.length, 0.5];

/**
 * Bodies whose surface looks inwards are turned inside out, each connected one by itself. Open sheets, such as stickers,
 * tape and the two dishes of a rim, are turned to look away from the middle of the car, or of the wheel.
 */
function turnedOut(v, t, wheel) {
  const ids = new Map(), up = t.map((_, f) => f);
  const id = v.map((p) => { const k = p.slice(0, 3).map((c) => Math.round(c * 2e4)).join(); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); });
  const top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  // Faces belong together that share an edge and look the same way over it. Where three meet, as tyre and rim, bodies end
  const edges = new Map(), uses = new Map();
  const both = (i, j) => (i < j ? `${i}_${j}` : `${j}_${i}`);
  for (const q of t) q.forEach((i, k) => { const e = both(id[i], id[q[(k + 1) % 3]]); uses.set(e, (uses.get(e) ?? 0) + 1); });
  t.forEach((q, f) => q.forEach((i, k) => edges.set(`${id[i]}>${id[q[(k + 1) % 3]]}`, f)));
  t.forEach((q, f) => q.forEach((i, k) => { const g = edges.get(`${id[q[(k + 1) % 3]]}>${id[i]}`); if (g !== undefined && uses.get(both(id[i], id[q[(k + 1) % 3]])) === 2) up[top(f)] = top(g); }));
  const bodies = new Map();
  t.forEach((q, f) => { const k = top(f); bodies.set(k, [...(bodies.get(k) ?? []), q]); });
  let turned = 0;
  for (const list of bodies.values()) {
    const mid = [0, 0, 0];
    for (const q of list) for (const i of q) for (const k of [0, 1, 2]) mid[k] += v[i][k] / (list.length * 3);
    let volume = 0;
    for (const q of list) {
      const [a, b, c] = q.map((i) => [0, 1, 2].map((k) => v[i][k] - mid[k]));
      volume += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
    // What all faces together look at: nothing for a closed body, one side for a sheet
    const net = [0, 0, 0];
    let area = 0;
    for (const q of list) {
      const [a, b, c] = q.map((i) => new THREE.Vector3(...v[i].slice(0, 3)));
      const n = b.sub(a).cross(c.sub(a));
      area += n.length();
      n.toArray().forEach((x, k) => (net[k] += x));
    }
    if (Math.hypot(...net) > 0.35 * area) {
      const from = wheel ? [0, mid[1], mid[2]] : [0, mid[1], Math.max(-0.9, Math.min(0.7, mid[2]))];
      if (net.reduce((s, n, k) => s + n * (mid[k] - from[k]), 0) >= 0) continue;
    } else if (volume >= -1e-7) continue;
    turned++;
    // Points of its own, for a neighbour may keep its normals
    const own = new Map();
    for (const q of list) {
      q.forEach((i, k) => { if (!own.has(i)) own.set(i, v.push(v[i].map((c, n) => (n > 2 && n < 6 ? -c : c))) - 1); q[k] = own.get(i); });
      q.reverse();
    }
  }
  if (turned) console.log('turned inside out:', turned, 'of', bodies.size);
}

/** Normals anew from the faces round each point, large faces first; edges sharper than `crease` degrees stay sharp. */
function shaded({ v, t }, crease) {
  const least = Math.cos((crease * Math.PI) / 180);
  const at = (p) => p.slice(0, 3).map((c) => Math.round(c * 2e4)).join();
  const faces = t.map((q) => {
    const [a, b, c] = q.map((i) => new THREE.Vector3(...v[i].slice(0, 3)));
    const n = b.clone().sub(a).cross(c.clone().sub(a)), size = n.length();
    return { n: n.normalize(), size, angles: [a.clone(), b.clone(), c.clone()].map((p, k) => { const [x, y] = [[b, c], [c, a], [a, b]][k]; return x.clone().sub(p).angleTo(y.clone().sub(p)) || 0; }) };
  });
  const round = new Map();
  t.forEach((q, f) => q.forEach((i, k) => { const id = at(v[i]); round.set(id, [...(round.get(id) ?? []), [f, k]]); }));
  const out = { v: [], t: [] };
  t.forEach((q, f) => out.t.push(q.map((i) => {
    const n = new THREE.Vector3();
    for (const [g, k] of round.get(at(v[i]))) if (faces[g].n.dot(faces[f].n) > least) n.addScaledVector(faces[g].n, faces[g].size * faces[g].angles[k]);
    if (n.lengthSq() === 0) n.copy(faces[f].n);
    n.normalize();
    return out.v.push([...v[i].slice(0, 3), n.x, n.y, n.z, ...v[i].slice(6)]) - 1;
  })));
  return out;
}

/** Points as [x, y, z, nx, ny, nz, u, v, r, g, b]. */
const source = await new NodeIO().read(from);
const parts = new Map();
for (const node of source.getRoot().listNodes()) {
  const at = node.getTranslation();
  for (const p of node.getMesh()?.listPrimitives() ?? []) {
    const get = (name) => p.getAttribute(name);
    const [P, N, T, C] = ['POSITION', 'NORMAL', 'TEXCOORD_0', 'COLOR_0'].map(get);
    const v = Array.from({ length: P.getCount() }, (_, i) => [...P.getElement(i, []), ...N.getElement(i, []), ...(T ? T.getElement(i, []) : [0, 0]), ...(C ? C.getElement(i, []).slice(0, 3) : [1, 1, 1])]);
    const I = p.getIndices(), t = [];
    for (let i = 0; i < (I ? I.getCount() : v.length); i += 3) t.push([0, 1, 2].map((k) => (I ? I.getScalar(i + k) : i + k)));
    // Blender shows both sides of a face, the game one: wound so that it looks where its normals point
    for (const q of t) {
      const [a, b, c] = q.map((i) => v[i]);
      const e = [0, 1, 2].map((k) => b[k] - a[k]), f = [0, 1, 2].map((k) => c[k] - a[k]);
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      if (n[0] * (a[3] + b[3] + c[3]) + n[1] * (a[4] + b[4] + c[4]) + n[2] * (a[5] + b[5] + c[5]) < 0) q.reverse();
    }
    if (/^(dull|body|chrome|paint_body|canopy|sticker|flower)/.test(p.getMaterial().getName())) turnedOut(v, t, node.getName().startsWith('wheel'));
    const key = node.getName();
    if (!parts.has(key)) parts.set(key, { at, meshes: new Map() });
    parts.get(key).meshes.set(p.getMaterial().getName().replace(/\.\d+$/, ''), { v, t });
  }
  if (!node.getMesh()) parts.set(node.getName(), { at, meshes: new Map() });
}
const chassis = parts.get('chassis').meshes;
// The rear edge of the painted roof goes in under the canvas and does not stand above it
for (const p of chassis.get('paint_body').v) if (p[2] < 0.72 && p[1] > 1.6) {
  p[1] = Math.min(p[1], 1.712 - 0.092 * p[0] ** 2 - 0.022 * Math.min(1, Math.max(0, (0.66 - p[2]) / 0.06)));
}

/** Which triangles can be seen from anywhere outside: every one is held against depth pictures from all round. */
function seen(meshes, see = []) {
  const all = [...meshes].filter(([name]) => !['glass_tinted', 'lens', 'sticker', 'flower'].includes(name));
  const found = new Map([...meshes].map(([name, m]) => [name, new Uint8Array(m.t.length)]));
  const S = 760, K = S / 3.4;
  for (const up of [-0.35, 0.02, 0.22, 0.5, 0.95, 1.45]) for (let a = 0; a < (up > 1.2 ? 4 : 20); a++) {
    const yaw = (a / (up > 1.2 ? 4 : 20)) * Math.PI * 2 + 0.05;
    const d = new THREE.Vector3(Math.sin(yaw) * Math.cos(up), Math.sin(up), Math.cos(yaw) * Math.cos(up));
    const r = new THREE.Vector3(0, 1, 0).cross(d).normalize(), u = d.clone().cross(r);
    const to = (p) => [(p[0] * r.x + p[1] * r.y + p[2] * r.z) * K + S / 2, ((p[0] * u.x + (p[1] - 0.85) * u.y + p[2] * u.z)) * K + S / 2, p[0] * d.x + p[1] * d.y + p[2] * d.z];
    const depth = new Float32Array(S * S).fill(-99);
    const flat = all.map(([name, m]) => [name, m, m.v.map(to)]);
    for (const [, m, q] of flat) for (const [i, j, k] of m.t) {
      const [A, B, C] = [q[i], q[j], q[k]];
      const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
      if (Math.abs(area) < 1e-9) continue;
      for (let y = Math.max(0, Math.ceil(Math.min(A[1], B[1], C[1]))); y <= Math.min(S - 1, Math.max(A[1], B[1], C[1])); y++) for (let x = Math.max(0, Math.ceil(Math.min(A[0], B[0], C[0]))); x <= Math.min(S - 1, Math.max(A[0], B[0], C[0])); x++) {
        const w1 = ((x - A[0]) * (C[1] - A[1]) - (y - A[1]) * (C[0] - A[0])) / area, w2 = ((B[0] - A[0]) * (y - A[1]) - (B[1] - A[1]) * (x - A[0])) / area;
        if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
        const z = A[2] + w1 * (B[2] - A[2]) + w2 * (C[2] - A[2]);
        if (z > depth[y * S + x]) depth[y * S + x] = z;
      }
    }
    for (const [name, m, q] of flat) m.t.forEach((t, n) => {
      if (found.get(name)[n]) return;
      const P = t.map((i) => q[i]);
      const face = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[1][1] - P[0][1]) * (P[2][0] - P[0][0]);
      if (face <= 0) return;
      for (const [a1, b1, c1] of [[1 / 3, 1 / 3, 1 / 3], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8]]) {
        const [x, y, z] = [0, 1, 2].map((k) => P[0][k] * a1 + P[1][k] * b1 + P[2][k] * c1);
        const X = Math.round(x), Y = Math.round(y);
        if (X < 0 || Y < 0 || X >= S || Y >= S || z > depth[Y * S + X] - 0.012) { found.get(name)[n] = 1; return; }
      }
    });
  }
  for (const [name, f] of found) if (!all.some(([n]) => n === name) || see.includes(name)) f.fill(1);
  return found;
}
/** Only the points that are used. */
function pack(v, t) {
  const map = new Map(), out = { v: [], t: [] };
  for (const tri of t) out.t.push(tri.map((i) => { if (!map.has(i)) map.set(i, out.v.push(v[i]) - 1); return map.get(i); }));
  return out;
}
/** Fewer triangles, moving nothing further than `error` metres; keeps to colours and normals as well. */
function thin(mesh, error, target = 0, bend = 0.4) {
  const ids = new Map(), v = [];
  const re = mesh.v.map((p) => { const k = p.map((c, i) => (i === 6 || i === 7 ? 0 : Math.round(c * (i < 3 ? 1e4 : i < 6 ? 12 : 40)))).join(); if (!ids.has(k)) ids.set(k, v.push(p) - 1); return ids.get(k); });
  const index = new Uint32Array(mesh.t.map((t) => t.map((i) => re[i])).filter(([a, b, c]) => a !== b && b !== c && a !== c).flat());
  if (!index.length) return { v: [], t: [] };
  const pos = new Float32Array(v.flatMap((p) => p.slice(0, 3))), att = new Float32Array(v.flatMap((p) => [...p.slice(3, 6), ...p.slice(8, 11)]));
  const [res] = MeshoptSimplifier.simplifyWithAttributes(index, pos, 3, att, 6, [bend, bend, bend, 0.25, 0.25, 0.25].map((w) => w * 0.02), null, target * 3, error, ['ErrorAbsolute']);
  const t = [];
  for (let i = 0; i < res.length; i += 3) t.push([res[i], res[i + 1], res[i + 2]]);
  return pack(v, t);
}

/** The middle of the left lamp. */
const LAMP = [0, 1].map((k) => { const at = chassis.get('headlight_l').v.map((p) => p[k]); return (Math.min(...at) + Math.max(...at)) / 2; });
// The bulb is dark by day and would look like the pupil of an eye
for (const name of ['chrome', 'dull', 'body']) {
  const m = chassis.get(name);
  m.t = m.t.filter((q) => !q.every((i) => m.v[i][2] > 0.95 && Math.hypot(Math.abs(m.v[i][0]) - LAMP[0], m.v[i][1] - LAMP[1]) < 0.035));
}
// Cloth in full sun is lighter in the game than in the studio
for (const p of chassis.get('canopy').v) for (const k of [8, 9, 10]) p[k] *= 0.6;
chassis.set('canopy', shaded(chassis.get('canopy'), 48));
// The reflector is a mirror; what shines is a small disc in the middle of it
for (const [name, s] of [['headlight_l', 1], ['headlight_r', -1]]) {
  const m = chassis.get(name), all = chassis.get('chrome'), base = all.v.length, back = Math.min(...m.v.map((p) => p[2]));
  // Greyer than its ring, and darker towards the middle: without mirrors it would be a plain white disc
  all.v.push(...m.v.map((p) => { const g = 0.5 + 0.4 * Math.min(1, Math.hypot(p[0] - s * LAMP[0], p[1] - LAMP[1]) / 0.08); return [...p.slice(0, 8), g, g, g * 1.04]; }));
  all.t.push(...m.t.map((q) => q.map((i) => i + base)));
  const disc = solid(new THREE.CircleGeometry(0.03, 14), { at: [s * LAMP[0], LAMP[1], back + 0.014] });
  chassis.set(name, { v: disc.v.map((p) => [...p.slice(0, 6), 0, 0, 1, 1, 1]), t: disc.t });
}
const see = seen(chassis);
const near = new Map(), report = [];
const ERROR = { body: 0.0009, paint_body: 0.0014, dull: 0.0018, canopy: 0.0008, chrome: 0.0014, glass_tinted: 0.001 };
for (const [name, m] of chassis) {
  const out = pack(m.v, m.t.filter((_, i) => see.get(name)[i]));
  const light = ERROR[name] ? thin(out, ERROR[name]) : out;
  report.push(`${name} ${m.t.length} seen ${out.t.length} -> ${light.t.length}`);
  near.set(name, light);
}
console.log(report.join('\n'));

// ---- The simple shape: the outer skins in one layer, a few boxes for what stands inside -----------------------------------
const outer = (name, keep = () => true) => {
  const m = chassis.get(name);
  return pack(m.v, m.t.filter((t, i) => {
    if (!see.get(name)[i]) return false;
    const P = t.map((k) => m.v[k]), c = [0, 1, 2].map((k) => (P[0][k] + P[1][k] + P[2][k]) / 3), n = [3, 4, 5].map((k) => P[0][k] + P[1][k] + P[2][k]);
    const axis = [0, Math.min(1.25, Math.max(0.6, c[1])), Math.max(-0.95, Math.min(0.6, c[2]))];
    return n[0] * (c[0] - axis[0]) + n[1] * (c[1] - axis[1]) + n[2] * (c[2] - axis[2]) > 0 && keep(c);
  }));
};
const box = (w, h, d, at, turn = [0, 0, 0]) => solid(new THREE.BoxGeometry(w, h, d), { at, turn });
const POST = -0.03;
const farPaint = [thin(outer('paint_body'), 0.012, 0, 0.05)];
const farTrim = [
  ['lampDark', thin(outer('body', (c) => c[2] < 1.2), 0.012, 0, 0.05)],
  ['cabin', thin(outer('canopy'), 0.014, 0, 0.05)],
  ['farGlass', thin(chassis.get('glass_tinted'), 0.02, 0, 0.005)],
  ['blackMatte', join(box(1.12, 0.03, 1.3, [0, 0.285, 0]), box(1.1, 0.3, 0.4, [0, 0.44, -0.62]), box(0.44, 0.36, 0.38, [0, 0.49, 0.12]), box(0.42, 0.26, 0.07, [0, 0.83, -0.08]), box(1.06, 0.62, 0.02, [0, 0.66, 0.72]),
    ...[1, -1].map((s) => join(box(0.03, 1.2, 0.03, [s * 0.59, 0.89, POST]), box(0.1, 0.15, 0.03, [s * 0.705, 1.47, 0.925]))),
    solid(new THREE.CylinderGeometry(0.245, 0.245, 0.17, 10, 1, true, 0, Math.PI), { at: [0, 0.215, 1.05], turn: [0, 0, Math.PI / 2] }))],
  ['red', join(box(1.12, 0.1, 0.44, [0, 0.62, -0.6]), box(1.12, 0.46, 0.08, [0, 0.9, -0.86], [-0.14, 0, 0]))],
  ['alloyDark', join(...[0.46, 0.58].map((y) => join(box(1.3, 0.028, 0.028, [0, y, -1.41]), ...[1, -1].map((s) => box(0.028, 0.028, 0.75, [s * 0.655, y, -1.02])))))],
  ['farHeadlamp', join(...[1, -1].map((s) => solid(new THREE.CircleGeometry(0.088, 12), { at: [s * LAMP[0], LAMP[1], 1.095] })))],
  ['farTaillamp', join(...[1, -1].map((s) => solid(new THREE.PlaneGeometry(0.07, 0.17), { at: [s * 0.5, 0.75, -1.425], turn: [0, Math.PI, 0] })))],
];
const WHEELS = ['wheel_fl', 'wheel_rl', 'wheel_rr'].map((name) => { const [x, , z] = parts.get(name).at; return [name, x, z]; });
const R = parts.get('wheel_fl').at[1];
for (const [, x, z] of WHEELS) {
  farTrim.push(['rubber', solid(new THREE.CylinderGeometry(R, R, 0.13, 14), { at: [x, R, z], turn: [0, 0, Math.PI / 2] })]);
  for (const s of x ? [Math.sign(x)] : [1, -1]) farTrim.push(['steel', solid(new THREE.CircleGeometry(0.115, 12), { at: [x + s * 0.067, R, z], turn: [0, (s * Math.PI) / 2, 0] })]);
}

// ---- The file ---------------------------------------------------------------------------------------------------------------
const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('tuk_tuk');
const root = doc.createNode('tuk_tuk');
scene.addChild(root);
const LOOK = {
  body: { rough: 0.35 }, dull: { rough: 0.62 }, chrome: { rough: 0.16, metal: 1 }, canopy: { rough: 1 }, paint_body: { color: [1, 0.54, 0.01, 1], rough: 0.3 }, glass_tinted: { color: [0.02, 0.03, 0.03, 0.4], rough: 0.05 },
  lens: { color: [1, 1, 1, 0.2], rough: 0.05 }, headlight_l: { color: [0.62, 0.64, 0.67, 1], glow: [1, 0.95, 0.86], rough: 0.18, metal: 0.9 }, headlight_r: { color: [0.62, 0.64, 0.67, 1], glow: [1, 0.95, 0.86], rough: 0.18, metal: 0.9 },
  indicator_l: { color: [0.62, 0.22, 0.02, 1], glow: [1, 0.42, 0.02], rough: 0.25 }, indicator_r: { color: [0.62, 0.22, 0.02, 1], glow: [1, 0.42, 0.02], rough: 0.25 },
  taillight: { color: [0.42, 0.01, 0.012, 1], glow: [1, 0.004, 0.003], rough: 0.2 }, brakelight: { color: [0.5, 0.012, 0.014, 1], glow: [1, 0.006, 0.004], rough: 0.2 }, crack: { color: [1, 1, 1, 0.3], rough: 0.4 },
};
/** One material for all of a kind on all rickshaws; the game knows them by this name. */
const GAME = { body: 'painted_body', dull: 'painted_dull', chrome: 'painted_chrome' };
const materials = new Map();
const material = (name) => {
  if (!materials.has(name)) {
    const l = LOOK[name] ?? {};
    const m = doc.createMaterial(GAME[name] ?? name).setMetallicFactor(l.metal ?? 0).setRoughnessFactor(l.rough ?? 0.5).setBaseColorFactor(l.color ?? [1, 1, 1, 1]);
    if (l.glow) m.setEmissiveFactor(l.glow);
    if (l.color?.[3] < 1) m.setAlphaMode('BLEND');
    materials.set(name, m);
  }
  return materials.get(name);
};
doc.createExtension(EXTTextureWebP).setRequired(true);
// Both pictures side by side in one, so that they are one surface
{
  const GAP = 16, parts = [];
  for (const [name, wide] of [['sticker', 320], ['flower', 128]]) {
    const { data, info } = await sharp(new URL(`./blender/rickshaw/${name}.png`, import.meta.url).pathname).ensureAlpha().resize(wide).png().toBuffer({ resolveWithObject: true });
    parts.push({ name, input: data, left: parts.length ? parts[0].width + GAP : 0, top: 0, width: info.width, height: info.height });
  }
  const [W, H] = [parts[1].left + parts[1].width, Math.max(...parts.map((p) => p.height))];
  const picture = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0 } } }).composite(parts).webp({ quality: 82 }).toBuffer();
  material('sticker').setBaseColorTexture(doc.createTexture('sticker').setImage(picture).setMimeType('image/webp')).setAlphaMode('BLEND').setRoughnessFactor(0.4);
  const both = { v: [], t: [] };
  for (const p of parts) {
    const m = near.get(p.name);
    if (!m) throw new Error(`no ${p.name}`);
    const base = both.v.length;
    both.v.push(...m.v.map((q) => [...q.slice(0, 6), (p.left + q[6] * p.width) / W, (q[7] * p.height) / H, ...q.slice(8)]));
    both.t.push(...m.t.map((q) => q.map((i) => i + base)));
  }
  near.delete('flower');
  near.set('sticker', both);
}
const count = { near: 0, far: 0 };
const PAINTED = new Set(['body', 'dull', 'chrome', 'canopy', 'paint_body']);
function add(node, mesh, name, { uv = null, at = [0, 0, 0] } = {}) {
  if (!mesh?.t.length) return;
  const arr = (list) => new Float32Array(list.flat());
  const accessor = (type, data) => doc.createAccessor().setType(type).setArray(data).setBuffer(buffer);
  const prim = doc.createPrimitive().setMaterial(material(name)).setIndices(accessor('SCALAR', new Uint32Array(mesh.t.flat())))
    .setAttribute('POSITION', accessor('VEC3', arr(mesh.v.map((p) => [0, 1, 2].map((k) => Math.round((p[k] - at[k]) * 8192) / 8192)))))
    .setAttribute('NORMAL', accessor('VEC3', arr(mesh.v.map((p) => { const l = Math.hypot(p[3], p[4], p[5]) || 1; return [p[3] / l, p[4] / l, p[5] / l]; }))));
  if (uv || name === 'sticker') prim.setAttribute('TEXCOORD_0', accessor('VEC2', arr(mesh.v.map((p) => (uv ? uv(p) : [p[6], p[7]])))));
  if (PAINTED.has(name)) prim.setAttribute('COLOR_0', accessor('VEC3', arr(mesh.v.map((p) => p.slice(8, 11).map((c) => Math.min(1, Math.max(0, c)))))));
  const id = `${node.getName()}_${GAME[name] ?? name}`;
  node.addChild(doc.createNode(id).setMesh(doc.createMesh(id).addPrimitive(prim)));
}
const child = (parent, name, at = [0, 0, 0], turn = null) => {
  const n = doc.createNode(name).setTranslation(at);
  if (turn) n.setRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)).toArray());
  parent.addChild(n);
  return n;
};
const car = child(root, 'chassis');
for (const [name, m] of near) { add(car, m, name); count.near += m.t.length; }
const wiper = parts.get('wiper');
for (const [name, m] of wiper.meshes) { const l = thin(m, 0.001); // By this name the game takes it away where its own wipers move
  add(child(car, 'wipers_rest', [wiper.at[0], wiper.at[1], wiper.at[2] + 0.012], [-0.34, 0, 1.05]), l, name); count.near += l.t.length; }
// Steers about the column, which leans back
const bar = parts.get('steering_wheel'), LEAN = 0.42;
const straight = new THREE.Matrix4().makeRotationX(-LEAN);
for (const [name, m] of bar.meshes) {
  const l = thin(m, 0.001), p = new THREE.Vector3(), n = new THREE.Vector3();
  add(child(car, 'steering_wheel', bar.at, [LEAN, 0, 0]), { t: l.t, v: l.v.map((v) => { p.set(...v).applyMatrix4(straight); n.set(...v.slice(3, 6)).applyMatrix4(straight); return [p.x, p.y, p.z, n.x, n.y, n.z, ...v.slice(6)]; }) }, name);
  count.near += l.t.length;
}
child(car, 'plate_rear', parts.get('plate_rear').at, [0, Math.PI, 0]);
// Cracks lie on the windscreen
const pane = near.get('glass_tinted');
const screen = pack(pane.v, pane.t.filter((t) => t.every((i) => pane.v[i][2] > 0.6)));
add(child(car, 'windscreen_crack'), { t: screen.t, v: screen.v.map((p) => [p[0] + p[3] * 0.004, p[1] + p[4] * 0.004, p[2] + p[5] * 0.004, ...p.slice(3)]) }, 'crack', { uv: (p) => [0.5 + p[0] / 1.116, (p[1] - 1.12) / 0.485] });
const C = { seatY: 0.54, seats: [0.3, -0.62], wheelY: 0.958, reach: 0.28 };
const driver = child(car, 'driver');
driver.setExtras({ figure: { hip: [0, C.seatY + 0.17, C.seats[0] - 0.02], hands: [0.3, 0.965, 0.57], feet: [0.15, 0.33, 0.6], lean: 0.08, knees: 0.12 } });
const byColour = new Map();
for (const [colour, mesh] of driverOf(C, 0).driver) byColour.set(colour, [...(byColour.get(colour) ?? []), mesh]);
const trim = (node, list, name) => {
  const v = [], t = [];
  for (const [colour, mesh] of list) { const base = v.length; const s = swatch(colour); v.push(...mesh.v.map((p) => [...p.slice(0, 6), ...s])); t.push(...mesh.t.map((q) => q.map((i) => i + base))); }
  add(node, { v, t }, name, { uv: (p) => [p[6], p[7]] });
  return t.length;
};
count.near += trim(driver, [...byColour].map(([c, l]) => [c, join(...l)]), 'trim');
// One shape for all three wheels, thinner steps, the hub in it
const wheel = parts.get('wheel_fl').meshes;
const both = { v: [], t: [] };
for (const [, m] of wheel) { const base = both.v.length; both.v.push(...m.v); both.t.push(...m.t.map((q) => q.map((i) => i + base))); }
const light = thin(both, 0.0012);
for (const [name, x, z] of WHEELS) add(child(root, name, [x, R, z], x < 0 ? [0, Math.PI, 0] : null), light, 'dull');
count.near += light.t.length * 3;
const far = child(root, 'far');
for (const m of farPaint) { add(far, m, 'far_paint'); count.far += m.t.length; }
count.far += trim(far, farTrim, 'far_trim');
console.log('wheel', light.t.length, 'near', count.near, 'far', count.far, 'far paint', farPaint[0].t.length, farTrim.map(([c, m]) => `${c} ${m.t.length}`).join(', '));

await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ pattern: /^(NORMAL|COLOR_0)$/, quantizeNormal: 8, quantizeColor: 8 }));
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const io = new NodeIO().registerExtensions([KHRMeshQuantization, EXTMeshoptCompression, EXTTextureWebP]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).setVertexLayout(VertexLayout.SEPARATE);
fs.mkdirSync(outDir, { recursive: true });
for (const f of ['tuk_tuk_hd.glb', 'tuk_tuk.glb']) await io.write(path.join(outDir, f), doc);
console.log(Math.round(fs.statSync(path.join(outDir, 'tuk_tuk_hd.glb')).size / 1024), 'KB');
