#!/usr/bin/env node
/**
 * Builds the people of the sharper picture (`?look=hd`) from the Microsoft Rocketbox avatars (MIT licence,
 * copyright 2020 Microsoft; the notice is on the credits page).
 *
 * No figure keeps its face: the shape and the skin of every face are blended with those of a second one, led
 * by the skin that hangs on each facial joint, and hair, brows and skin are given other colours.
 *
 * Usage: node scripts/build-figures.mjs <folder with <Name>/<Name>.fbx and its .tga pictures> <out-dir> [id ...]
 * Needs the same tools as build-humans.mjs, see there.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { BONE_ID, writePerson } from './people/writer.mjs';

const need = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'));
const sharp = need('sharp');
const [, , srcDir, outDir, ...only] = process.argv;

/** `cell` is the edge of the head and body pictures; `skin`, `hair` and `cloth` change colours. */
const FIGURES = [
  { id: 'man_a', body: 'Male_Adult_08', face: 'Male_Adult_20', blend: 0.5, cell: 1024, skin: [0.95, 0.9, 0.86] },
  { id: 'woman_a', body: 'Female_Adult_09', face: 'Female_Adult_07', blend: 0.5, cell: 1024, skin: [0.97, 0.92, 0.88] },
  { id: 'man_b', body: 'Male_Adult_12', face: 'Male_Adult_04', blend: 0.5, cell: 512, skin: [1.04, 1, 0.97] },
  { id: 'woman_b', body: 'Female_Adult_07', face: 'Female_Adult_02', blend: 0.55, cell: 512, skin: [0.92, 0.85, 0.79] },
  { id: 'man_c', body: 'Male_Adult_02', face: 'Male_Adult_01', blend: 0.55, cell: 512, skin: [0.9, 0.82, 0.75] },
  { id: 'woman_c', body: 'Female_Adult_01', face: 'Female_Adult_13', blend: 0.5, cell: 512, skin: [0.98, 0.95, 0.92] },
  // People on duty: plain adults in dyed clothes, so no real force or service is shown
  { id: 'officer', body: 'Male_Adult_11', face: 'Male_Adult_16', blend: 0.5, cell: 512, skin: [0.95, 0.9, 0.85], dye: { hem: 0.94, top: [44, 62, 104], bottom: [26, 30, 44] } },
  { id: 'medic', body: 'Female_Adult_07', face: 'Female_Adult_13', blend: 0.55, cell: 512, skin: [0.98, 0.94, 0.9], dye: { hem: 0.88, top: [196, 206, 40], bottom: [26, 66, 54], bands: true } },
  { id: 'medic_b', body: 'Male_Adult_20', face: 'Male_Adult_04', blend: 0.45, cell: 512, skin: [0.8, 0.68, 0.6], dye: { hem: 0.93, top: [196, 206, 40], bottom: [26, 66, 54], bands: true } },
];

// FBXLoader asks for pictures through the page; there is none here and none is wanted
globalThis.window ??= globalThis;
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {} }) };

const BIP = /^Bip01_/;
function boneOf(name) {
  const n = name.replace(BIP, '');
  const s = n.startsWith('R_') ? 'r' : 'l';
  if (/^(Bip01|Pelvis)$/.test(n)) return 'hips';
  if (n === 'Spine') return 'spine';
  if (/^Spine[12]$/.test(n)) return 'chest';
  if (n === 'Neck') return 'neck';
  if (/Clavicle/.test(n)) return `clavicle_${s}`;
  if (/UpperArm/.test(n)) return `arm_${s}`;
  if (/Forearm/.test(n)) return `forearm_${s}`;
  // Bip01_L_Finger2 is the first bone of the middle finger, Finger21 the second
  const finger = /Finger(\d)(\d?)$/.exec(n);
  if (finger) return `finger${finger[1]}${finger[2] || 0}_${s}`;
  if (/Hand|Finger/.test(n)) return `hand_${s}`;
  if (/Thigh/.test(n)) return `thigh_${s}`;
  if (/Calf/.test(n)) return `shin_${s}`;
  if (/Foot/.test(n)) return `foot_${s}`;
  if (/Toe/.test(n)) return `toe_${s}`;
  return 'head';
}

