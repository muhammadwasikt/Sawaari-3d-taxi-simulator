import { slice, timed } from './pace';
import * as THREE from 'three';
import { skipWhenHidden } from './skipHidden';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { assetLoader } from './assetLoader';
import { createLicensePlateTexture, type TextureBundle } from './textures';
import { mergeInSteps, mergeStaticMeshes } from './mergeStatic';
import { CRACK_FROM, crackShows } from './vehicles/crack';
import {
  createCanvas, createGlass, createSeam,
  createLens,
  createPaint,
  PAINT_ROUGHNESS,
  taxiSignTexture,
  trimMaterials,
} from './vehicles/vehicleMaterials';
import type { DamageState, VehicleSpec } from '../types';

export interface VehicleWheelRig {
  steerPivot: THREE.Group;
  spinMesh: THREE.Group;
  isFront: boolean;
  isLeft: boolean;
  restLocalY: number;
}

interface DeformableMeshRecord {
  mesh: THREE.Mesh;
  basePositions: Float32Array;
  baseNormals?: Float32Array;
  /** Smallest and largest x and z. */
  reach?: [number, number, number, number];
}

export interface VehicleModelInstance {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  frontBumper: THREE.Group;
  rearBumper: THREE.Group;
  hoodMesh: THREE.Mesh | null;
  /** The dark room under the bonnet of the player's car. */
  engineBay?: THREE.Mesh;
  leftSideGroup: THREE.Group;
  rightSideGroup: THREE.Group;
  passengerDoorPivot: THREE.Group;
  steeringWheelPivot?: THREE.Object3D;
  /** The driver's own door, on cars that have one. */
  driverDoorPivot: THREE.Object3D | null;
  /** Cheap stand-in for a distant car; shown by setVehicleDetail. */
  farModel: THREE.Object3D | null;
  windshieldCrackPlane: THREE.Mesh;
  paintMaterial: THREE.MeshPhysicalMaterial;
  headlightMaterials: THREE.MeshStandardMaterial[];
  /** The bulbs are seen behind clear glass. */
  clearLamps: boolean;
  taillightMaterial: THREE.MeshStandardMaterial;
  brakeLightMaterial: THREE.MeshStandardMaterial;
  reverseLightMaterial: THREE.MeshStandardMaterial;
  indicatorLeftMat: THREE.MeshStandardMaterial;
  indicatorRightMat: THREE.MeshStandardMaterial;
  taxiSignMat: THREE.MeshStandardMaterial | null;
  lightbarRedMat: THREE.MeshStandardMaterial | null;
  lightbarBlueMat: THREE.MeshStandardMaterial | null;
  wheels: VehicleWheelRig[];
  contactShadow: THREE.Mesh;
  isTwoWheeler: boolean;
  /** Crank and legs of a cyclist. */
  pedals?: THREE.Object3D[];
  /** Moves the legs of a real person along with the cranks. */
  turnPedals?: (angle: number) => void;
  deformableMeshes: DeformableMeshRecord[];
  lastDamageKey: string;
  dispose: () => void;
}
const WORKING = /bus|van|truck/;

/** Picture that goes on the `livery` area of a model. */
const LIVERIES: Partial<Record<VehicleSpec['vehicleClass'], 'policeLiveryMap' | 'ambulanceLiveryMap' | 'garbageLiveryMap' | 'truckArtMap'>> = {
  art_truck: 'truckArtMap',
  moto_rickshaw: 'truckArtMap',
  police_sedan: 'policeLiveryMap',
  ambulance: 'ambulanceLiveryMap',
  garbage_truck: 'garbageLiveryMap',
};

export interface BuildVehicleOptions {
  paintHex?: string;
  isTaxi?: boolean;
  plateText?: string;
  textures: TextureBundle;
  isSoftwareGl?: boolean;
  /** The driver is a figure of his own, so the modelled one is left out. */
  noDriver?: boolean;
  /** Traffic: nothing opens or turns separately, so the whole body becomes a few meshes. */
  ambient?: boolean;
}

let driverSide: 'left' | 'right' = 'left';
const mirrored = new WeakMap<GLTF, GLTF>();

/** Where traffic keeps left, drivers sit on the right and passengers board on the left. */
export function setDriverSide(side: 'left' | 'right'): void {
  driverSide = side;
}

/** The same car the other way round. The files hold cars with the driver on the left. */
function forDriverSide(gltf: GLTF, vehicleClass: VehicleSpec['vehicleClass']): GLTF {
  if (driverSide === 'left' || vehicleClass === 'tuk_tuk') return gltf;
  const known = mirrored.get(gltf);
  if (known) return known;
  const scene = gltf.scene.clone(true);
  const done = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const other = (name: string) => name.replace(/_(fl|fr|rl|rr|l|r)$/, (m) => (name.startsWith('door') ? m : m.endsWith('l') ? `${m.slice(0, -1)}r` : `${m.slice(0, -1)}l`)).replace(/^(left|right)(?=_side)/, (m) => (m === 'left' ? 'right' : 'left'));
  scene.traverse((o) => {
    o.name = other(o.name);
    o.position.x *= -1;
    o.quaternion.set(o.quaternion.x, -o.quaternion.y, -o.quaternion.z, o.quaternion.w);
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as THREE.Material;
    if (!done.has(mesh.geometry)) done.set(mesh.geometry, mirrorGeometry(mesh.geometry, ['livery', 'livery_nose', 'taxi_sign'].includes(material.name)));
    mesh.geometry = done.get(mesh.geometry)!;
    // Lamps are switched by the name of their material
    if (/^(headlight|indicator)_[lr]$/.test(material.name)) {
      mesh.material = material.clone();
      (mesh.material as THREE.Material).name = other(material.name);
    }
  });
  const result = { ...gltf, scene } as GLTF;
  mirrored.set(gltf, result);
  return result;
}

function mirrorGeometry(source: THREE.BufferGeometry, hasText: boolean): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const { count, itemSize } = attribute;
    const data = new Float32Array(count * itemSize);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < itemSize; c++) data[i * itemSize + c] = attribute.getComponent(i, c);
      if (name === 'position' || name === 'normal') data[i * itemSize] *= -1;
      // Words must not come out in mirror writing
      if (name === 'uv' && hasText) data[i * itemSize] = 1 - data[i * itemSize];
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, itemSize));
  }
  const index = source.index!.clone();
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  return out.setIndex(index);
}

