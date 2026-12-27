#!/usr/bin/env node
/**
 * Builds the pedestrian and passenger models from CC0 MakeHuman data.
 *
 * Usage: node scripts/build-humans.mjs <ara3d-data/assets dir> <out-dir> [id ...]
 * Needs, outside the game's own dependencies:
 *   npm i --no-save sharp meshoptimizer @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions
 *
 * Each output GLB holds one skinned mesh per detail level (person, person_far),
 * one 1024 px texture atlas and the clips idle, walk, run, hail, sit, lie, kneel.
 * driver_arms.glb holds the first person's left hand, closed around a steering wheel,
 * and the forearm in its sleeve, for the view from the driver's seat.
 * Outfits that carry a logo in their texture are not used.
 * People are generic blends of MakeHuman's sliders, not likenesses of anyone.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const need = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'));
const sharp = need('sharp');
const THREE = await import('three');
const { MeshoptSimplifier, MeshoptEncoder } = await import(need.resolve('meshoptimizer'));
const { Document, NodeIO } = await import(need.resolve('@gltf-transform/core'));
const { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } = await import(need.resolve('@gltf-transform/extensions'));
const { quantize, reorder, resample } = await import(need.resolve('@gltf-transform/functions'));
const { BONE_ID, rad, writePerson } = await import('./people/writer.mjs');
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;

const [, , dataDir, outDir, ...only] = process.argv;

const PEOPLE = [
  { id: 'man_a', sex: 'male', look: { asian: 1 }, age: 0.1, weight: 0, height: 0.1, skin: 'young_asian_male', outfit: 'male_casualsuit03', tone: { hue: 205, saturation: 0.55, brightness: 1.15 }, shoes: 'shoes02', hair: 'short02', eyes: 'darkbrown', brow: 1 },
  { id: 'man_b', sex: 'male', look: { caucasian: 0.8, african: 0.2 }, age: 0.45, weight: 0.45, height: 0.2, skin: 'middleage_caucasian_male', outfit: 'male_elegantsuit01', shoes: 'shoes04', hair: 'short01', eyes: 'brown', brow: 3 },
  { id: 'man_c', sex: 'male', look: { african: 1 }, age: 0.15, weight: -0.2, height: 0.5, skin: 'young_african_male', outfit: 'male_casualsuit01', shoes: 'shoes01', hair: 'short04', eyes: 'blackbrown', brow: 5 },
  { id: 'man_d', sex: 'male', look: { caucasian: 0.5, african: 0.25, asian: 0.25 }, age: 0.85, weight: 0.3, height: -0.2, skin: 'old_caucasian_male', outfit: 'toigo_male_double-breasted_suit', shoes: 'shoes04', hair: 'short01', eyes: 'brownlight', brow: 8 },
  { id: 'man_e', sex: 'male', look: { asian: 0.5, caucasian: 0.5 }, age: 0.3, weight: 0.1, height: 0, skin: 'middleage_asian_male', outfit: 'male_worksuit01', shoes: 'shoes01', hair: 'short04', eyes: 'brown', brow: 2 },
  { id: 'woman_a', sex: 'female', look: { asian: 1 }, age: 0.1, weight: -0.2, height: 0, skin: 'young_asian_female', outfit: 'female_casualsuit01', texture: 'outfit_female_casualsuit01_racer.jpg', shoes: 'shoes02', hair: 'toigo_blunt_bob_with_bangs', eyes: 'darkbrown', brow: 10 },
  { id: 'woman_b', sex: 'female', look: { caucasian: 1 }, age: 0.4, weight: 0.2, height: 0.2, skin: 'middleage_caucasian_female', outfit: 'female_elegantsuit01', shoes: 'shoes06', hair: 'ponytail01', eyes: 'grey', brow: 11, bareLegs: true },
  { id: 'woman_c', sex: 'female', look: { african: 1 }, age: 0.2, weight: 0.1, height: 0.2, skin: 'young_african_female', outfit: 'toigo_female_double-breasted_suit', tone: { brightness: 1.5, saturation: 1.3 }, shoes: 'shoes04', hair: 'afro01', eyes: 'blackbrown', brow: 9 },
  { id: 'woman_d', sex: 'female', look: { caucasian: 0.4, asian: 0.3, african: 0.3 }, age: 0.8, weight: 0.4, height: -0.3, skin: 'old_asian_female', outfit: 'toigo_female_suit', shoes: 'shoes05', hair: 'toigo_curled_under_bob', eyes: 'brown', brow: 12, bareLegs: true },
  // People on duty. Their clothes are dyed, so no real force or service is shown.
  { id: 'officer', sex: 'male', look: { caucasian: 0.4, african: 0.3, asian: 0.3 }, age: 0.35, weight: 0.15, height: 0.4, skin: 'middleage_caucasian_male', outfit: 'male_casualsuit01', dye: { shirt: [40, 56, 92], trousers: [24, 28, 40] }, shoes: 'shoes04', hair: 'short04', eyes: 'brown', brow: 2 },
  { id: 'medic', sex: 'female', look: { caucasian: 0.5, asian: 0.5 }, age: 0.25, weight: 0, height: 0.4, skin: 'young_caucasian_female', outfit: 'male_casualsuit01', dye: { shirt: [206, 214, 38], trousers: [22, 66, 52], bands: true }, shoes: 'shoes01', hair: 'ponytail01', eyes: 'brown', brow: 9 },
  { id: 'medic_b', sex: 'male', look: { african: 0.6, caucasian: 0.4 }, age: 0.45, weight: 0.3, height: 0.3, skin: 'young_african_male', outfit: 'male_casualsuit01', dye: { shirt: [206, 214, 38], trousers: [22, 66, 52], bands: true }, shoes: 'shoes01', hair: 'short01', eyes: 'darkbrown', brow: 3 },
];

// ---- MakeHuman pack files -------------------------------------------------
const TYPES = { Uint8Array, Uint16Array, Uint32Array, Float32Array };
const packs = new Map();
function pack(name) {
  if (!packs.has(name)) {
    const b = zlib.gunzipSync(fs.readFileSync(path.join(dataDir, name)));
    const n = b.readUInt32LE(4);
    const head = JSON.parse(b.subarray(8, 8 + n).toString('utf8'));
    // Array offsets are measured from the next 4-byte boundary after the header
    const start = (8 + n + 3) & ~3;
    const arrays = {};
    for (const a of head.arrays) {
      const T = TYPES[a.type];
      const bytes = b.subarray(start + a.offset, start + a.offset + a.length * T.BYTES_PER_ELEMENT);
      arrays[a.name] = new T(new Uint8Array(bytes).buffer);
    }
    packs.set(name, { meta: head.meta, ...arrays });
  }
  return packs.get(name);
}

function applyTarget(pos, name, amount) {
  const t = pack('targets.pack');
  const entry = t.meta.targets[name];
  if (!entry) throw new Error(`No MakeHuman target ${name}`);
  if (Math.abs(amount) < 1e-4) return;
  const [start, count, unit] = entry;
  const signed = (lo, hi) => ((lo | (hi << 8)) << 16) >> 16;
  for (let i = start; i < start + count; i++) {
    const v = t.idx[i] * 3;
    pos[v] += signed(t.xlo[i], t.xhi[i]) * unit * amount;
    pos[v + 1] += signed(t.ylo[i], t.yhi[i]) * unit * amount;
    pos[v + 2] += signed(t.zlo[i], t.zhi[i]) * unit * amount;
  }
}

function shapeBody(p) {
  const pos = Float32Array.from(pack('base.pack').positions);
  const names = pack('targets.pack').meta.targets;
  const ages = [['young', 1 - p.age], ['old', p.age]];
  const weights = [
    ['averageweight', 1 - Math.abs(p.weight)],
    [p.weight > 0 ? 'maxweight' : 'minweight', Math.abs(p.weight)],
  ];
  for (const [age, a] of ages) {
    for (const [race, r] of Object.entries(p.look)) applyTarget(pos, `macrodetails/${race}-${p.sex}-${age}`, a * r);
    for (const [w, k] of weights) {
      const universal = `macrodetails/universal-${p.sex}-${age}-averagemuscle-${w}`;
      if (names[universal]) applyTarget(pos, universal, a * k);
      applyTarget(pos, `macrodetails/height/${p.sex}-${age}-averagemuscle-${w}-${p.height > 0 ? 'max' : 'min'}height`, a * k * Math.abs(p.height) * 0.6);
    }
  }
  // Vertex 0 doubles as padding in the packed targets and drifts away; put it back between its neighbours
  const { faceVerts } = pack('base.pack');
  const around = new Set();
  for (let f = 0; f < faceVerts.length; f += 4) {
    const q = faceVerts.subarray(f, f + 4);
    if (q.includes(0)) q.forEach((v) => v && around.add(v));
  }
  for (let c = 0; c < 3; c++) pos[c] = [...around].reduce((s, v) => s + pos[v * 3 + c], 0) / around.size;
  return pos;
}

// ---- Skeleton -------------------------------------------------------------
function reduceBone(name) {
  const s = name.endsWith('.R') ? 'r' : 'l';
  if (/^(root|pelvis)/.test(name)) return 'hips';
  if (/^spine0[345]/.test(name)) return 'spine';
  if (/^(spine0[12]|breast)/.test(name)) return 'chest';
  if (/^neck/.test(name)) return 'neck';
  if (/^(clavicle|shoulder)/.test(name)) return `clavicle_${s}`;
  if (/^upperarm/.test(name)) return `arm_${s}`;
  if (/^lowerarm/.test(name)) return `forearm_${s}`;
  if (/^(wrist|finger|metacarpal)/.test(name)) return `hand_${s}`;
  if (/^upperleg/.test(name)) return `thigh_${s}`;
  if (/^lowerleg/.test(name)) return `shin_${s}`;
  if (/^foot/.test(name)) return `foot_${s}`;
  if (/^toe/.test(name)) return `toe_${s}`;
  return 'head';
}
const JOINT_AT = {
  spine: 'spine04____head', chest: 'spine02____head', neck: 'neck01____head', head: 'head____head',
};
for (const [s, S] of [['l', 'L'], ['r', 'R']]) {
  Object.assign(JOINT_AT, {
    [`clavicle_${s}`]: `clavicle.${S}____head`, [`arm_${s}`]: `upperarm01.${S}____head`, [`forearm_${s}`]: `lowerarm01.${S}____head`,
    [`hand_${s}`]: `wrist.${S}____head`, [`thigh_${s}`]: `upperleg01.${S}____head`, [`shin_${s}`]: `lowerleg01.${S}____head`,
    [`foot_${s}`]: `foot.${S}____head`, [`toe_${s}`]: `toe1-1.${S}____head`,
  });
}

function vertexWeights(base, v, scale, into) {
  for (let i = base.wOff[v]; i < base.wOff[v + 1]; i++) {
    const bone = BONE_ID.get(reduceBone(base.meta.bones[base.wBone[i]].name));
    into.set(bone, (into.get(bone) ?? 0) + base.wVal[i] * scale);
  }
}

// ---- Mesh assembly ---------------------------------------------------------
const ATLAS = 1024;
const SLOTS = { outfit: [0, 0, 512], skin: [512, 0, 512], hair: [0, 512, 512], shoes: [512, 512, 256], eyes: [768, 512, 256], brow: [512, 768, 256] };

/** Shirt and trousers of male_casualsuit01 in new colours, with light bands for a rescue service. */
async function dyed(img, { shirt, trousers, bands }, size) {
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const [u, v] = [x / info.width, y / info.height];
    const legs = u > 0.36 && u < 0.715;
    if (u < 0.31 && v < 0.31) continue; // shoes in the same picture
    const i = (y * info.width + x) * info.channels;
    const light = (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) / (legs ? 62 : 72);
    // Bands lie across the legs, which are laid out leaning a little
    const along = v + (u - 0.5) * 0.22 - (v > 0.5 ? 0.5 : 0);
    const band = bands && (legs ? along > 0.34 && along < 0.375 : (u > 0.7 && v % 0.5 > 0.34 && v % 0.5 < 0.375));
    const c = band ? [214, 218, 222] : legs ? trousers : shirt;
    const k = Math.min(1.5, 0.35 + light * 0.65);
    for (let e = 0; e < 3; e++) data[i + e] = Math.min(255, c[e] * k);
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
}