/** Uncompressed 24 or 32 bit TGA, top row first, as RGBA. */
function tga(file) {
  const b = fs.readFileSync(file);
  const [type, w, h, bits, flags] = [b[2], b.readUInt16LE(12), b.readUInt16LE(14), b[16], b[17]];
  if (type !== 2 || (bits !== 24 && bits !== 32)) throw new Error(`${file}: type ${type}, ${bits} bit`);
  const n = bits / 8;
  const start = 18 + b[0];
  if (b.length < start + w * h * n) throw new Error(`${file}: too short`);
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = start + (flags & 32 ? y : h - 1 - y) * w * n;
    for (let x = 0; x < w; x++) {
      const [i, o] = [from + x * n, (y * w + x) * 4];
      data[o] = b[i + 2]; data[o + 1] = b[i + 1]; data[o + 2] = b[i]; data[o + 3] = n === 4 ? b[i + 3] : 255;
    }
  }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } });
}

const loaded = new Map();
async function avatar(name) {
  if (loaded.has(name)) return loaded.get(name);
  const dir = path.join(srcDir, name);
  const b = fs.readFileSync(path.join(dir, `${name}.fbx`));
  const root = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '');
  root.updateMatrixWorld(true);
  let mesh;
  root.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
  const at = Object.fromEntries(mesh.skeleton.bones.map((o) => [o.name.replace(BIP, ''), o.getWorldPosition(new THREE.Vector3()).multiplyScalar(0.01)]));
  const g = mesh.geometry;
  const [P, U, J, W] = [g.attributes.position, g.attributes.uv, g.attributes.skinIndex, g.attributes.skinWeight];
  const parts = new Array(P.count);
  const names = [].concat(mesh.material).map((m) => m.name.split('_').at(-1));
  for (const q of g.groups) parts.fill(names[q.materialIndex], q.start, q.start + q.count);
  const v = new THREE.Vector3();
  const position = [];
  for (let i = 0; i < P.count; i++) position.push(v.fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld).multiplyScalar(0.01).clone());
  const picture = (part) => {
    const file = fs.readdirSync(dir).find((f) => f.endsWith(`_${part}_color.tga`));
    return file ? tga(path.join(dir, file)) : null;
  };
  // The joints of the face lie at the same place in every avatar; the skin that hangs on them does not
  const marks = {};
  for (const n of FACE) {
    const all = [];
    for (let i = 0; i < P.count; i++) if (parts[i] === 'head') for (let k = 0; k < 4; k++) if (mesh.skeleton.bones[J.getComponent(i, k)].name === `Bip01_${n}`) all.push([W.getComponent(i, k), position[i]]);
    const most = Math.max(...all.map(([w]) => w));
    let sum = 0;
    marks[n] = new THREE.Vector3();
    for (const [w, p] of all) if (w > most * 0.6) { marks[n].addScaledVector(p, w); sum += w; }
    if (sum > 0) marks[n].divideScalar(sum);
    else marks[n] = null;
  }
  const a = { name, at, marks, position, parts, picture, uv: (i) => [U.getX(i), 1 - U.getY(i)], weights: (i) => [0, 1, 2, 3].map((k) => [mesh.skeleton.bones[J.getComponent(i, k)].name, W.getComponent(i, k)]) };
  loaded.set(name, a);
  return a;
}

const FACE = ['MBottomLip', 'LMouthBottom', 'RMouthBottom', 'LEye', 'REye', 'RMasseter', 'LMasseter', 'MUpperLip', 'LEyeBlinkBottom', 'RCaninus', 'REyeBlinkBottom', 'LCaninus', 'LUpperlip', 'RUpperlip', 'RMouthCorner', 'REyeBlinkTop', 'LCheek', 'RCheek', 'LMouthCorner', 'LEyeBlinkTop', 'RInnerEyebrow', 'LInnerEyebrow', 'ROuterEyebrow', 'MNose', 'LOuterEyebrow', 'MMiddleEyebrow'];