export async function loadAndBuildVehicleModel(
  spec: VehicleSpec,
  options: BuildVehicleOptions
): Promise<VehicleModelInstance> {
  const gltf = forDriverSide(await assetLoader.loadVehicleGLB(spec.model ?? spec.vehicleClass), spec.vehicleClass);
  return timed(spec.vehicleClass, () => mergeVehicleParts(buildVehicleModelFromGLTF(spec, gltf, options), options.ambient));
}

export function buildVehicleModelFromCached(
  spec: VehicleSpec,
  options: BuildVehicleOptions
): VehicleModelInstance | null {
  const gltf = assetLoader.getCachedVehicleGLB(spec.model ?? spec.vehicleClass);
  if (!gltf) return null;
  return timed(spec.vehicleClass, () => mergeVehicleParts(buildVehicleModelFromGLTF(spec, forDriverSide(gltf, spec.vehicleClass), options), options.ambient));
}

/**
 * Joins the fixed parts of a car by material. Doors, bumpers, side panels, the
 * bonnet, wheels, the steering wheel and dentable panels keep their own nodes,
 * so animation and damage work exactly as before.
 */
function mergeVehicleParts(model: VehicleModelInstance, ambient = false): VehicleModelInstance {
  if (ambient && model.farModel) {
    const work = mergeAmbientVehicle(model);
    while (!work.next().done);
    return model;
  }
  const moving = new Set<THREE.Object3D>([
    model.frontBumper,
    model.rearBumper,
    model.leftSideGroup,
    model.rightSideGroup,
    model.passengerDoorPivot,
    model.windshieldCrackPlane,
    model.contactShadow,
    ...model.deformableMeshes.map((d) => d.mesh),
    ...model.wheels.map((w) => w.spinMesh),
  ]);
  if (model.hoodMesh) moving.add(model.hoodMesh);
  if (model.steeringWheelPivot) moving.add(model.steeringWheelPivot);
  if (model.driverDoorPivot) moving.add(model.driverDoorPivot);
  for (const name of ['pane_drv', 'pane_kerb', 'wipers_rest']) {
    const pane = model.root.getObjectByName(name);
    if (pane) moving.add(pane);
  }
  for (const name of ['rear_door_l', 'rear_door_r']) {
    const door = model.chassisGroup.getObjectByName(name);
    if (door) moving.add(door);
  }
  // Detail groups that switch themselves off with distance stay as they are
  model.root.traverse((o) => (o as THREE.LOD).isLOD && moving.add(o));

  const owned: THREE.BufferGeometry[] = [];
  const mergeInside = (part: THREE.Object3D): void => {
    const inner = new Set(moving);
    inner.delete(part);
    owned.push(...mergeStaticMeshes(part, inner));
  };
  mergeInside(model.chassisGroup);
  for (const part of moving) {
    const single = (part as THREE.Mesh).isMesh || (part as THREE.LOD).isLOD;
    if (!single && part.visible) mergeInside(part);
  }
  if (model.farModel) {
    // Glass, lamps and the dark layer under the paint bend with the panels
    const dented = new Set(model.deformableMeshes.map((d) => d.mesh));
    for (const part of [model.chassisGroup, model.leftSideGroup, model.rightSideGroup]) {
      for (const child of part.children) {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh && !dented.has(mesh)) model.deformableMeshes.push(asDeformable(mesh));
      }
    }
  }
  const dispose = model.dispose;
  model.dispose = () => {
    dents.delete(model);
    dispose();
    owned.forEach((g) => g.dispose());
  };
  return model;
}

const asDeformable = (mesh: THREE.Mesh): DeformableMeshRecord => ({
  mesh,
  // Of a shape that others wear too nothing is written, see `applyVehicleDamageVisuals`
  basePositions: mesh.geometry.userData.shared ? (mesh.geometry.getAttribute('position').array as Float32Array) : Float32Array.from(mesh.geometry.getAttribute('position').array),
});

/** The distant version of a car straight from its file, long before the whole model is built. */
export async function loadFarShape(spec: VehicleSpec): Promise<THREE.Object3D | null> {
  const gltf = forDriverSide(await assetLoader.loadVehicleGLB(spec.model ?? spec.vehicleClass), spec.vehicleClass);
  return gltf.scene.getObjectByName('far') ?? null;
}

/** Colour of a part of a distant car, by the name of its material. */
export const farColour = (spec: VehicleSpec, paint: string) => (material: string): string =>
  material === 'far_paint' ? paint : spec.vehicleClass === 'moto_rickshaw' ? '#e0a010' : rickshawTrim(paint)[material === 'canopy' ? 0 : 1];

/** Traffic cars: one mesh per material, all of it dentable, plus the four wheels. */
function* mergeAmbientVehicle(model: VehicleModelInstance, same: string | null = null): Generator<void> {
  const legs = PEDAL_PARTS.map((name) => model.chassisGroup.getObjectByName(name)).filter((o) => o !== undefined);
  // People and their helmets are set down later
  const figures: THREE.Object3D[] = [];
  model.chassisGroup.traverse((o) => (o.userData.figure || o.name === 'helmet') && figures.push(o));
  const owned = yield* mergeInSteps(model.chassisGroup, new Set<THREE.Object3D>([model.windshieldCrackPlane, ...legs, ...figures]), same);
  for (const f of figures) owned.push(...mergeStaticMeshes(f));
  if (legs.length === PEDAL_PARTS.length) model.pedals = legs;
  for (const [i, w] of model.wheels.entries()) owned.push(...(yield* mergeInSteps(w.spinMesh, undefined, same && `${same}:wheel${i}`)));
  model.deformableMeshes = [];
  for (const child of model.chassisGroup.children) {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) continue;
    // Lamps, lenses and glass add nothing to the shadow of the body
    const name = (mesh.material as THREE.Material).name;
    mesh.castShadow &&= name === 'paint_body' || name === 'trim';
    model.deformableMeshes.push(asDeformable(mesh));
  }
  const dispose = model.dispose;
  model.dispose = () => {
    dents.delete(model);
    dispose();
    owned.forEach((g) => g.dispose());
    // Copies that were made for dents
    for (const { mesh } of model.deformableMeshes) if (mesh.userData.dented && !mesh.geometry.userData.shared) mesh.geometry.dispose();
  };
}

