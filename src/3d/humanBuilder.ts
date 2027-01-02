import { skipWhenHidden } from './skipHidden';
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { assetLoader } from './assetLoader';
import { foldHands, type FineHands } from './hands';
import { look } from './look';
import { timed } from './pace';
import type { TextureBundle } from './textures';

export type HumanAnimState =
  | 'idle'
  | 'talking'
  | 'walking'
  | 'running'
  | 'hailing'
  | 'seated'
  | 'lying'
  | 'kneeling'
  | 'panicking';

export interface HumanRig {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction>;
  currentClipName: string;
  /** Marks where the soft shadow at the feet lies; all of them are drawn at once by `FootShadows`. */
  shadowDisc: THREE.Object3D;
  /** What moves; the simpler shape for a distance; whether that one is shown now. */
  body: THREE.Object3D;
  far: THREE.SkinnedMesh | null;
  /** Fingers that move, for whoever needs them; see `Hands`. */
  fine: FineHands | null;
  simple: boolean;
  /** Seconds until one movement has passed into the next. */
  fadeS: number;
  /** Drawn together with others, see `Crowd`. */
  inCrowd: boolean;
  /** Chooses the detail level for the current viewing distance. */
  setDistance: (metres: number) => void;
  dispose: () => void;
}

/** Distance at which the simplified body takes over. */
const FAR_DETAIL_M = 22;
/** Metres per second covered by one second of each clip. */
const WALK_CLIP_SPEED = 1.15;
const RUN_CLIP_SPEED = 2.4;

export function buildHumanRig(seed: number, textures: TextureBundle): HumanRig | null {
  const gltf = assetLoader.getCachedHumanGLB(seed);
  return gltf && buildHumanRigFromGLTF(gltf, seed, textures);
}

export type Staff = 'officer' | 'medic' | 'medic_b';

/** Neighbours in a list of rising numbers, as first and last. */
function ranges(list: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const n of list) {
    const last = out.at(-1);
    if (last && last[1] === n - 1) last[1] = n;
    else out.push([n, n]);
  }
  return out;
}

/** Blue gloves, for whoever helps: the hands are found by the bones that move them. */
export function wearGloves(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const hands = mesh.skeleton.bones.flatMap((b, i) => (/^(hand|finger)/.test(b.name) ? [i] : []));
    const material = (mesh.material as THREE.MeshStandardMaterial).clone();
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vGlove;').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvGlove = 0.0;\nfor (int i = 0; i < 4; i++) if (${ranges(hands).map(([a, b]) => `(skinIndex[i] > ${(a - 0.5).toFixed(1)} && skinIndex[i] < ${(b + 0.5).toFixed(1)})`).join(' || ')}) vGlove += skinWeight[i];`
      );
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlove;').replace('#include <map_fragment>', '#include <map_fragment>\nif (vGlove > 0.55) diffuseColor.rgb = vec3(0.07, 0.24, 0.55);');
    };
    material.customProgramCacheKey = () => `gloves-${hands.join()}`;
    mesh.material = material;
  });
}

/** Legs side by side and both hands on the body, for somebody who lies on a stretcher. `k` from 0 to 1. */
export function stretchOut(root: THREE.Object3D, k: number): void {
  const bone = (name: string) => root.getObjectByName(name);
  for (const [from, to] of [['thigh_l', 'thigh_r'], ['shin_l', 'shin_r'], ['foot_l', 'foot_r'], ['clavicle_r', 'clavicle_l'], ['arm_r', 'arm_l'], ['forearm_r', 'forearm_l'], ['hand_r', 'hand_l']]) {
    const [a, b] = [bone(from), bone(to)];
    if (a && b) b.quaternion.slerp(new THREE.Quaternion(a.quaternion.x, -a.quaternion.y, -a.quaternion.z, a.quaternion.w), k);
  }
  // The legs of somebody who has fallen lie apart: side by side they fit on the bed and under the blanket
  root.updateWorldMatrix(true, true);
  const [up, hip, foot] = [new THREE.Vector3(0, 1, 0).transformDirection(root.matrixWorld), new THREE.Vector3(), new THREE.Vector3()];
  for (const side of ['l', 'r'] as const) {
    const thigh = bone(`thigh_${side}`);
    const end = bone(`foot_${side}`);
    if (!thigh?.parent || !end) continue;
    root.worldToLocal(thigh.getWorldPosition(hip));
    root.worldToLocal(end.getWorldPosition(foot));
    const off = Math.atan2(foot.x - hip.x * 0.9, foot.z - hip.z);
    const world = thigh.getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromAxisAngle(up, -off * k));
    thigh.quaternion.copy(thigh.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
  }
}

