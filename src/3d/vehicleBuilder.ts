import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { assetLoader } from './assetLoader';
import { createLicensePlateTexture, type TextureBundle } from './textures';
import { mergeStaticMeshes } from './mergeStatic';
import { buildRealisticSedan } from './vehicles/realisticSedan';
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
}

export interface VehicleModelInstance {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  frontBumper: THREE.Group;
  rearBumper: THREE.Group;
  hoodMesh: THREE.Mesh | null;
  leftSideGroup: THREE.Group;
  rightSideGroup: THREE.Group;
  passengerDoorPivot: THREE.Group;
  steeringWheelPivot?: THREE.Group;
  windshieldCrackPlane: THREE.Mesh;
  paintMaterial: THREE.MeshPhysicalMaterial;
  headlightMaterials: THREE.MeshStandardMaterial[];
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
  deformableMeshes: DeformableMeshRecord[];
  lastDamageKey: string;
  dispose: () => void;
}

export interface BuildVehicleOptions {
  paintHex?: string;
  isTaxi?: boolean;
  plateText?: string;
  textures: TextureBundle;
  isSoftwareGl?: boolean;
}

export async function loadAndBuildVehicleModel(
  spec: VehicleSpec,
  options: BuildVehicleOptions
): Promise<VehicleModelInstance> {
  if (spec.id === 'classic_sedan' && options.isTaxi) {
    return mergeVehicleParts(buildRealisticSedan(spec, options));
  }
  const gltf = await assetLoader.loadVehicleGLB(spec.vehicleClass);
  return mergeVehicleParts(buildVehicleModelFromGLTF(spec, gltf, options));
}

export function buildVehicleModelFromCached(
  spec: VehicleSpec,
  options: BuildVehicleOptions
): VehicleModelInstance | null {
  if (spec.id === 'classic_sedan' && options.isTaxi) {
    return mergeVehicleParts(buildRealisticSedan(spec, options));
  }
  const gltf = assetLoader.getCachedVehicleGLB(spec.vehicleClass);
  if (!gltf) return null;
  return mergeVehicleParts(buildVehicleModelFromGLTF(spec, gltf, options));
}

/**
 * Joins the fixed parts of a car by material. Doors, bumpers, side panels, the
 * bonnet, wheels, the steering wheel and dentable panels keep their own nodes,
 * so animation and damage work exactly as before.
 */