/**
 * A car for the traffic, built in small pieces between the pictures.
 */
export async function buildAmbientVehicle(spec: VehicleSpec, options: BuildVehicleOptions): Promise<VehicleModelInstance> {
  const file = await assetLoader.loadVehicleGLB(spec.model ?? spec.vehicleClass);
  await slice();
  const gltf = forDriverSide(file, spec.vehicleClass);
  await slice();
  const model = timed(spec.vehicleClass, () => buildVehicleModelFromGLTF(spec, gltf, options));
  if (!model.farModel) return mergeVehicleParts(model, options.ambient);
  const work = mergeAmbientVehicle(model, `${spec.model ?? spec.vehicleClass}:${options.isTaxi ? 'taxi' : ''}:${driverSide}`);
  do await slice();
  while (!timed('car parts', () => work.next()).done);
  return model;
}

const PEDAL_PARTS = ['pedal_crank', 'pedal_thigh_l', 'pedal_shin_l', 'pedal_thigh_r', 'pedal_shin_r'];

/** Turns the cranks and brings both feet along: each leg is two bones between hip and pedal. */
export function pedal(model: VehicleModelInstance, angle: number): void {
  if (!model.pedals) return;
  const [crank, ...legs] = model.pedals;
  crank.rotation.x = angle;
  if (model.turnPedals) {
    model.turnPedals(angle);
    return;
  }
  for (const side of [0, 1]) {
    const [thigh, shin] = [legs[side * 2], legs[side * 2 + 1]];
    const a = angle + (side ? Math.PI : 0);
    const [l1, l2, r] = [0.43, 0.45, 0.17];
    const y = crank.position.y - Math.cos(a) * r + 0.03 - thigh.position.y;
    const z = crank.position.z - Math.sin(a) * r - thigh.position.z;
    const d = Math.min(l1 + l2 - 0.002, Math.hypot(y, z));
    // The knee points ahead
    const hip = Math.atan2(z, -y) + Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d));
    thigh.rotation.x = -hip;
    const ky = -Math.cos(hip) * l1;
    const kz = Math.sin(hip) * l1;
    shin.position.set(shin.position.x, thigh.position.y + ky, thigh.position.z + kz);
    shin.rotation.x = -Math.atan2(z - kz, -(y - ky));
  }
}

/** Swaps between the full car and its distant stand-in. */
/** Hidden versions of the car cost nothing per frame. */
export function skipHiddenParts(model: VehicleModelInstance): void {
  skipWhenHidden(model.root, model.chassisGroup, model.farModel, ...model.wheels.map((w) => w.steerPivot));
}

export function setVehicleDetail(model: VehicleModelInstance, near: boolean): void {
  if (!model.farModel) return;
  model.farModel.visible = !near;
  model.chassisGroup.visible = near;
  for (const w of model.wheels) w.steerPivot.visible = near;
}

/** Cloth and windscreen frame colours of a rickshaw: the hood is dark with every paint. */
function rickshawTrim(paint: string): [string, string] {
  return ['#33302d', paint];
}

const PAINTED = /^painted_/;
const painted = new Map<string, THREE.MeshStandardMaterial>();
function paintedMaterial(src: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  let m = painted.get(src.name);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ name: src.name, vertexColors: true, roughness: src.roughness, metalness: src.metalness });
    if (src.name === 'painted_body') {
      // Without shine, on the plainest step, black sheet gets a little of the sky by where it looks; joined cars have it in their points
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
          #ifndef STANDARD
            float skyward = max(0.0, 0.35 + 0.65 * dot(normalize(vNormal), (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
            diffuseColor.rgb += vec3(0.8, 0.92, 1.05) * (0.012 + 0.075 * skyward * skyward);
          #endif`).replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          // The pressed panel and the bowls round the lamps are seen by what they mirror
          // (only the long shader has it: in the showroom the short one has an environment, too)
          #if defined( USE_ENVMAP ) && defined( STANDARD )
            radiance *= 2.2;
          #endif`);
      };
      m.customProgramCacheKey = () => 'painted-body';
    } else if (src.name === 'painted_chrome') {
      // A reflector with nothing to mirror would be a white disc: its shades count more; joined cars have it in their points
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
          #ifndef STANDARD
            diffuseColor.rgb = pow(diffuseColor.rgb, vec3(6.0));
          #endif`);
      };
      m.customProgramCacheKey = () => 'painted-chrome';
    }
    painted.set(src.name, m);
  }
  return m;
}

