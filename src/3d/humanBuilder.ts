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

/** People on duty, loaded when an accident first needs them. */
export async function loadAndBuildStaff(who: 'officer' | 'medic', textures: TextureBundle): Promise<HumanRig> {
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
    opacity: 0.45,
    depthWrite: false,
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