/** Smooth movement of space that takes every `from` to its `to`. */
function warp(from, to) {
  const n = from.length;
  const k = (d) => Math.exp(-((d / 0.045) ** 2));
  const A = from.map((p, i) => [...from.map((q, j) => k(p.distanceTo(q)) + (i === j ? 0.02 : 0)), ...to[i].clone().sub(p).toArray()]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[best][c])) best = r;
    [A[c], A[best]] = [A[best], A[c]];
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = A[r][c] / A[c][c];
      if (f) for (let q = c; q < n + 3; q++) A[r][q] -= f * A[c][q];
    }
  }
  const w = A.map((row, i) => new THREE.Vector3(row[n] / row[i], row[n + 1] / row[i], row[n + 2] / row[i]));
  return (p) => {
    const out = p.clone();
    from.forEach((q, i) => out.addScaledVector(w[i], k(p.distanceTo(q))));
    return out;
  };
}

/** Fills triangles of points [x, y] in a picture; `each(x, y, a, b, c)` gets the shares of the three corners. */
function fill(size, [A, B, C], each) {
  const area = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
  if (Math.abs(area) < 1e-9) return;
  const [x0, x1] = [Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), Math.min(size - 1, Math.ceil(Math.max(A[0], B[0], C[0])))];
  const [y0, y1] = [Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), Math.min(size - 1, Math.ceil(Math.max(A[1], B[1], C[1])))];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const b = ((x + 0.5 - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (y + 0.5 - A[1])) / area;
    const c = ((B[0] - A[0]) * (y + 0.5 - A[1]) - (x + 0.5 - A[0]) * (B[1] - A[1])) / area;
    if (b >= -0.02 && c >= -0.02 && b + c <= 1.02) each(x, y, 1 - b - c, b, c);
  }
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The head picture of `a` with the face of `b` mixed into it, and `a`'s points moved towards `b`'s face. */
async function mixFaces(a, b, share, size, skin) {
  const known = FACE.filter((n) => a.marks[n] && b.marks[n]);
  const mark = (q) => known.map((n) => q.marks[n].clone().sub(q.marks.MNose));
  const [ma, mb] = [mark(a), mark(b)];
  const toB = warp(ma, mb);
  const toMix = warp(ma, ma.map((p, i) => p.clone().lerp(mb[i], share)));
  const read = async (q) => (await q.picture('head').resize(size, size).removeAlpha().raw().toBuffer());
  const [pa, pb] = [await read(a), await read(b)];
  // What of b's picture one sees from the front, at 0.25 mm
  const N = 1200, M = 0.00025;
  const depth = new Float32Array(N * N).fill(-9), seen = new Float32Array(N * N * 2);
  const heads = (q) => q.parts.flatMap((p, i) => (p === 'head' && i % 3 === 0 ? [i] : []));
  for (const i of heads(b)) {
    const p = [0, 1, 2].map((k) => b.position[i + k].clone().sub(b.marks.MNose));
    const uv = [0, 1, 2].map((k) => b.uv(i + k));
    fill(N, p.map((v) => [v.x / M + N / 2, v.y / M + N / 2]), (x, y, u, v, w) => {
      const z = p[0].z * u + p[1].z * v + p[2].z * w;
      if (z <= depth[y * N + x]) return;
      depth[y * N + x] = z;
      seen.set([uv[0][0] * u + uv[1][0] * v + uv[2][0] * w, uv[0][1] * u + uv[1][1] * v + uv[2][1] * w], (y * N + x) * 2);
    });
  }
  const eyes = ma[known.indexOf('LEyeBlinkTop')].clone().add(ma[known.indexOf('REyeBlinkTop')]).multiplyScalar(0.5);
  const jaw = ma[known.indexOf('MBottomLip')];
  const out = Buffer.from(pa);
  const weight = new Float32Array(size * size), other = new Float32Array(size * size * 3);
  for (const i of heads(a)) {
    const p = [0, 1, 2].map((k) => a.position[i + k].clone().sub(a.marks.MNose));
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize();
    if (n.z < 0.12) continue;
    fill(size, [0, 1, 2].map((k) => a.uv(i + k).map((c) => c * size)), (x, y, u, v, w) => {
      const at = p[0].clone().multiplyScalar(u).addScaledVector(p[1], v).addScaledVector(p[2], w);
      const m = (1 - smooth(0.044, 0.062, Math.abs(at.x))) * (1 - smooth(eyes.y + 0.03, eyes.y + 0.045, at.y)) * smooth(jaw.y - 0.05, jaw.y - 0.028, at.y) * smooth(0.12, 0.42, n.z) * smooth(-0.075, -0.05, at.z);
      if (m <= 0) return;
      const q = toB(at);
      const [bx, by] = [Math.round(q.x / M + N / 2), Math.round(q.y / M + N / 2)];
      if (bx < 0 || by < 0 || bx >= N || by >= N || Math.abs(depth[by * N + bx] - q.z) > 0.02) return;
      const [su, sv] = [seen[(by * N + bx) * 2] * size - 0.5, seen[(by * N + bx) * 2 + 1] * size - 0.5];
      const [x0, y0] = [Math.floor(su), Math.floor(sv)];
      const id = y * size + x;
      weight[id] = m;
      for (let c = 0; c < 3; c++) {
        const s = (dx, dy) => pb[(Math.min(size - 1, Math.max(0, y0 + dy)) * size + Math.min(size - 1, Math.max(0, x0 + dx))) * 3 + c];
        const [fx, fy] = [su - x0, sv - y0];
        other[id * 3 + c] = (s(0, 0) * (1 - fx) + s(1, 0) * fx) * (1 - fy) + (s(0, 1) * (1 - fx) + s(1, 1) * fx) * fy;
      }
    });
  }
  // b's skin takes a's tone before they are mixed
  const mean = [0, 1, 2].map((c) => { let [sa, sb, n] = [0, 0, 0]; for (let i = 0; i < size * size; i++) if (weight[i] > 0.6) { sa += pa[i * 3 + c]; sb += other[i * 3 + c]; n++; } return sa / Math.max(1, sb); });
  let used = 0;
  for (let i = 0; i < size * size; i++) if (weight[i] > 0) {
    used++;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.min(255, pa[i * 3 + c] * (1 - weight[i] * share) + other[i * 3 + c] * mean[c] * weight[i] * share);
  }
  for (let i = 0; i < size * size * 3; i++) out[i] = Math.min(255, out[i] * skin[i % 3]);
  const moved = a.position.map((p, i) => (a.parts[i] === 'body' ? p : (() => {
    const l = p.clone().sub(a.marks.MNose);
    return toMix(l).add(a.marks.MNose);
  })()));
  const far = Math.max(...ma.map((p, i) => p.distanceTo(p.clone().lerp(mb[i], share)))) * 1000;
  console.log(`  ${a.name} with ${b.name}: ${used} points of skin mixed, ${known.length} marks, features moved by up to ${far.toFixed(1)} mm`);
  return { picture: sharp(out, { raw: { width: size, height: size, channels: 3 } }), moved };
}