export function buildVehicleModelFromGLTF(
  spec: VehicleSpec,
  gltf: GLTF,
  options: BuildVehicleOptions
): VehicleModelInstance {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  const isTwoWheeler = ['motorcycle', 'scooter', 'bicycle'].includes(spec.vehicleClass);

  // Deep-clone GLTF scene & clone materials per instance so paint/lights/damage never bleed across vehicles
  const clonedScene = gltf.scene.clone(true);
  const materialMap = new Map<THREE.Material, THREE.Material>();
  const namedMaterials = new Map<string, THREE.Material>();
  const deformableMeshes: DeformableMeshRecord[] = [];

  const paintColor = options.paintHex ?? spec.defaultPaintHex;
  const paint = new THREE.Color(paintColor);

  const cloneMat = (src: THREE.Material): THREE.Material => {
    const existing = materialMap.get(src);
    if (existing) return existing;

    // Shared by every car, so neither copied nor disposed with this one
    if (src.name === 'trim' || src.name === 'far_trim' || (options.ambient && src.name === 'reverselight')) {
      const shared = src.name === 'far_trim' ? trimMaterials().far : trimMaterials().near;
      materialMap.set(src, shared);
      return shared;
    }

    // The rickshaw's parts have their colours in the points; one material of a kind for all of them
    if (PAINTED.test(src.name)) {
      const shared = paintedMaterial(src as THREE.MeshStandardMaterial);
      materialMap.set(src, shared);
      return shared;
    }

    let mat: THREE.Material;
    if (src.name === 'canopy' || src.name === 'frame_paint') {
      mat = src.name === 'canopy' && spec.vehicleClass === 'tuk_tuk' ? createCanvas() : src.clone();
      (mat as THREE.MeshStandardMaterial).color.set(spec.vehicleClass === 'moto_rickshaw' ? '#e0a010' : rickshawTrim(paintColor)[src.name === 'canopy' ? 0 : 1]);
      if ((src as THREE.MeshStandardMaterial).vertexColors) {
        mat.vertexColors = true;
        (mat as THREE.MeshStandardMaterial).color.set(0xffffff);
      }
    } else if (src.name === 'far_paint') {
      mat = new THREE.MeshStandardMaterial({ name: 'far_paint', color: paintColor, metalness: 0.2, roughness: 0.3, side: THREE.DoubleSide });
    } else if (src.name === 'seam') {
      mat = createSeam(paint);
    } else if (src.name === 'lens') {
      mat = createLens();
    } else if (src.name === 'lens_red') {
      mat = createLens(true);
    } else if (src.name === 'glass_tinted') {
      mat = createGlass();
    } else if (src.name === 'glass_inner') {
      mat = createGlass(true);
    } else if (src.name === 'taxi_sign') {
      mat = src.clone();
      (mat as THREE.MeshStandardMaterial).map = taxiSignTexture();
      (mat as THREE.MeshStandardMaterial).emissiveMap = taxiSignTexture();
      (mat as THREE.MeshStandardMaterial).emissiveIntensity = 0.55;
    } else if (src.name === 'paint_body' && !(src as THREE.MeshStandardMaterial).map) {
      const lacquer = createPaint(paintColor, Boolean(options.isSoftwareGl));
      // The tall flat back of a bus or van would throw headlights straight back: working vehicles have plain paint
      if (WORKING.test(spec.vehicleClass)) lacquer.clearcoat = lacquer.userData.coat = 0.12;
      // Painted by hand, not in a factory
      if (spec.vehicleClass === 'tuk_tuk') { lacquer.clearcoat = lacquer.userData.coat = 0.35; lacquer.metalness = 0; lacquer.roughness = 0.42; }
      // Dust along the edges is in the points
      lacquer.vertexColors = (src as THREE.MeshStandardMaterial).vertexColors;
      mat = lacquer;
      (mat as THREE.MeshPhysicalMaterial).color = paint;
    } else if (src.name === 'paint_body') {
      const std = src as THREE.MeshStandardMaterial;
      mat = new THREE.MeshPhysicalMaterial({
        color: paintColor,
        map: std.map,
        normalMap: std.normalMap,
        roughnessMap: std.roughnessMap,
        metalnessMap: std.metalnessMap,
        aoMap: std.aoMap,
        metalness: std.metalness ?? 0.44,
        roughness: std.roughness ?? 0.24,
        clearcoat: options.isSoftwareGl ? 0.45 : 0.95,
        clearcoatRoughness: 0.12,
      });
      mat.name = 'paint_body';
    } else if (src.name === 'rubber_tire') {
      const tireMat = src.clone() as THREE.MeshStandardMaterial;
      tireMat.bumpMap = options.textures.tireTreadBump;
      tireMat.bumpScale = 0.028;
      tireMat.needsUpdate = true;
      mat = tireMat;
    } else {
      mat = src.clone();
    }
    track(mat);
    materialMap.set(src, mat);
    if (mat.name) namedMaterials.set(mat.name, mat);
    return mat;
  };

  clonedScene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    mesh.castShadow = !options.isSoftwareGl;
    mesh.receiveShadow = true;

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) => cloneMat(m));
    } else if (mesh.material) {
      mesh.material = cloneMat(mesh.material);
    }

    // Clone geometry for deformable hull/hood/roof parts so per-vehicle vertex denting stays isolated
    if (
      mesh.name === 'body_hull' ||
      mesh.name === 'hood' ||
      mesh.name === 'roof_cap'
    ) {
      const clonedGeo = track(mesh.geometry.clone());
      mesh.geometry = clonedGeo;
      const posAttr = clonedGeo.getAttribute('position');
      if (posAttr) {
        deformableMeshes.push({
          mesh,
          basePositions: new Float32Array(posAttr.array as ArrayLike<number>),
        });
      }
    }
  });

  // Extract articulated chassis & sub-groups from GLB scene
  const gltfRootNode = (clonedScene.children[0] as THREE.Group) ?? clonedScene;
  const chassisNode = gltfRootNode.getObjectByName('chassis') as THREE.Group | undefined;
  const chassisGroup = new THREE.Group();
  if (chassisNode) {
    chassisGroup.add(chassisNode);
  } else {
    chassisGroup.add(clonedScene);
  }
  root.add(chassisGroup);

  if (options.noDriver) chassisGroup.getObjectByName('driver')?.removeFromParent();

  const ensureGroup = (name: string, parent: THREE.Object3D): THREE.Group => {
    const found = parent.getObjectByName(name);
    if (found && found instanceof THREE.Group) return found;
    if (found) {
      const g = new THREE.Group();
      g.name = name;
      g.position.copy(found.position);
      g.rotation.copy(found.rotation);
      found.parent?.add(g);
      g.add(found);
      found.position.set(0, 0, 0);
      found.rotation.set(0, 0, 0);
      return g;
    }
    const g = new THREE.Group();
    g.name = name;
    parent.add(g);
    return g;
  };

  const frontBumper = ensureGroup('bumper_front', chassisGroup);
  const rearBumper = ensureGroup('bumper_rear', chassisGroup);
  const leftSideGroup = ensureGroup('left_side', chassisGroup);
  const rightSideGroup = ensureGroup('right_side', chassisGroup);
  // The door that opens is on the pavement side
  const passengerDoorPivot = ensureGroup('door_rr', leftSideGroup.getObjectByName('door_rr') ? leftSideGroup : rightSideGroup);
  passengerDoorPivot.userData.opens = leftSideGroup.getObjectByName('door_rr') ? -1 : 1;
  const driverDoorPivot = chassisGroup.getObjectByName('door_fl') ?? null;
  const hoodObj = chassisGroup.getObjectByName('hood');
  const hoodMesh = hoodObj instanceof THREE.Mesh ? hoodObj : null;

  const behind: THREE.Mesh[] = [];
  let room: THREE.Mesh | undefined;
  // Preserve baseline transforms for damage offsets
  frontBumper.userData.basePos = frontBumper.position.clone();
  rearBumper.userData.basePos = rearBumper.position.clone();
  leftSideGroup.userData.basePos = leftSideGroup.position.clone();
  rightSideGroup.userData.basePos = rightSideGroup.position.clone();
  if (hoodMesh) {
    hoodMesh.userData.basePos = hoodMesh.position.clone();
    if (!options.ambient) {
      const bay = engineBay(hoodMesh, track);
      hoodMesh.parent!.add(bay);
      room = bay;
      // A dark copy of the bumper stays where the bumper was, a finger's breadth further in; that of the lamp panes behind their housings
      frontBumper.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const of = mesh.isMesh ? (mesh.material as THREE.Material).name : '';
        if (of !== 'paint_body' && of !== 'lens') return;
        const back = new THREE.Mesh(mesh.geometry, bay.material);
        back.name = 'engine_bay';
        mesh.updateWorldMatrix(true, false);
        back.applyMatrix4(frontBumper.parent!.matrixWorld.clone().invert().multiply(mesh.matrixWorld));
        back.scale.multiplyScalar(of === 'lens' ? 0.985 : 0.965);
        back.position.z -= of === 'lens' ? 0.06 : 0.035;
        behind.push(back);
      });
      frontBumper.parent!.add(...behind);
    }
  }

  // Materials lookups with safe fallbacks for two-wheelers or custom classes
  const fallbackMat = () =>
    track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x000000,
        roughness: 0.3,
      })
    );

  const paintMaterial =
    (namedMaterials.get('paint_body') as THREE.MeshPhysicalMaterial | undefined) ??
    track(
      new THREE.MeshPhysicalMaterial({
        color: paintColor,
        metalness: 0.35,
        roughness: 0.28,
        clearcoat: options.isSoftwareGl ? 0.3 : 0.9,
      })
    );

  const hlLeftMat =
    (namedMaterials.get('headlight_l') as THREE.MeshStandardMaterial | undefined) ?? fallbackMat();
  const hlRightMat =
    (namedMaterials.get('headlight_r') as THREE.MeshStandardMaterial | undefined) ?? hlLeftMat;
  const headlightMaterials = [hlLeftMat, hlRightMat];

  const taillightMaterial =
    (namedMaterials.get('taillight') as THREE.MeshStandardMaterial | undefined) ?? fallbackMat();
  const brakeLightMaterial =
    (namedMaterials.get('brakelight') as THREE.MeshStandardMaterial | undefined) ?? fallbackMat();
  const reverseLightMaterial =
    (namedMaterials.get('reverselight') as THREE.MeshStandardMaterial | undefined) ?? fallbackMat();
  const indicatorLeftMat =
    (namedMaterials.get('indicator_l') as THREE.MeshStandardMaterial | undefined) ?? fallbackMat();
  const indicatorRightMat =
    (namedMaterials.get('indicator_r') as THREE.MeshStandardMaterial | undefined) ?? fallbackMat();
  const taxiSignMat =
    (namedMaterials.get('taxi_sign') as THREE.MeshStandardMaterial | undefined) ?? null;
  const lightbarRedMat =
    (namedMaterials.get('lightbar_red') as THREE.MeshStandardMaterial | undefined) ?? null;
  const lightbarBlueMat =
    (namedMaterials.get('lightbar_blue') as THREE.MeshStandardMaterial | undefined) ?? null;

  // Toggle taxi sign visibility + optional checker stripe for player taxis vs ambient traffic
  const signGroup = chassisGroup.getObjectByName('taxi_sign_group');
  if (signGroup) {
    signGroup.visible = Boolean(options.isTaxi);
  }
  const decals: [string, THREE.Texture | undefined, boolean][] = [
    ['taxi_stripe', options.textures.checkerStripeMap, Boolean(options.isTaxi)],
    ['livery', spec.model === 'ambulance_box' ? options.textures.ambulanceBoxMap : LIVERIES[spec.vehicleClass] && options.textures[LIVERIES[spec.vehicleClass]!], true],
    ['livery_nose', spec.model === 'ambulance_box' ? options.textures.ambulanceNoseBlue : options.textures.ambulanceNoseRed, true],
  ];
  for (const [name, map, shown] of decals) {
    const material = map && track(new THREE.MeshStandardMaterial({ name, map, transparent: name === 'livery_nose', roughness: 0.4, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    clonedScene.traverse(cover);
    chassisGroup.traverse(cover);
    function cover(o: THREE.Object3D): void {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (mesh.material as THREE.Material).name !== name) return;
      mesh.visible = shown && Boolean(material);
      if (material) mesh.material = material;
    }
  }

  if (!isTwoWheeler) {
    const plateTex = track(createLicensePlateTexture(options.plateText ?? 'SWR-402'));
    const plateMat = track(new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.4 }));
    const plateGeo = track(new THREE.PlaneGeometry(0.44, 0.11));
    const front = chassisGroup.getObjectByName('plate_front');
    const rear = chassisGroup.getObjectByName('plate_rear');
    if (front) front.add(new THREE.Mesh(plateGeo, plateMat));
    const rearPlate = new THREE.Mesh(plateGeo, plateMat);
    if (rear) rear.add(rearPlate);
    else {
      rearPlate.position.set(0, 0.02, -0.106);
      rearPlate.rotation.y = Math.PI;
      rearBumper.add(rearPlate);
    }
  }

  // Windshield Crack Overlay Decal aligned cleanly to cabin windshield plane
  const crackMat = track(
    new THREE.MeshBasicMaterial({
      map: options.textures.windshieldCrackMap,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  const wsWidth = isTwoWheeler ? 0.34 : spec.chassisWidth * 0.72;
  const wsLen = isTwoWheeler ? 0.32 : spec.chassisHeight * 0.56;
  const wsGeo = track(new THREE.PlaneGeometry(wsWidth, wsLen));
  const shapedCrack = chassisGroup.getObjectByName('windscreen_crack_crack') as THREE.Mesh | undefined;
  const windshieldCrackPlane = shapedCrack ?? new THREE.Mesh(wsGeo, crackMat);
  if (shapedCrack) {
    shapedCrack.material = crackMat;
    shapedCrack.castShadow = false;
  } else {
    windshieldCrackPlane.position.set(0, spec.chassisHeight * 0.72, spec.chassisLength * 0.18);
    windshieldCrackPlane.rotation.x = -0.88;
  }
  windshieldCrackPlane.visible = false;
  chassisGroup.add(windshieldCrackPlane);

  // Distant stand-in, hidden until the traffic manager asks for it
  const farModel = clonedScene.getObjectByName('far') ?? null;
  if (farModel) {
    farModel.visible = false;
    farModel.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = (o as THREE.Mesh).name === 'far_far_paint' && !options.isSoftwareGl;
    });
    root.add(farModel);
  }
  const steeringWheel = chassisGroup.getObjectByName('steering_wheel');
  if (steeringWheel) steeringWheel.userData.baseRotZ = steeringWheel.rotation.z;

  // Extract articulated wheel nodes (4 wheels on cars/buses/trucks, 2 wheels on bikes/scooters)
  const wheelNames: { name: string; isFront: boolean; isLeft: boolean }[] = [
    { name: 'wheel_fl', isFront: true, isLeft: true },
    { name: 'wheel_fr', isFront: true, isLeft: false },
    { name: 'wheel_rl', isFront: false, isLeft: true },
    { name: 'wheel_rr', isFront: false, isLeft: false },
  ];

  const wheels: VehicleWheelRig[] = [];
  for (const wn of wheelNames) {
    const found = gltfRootNode.getObjectByName(wn.name) ?? clonedScene.getObjectByName(wn.name);
    if (!found) continue;

    const steerPivot = new THREE.Group();
    steerPivot.position.copy(found.position);
    const spinMesh = new THREE.Group();
    found.position.set(0, 0, 0);
    spinMesh.add(found);
    steerPivot.add(spinMesh);
    root.add(steerPivot);

    // The brake caliper steers with the wheel but does not turn with it
    const caliper = gltfRootNode.getObjectByName(wn.name.replace('wheel', 'caliper'));
    if (caliper) {
      caliper.position.set(0, 0, 0);
      steerPivot.add(caliper);
    }

    wheels.push({
      steerPivot,
      spinMesh,
      isFront: wn.isFront,
      isLeft: wn.isLeft,
      restLocalY: steerPivot.position.y,
    });
  }

  // Soft Radial Contact Shadow beneath chassis
  const shadowGeo = track(
    new THREE.PlaneGeometry(spec.chassisWidth * 1.38, spec.chassisLength * 1.24)
  );
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: options.textures.contactShadowMap,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      // Over the road also where the depth of a weak device is coarse
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
    })
  );
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.035;
  contactShadow.renderOrder = 2;
  root.add(contactShadow);

  return {
    root,
    chassisGroup,
    frontBumper,
    rearBumper,
    hoodMesh,
    engineBay: room,
    leftSideGroup,
    rightSideGroup,
    passengerDoorPivot,
    steeringWheelPivot: steeringWheel,
    driverDoorPivot,
    farModel,
    windshieldCrackPlane,
    paintMaterial,
    headlightMaterials,
    clearLamps: spec.vehicleClass === 'tuk_tuk',
    taillightMaterial,
    brakeLightMaterial,
    reverseLightMaterial,
    indicatorLeftMat,
    indicatorRightMat,
    taxiSignMat,
    lightbarRedMat,
    lightbarBlueMat,
    wheels,
    contactShadow,
    isTwoWheeler,
    deformableMeshes,
    lastDamageKey: '',
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/** How a damaged bonnet lies: still on the car, its front edge a little up. */
export const bonnetAt = (front: number): { lift: number; tilt: number; length: number } => ({ lift: front * 0.006, tilt: front * 0.04, length: 1 - front * 0.015 });

/** The dark engine room: a lid just under the bonnet, with walls down from its edge, so that no gap shows the street. */
function engineBay(hood: THREE.Mesh, track: <T extends { dispose: () => void }>(item: T) => T): THREE.Mesh {
  const source = hood.geometry.getAttribute('position');
  const index = hood.geometry.index;
  const point = (i: number) => [source.getX(i), source.getY(i), source.getZ(i)] as const;
  const key = (i: number) => point(i).map((v) => Math.round(v * 2000)).join();
  const corners = index ? Array.from(index.array) : Array.from({ length: source.count }, (_, i) => i);
  const edges = new Map<string, [number, number] | null>();
  const out: number[] = [];
  const add = (i: number, down: number) => {
    const [x, y, z] = point(i);
    // Under a low bonnet the walls end further in: straight down they would stand in the front wheels
    const inwards = down > 0.1 ? 0.3 * THREE.MathUtils.clamp((0.62 - (hood.position.y + y - down)) / 0.12, 0, 1) : 0;
    out.push(x * (1 - inwards), y - down, z);
  };
  for (let t = 0; t < corners.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [corners[t + k], corners[t + ((k + 1) % 3)]];
      add(a, 0.022);
      const id = [key(a), key(b)].sort().join('/');
      edges.set(id, edges.has(id) ? null : [a, b]);
    }
  }
  for (const edge of edges.values()) {
    if (!edge) continue;
    const [a, b] = edge;
    for (const [i, down] of [[a, 0.022], [b, 0.022], [b, 0.34], [a, 0.022], [b, 0.34], [a, 0.34]]) add(i, down);
  }
  const shape = track(new THREE.BufferGeometry());
  shape.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  const bay = new THREE.Mesh(shape, track(new THREE.MeshBasicMaterial({ name: 'engine_bay', color: 0x060708, side: THREE.DoubleSide })));
  bay.name = 'engine_bay';
  bay.scale.x = 1.03;
  bay.userData.long = Math.max(...out.filter((_, i) => i % 3 === 2));
  bay.position.copy(hood.position);
  bay.quaternion.copy(hood.quaternion);
  return bay;
}