function mergeVehicleParts(model: VehicleModelInstance): VehicleModelInstance {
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
  const dispose = model.dispose;
  model.dispose = () => {
    dispose();
    owned.forEach((g) => g.dispose());
  };
  return model;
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
  const isTwoWheeler = spec.vehicleClass === 'motorcycle' || spec.vehicleClass === 'scooter';

  // Deep-clone GLTF scene & clone materials per instance so paint/lights/damage never bleed across vehicles
  const clonedScene = gltf.scene.clone(true);
  const materialMap = new Map<THREE.Material, THREE.Material>();
  const namedMaterials = new Map<string, THREE.Material>();
  const deformableMeshes: DeformableMeshRecord[] = [];

  const paintColor = options.paintHex ?? spec.defaultPaintHex;

  const cloneMat = (src: THREE.Material): THREE.Material => {
    const existing = materialMap.get(src);
    if (existing) return existing;

    let mat: THREE.Material;
    if (src.name === 'paint_body') {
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
    } else if (src.name === 'glass_tinted') {
      mat = new THREE.MeshPhysicalMaterial({
        name: 'glass_tinted',
        color: 0x0b121c,
        roughness: 0.07,
        metalness: 0.34,
        clearcoat: options.isSoftwareGl ? 0.5 : 1.0,
        clearcoatRoughness: 0.06,
        transparent: true,
        opacity: 0.89,
        depthWrite: true,
        side: THREE.FrontSide,
      });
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
  const passengerDoorPivot = ensureGroup('door_rr', rightSideGroup);
  const hoodObj = chassisGroup.getObjectByName('hood');
  const hoodMesh = hoodObj instanceof THREE.Mesh ? hoodObj : null;

  // Preserve baseline transforms for damage offsets
  frontBumper.userData.basePos = frontBumper.position.clone();
  rearBumper.userData.basePos = rearBumper.position.clone();
  leftSideGroup.userData.basePos = leftSideGroup.position.clone();
  rightSideGroup.userData.basePos = rightSideGroup.position.clone();
  if (hoodMesh) {
    hoodMesh.userData.basePos = hoodMesh.position.clone();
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
  if (options.isTaxi && !isTwoWheeler) {
    const stripeMat = track(
      new THREE.MeshStandardMaterial({
        map: options.textures.checkerStripeMap,
        roughness: 0.42,
        metalness: 0.12,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    const stripeGeo = track(new THREE.PlaneGeometry(spec.chassisLength * 0.52, 0.12));
    const hw = spec.chassisWidth * 0.495;
    const beltY = spec.chassisHeight * 0.44;
    const stripeL = new THREE.Mesh(stripeGeo, stripeMat);
    stripeL.position.set(hw, beltY, -0.05);
    stripeL.rotation.y = Math.PI / 2;
    leftSideGroup.add(stripeL);

    const stripeR = new THREE.Mesh(stripeGeo, stripeMat);
    stripeR.position.set(-hw, beltY, -0.05);
    stripeR.rotation.y = -Math.PI / 2;
    rightSideGroup.add(stripeR);
  }

  // Emergency & Municipal side liveries (Police, Ambulance, Firetruck, Garbage Truck)
  const liveryTexMap: Partial<Record<VehicleSpec['vehicleClass'], THREE.CanvasTexture>> = {
    police_sedan: options.textures.policeLiveryMap,
    ambulance: options.textures.ambulanceLiveryMap,
    firetruck: options.textures.firetruckLiveryMap,
    garbage_truck: options.textures.garbageLiveryMap,
  };
  const liveryTex = liveryTexMap[spec.vehicleClass];
  if (liveryTex) {
    const livMat = track(
      new THREE.MeshStandardMaterial({
        map: liveryTex,
        roughness: 0.36,
        metalness: 0.15,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    const livLen = spec.vehicleClass === 'police_sedan' ? spec.chassisLength * 0.48 : spec.chassisLength * 0.56;
    const livH = spec.vehicleClass === 'police_sedan' ? 0.34 : 0.62;
    const livGeo = track(new THREE.PlaneGeometry(livLen, livH));
    const sideX = spec.chassisWidth * 0.495;
    const sideY = spec.vehicleClass === 'police_sedan' ? spec.chassisHeight * 0.38 : spec.chassisHeight * 0.5;
    const sideZ = spec.vehicleClass === 'police_sedan' ? -0.08 : -0.45;

    const livL = new THREE.Mesh(livGeo, livMat);
    livL.position.set(sideX, sideY, sideZ);
    livL.rotation.y = Math.PI / 2;
    leftSideGroup.add(livL);

    const livR = new THREE.Mesh(livGeo, livMat);
    livR.position.set(-sideX, sideY, sideZ);
    livR.rotation.y = -Math.PI / 2;
    rightSideGroup.add(livR);
  }

  // Flush license plates on front & rear bumpers (skip on 2-wheel front & tuk-tuk front)
  if (!isTwoWheeler) {
    const plateTex = track(createLicensePlateTexture(options.plateText ?? 'SWR-402'));
    const plateMat = track(new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.4 }));
    const plateGeo = track(new THREE.PlaneGeometry(0.42, 0.11));
    if (spec.vehicleClass !== 'tuk_tuk') {
      const fPlate = new THREE.Mesh(plateGeo, plateMat);
      fPlate.position.set(0, -0.01, 0.106);
      frontBumper.add(fPlate);
    }

    const rPlate = new THREE.Mesh(plateGeo, plateMat);
    rPlate.position.set(0, 0.02, -0.106);
    rPlate.rotation.y = Math.PI;
    rearBumper.add(rPlate);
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
  const windshieldCrackPlane = new THREE.Mesh(wsGeo, crackMat);
  windshieldCrackPlane.position.set(0, spec.chassisHeight * 0.72, spec.chassisLength * 0.18);
  windshieldCrackPlane.rotation.x = -0.88;
  windshieldCrackPlane.visible = false;
  chassisGroup.add(windshieldCrackPlane);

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
      opacity: 0.56,
      depthWrite: false,
    })
  );
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.025;
  root.add(contactShadow);

  return {
    root,
    chassisGroup,
    frontBumper,
    rearBumper,
    hoodMesh,
    leftSideGroup,
    rightSideGroup,
    passengerDoorPivot,
    windshieldCrackPlane,
    paintMaterial,
    headlightMaterials,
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

/**
 * Applies visible structural deformation (vertex indentation on hull/hood/roof, bumper sag,
 * hood buckling, panel inward cave-in, broken lights, paint dulling, and windshield cracks)
 * from real directional physics damage zones.
 */
export function applyVehicleDamageVisuals(
  model: VehicleModelInstance,
  damage: DamageState,
  spec: VehicleSpec
): void {
  const key = `${damage.front}:${damage.rear}:${damage.left}:${damage.right}:${damage.windshield}`;
  if (model.lastDamageKey === key) return;
  model.lastDamageKey = key;

  const frontRatio = Math.min(1, damage.front / 100);
  const rearRatio = Math.min(1, damage.rear / 100);
  const leftRatio = Math.min(1, damage.left / 100);
  const rightRatio = Math.min(1, damage.right / 100);
  const wsRatio = Math.min(1, damage.windshield / 100);

  const fBase = (model.frontBumper.userData.basePos as THREE.Vector3) ?? model.frontBumper.position;
  model.frontBumper.position.set(
    fBase.x + (leftRatio - rightRatio) * 0.06,
    fBase.y - frontRatio * 0.11,
    fBase.z - frontRatio * 0.14
  );
  model.frontBumper.rotation.set(frontRatio * 0.22, 0, (leftRatio - rightRatio) * 0.18);

  if (model.hoodMesh) {
    const hBase = (model.hoodMesh.userData.basePos as THREE.Vector3) ?? model.hoodMesh.position;
    model.hoodMesh.position.y = hBase.y + frontRatio * 0.085;
    model.hoodMesh.rotation.x = -frontRatio * 0.18;
    model.hoodMesh.scale.z = 1 - frontRatio * 0.09;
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
  for (const rec of model.deformableMeshes) {
    const posAttr = rec.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const base = rec.basePositions;

    for (let i = 0; i < arr.length; i += 3) {
      let x = base[i];
      let y = base[i + 1];
      let z = base[i + 2];

      if (frontRatio > 0.05 && z > hl * 0.45) {
        const w = Math.min(1, (z - hl * 0.45) / (hl * 0.55));
        const ripple = Math.sin(x * 7.5 + y * 5.0) * 0.025 * frontRatio;
        z -= frontRatio * 0.16 * w + ripple;
        y += frontRatio * 0.04 * w * (y > spec.chassisHeight * 0.45 ? 1 : -0.4);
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
    rec.mesh.geometry.computeVertexNormals();
  }

  // Headlight failure on severe front impact
  model.headlightMaterials[0].emissiveIntensity = frontRatio > 0.45 ? 0.05 : 1.4;
  model.headlightMaterials[1].emissiveIntensity = frontRatio > 0.72 ? 0.05 : 1.4;

  // Windshield crack decal
  if (wsRatio > 0.12) {
    model.windshieldCrackPlane.visible = true;
    (model.windshieldCrackPlane.material as THREE.MeshBasicMaterial).opacity = Math.min(
      0.95,
      wsRatio * 1.15
    );
  } else {
    model.windshieldCrackPlane.visible = false;
  }

  // Scratches / paint dulling
  const dmgFactor = 1 - damage.overallCondition / 100;
  model.paintMaterial.roughness = 0.26 + dmgFactor * 0.48;
  model.paintMaterial.clearcoat = Math.max(0.08, 0.9 - dmgFactor * 0.72);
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

  model.headlightMaterials[0].emissiveIntensity = frontBrokenL ? 0 : params.headlightsOn ? 2.4 : 0.7;
  model.headlightMaterials[1].emissiveIntensity = frontBrokenR ? 0 : params.headlightsOn ? 2.4 : 0.7;

  model.brakeLightMaterial.emissiveIntensity = rearBroken ? 0 : params.braking ? 2.8 : 0.35;
  model.taillightMaterial.emissiveIntensity = rearBroken ? 0 : params.headlightsOn ? 1.4 : 0.6;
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
