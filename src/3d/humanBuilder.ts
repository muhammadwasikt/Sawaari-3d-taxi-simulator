import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { assetLoader } from './assetLoader';
import type { TextureBundle } from './textures';

export type HumanAnimState =
  | 'idle'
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
  shadowDisc: THREE.Mesh;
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

/** Blue gloves, for whoever helps: the hands are found by the bones that move them. */
export function wearGloves(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const hands = mesh.skeleton.bones.flatMap((b, i) => (/^hand_/.test(b.name) ? [i] : []));
    const material = (mesh.material as THREE.MeshStandardMaterial).clone();
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vGlove;').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvGlove = 0.0;\nfor (int i = 0; i < 4; i++) if (${hands.map((h) => `abs(skinIndex[i] - ${h.toFixed(1)}) < 0.5`).join(' || ')}) vGlove += skinWeight[i];`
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
  for (const [name, turn] of [['thigh_l', 1], ['thigh_r', -1]] as const) {
    // Closer together than on the road
    const b = bone(name);
    if (b) b.rotation.z += (turn * 0.17 - b.rotation.z) * k * 0.5;
  }
}

/** People on duty, loaded when an accident first needs them. */
export async function loadAndBuildStaff(who: Staff, textures: TextureBundle): Promise<HumanRig> {
  return buildHumanRigFromGLTF(await assetLoader.loadStaffGLB(who), 5, textures);
}

export async function loadAndBuildHumanRig(seed: number, textures: TextureBundle): Promise<HumanRig> {
  return buildHumanRigFromGLTF(await assetLoader.loadHumanGLB(seed), seed, textures);
}

function buildHumanRigFromGLTF(gltf: GLTF, seed: number, textures: TextureBundle): HumanRig {
  const root = new THREE.Group();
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
    mesh.computeBoundingSphere();
    mesh.boundingSphere!.radius *= 1.35;
  });
  // People who share a model still differ in height
  body.scale.setScalar(0.95 + ((seed * 37) % 11) / 100);
  root.add(body);

  // Soft contact shadow at the feet
  const shadowGeo = new THREE.PlaneGeometry(0.66, 0.66).rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -8,
  });
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.position.y = 0.02;
  root.add(shadowDisc);

  const mixer = new THREE.AnimationMixer(body);
  const actions: Record<string, THREE.AnimationAction> = {};
  for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
  actions.idle?.play();

  const rig: HumanRig = {
    root,
    mixer,
    actions,
    currentClipName: 'idle',
    shadowDisc,
    setDistance(metres) {
      const simple = metres > FAR_DETAIL_M;
      if (near) near.visible = !simple;
      if (far) far.visible = simple;
      shadowDisc.visible = metres < 45;
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(body);
      shadowGeo.dispose();
      shadowMat.dispose();
    },
  };
  rig.setDistance(0);
  return rig;
}

/**
 * Maps game state to rigged GLB animation clip and smoothly cross-fades via AnimationMixer.
 */
export function animateHumanRig(
  rig: HumanRig,
  state: HumanAnimState,
  _phase: number,
  dt: number,
  groundSpeed = 0
): void {
  const clipMap: Record<HumanAnimState, string> = {
    idle: 'idle',
    walking: 'walk',
    running: 'run',
    panicking: 'run',
    hailing: 'hail',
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
    }
    rig.currentClipName = desiredClip;
  }

  // Match the stride to the speed over ground, so feet do not slide
  if (groundSpeed > 0) {
    const natural = desiredClip === 'run' ? RUN_CLIP_SPEED : WALK_CLIP_SPEED;
    nextAction?.setEffectiveTimeScale(THREE.MathUtils.clamp(groundSpeed / natural, 0.6, 1.6));
  }

  if (state === 'seated') rig.shadowDisc.visible = false;
  rig.mixer.update(Math.min(0.08, Math.max(0.001, dt)));
}