async function buildPerson(p) {
  const base = pack('base.pack');
  const catalog = JSON.parse(fs.readFileSync(path.join(dataDir, 'catalog.json'), 'utf8'));
  const pos = shapeBody(p);
  const out = { position: [], uv: [], joints: [], weights: [], index: [], slot: [] };
  const seen = new Map();

  const add = (part, faces, sizes, faceUVs, uvs, position, weightOf) => {
    const [sx, sy, size] = SLOTS[part];
    const vertex = (v, t) => {
      const key = `${part}:${v}:${t}`;
      if (seen.has(key)) return seen.get(key);
      const id = out.position.length / 3;
      seen.set(key, id);
      out.position.push(...position(v));
      const wrap = (a) => Math.min(0.998, Math.max(0.002, a - (a > 1.0001 || a < -0.0001 ? Math.floor(a) : 0)));
      out.uv.push((sx + wrap(uvs[t * 2]) * size) / ATLAS, (sy + (1 - wrap(uvs[t * 2 + 1])) * size) / ATLAS);
      const top = [...weightOf(v)].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = top.reduce((s, w) => s + w[1], 0) || 1;
      while (top.length < 4) top.push([0, 0]);
      out.joints.push(...top.map((w) => w[0]));
      out.weights.push(...top.map((w) => w[1] / sum));
      return id;
    };
    let c = 0;
    for (const n of sizes) {
      const ids = [];
      for (let k = 0; k < n; k++) ids.push(vertex(faces[c + k], faceUVs[c + k]));
      if (ids[0] >= 0) for (let k = 2; k < n; k++) if (keep(part, ids[0], ids[k - 1], ids[k]) && ids[0] !== ids[k] && ids[k] !== ids[k - 1]) out.index.push(ids[0], ids[k - 1], ids[k]);
      c += n;
    }
  };

  /** Drops stray slivers in the eyebrow cards, and sock tops that would poke through trousers. */
  function keep(part, ...ids) {
    const at = (i) => out.position.slice(i * 3, i * 3 + 3);
    if (part === 'brow') return ids.every((a, i) => Math.hypot(...at(a).map((v, c) => v - at(ids[(i + 1) % 3])[c])) < 0.2);
    if (part === 'shoes' && !p.bareLegs) return ids.some((i) => at(i)[1] < groundY + 1.05);
    return true;
  }
  const groundY = Math.min(...Array.from({ length: 13380 }, (_, v) => pos[v * 3 + 1]));

  const hidden = new Uint8Array(base.meta.vertexCount);
  const addProxy = (file, part, hide) => {
    const m = pack(file);
    const k = [0, 1, 2].map((axis) => {
      if (!m.meta.scale?.[axis]) return 1;
      const [a, b, unit] = m.meta.scale[axis];
      return Math.abs(pos[a * 3 + axis] - pos[b * 3 + axis]) / unit;
    });
    if (hide) for (const v of m.deleteVerts) hidden[v] = 1;
    add(part, m.faceVerts, m.faceSizes, m.faceUVs, m.uvs,
      (v) => [0, 1, 2].map((axis) =>
        [0, 1, 2].reduce((s, r) => s + pos[m.refs[v * 3 + r] * 3 + axis] * m.weights[v * 3 + r], 0) + m.offsets[v * 3 + axis] * k[axis]
      ),
      (v) => {
        const w = new Map();
        for (let r = 0; r < 3; r++) if (m.weights[v * 3 + r] > 0) vertexWeights(base, m.refs[v * 3 + r], m.weights[v * 3 + r], w);
        return w;
      }
    );
  };
  const find = (list, id) => list.find((x) => x.id === id) ?? (() => { throw new Error(`No ${id}`); })();
  const outfit = find(catalog.outfits, p.outfit);
  const shoes = find(catalog.shoes, p.shoes);
  const hair = find(catalog.hair, p.hair);
  const brow = find(catalog.eyebrows, `eyebrow${String(p.brow).padStart(3, '0')}`);
  addProxy(outfit.file, 'outfit', true);
  addProxy(shoes.file, 'shoes', true);
  addProxy(hair.file, 'hair', false);
  addProxy(brow.file, 'brow', false);
  addProxy('proxies/eyes_low-poly.pack', 'eyes', false);

  // Skin that the clothes leave visible; the base mesh also carries fitting helpers, which are dropped
  const BODY_VERTS = 13380;
  const faces = [];
  const faceUVs = [];
  for (let f = 0; f < base.faceVerts.length; f += 4) {
    const q = base.faceVerts.subarray(f, f + 4);
    if (q.some((v) => v >= BODY_VERTS) || q.every((v) => hidden[v])) continue;
    faces.push(...q);
    faceUVs.push(...base.faceUVs.subarray(f, f + 4));
  }
  add('skin', faces, new Array(faces.length / 4).fill(4), faceUVs, base.uvs, (v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], (v) => {
    const w = new Map();
    vertexWeights(base, v, 1, w);
    return w;
  });

  // Metres, feet on the ground
  let floor = Infinity;
  for (let i = 1; i < out.position.length; i += 3) floor = Math.min(floor, out.position[i]);
  for (let i = 0; i < out.position.length; i++) out.position[i] = (out.position[i] - (i % 3 === 1 ? floor : 0)) * 0.1;
  const jointAt = (name) => {
    const ids = base.meta.joints[name];
    if (!ids) throw new Error(`No joint ${name}`);
    const v = new THREE.Vector3();
    for (const i of ids) v.add(new THREE.Vector3(pos[i * 3], pos[i * 3 + 1] - floor, pos[i * 3 + 2]));
    return v.multiplyScalar(0.1 / ids.length);
  };
  const joints = Object.fromEntries(Object.entries(JOINT_AT).map(([n, j]) => [n, jointAt(j)]));
  joints.hips = joints.thigh_l.clone().add(joints.thigh_r).multiplyScalar(0.5);
  joints.hips.y += 0.03;

  // ---- Texture atlas
  const layers = [];
  const layer = async (slot, file, recolour) => {
    const [left, top, size] = SLOTS[slot];
    let img = sharp(path.join(dataDir, 'textures', file)).resize(size, size, { fit: 'fill' }).ensureAlpha();
    if (recolour?.shirt) img = await dyed(img, recolour, size);
    else if (recolour) img = img.modulate(recolour);
    layers.push({ input: await img.png().toBuffer(), left, top });
  };
  await layer('outfit', p.texture ?? outfit.material.diffuse, p.dye ?? p.tone);
  await layer('skin', find(catalog.skins, p.skin).material.diffuse);
  await layer('hair', hair.material.diffuse, p.age > 0.7 ? { saturation: 0.1, brightness: 1.35 } : undefined);
  await layer('shoes', shoes.material.diffuse);
  await layer('eyes', `eyes_${p.eyes}.png`);
  await layer('brow', brow.material.diffuse);
  const atlas = await sharp({ create: { width: ATLAS, height: ATLAS, channels: 4, background: { r: 90, g: 80, b: 72, alpha: 0 } } })
    .composite(layers).webp({ quality: 80, alphaQuality: 70 }).toBuffer();

  await writePerson({ id: p.id, out, joints, atlas, outDir });
}

