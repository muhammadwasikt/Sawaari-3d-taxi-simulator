/** Skeleton, clips and the file format shared by all the people in the game. */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as THREE from 'three';

const need = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'));
const { MeshoptSimplifier, MeshoptEncoder } = await import(need.resolve('meshoptimizer'));
const { Document, NodeIO } = await import(need.resolve('@gltf-transform/core'));
const { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } = await import(need.resolve('@gltf-transform/extensions'));
const { quantize, reorder, resample } = await import(need.resolve('@gltf-transform/functions'));
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;

export const BONES = [
  ['hips', null], ['spine', 'hips'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck'],
  ...['l', 'r'].flatMap((s) => [
    [`clavicle_${s}`, 'chest'], [`arm_${s}`, `clavicle_${s}`], [`forearm_${s}`, `arm_${s}`], [`hand_${s}`, `forearm_${s}`],
    [`thigh_${s}`, 'hips'], [`shin_${s}`, `thigh_${s}`], [`foot_${s}`, `shin_${s}`], [`toe_${s}`, `foot_${s}`],
  ]),
];
/**
 * Finer bones, for the near mesh of figures that have them: three to a finger (0 is the thumb), and two along the
 * forearm that share the turn of the wrist. No clip moves them; the game takes them out unless a hand is to act.
 */
export const FINE_BONES = ['l', 'r'].flatMap((s) => [
  [`twist1_${s}`, `forearm_${s}`], [`twist2_${s}`, `forearm_${s}`],
  ...[0, 1, 2, 3, 4].flatMap((f) => [0, 1, 2].map((k) => [`finger${f}${k}_${s}`, k ? `finger${f}${k - 1}_${s}` : `hand_${s}`])),
]);
export const BONE_ID = new Map([...BONES, ...FINE_BONES].map(([n], i) => [n, i]));
/** What moves a point of the far mesh, which knows no fingers. */
const coarse = (id) => (id < BONES.length ? id : BONE_ID.get(FINE_BONES[id - BONES.length][0].replace(/^twist\d/, 'forearm').replace(/^finger\d\d/, 'hand')));
// ---- Gait: joint angles in degrees over one stride, heel strike at 0 -------
const cyclic = (table) => (phase) => {
  const n = table.length;
  const x = (((phase % 1) + 1) % 1) * n;
  const i = Math.floor(x);
  const t = x - i;
  const [a, b, c, d] = [-1, 0, 1, 2].map((k) => table[(i + k + n) % n]);
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
};
const WALK = {
  hip: cyclic([28, 24, 14, 3, -6, -11, -9, 5, 20, 29, 31, 29]),
  knee: cyclic([4, 14, 17, 11, 6, 8, 24, 48, 60, 44, 16, 3]),
  ankle: cyclic([0, -5, 2, 6, 9, 8, -8, -16, -6, 1, 2, 1]),
};
const RUN = {
  hip: cyclic([36, 28, 12, -5, -16, -22, -14, 8, 32, 46, 45, 40]),
  knee: cyclic([22, 36, 40, 30, 20, 16, 34, 68, 96, 90, 54, 26]),
  ankle: cyclic([4, 12, 18, 14, 2, -14, -20, -14, -4, 2, 4, 4]),
};
export const rad = (d) => (d * Math.PI) / 180;
const euler = (x, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(x), rad(y), rad(z), 'YXZ'));