const CARRIED = ['spine', 'chest', 'neck', 'head', ...['l', 'r'].flatMap((s) => ['clavicle', 'arm', 'forearm', 'hand', 'thigh', 'shin', 'foot'].map((b) => `${b}_${s}`))];
const clips = new WeakMap<THREE.Object3D, Map<THREE.Object3D, THREE.Quaternion>>();
/** The mixer writes a bone only when its clip moves it: what was added to the clip last time is taken off first. */
export function handsOff(root: THREE.Object3D): void {
  for (const [bone, q] of clips.get(root) ?? []) bone.quaternion.copy(q);
}
export function keepClip(root: THREE.Object3D): void {
  let known = clips.get(root);
  if (!known) clips.set(root, (known = new Map()));
  for (const name of CARRIED) {
    const bone = root.getObjectByName(name);
    if (bone) known.set(bone, (known.get(bone) ?? new THREE.Quaternion()).copy(bone.quaternion));
  }
}

/**
 * Lying across somebody's forearms: the back a little rounded, legs hanging from the knees, one hand on the
 * belly, the other arm (`limp`: 1 the left, -1 the right) hanging down. `k` from 0 to 1.
 */
export function cradle(root: THREE.Object3D, k: number, limp: 1 | -1): void {
  if (k <= 0.001) return;
  const bone = (name: string) => root.getObjectByName(name);
  const d = Math.PI / 180;
  const q = new THREE.Quaternion();
  const turn = (name: string, x: number, y = 0, z = 0) => bone(name)?.quaternion.slerp(q.setFromEuler(new THREE.Euler(x * d, y * d, z * d, 'YXZ')), k);
  turn('spine', 11);
  turn('chest', 9);
  turn('neck', 9);
  turn('head', 7, -16 * limp);
  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    turn(`thigh_${side}`, -13, 0, -3 * s);
    turn(`shin_${side}`, 78 + 4 * s);
    turn(`foot_${side}`, 18);
  }
  root.updateWorldMatrix(true, true);
  const [a, b, want, now] = Array.from({ length: 4 }, () => new THREE.Vector3());
  const aim = (name: string, child: string, x: number, y: number, z: number) => {
    const [from, to] = [bone(name), bone(child)];
    if (!from?.parent || !to) return;
    now.copy(to.getWorldPosition(b)).sub(from.getWorldPosition(a)).normalize();
    want.set(x, y, z).transformDirection(root.matrixWorld).normalize();
    const world = from.getWorldQuaternion(new THREE.Quaternion()).premultiply(q.setFromUnitVectors(now, want));
    from.quaternion.slerp(from.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world), k);
    from.updateWorldMatrix(false, true);
  };
  const [loose, lies] = limp > 0 ? ['l', 'r'] : ['r', 'l'];
  aim(`arm_${loose}`, `forearm_${loose}`, limp * 0.42, -0.72, 0.5);
  aim(`forearm_${loose}`, `hand_${loose}`, limp * 0.1, -0.95, 0.25);
  aim(`arm_${lies}`, `forearm_${lies}`, -limp * 0.1, 0.34, 0.94);
  aim(`forearm_${lies}`, `hand_${lies}`, limp * 0.86, 0.12, 0.3);
}

/** People on duty, loaded when an accident first needs them. */
export async function loadAndBuildStaff(who: Staff, textures: TextureBundle): Promise<HumanRig> {
  return buildHumanRigFromGLTF(await assetLoader.loadStaffGLB(who), 5, textures);
}

export async function loadAndBuildHumanRig(seed: number, textures: TextureBundle): Promise<HumanRig> {
  return buildHumanRigFromGLTF(await assetLoader.loadHumanGLB(seed), seed, textures);
}

/** About how long somebody talks and then listens; the other one is half of it behind. */
export const TALK_S = 9;
const talks = new WeakMap<THREE.AnimationClip, THREE.AnimationClip>();