/** Left hand and forearm as two plain meshes, the fingers bent around a rim of `rimRadius`. */
async function buildArm(p, rimRadius = 0.016) {
  const base = pack('base.pack');
  const catalog = JSON.parse(fs.readFileSync(path.join(dataDir, 'catalog.json'), 'utf8'));
  const pos = shapeBody(p);
  const joint = (name) => {
    const v = new THREE.Vector3();
    for (const i of base.meta.joints[name]) v.add(new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
    return v.multiplyScalar(0.1 / base.meta.joints[name].length);
  };
  const at = (bone) => joint(`${bone}____head`);
  const wrist = at('wrist.L');
  const elbow = at('lowerarm01.L');
  const ahead = at('finger3-1.L').sub(wrist).normalize();
  const up = at('finger2-1.L').sub(at('finger5-1.L')).normalize();
  // Bending the fingers turns them towards the palm, about the line of the knuckles
  const palm = up.clone().cross(ahead).normalize();
  if (at('finger1-3.L').sub(at('finger1-1.L')).dot(palm) < 0) palm.negate();

  const bones = new Map(base.meta.bones.map((b) => [b.name, b]));
  const bent = new Map();
  const turnOf = (name) => {
    const m = /^finger(\d)-(\d)\.L$/.exec(name);
    if (!m) return null;
    const [, finger, part] = m.map(Number);
    if (finger === 1) {
      const along = joint(`finger1-3.L____tail`).sub(at('finger1-1.L')).normalize();
      const axis = along.clone().cross(palm).normalize();
      return new THREE.Quaternion().setFromAxisAngle(axis, rad([0, 14, 22, 30][part]));
    }
    const axis = ahead.clone().cross(palm).normalize();
    return new THREE.Quaternion().setFromAxisAngle(axis, rad([0, 52, 78, 44][part] + (finger - 2) * 3));
  };
  /** Movement of a bone from the rest pose. */
  const movement = (name) => {
    if (bent.has(name)) return bent.get(name);
    const b = bones.get(name);
    const parent = b?.parent && /wrist|metacarpal|finger/.test(b.parent) ? movement(b.parent) : new THREE.Matrix4();
    const q = turnOf(name);
    const c = at(name);
    const own = q ? new THREE.Matrix4().makeTranslation(c).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(c.clone().negate())) : new THREE.Matrix4();
    const m = parent.clone().multiply(own);
    bent.set(name, m);
    return m;
  };
  const posed = (v, weights) => {
    const from = new THREE.Vector3(...v);
    const to = new THREE.Vector3();
    let sum = 0;
    for (const [bone, w] of weights) {
      to.addScaledVector(from.clone().applyMatrix4(movement(bone)), w);
      sum += w;
    }
    return to.divideScalar(sum || 1);
  };
  const weightsOf = (v, k = 1, into = new Map()) => {
    for (let i = base.wOff[v]; i < base.wOff[v + 1]; i++) {
      const name = base.meta.bones[base.wBone[i]].name;
      into.set(name, (into.get(name) ?? 0) + base.wVal[i] * k);
    }
    return into;
  };
  const share = (weights, test) => [...weights].reduce((s, [n, w]) => s + (test.test(n) ? w : 0), 0);

  const parts = { hand: new Map(), skin: new Map(), sleeve: new Map() };
  const meshes = Object.fromEntries(Object.keys(parts).map((k) => [k, { position: [], uv: [], index: [] }]));
  const vertex = (part, v, t, place, uvs) => {
    const key = `${v}:${t}`;
    if (!parts[part].has(key)) {
      parts[part].set(key, meshes[part].position.length / 3);
      meshes[part].position.push(...place(v).toArray());
      meshes[part].uv.push(uvs[t * 2], 1 - uvs[t * 2 + 1]);
    }
    return parts[part].get(key);
  };
  const outfit = pack(catalog.outfits.find((o) => o.id === p.outfit).file);
  const hidden = new Set(outfit.deleteVerts);
  for (let f = 0; f < base.faceVerts.length; f += 4) {
    const q = [...base.faceVerts.subarray(f, f + 4)];
    // The wrist runs a little way up inside the cuff
    const nearWrist = q.every((v) => new THREE.Vector3(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]).multiplyScalar(0.1).distanceTo(wrist) < 0.085);
    if (q.some((v) => v >= 13380) || (q.every((v) => hidden.has(v)) && !nearWrist)) continue;
    const s = q.map((v) => share(weightsOf(v), /^(wrist|finger|metacarpal).*L$/));
    const low = q.map((v) => share(weightsOf(v), /^(wrist|finger|metacarpal|lowerarm).*L$/));
    if (low.some((x) => x < 0.5)) continue;
    const part = s.some((x) => x > 0.35) || nearWrist ? 'hand' : 'skin';
    const ids = q.map((v, k) => vertex(part, v, base.faceUVs[f + k], (i) => posed([pos[i * 3] * 0.1, pos[i * 3 + 1] * 0.1, pos[i * 3 + 2] * 0.1], weightsOf(i)), base.uvs));
    meshes[part].index.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
  }
  const k = [0, 1, 2].map((axis) => {
    const [a, b, unit] = outfit.meta.scale[axis];
    return Math.abs(pos[a * 3 + axis] - pos[b * 3 + axis]) / unit;
  });
  const clothWeights = (v) => {
    const w = new Map();
    for (let r = 0; r < 3; r++) if (outfit.weights[v * 3 + r] > 0) weightsOf(outfit.refs[v * 3 + r], outfit.weights[v * 3 + r], w);
    return w;
  };
  const cloth = (v) => new THREE.Vector3(...[0, 1, 2].map((axis) => ([0, 1, 2].reduce((s, r) => s + pos[outfit.refs[v * 3 + r] * 3 + axis] * outfit.weights[v * 3 + r], 0) + outfit.offsets[v * 3 + axis] * k[axis]) * 0.1));
  let c = 0;
  for (const n of outfit.faceSizes) {
    const q = [...outfit.faceVerts.subarray(c, c + n)];
    const t = [...outfit.faceUVs.subarray(c, c + n)];
    c += n;
    if (q.some((v) => share(clothWeights(v), /^(wrist|finger|metacarpal|lowerarm|upperarm02).*L$/) < 0.45)) continue;
    const ids = q.map((v, i) => vertex('sleeve', v, t[i], cloth, outfit.uvs));
    for (let i = 2; i < n; i++) meshes.sleeve.index.push(ids[0], ids[i - 1], ids[i]);
  }

  // The rim runs through the circle of the bent middle finger
  const knuckles = ['finger3-1.L', 'finger3-2.L', 'finger3-3.L'].map((b) => at(b).applyMatrix4(movement(bones.get(b).parent)));
  const [A, B, C] = knuckles;
  const n = B.clone().sub(A).cross(C.clone().sub(A));
  const centre = A.clone().add(
    n.clone().cross(B.clone().sub(A)).multiplyScalar(C.clone().sub(A).lengthSq()).add(C.clone().sub(A).cross(n).multiplyScalar(B.clone().sub(A).lengthSq())).divideScalar(2 * n.lengthSq())
  );
  console.log('driver_arms: finger circle', A.distanceTo(centre).toFixed(3), 'rim', rimRadius);
  // Hand: x out from the hub, y along the rim towards the thumb, z away from the driver
  const x = palm.clone().negate();
  const z = x.clone().cross(up).normalize();
  if (z.dot(ahead) < 0) z.negate();
  const y = z.clone().cross(x).normalize();
  const toHand = new THREE.Matrix4().makeBasis(x, y, z).invert().multiply(new THREE.Matrix4().makeTranslation(centre.clone().negate()));
  // Forearm: from the wrist at the origin back along -z to the elbow
  const back = wrist.clone().sub(elbow).normalize();
  const side = up.clone().cross(back).normalize();
  const toArm = new THREE.Matrix4().makeBasis(side, back.clone().cross(side), back).invert().multiply(new THREE.Matrix4().makeTranslation(wrist.clone().negate()));
  const wristInHand = wrist.clone().applyMatrix4(toHand);

  const doc = new Document();
  const buffer = doc.createBuffer();
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const scene = doc.createScene('driver_arms');
  const picture = async (name, file, size, tone) => {
    let img = sharp(path.join(dataDir, 'textures', file)).resize(size, size, { fit: 'fill' });
    if (tone) img = img.modulate(tone);
    return doc.createMaterial(name).setBaseColorTexture(doc.createTexture(name).setImage(new Uint8Array(await img.webp({ quality: 82 }).toBuffer())).setMimeType('image/webp')).setRoughnessFactor(name === 'skin' ? 0.6 : 0.85).setMetallicFactor(0).setDoubleSided(name !== 'skin');
  };
  const skin = await picture('skin', catalog.skins.find((s) => s.id === p.skin).material.diffuse, 1024);
  const suit = await picture('sleeve', p.texture ?? catalog.outfits.find((o) => o.id === p.outfit).material.diffuse, 512, p.tone);
  for (const [name, m] of Object.entries(meshes)) {
    if (!m.index.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.position), 3));
    g.setIndex(m.index);
    g.applyMatrix4(name === 'hand' ? toHand : toArm);
    g.computeVertexNormals();
    // Smooth across texture seams
    const P = g.getAttribute('position').array;
    const N = g.getAttribute('normal').array;
    const sums = new Map();
    const key = (i) => [0, 1, 2].map((e) => P[i * 3 + e].toFixed(5)).join();
    for (let i = 0; i < P.length / 3; i++) sums.set(key(i), (sums.get(key(i)) ?? new THREE.Vector3()).add(new THREE.Vector3(N[i * 3], N[i * 3 + 1], N[i * 3 + 2])));
    for (let i = 0; i < P.length / 3; i++) sums.get(key(i)).clone().normalize().toArray(N, i * 3);
    const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    scene.addChild(doc.createNode(name).setExtras({ wrist: wristInHand.toArray() }).setMesh(doc.createMesh(name).addPrimitive(
      doc.createPrimitive().setIndices(accessor('SCALAR', new Uint16Array(m.index))).setAttribute('POSITION', accessor('VEC3', P)).setAttribute('NORMAL', accessor('VEC3', N)).setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(m.uv))).setMaterial(name === 'sleeve' ? suit : skin)
    )));
  }
  await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const file = path.join(outDir, 'driver_arms.glb');
  await new NodeIO().registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).write(file, doc);
  console.log(`driver_arms: ${Object.entries(meshes).map(([k2, m]) => `${k2} ${m.index.length / 3}`).join(', ')} triangles, ${(fs.statSync(file).size / 1024).toFixed(0)} KB, wrist ${wristInHand.toArray().map((v) => v.toFixed(3))}`);
}

if (!only.length || only.includes('driver_arms')) await buildArm(PEOPLE[0]);
for (const p of PEOPLE) if (!only.length || only.includes(p.id)) await buildPerson(p);