/** New normals only where a vertex moved, so untouched panels stay smooth. */
function recomputeDentedNormals(rec: DeformableMeshRecord): void {
  const { geometry } = rec.mesh;
  const normals = geometry.getAttribute('normal');
  rec.baseNormals ??= Float32Array.from({ length: normals.count * 3 }, (_, i) => normals.getComponent(Math.floor(i / 3), i % 3));
  if (!(normals.array instanceof Float32Array)) {
    geometry.setAttribute('normal', new THREE.BufferAttribute(rec.baseNormals.slice(), 3));
  }
  geometry.computeVertexNormals();
  const fresh = geometry.getAttribute('normal').array as Float32Array;
  const position = geometry.getAttribute('position').array;
  for (let i = 0; i < position.length; i += 3) {
    const moved = Math.hypot(position[i] - rec.basePositions[i], position[i + 1] - rec.basePositions[i + 1], position[i + 2] - rec.basePositions[i + 2]);
    if (moved < 0.004) for (let c = 0; c < 3; c++) fresh[i + c] = rec.baseNormals[i + c];
  }
}

function reachOf(at: Float32Array): [number, number, number, number] {
  const out: [number, number, number, number] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < at.length; i += 3) {
    out[0] = Math.min(out[0], at[i]);
    out[1] = Math.max(out[1], at[i]);
    out[2] = Math.min(out[2], at[i + 2]);
    out[3] = Math.max(out[3], at[i + 2]);
  }
  return out;
}

