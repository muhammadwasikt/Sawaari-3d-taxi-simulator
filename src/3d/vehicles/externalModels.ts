import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { VehicleClass } from '../../types';

/** Nodes the game animates or damages. Only `chassis` and the wheels are required. */
export type VehiclePart =
  | 'chassis'
  | 'wheel_fl'
  | 'wheel_fr'
  | 'wheel_rl'
  | 'wheel_rr'
  | 'bumper_front'
  | 'bumper_rear'
  | 'hood'
  | 'body_hull'
  | 'left_side'
  | 'right_side'
  | 'door_rr'
  | 'taxi_sign_group';

/** Materials the game recolours or switches on and off. */
export type VehicleMaterial =
  | 'paint_body'
  | 'glass_tinted'
  | 'rubber_tire'
  | 'headlight_l'
  | 'headlight_r'
  | 'taillight'
  | 'brakelight'
  | 'reverselight'
  | 'indicator_l'
  | 'indicator_r'
  | 'taxi_sign';

export interface ExternalVehicleModel {
  /** GLB below /assets/vehicles/. */
  url: string;
  /** Multiplies the model's units into metres. */
  scale?: number;
  /** Turns the model so that its front faces +Z. */
  rotationY?: number;
  /** Game part name -> node name inside the GLB. */
  parts: Partial<Record<VehiclePart, string>>;
  /** Game material name -> material name inside the GLB. */
  materials: Partial<Record<VehicleMaterial, string>>;
}

/**
 * Bought or commissioned models go here, one per vehicle class. A class that is
 * not listed uses the built-in model. See docs/VEHICLE_ASSETS.md.
 */
export const EXTERNAL_VEHICLES: Partial<Record<VehicleClass, ExternalVehicleModel>> = {};

/** Rearranges a third-party GLB into the node layout the vehicle builder expects. */
export function adaptExternalVehicle(gltf: GLTF, config: ExternalVehicleModel): GLTF {
  const source = gltf.scene;
  source.rotation.y = config.rotationY ?? 0;
  source.scale.setScalar(config.scale ?? 1);
  source.updateMatrixWorld(true);

  const materials = new Map(Object.entries(config.materials).map(([game, theirs]) => [theirs, game]));
  source.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const name = materials.get(material.name);
      if (name) material.name = name;
    }
  });

  const found = new Map<VehiclePart, THREE.Object3D>();
  for (const [part, name] of Object.entries(config.parts) as [VehiclePart, string][]) {
    const node = source.getObjectByName(name);
    if (!node) throw new Error(`${config.url}: no node "${name}" for ${part}`);
    found.set(part, node);
  }
  for (const wheel of ['chassis', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] as const) {
    if (!found.has(wheel)) throw new Error(`${config.url}: ${wheel} must be mapped`);
  }

  // Everything that is not a wheel hangs under one chassis node, measured in metres and facing +Z
  const vehicle = new THREE.Group();
  const chassis = new THREE.Group();
  chassis.name = 'chassis';
  vehicle.add(chassis);
  for (const [part, node] of found) {
    if (!part.startsWith('wheel_')) continue;
    const holder = new THREE.Group();
    holder.name = part;
    new THREE.Box3().setFromObject(node).getCenter(holder.position);
    vehicle.add(holder);
    vehicle.updateMatrixWorld(true);
    holder.attach(node);
  }
  chassis.attach(found.get('chassis')!);
  for (const [part, node] of found) if (part !== 'chassis' && !part.startsWith('wheel_')) node.name = part;
  const scene = new THREE.Group();
  scene.add(vehicle);
  return { ...gltf, scene };
}