/** Hands and neck in the body picture take the tone of the new face; cloth keeps its own. */
async function toneSkin(a, size, skin, dye) {
  const px = await a.picture('body').resize(size, size).removeAlpha().raw().toBuffer();
  const done = new Uint8Array(size * size);
  const cloth = [];
  for (let i = 0; i < a.position.length; i += 3) {
    if (a.parts[i] !== 'body') continue;
    const bones = a.weights(i).filter(([, w]) => w > 0.4).map(([n]) => boneOf(n));
    const hand = bones.some((n) => /^(hand|finger)/.test(n));
    fill(size, [0, 1, 2].map((k) => a.uv(i + k).map((c) => c * size)), (x, y, u, v, w) => {
      const o = y * size + x;
      if (done[o]) return;
      const [r, g, b] = px.subarray(o * 3, o * 3 + 3);
      if (!hand && !(r > g * 1.18 && g > b * 1.05 && r - b > 55 && g > r * 0.52)) {
        if (dye) cloth.push([o, u, v, w, i]);
        return;
      }
      done[o] = 1;
      for (let c = 0; c < 3; c++) px[o * 3 + c] = Math.min(255, px[o * 3 + c] * skin[c]);
    });
  }
  if (dye) {
    const floor = Math.min(...a.position.map((p) => p.y));
    const lum = (o) => px[o * 3] * 0.3 + px[o * 3 + 1] * 0.59 + px[o * 3 + 2] * 0.11;
    const spots = cloth.filter(([o]) => !done[o]).map(([o, u, v, w, i]) => [o, a.position[i].clone().multiplyScalar(u).addScaledVector(a.position[i + 1], v).addScaledVector(a.position[i + 2], w)]);
    const zone = (p) => (p.y - floor > dye.hem || Math.abs(p.x) > 0.3 ? 'top' : p.y - floor > 0.11 ? 'bottom' : null);
    const mean = { top: [0, 0], bottom: [0, 0] };
    for (const [o, p] of spots) { const z = zone(p); if (z) { mean[z][0] += lum(o); mean[z][1]++; } }
    for (const [o, p] of spots) {
      const z = zone(p);
      if (!z || done[o]) continue;
      done[o] = 1;
      const y = p.y - floor;
      const elbow = Math.min(p.distanceTo(a.at.L_Forearm), p.distanceTo(a.at.R_Forearm));
      const band = dye.bands && (z === 'bottom' ? y > 0.4 && y < 0.45 : Math.abs(p.x) < 0.24 ? (y > 1.08 && y < 1.13) || (y > 1.2 && y < 1.25) : elbow > 0.09 && elbow < 0.135);
      // Folds and seams stay, only calmer than on the cloth they come from
      const k = Math.min(1.7, 0.3 + 0.7 * (lum(o) / (mean[z][0] / Math.max(1, mean[z][1]))));
      const to = band ? [206, 210, 214] : dye[z];
      for (let c = 0; c < 3; c++) px[o * 3 + c] = Math.min(255, to[c] * k);
    }
  }
  return sharp(px, { raw: { width: size, height: size, channels: 3 } });
}