/** Standing and telling something: the idle clip, with the hands and the head of somebody who talks. */
function talkOf(idle: THREE.AnimationClip): THREE.AnimationClip {
  const known = talks.get(idle);
  if (known) return known;
  // Whole rounds of the idle clip, so that it closes without a jerk
  const SECONDS = idle.duration * Math.max(1, Math.round(TALK_S / idle.duration));
  const STEPS = 54;
  const [q, turn, rest, e] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Euler()];
  const deg = Math.PI / 180;
  // Talks for the first five seconds, then listens and nods
  const talking = (t: number) => THREE.MathUtils.smoothstep(t, 0.2, 0.9) * (1 - THREE.MathUtils.smoothstep(t, 4.6, 5.4));
  const beat = (t: number, k: number, shift = 0) => Math.sin((t / SECONDS) * Math.PI * 2 * k + shift);
  const restOf = (bone: string) => {
    const track = idle.tracks.find((k) => k.name === `${bone}.quaternion`);
    return track ? new THREE.Quaternion().fromArray(track.values) : null;
  };
  const extra: Record<string, (t: number) => [x: number, y: number, z: number]> = {
    arm_r: (t) => [-(16 + beat(t, 7) * 7) * talking(t), 0, -beat(t, 4) * 4 * talking(t)],
    forearm_r: (t) => [-(62 + beat(t, 7, 0.8) * 16) * talking(t), 0, 0],
    arm_l: (t) => [-(8 + beat(t, 5, 1) * 6) * talking(t), 0, 0],
    forearm_l: (t) => [-(34 + beat(t, 5, 1.7) * 18) * talking(t), 0, 0],
    head: (t) => [(1 - talking(t)) * Math.max(0, beat(t, 9)) * 7 + beat(t, 6) * 2 * talking(t), beat(t, 3) * 5, 0],
  };
  const tracks = idle.tracks.map((track) => {
    const name = track.name.replace('.quaternion', '');
    const add = track.name.endsWith('.quaternion') ? extra[name] : undefined;
    const from = add && restOf(name);
    if (!add || !from) return track;
    const sample = track.InterpolantFactoryMethodLinear(new Float32Array(4)) as THREE.Interpolant;
    const upper = name.startsWith('forearm') ? restOf(name.replace('forearm', 'arm')) : null;
    const [times, values] = [[] as number[], [] as number[]];
    for (let i = 0; i <= STEPS; i++) {
      const t = (i / STEPS) * SECONDS;
      times.push(t);
      q.fromArray(sample.evaluate(t % idle.duration) as unknown as number[]);
      const [x, y, z] = add(t);
      turn.setFromEuler(e.set(x * deg, y * deg, z * deg));
      // The elbow bends about the axis of the body, seen from the hanging arm
      if (upper) turn.premultiply(rest.copy(upper).invert()).multiply(upper);
      q.premultiply(turn).toArray(values, i * 4);
    }
    return new THREE.QuaternionKeyframeTrack(track.name, times, values);
  });
  const talk = new THREE.AnimationClip('talk', SECONDS, tracks);
  talks.set(idle, talk);
  return talk;
}

function buildHumanRigFromGLTF(gltf: GLTF, seed: number, textures: TextureBundle): HumanRig {
  return timed('person', () => makeHumanRig(gltf, seed, textures));
}

const feet = new Set<HumanRig>();
const MOST_FEET = 64;

/** The soft contact shadows of everybody in one draw call. */
export class FootShadows {
  readonly mesh: THREE.InstancedMesh;