/** Panels that still have to be bent after a blow: all of them in one picture would be felt as a jolt. */
const dents = new Map<VehicleModelInstance, (() => void)[]>();
export const isBending = (model: VehicleModelInstance): boolean => dents.has(model);
/** Once a picture: bends the next panels, for about two milliseconds. */
export function bendOn(): void {
  if (dents.size === 0) return;
  const from = performance.now();
  for (const [model, left] of dents) {
    while (left.length > 0) {
      left.shift()!();
      if (performance.now() - from > 2) break;
    }
    if (left.length > 0) return;
    dents.delete(model);
  }
}

/**
 * Applies visible structural deformation (vertex indentation on hull/hood/roof, bumper sag,
 * hood buckling, panel inward cave-in, broken lights, paint dulling, and windshield cracks)
 * from real directional physics damage zones.
 */
export function applyVehicleDamageVisuals(
  model: VehicleModelInstance,
  damage: DamageState,
  spec: VehicleSpec,
  /** Over the next pictures, while somebody drives. */
  later = false
): void {
  const key = `${damage.front}:${damage.rear}:${damage.left}:${damage.right}:${damage.windshield}`;
  if (model.lastDamageKey === key) return;
  model.lastDamageKey = key;

  const frontRatio = Math.min(1, damage.front / 100);
  const rearRatio = Math.min(1, damage.rear / 100);
  const leftRatio = Math.min(1, damage.left / 100);
  const rightRatio = Math.min(1, damage.right / 100);

  const fBase = (model.frontBumper.userData.basePos as THREE.Vector3) ?? model.frontBumper.position;
  model.frontBumper.position.set(
    fBase.x + (leftRatio - rightRatio) * 0.06,
    fBase.y - frontRatio * 0.045,
    fBase.z - frontRatio * 0.15
  );
  model.frontBumper.rotation.set(frontRatio * 0.09, 0, (leftRatio - rightRatio) * 0.12);

  if (model.hoodMesh) {
    const hBase = (model.hoodMesh.userData.basePos as THREE.Vector3) ?? model.hoodMesh.position;
    const bent = bonnetAt(frontRatio);
    model.hoodMesh.position.y = hBase.y + bent.lift;
    model.hoodMesh.rotation.x = -bent.tilt;
    model.hoodMesh.scale.z = bent.length;
  }

  const rBase = (model.rearBumper.userData.basePos as THREE.Vector3) ?? model.rearBumper.position;
  model.rearBumper.position.set(
    rBase.x + (leftRatio - rightRatio) * 0.05,
    rBase.y - rearRatio * 0.1,
    rBase.z + rearRatio * 0.13
  );
  model.rearBumper.rotation.set(-rearRatio * 0.2, 0, (rightRatio - leftRatio) * 0.15);

  const lBase = (model.leftSideGroup.userData.basePos as THREE.Vector3) ?? model.leftSideGroup.position;
  const rSideBase = (model.rightSideGroup.userData.basePos as THREE.Vector3) ?? model.rightSideGroup.position;
  model.leftSideGroup.position.x = lBase.x - leftRatio * 0.08;
  model.leftSideGroup.rotation.z = leftRatio * 0.06;
  model.rightSideGroup.position.x = rSideBase.x + rightRatio * 0.08;
  model.rightSideGroup.rotation.z = -rightRatio * 0.06;

  // Vertex dent deformation on body hull vertices near damaged front/rear/left/right zones
  const hl = spec.chassisLength * 0.45;
  const hw = spec.chassisWidth * 0.42;
  // What is above goes up, what is below goes down; on a rickshaw that is at the painted band, not across the lamps
  const parting = spec.vehicleClass === 'tuk_tuk' ? 0.6 : 0.45;
  const bonnetZ = (model.hoodMesh?.userData.basePos as THREE.Vector3 | undefined)?.z ?? 0;
  const { engineBay: bay } = model;
  if (bay) bay.scale.z = 1 - (frontRatio * 0.17) / Math.max(0.3, bay.userData.long as number);
  const dented = Math.max(frontRatio, rearRatio, leftRatio, rightRatio) > 0.05;
  const reaches = (rec: DeformableMeshRecord): boolean => {
    if (rec.mesh === model.hoodMesh) return true;
    const [x0, x1, z0, z1] = (rec.reach ??= reachOf(rec.basePositions));
    return (frontRatio > 0.05 && z1 > hl * 0.45) || (rearRatio > 0.05 && z0 < -hl * 0.45) || (leftRatio > 0.05 && x1 > hw * 0.55) || (rightRatio > 0.05 && x0 < -hw * 0.55);
  };
  const bend = (rec: DeformableMeshRecord): void => {
    // An undamaged panel keeps the smoother normals it was built with
    if (!dented && !rec.mesh.userData.dented) return;
    // Nor does one that this blow does not reach
    if (!rec.mesh.userData.dented && !reaches(rec)) return;
    rec.mesh.userData.dented = true;
    if (rec.mesh.geometry.userData.shared) {
      const own = rec.mesh.geometry.clone();
      own.userData = {};
      rec.mesh.geometry = own;
    }
    const posAttr = rec.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const base = rec.basePositions;
    const bonnet = [Infinity, -Infinity, 0.1];
    if (rec.mesh === model.hoodMesh) for (let i = 0; i < base.length; i += 3) {
      bonnet[0] = Math.min(bonnet[0], base[i + 2]);
      bonnet[1] = Math.max(bonnet[1], base[i + 2]);
      bonnet[2] = Math.max(bonnet[2], Math.abs(base[i]));
    }

    for (let i = 0; i < arr.length; i += 3) {
      let x = base[i];
      let y = base[i + 1];
      let z = base[i + 2];

      if (rec.mesh === model.hoodMesh) {
        // A fold across the middle and small waves; the rim stays where the car holds it
        const along = THREE.MathUtils.clamp((z - bonnet[0]) / (bonnet[1] - bonnet[0]), 0, 1);
        const free = Math.sin(along * Math.PI) * Math.max(0, 1 - Math.abs(x / bonnet[2]) ** 4);
        // Pushed back together with the front of the car
        const pushed = Math.max(0, Math.min(1, (z + bonnetZ - hl * 0.45) / (hl * 0.55)));
        arr[i] = x;
        arr[i + 1] = y + frontRatio * free * (0.045 * Math.exp(-(((along - 0.62) / 0.16) ** 2)) + 0.012 * Math.sin(x * 9 + along * 13));
        arr[i + 2] = z - frontRatio * 0.16 * pushed;
        continue;
      }
      if (frontRatio > 0.05 && z > hl * 0.45) {
        const w = Math.min(1, (z - hl * 0.45) / (hl * 0.55));
        const ripple = Math.sin(x * 7.5 + y * 5.0) * 0.025 * frontRatio;
        z -= frontRatio * 0.16 * w + ripple;
        y += frontRatio * 0.04 * w * (y > spec.chassisHeight * parting ? 1 : -0.4);
      }
      if (rearRatio > 0.05 && z < -hl * 0.45) {
        const w = Math.min(1, (-hl * 0.45 - z) / (hl * 0.55));
        const ripple = Math.cos(x * 7.0 + y * 4.5) * 0.025 * rearRatio;
        z += rearRatio * 0.15 * w + ripple;
      }
      if (leftRatio > 0.05 && x > hw * 0.55) {
        const w = Math.min(1, (x - hw * 0.55) / (hw * 0.45));
        const crease = Math.sin(z * 5.5) * 0.02 * leftRatio;
        x -= leftRatio * 0.13 * w + crease;
      }
      if (rightRatio > 0.05 && x < -hw * 0.55) {
        const w = Math.min(1, (-hw * 0.55 - x) / (hw * 0.45));
        const crease = Math.sin(z * 5.5) * 0.02 * rightRatio;
        x += rightRatio * 0.13 * w + crease;
      }

      arr[i] = x;
      arr[i + 1] = y;
      arr[i + 2] = z;
    }
    posAttr.needsUpdate = true;
    recomputeDentedNormals(rec);
  };
  if (later) dents.set(model, model.deformableMeshes.map((rec) => () => bend(rec)));
  else {
    dents.delete(model);
    model.deformableMeshes.forEach(bend);
  }

  // Headlight failure on severe front impact
  model.headlightMaterials[0].emissiveIntensity = frontRatio > 0.45 ? 0.05 : 1.4;
  model.headlightMaterials[1].emissiveIntensity = frontRatio > 0.72 ? 0.05 : 1.4;

  // Windshield crack decal
  model.windshieldCrackPlane.visible = damage.windshield >= CRACK_FROM;
  (model.windshieldCrackPlane.material as THREE.MeshBasicMaterial).opacity = crackShows(damage.windshield);

  // Scratches / paint dulling
  const dmgFactor = 1 - damage.overallCondition / 100;
  model.paintMaterial.roughness = PAINT_ROUGHNESS + dmgFactor * 0.4;
  model.paintMaterial.clearcoat = Math.max(0.1, (model.paintMaterial.userData.coat ?? 1) - dmgFactor * 0.8);
}