/** Under the thin edges of a lock of hair lies hair, not black. */
async function hairCards(picture, w, h) {
  const { data } = await picture.resize(w, h, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const sum = [0, 0, 0, 0];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) { for (let c = 0; c < 3; c++) sum[c] += data[i + c]; sum[3]++; }
  for (let i = 0; i < data.length; i += 4) {
    const k = Math.min(1, data[i + 3] / 230) ** 2;
    for (let c = 0; c < 3; c++) data[i + c] = data[i + c] * k + (sum[c] / Math.max(1, sum[3])) * (1 - k);
    // Thin locks would tear into holes when the picture gets small
    data[i + 3] = Math.min(255, data[i + 3] * 1.7);
  }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

for (const f of FIGURES) {
  if (only.length && !only.includes(f.id)) continue;
  const a = await avatar(f.body);
  const b = await avatar(f.face);
  const { cell } = f;
  const { picture, moved } = await mixFaces(a, b, f.blend, cell, f.skin);
  const [W, H] = [cell * 2, cell * 1.25];
  const slots = { body: [0, 0, cell, cell], head: [cell, 0, cell, cell], opacity: [0, cell, cell / 2, cell / 4] };
  const out = { position: [], uv: [], joints: [], weights: [], index: [] };
  /** Along the forearm the turn of the hand comes in little by little. */
  const spread = (w, s, p) => {
    const own = w.get(BONE_ID.get(`forearm_${s}`));
    if (!own) return;
    const [elbow, wrist] = ['Forearm', 'Hand'].map((n) => a.at[`${s.toUpperCase()}_${n}`]);
    const line = wrist.clone().sub(elbow);
    const t = Math.min(2, Math.max(0, (p.clone().sub(elbow).dot(line) / line.lengthSq() - 0.12) / 0.4));
    const [one, two] = [t < 1 ? t : 2 - t, Math.max(0, t - 1)];
    w.set(BONE_ID.get(`forearm_${s}`), own * (1 - one - two));
    w.set(BONE_ID.get(`twist1_${s}`), own * one);
    w.set(BONE_ID.get(`twist2_${s}`), own * two);
  };
  const ids = new Map();
  const floor = Math.min(...moved.map((p) => p.y));
  moved.forEach((p, i) => {
    const [sx, sy, sw, sh] = slots[a.parts[i]];
    const wrap = (c) => Math.min(0.999, Math.max(0.001, c - (c > 1.0001 || c < -0.0001 ? Math.floor(c) : 0)));
    const [u, v] = a.uv(i).map(wrap);
    const w = new Map();
    for (const [bone, k] of a.weights(i)) if (k > 0) w.set(BONE_ID.get(boneOf(bone)), (w.get(BONE_ID.get(boneOf(bone))) ?? 0) + k);
    for (const s of ['l', 'r']) spread(w, s, p);
    const top = [...w].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const sum = top.reduce((s, x) => s + x[1], 0) || 1;
    while (top.length < 4) top.push([0, 0]);
    const at = [p.x, p.y - floor, p.z];
    const key = [...at.map((c) => c.toFixed(5)), u.toFixed(5), v.toFixed(5), a.parts[i]].join();
    if (!ids.has(key)) {
      ids.set(key, out.position.length / 3);
      out.position.push(...at);
      out.uv.push((sx + u * sw) / W, (sy + v * sh) / H);
      out.joints.push(...top.map((x) => x[0]));
      out.weights.push(...top.map((x) => x[1] / sum));
    }
    out.index.push(ids.get(key));
  });
  const clean = [];
  for (let i = 0; i < out.index.length; i += 3) { const t = out.index.slice(i, i + 3); if (new Set(t).size === 3) clean.push(...t); }
  out.index = clean;
  const J = (n) => a.at[n].clone().setY(a.at[n].y - floor);
  const joints = { hips: J('L_Thigh').add(J('R_Thigh')).multiplyScalar(0.5), spine: J('Spine'), chest: J('Spine1').lerp(J('Spine2'), 0.5), neck: J('Neck'), head: J('Head') };
  joints.hips.y += 0.03;
  for (const [s, S] of [['l', 'L'], ['r', 'R']]) for (const [k, n] of [['clavicle', 'Clavicle'], ['arm', 'UpperArm'], ['forearm', 'Forearm'], ['hand', 'Hand'], ['thigh', 'Thigh'], ['shin', 'Calf'], ['foot', 'Foot'], ['toe', 'Toe0']]) joints[`${k}_${s}`] = J(`${S}_${n}`);
  for (const [s, S] of [['l', 'L'], ['r', 'R']]) {
    for (const k of [1, 2]) joints[`twist${k}_${s}`] = joints[`forearm_${s}`].clone().lerp(joints[`hand_${s}`], k / 3);
    for (let f = 0; f < 5; f++) for (let k = 0; k < 3; k++) joints[`finger${f}${k}_${s}`] = J(`${S}_Finger${f}${k || ''}`);
  }
  const body = await (await toneSkin(a, cell, f.skin, f.dye)).ensureAlpha().png().toBuffer();
  const head = await picture.ensureAlpha().png().toBuffer();
  const layers = [{ input: body, left: 0, top: 0 }, { input: head, left: cell, top: 0 }];
  const cards = a.picture('opacity');
  if (cards) layers.push({ input: await hairCards(cards, cell / 2, cell / 4), left: 0, top: cell });
  const atlas = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 70, g: 55, b: 45, alpha: 0 } } }).composite(layers).webp({ quality: 82, alphaQuality: 80 }).toBuffer();
  await writePerson({ id: f.id, out, joints, atlas, outDir, near: 7400, far: 1500 });
}
