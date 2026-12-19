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
  | 'boarding'
  | 'seated'
  | 'exiting'
  | 'panicking';

export interface HumanRig {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction>;
  currentClipName: string;
  shadowDisc: THREE.Mesh;
  dispose: () => void;
}

const SKIN_TONES = [0xf2c29b, 0xe0a57c, 0xc98a5b, 0xa86b42, 0x6b4228, 0xf7d7bd];
const HAIR_TONES = [0x1c1917, 0x3b2314, 0x6b4423, 0x1e293b, 0x78350f];
const PANTS_TONES = [0x1e293b, 0x334155, 0x3b332b, 0x1e3a5f, 0x475569];
const SHOE_TONES = [0xf1f5f9, 0x1e293b, 0x451a03, 0x334155];
const BAG_TONES = [0x1e293b, 0x78350f, 0x475569, 0x0f172a];

export function buildHumanRig(
  seed: number,
  outfitHex: string,
  textures: TextureBundle
): HumanRig | null {
  const gltf = assetLoader.getCachedHumanGLB();
  if (!gltf) return null;
  return buildHumanRigFromGLTF(gltf, seed, outfitHex, textures);
}

export async function loadAndBuildHumanRig(
  seed: number,
  outfitHex: string,
  textures: TextureBundle
): Promise<HumanRig> {
  const gltf = await assetLoader.loadHumanGLB();
  return buildHumanRigFromGLTF(gltf, seed, outfitHex, textures);
}

export function buildHumanRigFromGLTF(
  gltf: GLTF,
  seed: number,
  outfitHex: string,
  textures: TextureBundle
): HumanRig {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const skinColor = SKIN_TONES[seed % SKIN_TONES.length];
  const hairColor = HAIR_TONES[(seed * 3) % HAIR_TONES.length];
  const pantsColor = PANTS_TONES[(seed * 5) % PANTS_TONES.length];
  const shoeColor = SHOE_TONES[(seed * 7) % SHOE_TONES.length];
  const bagColor = BAG_TONES[(seed * 11) % BAG_TONES.length];
  const useDressShirt = seed % 2 === 1;
  const useBobHair = seed % 3 === 1;
  const hasBag = seed % 3 === 0;

  const root = new THREE.Group();

  // Clone SkinnedMesh hierarchy safely via SkeletonUtils
  const modelRoot = SkeletonUtils.clone(gltf.scene);
  modelRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    // Seed-driven outfit, hairstyle, and accessory variation
    if (mesh.name === 'mesh_shirt_tee') {
      mesh.visible = !useDressShirt;
    } else if (mesh.name === 'mesh_shirt_dress') {
      mesh.visible = useDressShirt;
    } else if (mesh.name === 'mesh_hair_short') {
      mesh.visible = !useBobHair;
    } else if (mesh.name === 'mesh_hair_bob') {
      mesh.visible = useBobHair;
    } else if (mesh.name === 'mesh_bag') {
      mesh.visible = hasBag;
    }

    const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!srcMat) return;
    const mat = track(srcMat.clone()) as THREE.MeshStandardMaterial;
    if (mat.name === 'human_shirt') {
      mat.color.set(outfitHex);
      mat.map = textures.humanShirtWeaveMap;
      mat.bumpMap = textures.humanFabricBump;
      mat.bumpScale = 0.012;
      mat.needsUpdate = true;
    } else if (mat.name === 'human_pants') {
      mat.color.setHex(pantsColor);
      mat.map = textures.humanPantsWeaveMap;
      mat.bumpMap = textures.humanFabricBump;
      mat.bumpScale = 0.016;
      mat.needsUpdate = true;
    } else if (mat.name === 'human_face') {
      mat.color.setHex(skinColor);
      mat.map = textures.humanFaceMap;
      mat.roughness = 0.58;
      mat.needsUpdate = true;
    } else if (mat.name === 'human_skin') {
      mat.color.setHex(skinColor);
      mat.roughness = 0.6;
    } else if (mat.name === 'human_hair') {
      mat.color.setHex(hairColor);
    } else if (mat.name === 'human_shoes') {
      mat.color.setHex(shoeColor);
    } else if (mat.name === 'human_bag') {
      mat.color.setHex(bagColor);
    }
    mat.transparent = false;
    mat.opacity = 1;
    mat.depthWrite = true;
    mat.alphaTest = 0;
    mat.needsUpdate = true;
    mesh.material = mat;
  });
  root.add(modelRoot);

  // Soft contact shadow at feet (y=0)
  const shadowGeo = track(new THREE.PlaneGeometry(0.66, 0.66));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.position.y = 0.02;
  root.add(shadowDisc);

  // Bind AnimationMixer & all exported AnimationClips
  const mixer = new THREE.AnimationMixer(modelRoot);
  const actions: Record<string, THREE.AnimationAction> = {};
  for (const clip of gltf.animations) {
    const action = mixer.clipAction(clip);
    if (clip.name === 'board' || clip.name === 'exit') {
      action.setLoop(THREE.LoopRepeat, Infinity);
    }
    actions[clip.name] = action;
  }

  const initialAction = actions.idle ?? Object.values(actions)[0];
  initialAction?.play();

  return {
    root,
    mixer,
    actions,
    currentClipName: initialAction?.getClip().name ?? 'idle',
    shadowDisc,
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(modelRoot);
      disposables.forEach((d) => d.dispose());
    },
  };
}

/**
 * Maps game state to rigged GLB animation clip and smoothly cross-fades via AnimationMixer.
 */
export function animateHumanRig(
  rig: HumanRig,
  state: HumanAnimState,
  _phase: number,
  dt: number
): void {
  const clipMap: Record<HumanAnimState, string> = {
    idle: 'idle',
    walking: 'walk',
    running: 'run',
    panicking: 'run',
    hailing: 'hail',
    boarding: 'board',
    seated: 'sit',
    exiting: 'exit',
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

  rig.shadowDisc.visible = state !== 'seated';
  rig.mixer.update(Math.min(0.08, Math.max(0.001, dt)));
}