/** Rotations are in body axes: +Z ahead, +Y up, +X to the person's left. */
function poses(joints) {
  const direction = (from, to) => joints[to].clone().sub(joints[from]).normalize();
  const armDown = {};
  const forearmLine = {};
  for (const s of ['l', 'r']) {
    const out = s === 'l' ? 1 : -1;
    const upper = direction(`arm_${s}`, `forearm_${s}`);
    armDown[s] = new THREE.Quaternion().setFromUnitVectors(upper, new THREE.Vector3(0.13 * out, -1, -0.02).normalize());
    const lower = direction(`forearm_${s}`, `hand_${s}`).applyQuaternion(armDown[s]);
    forearmLine[s] = new THREE.Quaternion().setFromUnitVectors(lower, new THREE.Vector3(0.03 * out, -1, 0.1).normalize());
  }
  const legLine = direction('thigh_l', 'foot_l');
  const splay = (Math.atan2(legLine.x, -legLine.y) * 180) / Math.PI;
  const arm = (p, s, swing, elbow, out = 0) => {
    const side = s === 'l' ? 1 : -1;
    // Limb direction first (rest pose to hanging), then the swing on top
    p[`arm_${s}`] = euler(-swing, 0, out * side).multiply(armDown[s]);
    const local = armDown[s].clone().invert().multiply(euler(-elbow)).multiply(forearmLine[s]).multiply(armDown[s]);
    p[`forearm_${s}`] = local;
  };
  const leg = (p, s, hip, knee, ankle, out = 0) => {
    const side = s === 'l' ? 1 : -1;
    // The rest pose stands with the legs apart; bring them under the hips first
    p[`thigh_${s}`] = euler(-hip, 0, (out - splay) * side);
    p[`shin_${s}`] = euler(knee);
    p[`foot_${s}`] = euler(-ankle, 0, (splay - out) * side);
  };
  const wave = (t, k = 1) => Math.sin(t * Math.PI * 2 * k);

  const idle = (t) => {
    const p = { spine: euler(1 + wave(t) * 0.5), chest: euler(wave(t) * 0.9), neck: euler(1), head: euler(-1 + wave(t, 2) * 0.6, wave(t) * 6) };
    leg(p, 'l', 1, 2, 1, 1);
    leg(p, 'r', 3, 7, 4, 3);
    p.hips = euler(0, 2, wave(t) * 0.6 + 1);
    arm(p, 'l', 2 + wave(t), 14);
    arm(p, 'r', 1 - wave(t), 18);
    return p;
  };
  const stride = (g, run) => (t) => {
    const p = {};
    for (const [s, o] of [['l', 0], ['r', 0.5]]) leg(p, s, g.hip(t + o), g.knee(t + o), g.ankle(t + o), 0);
    const twist = Math.cos(t * Math.PI * 2);
    p.hips = euler(run ? 9 : 2, twist * -5, wave(t) * 2.2);
    p.spine = euler(run ? 4 : 1, twist * 4, wave(t) * -1.4);
    p.chest = euler(1, twist * 6, wave(t) * -0.8);
    p.neck = euler(run ? -5 : -1, twist * -3);
    p.head = euler(run ? -6 : -1, twist * -3);
    const swing = run ? 34 : 19;
    arm(p, 'l', -twist * swing + (run ? 4 : 2), run ? 84 - twist * 12 : 17 - twist * 9);
    arm(p, 'r', twist * swing + (run ? 4 : 2), run ? 84 + twist * 12 : 17 + twist * 9);
    return p;
  };
  const hail = (t) => {
    const p = idle(t);
    p.arm_r = euler(-14, 0, -(142 + wave(t, 2) * 7)).multiply(armDown.r);
    p.forearm_r = armDown.r.clone().invert().multiply(euler(-8, 0, -10 + wave(t, 2) * 16)).multiply(forearmLine.r).multiply(armDown.r);
    p.chest = euler(0, 0, 4);
    p.head = euler(-2, 4);
    return p;
  };
  const sit = (t) => {
    const p = { hips: euler(-8), spine: euler(2), chest: euler(3 + wave(t) * 0.7), neck: euler(2), head: euler(1, wave(t) * 8) };
    leg(p, 'l', 80, 78, 4, 6);
    leg(p, 'r', 80, 74, 2, 7);
    arm(p, 'l', 24, 52, -4);
    arm(p, 'r', 22, 56, -4);
    return p;
  };
  // On the back, one knee drawn up and one hand on the stomach
  const lie = (t) => {
    const p = { hips: euler(-88, 0, 2), spine: euler(-2 + wave(t) * 0.8), chest: euler(wave(t) * 1.4), neck: euler(6), head: euler(4, 24, 5) };
    leg(p, 'l', 2, 5, -20, 12);
    leg(p, 'r', 34, 62, -8, 10);
    arm(p, 'l', 4, 24, 34);
    arm(p, 'r', 16, 88, 8);
    p.forearm_r = armDown.r.clone().invert().multiply(euler(-74, 0, 52)).multiply(forearmLine.r).multiply(armDown.r);
    return p;
  };
  const kneel = (t) => {
    const p = { hips: euler(4), spine: euler(12), chest: euler(12 + wave(t)), neck: euler(8), head: euler(12, wave(t) * 5) };
    leg(p, 'l', 84, 92, 6, 8);
    leg(p, 'r', 4, 96, -34, 6);
    arm(p, 'l', 34, 34, 6);
    arm(p, 'r', 38, 30, 6);
    return p;
  };
  return {
    idle: { seconds: 4, frames: 24, at: idle, stand: true },
    walk: { seconds: 1.06, frames: 24, at: stride(WALK, false), stand: true },
    run: { seconds: 0.7, frames: 20, at: stride(RUN, true), stand: true },
    hail: { seconds: 2, frames: 24, at: hail, stand: true },
    sit: { seconds: 4, frames: 12, at: sit, height: 0.32 },
    lie: { seconds: 4, frames: 12, at: lie, height: 0.125 },
    kneel: { seconds: 4, frames: 12, at: kneel, height: 0.475 },
  };
}