  constructor(map: THREE.Texture) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.66, 0.66).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }),
      MOST_FEET
    );
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  /** Once a picture, when everybody stands where they are drawn. */
  update(): void {
    let n = 0;
    for (const { root, shadowDisc } of feet) {
      if (n >= MOST_FEET || !root.visible || !shadowDisc.visible || !root.parent?.visible) continue;
      shadowDisc.updateWorldMatrix(true, false);
      this.mesh.setMatrixAt(n++, shadowDisc.matrixWorld);
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/**
 * For a picture in which nothing else is put in its place anew: people are, with their bones. Some of them have been
 * moved only in part since the last picture, and would be drawn a step beside the seat they sit on.
 */
export function settleFigures(): void {
  for (const { root, body } of feet) {
    if (!root.visible || !body.visible || !root.parent?.visible) continue;
    root.parent.updateWorldMatrix(true, false);
    root.updateMatrixWorld(true);
  }
}

const reach = new WeakMap<THREE.BufferGeometry, THREE.Sphere>();

function makeHumanRig(gltf: GLTF, seed: number, textures: TextureBundle): HumanRig {
  const root = new THREE.Group();
  const fine = foldHands(gltf.scene);
  const body = SkeletonUtils.clone(gltf.scene);
  let near: THREE.Object3D | null = null;
  let far: THREE.Object3D | null = null;
  body.traverse((obj) => {
    const mesh = obj as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    if (mesh.name === 'person_far') far = mesh;
    else near = mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Animated bounds are not recomputed, so allow for raised arms and long strides
    // Reckoned once for everybody who wears this figure: it means bending every point by its bones
    const known = reach.get(mesh.geometry);
    if (known) mesh.boundingSphere = known.clone();
    else {
      mesh.computeBoundingSphere();
      mesh.boundingSphere!.radius *= 1.35;
      reach.set(mesh.geometry, mesh.boundingSphere!.clone());
    }
  });
  // People who share a model still differ in height
  body.scale.setScalar(0.95 + ((seed * 37) % 11) / 100);
  root.add(body);

  const shadowDisc = new THREE.Object3D();
  shadowDisc.position.y = 0.02;
  root.add(shadowDisc);

  const mixer = new THREE.AnimationMixer(body);
  const actions: Record<string, THREE.AnimationAction> = {};
  for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
  const idle = gltf.animations.find((c) => c.name === 'idle');
  if (idle) actions.talk = mixer.clipAction(talkOf(idle));
  actions.idle?.play();

  const rig: HumanRig = {
    root,
    mixer,
    actions,
    currentClipName: 'idle',
    shadowDisc,
    body,
    far,
    fine,
    simple: false,
    fadeS: 0,
    inCrowd: false,
    setDistance(metres) {
      const simple = metres > (look.hd && look.lean ? 14 : FAR_DETAIL_M);
      rig.simple = simple && far !== null;
      if (near) near.visible = !simple;
      if (far) far.visible = simple;
      shadowDisc.visible = metres < 45;
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(body);
      feet.delete(rig);
    },
  };
  rig.setDistance(0);
  feet.add(rig);
  // Bones draw nothing: the list of what is to be drawn need not go through them
  const hips = body.getObjectByName('hips');
  if (hips) hips.visible = false;
  skipWhenHidden(body);
  return rig;
}

/**
 * Maps game state to rigged GLB animation clip and smoothly cross-fades via AnimationMixer.
 */
export function animateHumanRig(
  rig: HumanRig,
  state: HumanAnimState,
  phase: number,
  dt: number,
  groundSpeed = 0
): void {
  const clipMap: Record<HumanAnimState, string> = {
    idle: 'idle',
    walking: 'walk',
    running: 'run',
    panicking: 'run',
    hailing: 'hail',
    talking: 'talk',
    seated: 'sit',
    lying: 'lie',
    kneeling: 'kneel',
  };

  const desiredClip = clipMap[state] ?? 'idle';
  const nextAction = rig.actions[desiredClip] ?? rig.actions.idle;
  const prevAction = rig.actions[rig.currentClipName];

  if (nextAction && desiredClip !== rig.currentClipName) {
    nextAction.reset();
    nextAction.setEffectiveTimeScale(state === 'panicking' ? 1.35 : 1.0);
    nextAction.setEffectiveWeight(1.0);
    nextAction.play();
    if (prevAction && prevAction !== nextAction) {
      const fadeSec = desiredClip === 'sit' || rig.currentClipName === 'sit' ? 0.04 : 0.2;
      prevAction.crossFadeTo(nextAction, fadeSec, true);
      rig.fadeS = fadeSec + 0.05;
    }
    rig.currentClipName = desiredClip;
  }

  // Two who talk keep to the same clock: one tells, the other listens
  if (state === 'talking' && nextAction) nextAction.time = phase % nextAction.getClip().duration;

  // Match the stride to the speed over ground, so feet do not slide
  if (groundSpeed > 0) {
    const natural = desiredClip === 'run' ? RUN_CLIP_SPEED : WALK_CLIP_SPEED;
    nextAction?.setEffectiveTimeScale(THREE.MathUtils.clamp(groundSpeed / natural, 0.6, 1.6));
  }

  rig.shadowDisc.visible = state !== 'seated';
  const step = Math.min(0.08, Math.max(0.001, dt));
  rig.fadeS = Math.max(0, rig.fadeS - step);
  if (rig.inCrowd && nextAction && rig.fadeS <= 0) {
    // Only the clock goes on; the bones are not needed for a picture that is written down already
    nextAction.time = (nextAction.time + step * nextAction.getEffectiveTimeScale()) % nextAction.getClip().duration;
    return;
  }
  rig.mixer.update(step);
}
