import * as THREE from 'three';
import type { VehicleSpec } from '../../types';
import type { BuildVehicleOptions, VehicleModelInstance, VehicleWheelRig } from '../vehicleBuilder';
import { createSedanMaterials } from './sedanMaterials';
import {
  buildContourSideStrip,
  buildFrontBumper,
  buildHeadlights,
  buildInteriorCabin,
  buildRealisticWheel,
  buildRearBumper,
  buildSedanBodyShell,
  buildTaillights,
  buildTaxiRoofSign,
  createSedanProfile,
} from './sedanParts';

/**
 * Builds the hero high-detail procedural modern sedan (`Atlas Classic Sedan`)
 * with smooth Catmull-Rom lofted body panels, true wheel-arch cutouts & liners,
 * transparent laminated glass revealing a full dashboard/seats/steering wheel,
 * multi-element LED headlights & taillights, 10-spoke machined alloy wheels
 * with fixed red brake calipers, and a hinged rear-right passenger door.
 *
 * Returns a 100% compatible `VehicleModelInstance` wired directly to the
 * existing Rapier3D physics body, damage system, garage paint/upgrades, and lights.
 */
export function buildRealisticSedan(
  spec: VehicleSpec,
  options: BuildVehicleOptions
): VehicleModelInstance {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const isSoftwareGl = Boolean(options.isSoftwareGl);
  const paintColor = options.paintHex ?? spec.defaultPaintHex;
  const plateText = options.plateText ?? 'SWR-742';

  const mats = createSedanMaterials(paintColor, plateText, isSoftwareGl);
  track(mats);

  const dims = {
    length: spec.chassisLength,
    width: spec.chassisWidth,
    height: spec.chassisHeight,
    wheelbase: spec.wheelbase,
    trackWidth: spec.trackWidth,
    wheelRadius: spec.wheelRadius,
    wheelWidth: spec.wheelWidth,
  };
  const profile = createSedanProfile(dims);

  const root = new THREE.Group();
  root.name = 'realistic_sedan_root';
  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'chassis';
  root.add(chassisGroup);

  // Primary smooth body shell, swinging rear-right door, hood, roof, trunk, pillars & glass
  const shell = buildSedanBodyShell(profile, mats, track, isSoftwareGl);
  chassisGroup.add(shell.leftSideGroup, shell.rightSideGroup, shell.hoodMesh, shell.roofGroup);

  // Secondary micro-detail LOD (door handles, fuel cap outline) hidden beyond 28m for mobile efficiency
  const detailLod = new THREE.LOD();
  detailLod.addLevel(shell.detailGroup, 0);
  const emptyFar = new THREE.Group();
  detailLod.addLevel(emptyFar, 28);
  chassisGroup.add(detailLod);

  // Bumpers, grille, exhaust diffuser & multi-element LED lighting
  const frontBumper = buildFrontBumper(mats, track, isSoftwareGl);
  const rearBumper = buildRearBumper(mats, track, isSoftwareGl);
  const headlights = buildHeadlights(mats, track);
  const taillights = buildTaillights(mats, track);
  chassisGroup.add(frontBumper, rearBumper, headlights, taillights);

  // Subtle modern taxi checker stripe & roof sign (only when operating as a taxi)
  const taxiSignGroup = buildTaxiRoofSign(mats, track, isSoftwareGl);
  taxiSignGroup.visible = Boolean(options.isTaxi);
  chassisGroup.add(taxiSignGroup);

  if (options.isTaxi) {
    // Full left-side contour-hugging taxi checker stripe
    const leftStripe = new THREE.Mesh(
      track(buildContourSideStrip(profile, 1, -0.98, 0.72, 0.65, 0.042, 0.008)),
      mats.stripeMat
    );
    shell.leftSideGroup.add(leftStripe);

    // Front right door stripe (ahead of swinging rear-right door)
    const rfStripe = new THREE.Mesh(
      track(buildContourSideStrip(profile, -1, -0.18, 0.72, 0.65, 0.042, 0.008)),
      mats.stripeMat
    );
    shell.rightSideGroup.add(rfStripe);

    // Swinging rear-right door stripe segment attached directly onto `door_rr`
    const drStripeGeo = track(buildContourSideStrip(profile, -1, -1.00, -0.22, 0.65, 0.042, 0.008));
    drStripeGeo.translate(0.865, -0.59, 0.20);
    shell.rearRightDoorPivot.add(new THREE.Mesh(drStripeGeo, mats.stripeMat));
  }

  // Interior cabin with live turning 3-spoke steering wheel, digital cluster & contoured seats
  const interior = buildInteriorCabin(mats, track);
  chassisGroup.add(interior.group);

  // Windshield Crack Overlay Decal aligned to curved front glass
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
  const crackGeo = track(new THREE.PlaneGeometry(1.24, 0.64));
  const windshieldCrackPlane = new THREE.Mesh(crackGeo, crackMat);
  windshieldCrackPlane.position.set(0, 1.15, 0.90);
  windshieldCrackPlane.rotation.x = -0.86;
  windshieldCrackPlane.visible = false;
  chassisGroup.add(windshieldCrackPlane);

  // Save baseline positions for real physics damage offsets
  frontBumper.userData.basePos = frontBumper.position.clone();
  rearBumper.userData.basePos = rearBumper.position.clone();
  shell.leftSideGroup.userData.basePos = shell.leftSideGroup.position.clone();
  shell.rightSideGroup.userData.basePos = shell.rightSideGroup.position.clone();
  shell.hoodMesh.userData.basePos = shell.hoodMesh.position.clone();

  // Track deformable body panels for vertex denting on crash impacts
  const deformableMeshes = [shell.bodyHull, shell.hoodMesh].map((mesh) => {
    const pos = mesh.geometry.getAttribute('position');
    return {
      mesh,
      basePositions: new Float32Array(pos.array as ArrayLike<number>),
    };
  });

  // 4 realistic articulated wheels (exact physics wheelbase, track width & wheel radius!)
  const halfTrack = spec.trackWidth * 0.5;
  const halfBase = spec.wheelbase * 0.5;
  const wheelDefs = [
    { x: halfTrack, z: halfBase, isFront: true, isLeft: true },
    { x: -halfTrack, z: halfBase, isFront: true, isLeft: false },
    { x: halfTrack, z: -halfBase, isFront: false, isLeft: true },
    { x: -halfTrack, z: -halfBase, isFront: false, isLeft: false },
  ];

  const wheels: VehicleWheelRig[] = wheelDefs.map((wd) => {
    const { steerPivot, spinMesh } = buildRealisticWheel(
      spec.wheelRadius,
      spec.wheelWidth,
      wd.isLeft,
      mats,
      track,
      isSoftwareGl
    );
    steerPivot.position.set(wd.x, spec.wheelRadius, wd.z);
    root.add(steerPivot);
    return {
      steerPivot,
      spinMesh,
      isFront: wd.isFront,
      isLeft: wd.isLeft,
      restLocalY: spec.wheelRadius,
    };
  });

  // Grounding contact shadow directly beneath chassis
  const shadowGeo = track(
    new THREE.PlaneGeometry(spec.chassisWidth * 1.44, spec.chassisLength * 1.24)
  );
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: options.textures.contactShadowMap,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    })
  );
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.025;
  root.add(contactShadow);

  // Pre-attach steering wheel baseline rotation so live turning rotates cleanly around wheel axis
  interior.steeringWheelPivot.userData.baseRotZ = interior.steeringWheelPivot.rotation.z;

  return {
    root,
    chassisGroup,
    frontBumper,
    rearBumper,
    hoodMesh: shell.hoodMesh,
    leftSideGroup: shell.leftSideGroup,
    rightSideGroup: shell.rightSideGroup,
    passengerDoorPivot: shell.rearRightDoorPivot,
    steeringWheelPivot: interior.steeringWheelPivot,
    windshieldCrackPlane,
    paintMaterial: mats.paint,
    headlightMaterials: [mats.headlightLeft, mats.headlightRight],
    taillightMaterial: mats.taillight,
    brakeLightMaterial: mats.brakeLight,
    reverseLightMaterial: mats.reverseLight,
    indicatorLeftMat: mats.indicatorLeft,
    indicatorRightMat: mats.indicatorRight,
    taxiSignMat: mats.taxiSign,
    lightbarRedMat: null,
    lightbarBlueMat: null,
    wheels,
    contactShadow,
    isTwoWheeler: false,
    deformableMeshes,
    lastDamageKey: '',
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