export function updateVehicleLights(
  model: VehicleModelInstance,
  params: {
    braking: boolean;
    reversing: boolean;
    headlightsOn: boolean;
    leftSignal: boolean;
    rightSignal: boolean;
    blinkPhase: boolean;
    damage: DamageState;
  }
): void {
  const frontBrokenL = params.damage.front > 45;
  const frontBrokenR = params.damage.front > 72;
  const rearBroken = params.damage.rear > 75;
  // A bulb behind clear glass would be a white dot by day
  const unlit = model.clearLamps ? 0.06 : 0.7;

  model.headlightMaterials[0].emissiveIntensity = frontBrokenL ? 0 : params.headlightsOn ? 6 : unlit;
  model.headlightMaterials[1].emissiveIntensity = frontBrokenR ? 0 : params.headlightsOn ? 6 : unlit;

  model.brakeLightMaterial.emissiveIntensity = rearBroken ? 0 : params.braking ? (params.headlightsOn ? 2.6 : 1.5) : params.headlightsOn ? 0.45 : 0.06;
  model.taillightMaterial.emissiveIntensity = rearBroken ? 0 : params.headlightsOn ? 2.2 : 0.25;
  model.reverseLightMaterial.emissiveIntensity = params.reversing ? 2.2 : 0;

  model.indicatorLeftMat.emissiveIntensity =
    params.leftSignal && params.blinkPhase ? 2.6 : 0;
  model.indicatorRightMat.emissiveIntensity =
    params.rightSignal && params.blinkPhase ? 2.6 : 0;

  if (model.lightbarRedMat) {
    model.lightbarRedMat.emissiveIntensity = params.blinkPhase ? 3.2 : 0.4;
  }
  if (model.lightbarBlueMat) {
    model.lightbarBlueMat.emissiveIntensity = params.blinkPhase ? 0.4 : 3.2;
  }
}