/**
 * Writes one person. `out` holds position (metres, feet at 0), uv, joints, weights and index as plain lists,
 * `joints` the place of every bone, `atlas` the finished WebP picture.
 */
export async function writePerson({ id, out, joints, atlas, outDir, near = 9000, far = 2000 }) {
  // ---- Detail levels
  const position = new Float32Array(out.position);
  const uv = new Float32Array(out.uv);
  const source = new THREE.BufferGeometry();
  source.setAttribute('position', new THREE.BufferAttribute(position, 3));
  source.setIndex(out.index);
  source.computeVertexNormals();
  // Smooth across texture seams, where the same point has several UVs
  const normal = source.getAttribute('normal').array;
  const sums = new Map();
  const keyOf = (i) => `${position[i * 3].toFixed(5)},${position[i * 3 + 1].toFixed(5)},${position[i * 3 + 2].toFixed(5)}`;
  for (let i = 0; i < position.length / 3; i++) {
    const k = keyOf(i);
    const s = sums.get(k) ?? [0, 0, 0];
    for (let c = 0; c < 3; c++) s[c] += normal[i * 3 + c];
    sums.set(k, s);
  }
  for (let i = 0; i < position.length / 3; i++) {
    const s = sums.get(keyOf(i));
    let l = Math.hypot(...s);
    // The two sides of a lock of hair cancel each other out: there it faces away from the head
    if (l < 0.35) {
      s.splice(0, 3, position[i * 3] - joints.head.x, position[i * 3 + 1] - joints.head.y - 0.07, position[i * 3 + 2] - joints.head.z);
      l = Math.hypot(...s) || 1;
    }
    for (let c = 0; c < 3; c++) normal[i * 3 + c] = s[c] / l;
  }
  const attributes = new Float32Array((position.length / 3) * 5);
  for (let i = 0; i < position.length / 3; i++) attributes.set([uv[i * 2], uv[i * 2 + 1], normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]], i * 5);
  const full = new Uint32Array(out.index);
  const fine = Boolean(joints.finger00_l);
  // Fingers keep every point: a hand that holds something is looked at closely
  const kept = Uint8Array.from({ length: position.length / 3 }, (_, i) => (fine && [0, 1, 2, 3].some((k) => out.weights[i * 4 + k] > 0.2 && FINE_BONES[out.joints[i * 4 + k] - BONES.length]?.[0].startsWith('finger')) ? 1 : 0));
  const level = (triangles, error, lock = null) => {
    if (full.length / 3 <= triangles) return full;
    let [index] = MeshoptSimplifier.simplifyWithAttributes(full, position, 3, attributes, 5, [1.2, 1.2, 0.4, 0.4, 0.4], lock, triangles * 3, error, []);
    if (index.length / 3 > triangles * 1.3) [index] = MeshoptSimplifier.simplifySloppy(full, position, 3, null, triangles * 3, error * 4);
    return index;
  };
  const levels = { person: level(near, 0.02, fine ? kept : null), person_far: level(far, 0.12) };

  // ---- GLB
  const doc = new Document();
  const buffer = doc.createBuffer();
  const texture = doc.createTexture('atlas').setImage(new Uint8Array(atlas)).setMimeType('image/webp');
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const material = doc.createMaterial('person').setBaseColorTexture(texture).setRoughnessFactor(0.78).setMetallicFactor(0).setAlphaMode('MASK').setAlphaCutoff(0.42).setDoubleSided(true);
  const scene = doc.createScene('person');
  const bones = BONES.map(([name]) => doc.createNode(name));
  BONES.forEach(([name, parent], i) => {
    const at = joints[name].clone().sub(parent ? joints[parent] : new THREE.Vector3());
    bones[i].setTranslation(at.toArray());
    (parent ? bones[BONE_ID.get(parent)] : scene).addChild(bones[i]);
  });
  if (fine) for (const [name, parent] of FINE_BONES) {
    const node = doc.createNode(name).setTranslation(joints[name].clone().sub(joints[parent]).toArray());
    bones[BONE_ID.get(parent)].addChild(node);
    bones.push(node);
  }
  const skinOf = (list) => {
    const inverse = new Float32Array(list.length * 16);
    list.forEach(([name], i) => new THREE.Matrix4().makeTranslation(joints[name].clone().negate()).toArray(inverse, i * 16));
    const skin = doc.createSkin('skeleton').setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(inverse).setBuffer(buffer)).setSkeleton(bones[0]);
    list.forEach((_, i) => skin.addJoint(bones[i]));
    return skin;
  };
  const plainSkin = skinOf(BONES);
  const fineSkin = fine ? skinOf([...BONES, ...FINE_BONES]) : plainSkin;
  for (const [name, index] of Object.entries(levels)) {
    const map = new Map();
    const compact = Uint32Array.from(index, (v) => {
      if (!map.has(v)) map.set(v, map.size);
      return map.get(v);
    });
    const ids = [...map.keys()];
    const pick = (src, n, T) => T.from(ids.flatMap((v) => Array.from(src.slice(v * n, v * n + n))));
    const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    const prim = doc.createPrimitive()
      .setIndices(accessor('SCALAR', compact.length && map.size < 65536 ? Uint16Array.from(compact) : compact))
      .setAttribute('POSITION', accessor('VEC3', pick(position, 3, Float32Array)))
      .setAttribute('NORMAL', accessor('VEC3', pick(normal, 3, Float32Array)))
      .setAttribute('TEXCOORD_0', accessor('VEC2', pick(uv, 2, Float32Array)))
      .setAttribute('JOINTS_0', accessor('VEC4', pick(name === 'person' ? out.joints : out.joints.map(coarse), 4, Uint8Array)))
      .setAttribute('WEIGHTS_0', accessor('VEC4', pick(out.weights, 4, Float32Array)))
      .setMaterial(material);
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)).setSkin(name === 'person' ? fineSkin : plainSkin));
  }

  // Clips; the hips rise and fall so that the lower foot always meets the ground
  const footPoints = ['l', 'r'].flatMap((s) => [
    [`foot_${s}`, new THREE.Vector3(joints[`foot_${s}`].x, 0, joints[`foot_${s}`].z - 0.045)],
    [`toe_${s}`, new THREE.Vector3(joints[`toe_${s}`].x, 0, joints[`toe_${s}`].z + 0.03)],
  ]);
  for (const [clip, def] of Object.entries(poses(joints))) {
    const times = new Float32Array(def.frames + 1).map((_, i) => (i / def.frames) * def.seconds);
    const tracks = new Map(BONES.map(([n]) => [n, []]));
    const heights = [];
    for (let i = 0; i <= def.frames; i++) {
      const pose = def.at(i / def.frames);
      const world = new Map();
      for (const [name, parent] of BONES) {
        const q = pose[name] ?? new THREE.Quaternion();
        const local = new THREE.Matrix4().compose(joints[name].clone().sub(parent ? joints[parent] : new THREE.Vector3()), q, new THREE.Vector3(1, 1, 1));
        world.set(name, parent ? world.get(parent).clone().multiply(local) : local);
        const track = tracks.get(name);
        const last = track.at(-1);
        if (last && last.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        track.push(q.clone());
      }
      const low = Math.min(...footPoints.map(([bone, at]) => at.clone().sub(joints[bone]).applyMatrix4(world.get(bone)).y));
      heights.push(def.stand ? joints.hips.y - low : def.height);
    }
    const animation = doc.createAnimation(clip);
    const input = doc.createAccessor().setType('SCALAR').setArray(times).setBuffer(buffer);
    const channel = (node, targetPath, type, array) => {
      const sampler = doc.createAnimationSampler().setInput(input).setOutput(doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)).setInterpolation('LINEAR');
      animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(targetPath).setSampler(sampler));
    };
    BONES.forEach(([name], i) => channel(bones[i], 'rotation', 'VEC4', Float32Array.from(tracks.get(name).flatMap((q) => q.toArray()))));
    channel(bones[0], 'translation', 'VEC3', Float32Array.from(heights.flatMap((h) => [joints.hips.x, h, joints.hips.z])));
  }

  await doc.transform(resample(), reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `${id}.glb`);
  await io.write(file, doc);
  const height = Math.max(...out.position.filter((_, i) => i % 3 === 1));
  console.log(`${id}: ${height.toFixed(2)} m, ${full.length / 3} source triangles -> ${levels.person.length / 3} / ${levels.person_far.length / 3}, ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
}
