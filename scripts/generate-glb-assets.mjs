/**
 * Build-time GLB Asset Generator for Sawari.
 * Generates 16 sculpted multi-material PBR vehicle GLBs and 1 rigged skeletal
 * human GLB with outfit/hair variants and 7 embedded AnimationClips into public/assets/models/.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function normalizeGeoForMerge(g, keepSkin = false) {
  const geo = g.index ? g.toNonIndexed() : g.clone();
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const count = geo.attributes.position.count;
  if (!geo.attributes.uv) {
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  const keep = new Set(['position', 'normal', 'uv']);
  if (keepSkin) {
    keep.add('skinIndex');
    keep.add('skinWeight');
  }
  for (const name of Object.keys(geo.attributes)) {
    if (!keep.has(name)) geo.deleteAttribute(name);
  }
  return geo;
}

function safeMerge(geos, keepSkin = false) {
  const prepared = geos.map((g) => normalizeGeoForMerge(g, keepSkin));
  return mergeGeometries(prepared, false);
}

// Node FileReader polyfill for Three.js GLTFExporter binary mode
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class NodeFileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((ab) => {
        this.result = ab;
        if (this.onloadend) this.onloadend({ target: this });
        if (this.onload) this.onload({ target: this });
      }).catch((err) => {
        if (this.onerror) this.onerror(err);
      });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((ab) => {
        const b64 = Buffer.from(ab).toString('base64');
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
        if (this.onloadend) this.onloadend({ target: this });
        if (this.onload) this.onload({ target: this });
      }).catch((err) => {
        if (this.onerror) this.onerror(err);
      });
    }
  };
}

const OUT_DIR = path.resolve(process.cwd(), 'public/assets/models');
fs.mkdirSync(OUT_DIR, { recursive: true });

function exportGLB(root, animations = []) {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    exporter.parse(
      root,
      (res) => {
        if (res instanceof ArrayBuffer) {
          resolve(Buffer.from(res));
        } else {
          reject(new Error('Expected binary ArrayBuffer from GLTFExporter'));
        }
      },
      reject,
      { binary: true, animations }
    );
  });
}

/**
 * Builds a smooth sculpted multi-station lofted hull along the Z axis.
 * Each station: { z, halfW, bottomY, beltY, shoulderW?, tumblehome? }
 */
/**
 * Builds a realistic rounded-sidewall tire + recessed deep-dish alloy wheel assembly.
 */
function buildWheelAssembly(name, radius, width, mats, isDualRear = false, isHeavy = false) {
  const group = new THREE.Group();
  group.name = name;

  const makeSingleWheel = (xOffset) => {
    const w = new THREE.Group();
    w.position.x = xOffset;

    const rimR = radius * (isHeavy ? 0.54 : 0.63);
    const hw = width * 0.5;
    const pts = [
      new THREE.Vector2(rimR * 0.96, -hw * 0.86),
      new THREE.Vector2(radius * 0.9, -hw),
      new THREE.Vector2(radius, -hw * 0.78),
      new THREE.Vector2(radius, hw * 0.78),
      new THREE.Vector2(radius * 0.9, hw),
      new THREE.Vector2(rimR * 0.96, hw * 0.86),
    ];
    const tireGeo = new THREE.LatheGeometry(pts, 32);
    tireGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, mats.tire);
    tire.castShadow = true;

    const rimPts = [
      new THREE.Vector2(rimR * 0.24, -hw * 0.55),
      new THREE.Vector2(rimR * 0.96, -hw * 0.82),
      new THREE.Vector2(rimR * 0.96, hw * 0.82),
      new THREE.Vector2(rimR * 0.55, hw * 0.45),
      new THREE.Vector2(rimR * 0.24, hw * 0.68),
    ];
    const rimGeo = new THREE.LatheGeometry(rimPts, 24);
    rimGeo.rotateZ(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, mats.rim);

    const discGeo = new THREE.CylinderGeometry(rimR * 0.74, rimR * 0.74, width * 0.16, 20);
    discGeo.rotateZ(Math.PI / 2);
    const disc = new THREE.Mesh(discGeo, mats.chrome);

    const caliperGeo = new THREE.BoxGeometry(width * 0.22, rimR * 0.4, rimR * 0.32);
    const caliper = new THREE.Mesh(caliperGeo, mats.caliper);
    caliper.position.set(0, rimR * 0.28, -rimR * 0.38);

    const spokeParts = [];
    const spokeCount = isHeavy ? 6 : 5;
    for (let s = 0; s < spokeCount; s++) {
      const ang = (s / spokeCount) * Math.PI * 2;
      if (isHeavy) {
        const spoke = new THREE.CylinderGeometry(0.024, 0.028, rimR * 0.82, 8);
        spoke.translate(0, rimR * 0.42, 0);
        spoke.rotateX(ang);
        spokeParts.push(spoke);
      } else {
        for (const offsetZ of [-0.02, 0.02]) {
          const spoke = new THREE.BoxGeometry(width * 0.22, rimR * 0.88, 0.024);
          spoke.translate(0, rimR * 0.44, offsetZ);
          spoke.rotateX(ang);
          spokeParts.push(spoke);
        }
      }
      const lug = new THREE.CylinderGeometry(0.011, 0.011, width * 0.32, 6);
      lug.rotateZ(Math.PI / 2);
      lug.translate(0, Math.sin(ang) * rimR * 0.24, Math.cos(ang) * rimR * 0.24);
      spokeParts.push(lug);
    }
    const hubCap = new THREE.CylinderGeometry(rimR * 0.22, rimR * 0.22, width * 0.32, 14);
    hubCap.rotateZ(Math.PI / 2);
    spokeParts.push(hubCap);
    const spokesGeo = safeMerge(spokeParts);
    const spokes = new THREE.Mesh(spokesGeo, mats.rim);

    w.add(tire, rim, disc, caliper, spokes);
    return w;
  };

  if (isDualRear) {
    group.add(makeSingleWheel(-width * 0.52), makeSingleWheel(width * 0.52));
  } else {
    group.add(makeSingleWheel(0));
  }
  return group;
}

function createVehicleMaterials(paintHex) {
  const paint = new THREE.MeshPhysicalMaterial({
    name: 'paint_body',
    color: paintHex,
    metalness: 0.44,
    roughness: 0.24,
    clearcoat: 0.9,
    clearcoatRoughness: 0.14,
  });
  const trim = new THREE.MeshStandardMaterial({
    name: 'trim_dark',
    color: 0x161b22,
    roughness: 0.68,
    metalness: 0.18,
  });
  const chrome = new THREE.MeshStandardMaterial({
    name: 'chrome_metal',
    color: 0xdbe3ec,
    roughness: 0.2,
    metalness: 0.9,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    name: 'glass_tinted',
    color: 0x0b121c,
    roughness: 0.07,
    metalness: 0.34,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.89,
    depthWrite: true,
    side: THREE.FrontSide,
  });
  const interior = new THREE.MeshStandardMaterial({
    name: 'interior_cabin',
    color: 0x242830,
    roughness: 0.88,
    metalness: 0.06,
  });
  const tire = new THREE.MeshStandardMaterial({
    name: 'rubber_tire',
    color: 0x16191f,
    roughness: 0.86,
    metalness: 0.05,
  });
  const rim = new THREE.MeshStandardMaterial({
    name: 'alloy_rim',
    color: 0xd2dae2,
    roughness: 0.24,
    metalness: 0.86,
  });
  const headlightL = new THREE.MeshStandardMaterial({
    name: 'headlight_l',
    color: 0xffffff,
    emissive: 0xfff3c4,
    emissiveIntensity: 1.2,
    roughness: 0.15,
  });
  const headlightR = new THREE.MeshStandardMaterial({
    name: 'headlight_r',
    color: 0xffffff,
    emissive: 0xfff3c4,
    emissiveIntensity: 1.2,
    roughness: 0.15,
  });
  const taillight = new THREE.MeshStandardMaterial({
    name: 'taillight',
    color: 0xdc2626,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.8,
    roughness: 0.24,
  });
  const brakelight = new THREE.MeshStandardMaterial({
    name: 'brakelight',
    color: 0xef4444,
    emissive: 0x991b1b,
    emissiveIntensity: 0.4,
    roughness: 0.22,
  });
  const reverselight = new THREE.MeshStandardMaterial({
    name: 'reverselight',
    color: 0xf8fafc,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.2,
  });
  const indicatorL = new THREE.MeshStandardMaterial({
    name: 'indicator_l',
    color: 0xf59e0b,
    emissive: 0x000000,
    roughness: 0.28,
  });
  const indicatorR = new THREE.MeshStandardMaterial({
    name: 'indicator_r',
    color: 0xf59e0b,
    emissive: 0x000000,
    roughness: 0.28,
  });
  const taxiSign = new THREE.MeshStandardMaterial({
    name: 'taxi_sign',
    color: 0xfef3c7,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.2,
    roughness: 0.24,
  });

  const caliper = new THREE.MeshStandardMaterial({
    name: 'brake_caliper',
    color: 0xb91c1c,
    roughness: 0.35,
    metalness: 0.45,
  });

  const lightbarRed = new THREE.MeshStandardMaterial({
    name: 'lightbar_red',
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.6,
    roughness: 0.18,
  });
  const lightbarBlue = new THREE.MeshStandardMaterial({
    name: 'lightbar_blue',
    color: 0x3b82f6,
    emissive: 0x2563eb,
    emissiveIntensity: 1.6,
    roughness: 0.18,
  });
  const yellowAccent = new THREE.MeshStandardMaterial({
    name: 'yellow_accent',
    color: 0xfacc15,
    roughness: 0.42,
    metalness: 0.14,
  });

  return {
    paint,
    trim,
    chrome,
    glass,
    interior,
    tire,
    rim,
    caliper,
    headlightL,
    headlightR,
    taillight,
    brakelight,
    reverselight,
    indicatorL,
    indicatorR,
    taxiSign,
    lightbarRed,
    lightbarBlue,
    yellowAccent,
  };
}

/**
 * Builds distinct 3-wheel Green & Yellow Tuk-Tuk / Auto-Rickshaw GLB.
 */
function buildTukTukVehicle(cfg) {
  const root = new THREE.Group();
  root.name = cfg.id;
  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'chassis';
  root.add(chassisGroup);

  const mats = createVehicleMaterials(cfg.paintHex);
  const halfWb = cfg.wheelbase / 2;
  const halfTr = cfg.trackWidth / 2;

  // Lower body tub (green lower cowl + passenger compartment)
  const tubGeo = buildSculptedBodyGeometry([
    { z: -1.35, halfW: 0.66, bottomY: 0.24, beltY: 0.84, shoulderW: 0.65, crownW: 0.52 },
    { z: -0.35, halfW: 0.68, bottomY: 0.22, beltY: 0.84, shoulderW: 0.66, crownW: 0.54 },
    { z: 0.45, halfW: 0.56, bottomY: 0.22, beltY: 0.82, shoulderW: 0.52, crownW: 0.4 },
    { z: 1.05, halfW: 0.36, bottomY: 0.24, beltY: 0.86, shoulderW: 0.32, crownW: 0.2 },
    { z: 1.36, halfW: 0.18, bottomY: 0.3, beltY: 0.72, shoulderW: 0.16, crownW: 0.1 },
  ], { wheelFrontZ: halfWb, wheelRearZ: -halfWb, wheelArchR: 0.32, hasArches: true });
  const tubMesh = new THREE.Mesh(tubGeo, mats.paint);
  tubMesh.name = 'body_hull';
  tubMesh.castShadow = true;
  const tukFloor = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.07, 2.2), mats.trim);
  tukFloor.position.set(0, 0.23, -0.18);
  chassisGroup.add(tubMesh, tukFloor);

  // Signature Yellow Canopy Roof + Steel Frame Pillars
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.14, 2.05), mats.yellowAccent);
  canopy.name = 'roof_cap';
  canopy.position.set(0, 1.66, -0.18);
  canopy.castShadow = true;
  const hoodCap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.35), mats.paint);
  hoodCap.name = 'hood';
  hoodCap.position.set(0, 0.86, 1.08);
  chassisGroup.add(canopy, hoodCap);

  // Front windshield glass + frame
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.62), mats.glass);
  ws.position.set(0, 1.25, 0.82);
  ws.rotation.x = -0.35;
  chassisGroup.add(ws);
  for (const sx of [-0.52, 0.52]) {
    const fPost = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.82, 8), mats.trim);
    fPost.position.set(sx * 0.72, 1.26, 0.72);
    fPost.rotation.x = -0.22;
    const rPost = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.88, 8), mats.trim);
    rPost.position.set(sx, 1.24, -1.16);
    chassisGroup.add(fPost, rPost);
  }

  // Interior bench seat & handlebar
  const driverSeat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.38), mats.interior);
  driverSeat.position.set(0, 0.72, 0.35);
  const rearSeat = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.42, 0.44), mats.interior);
  rearSeat.position.set(0, 0.76, -0.78);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.56, 8), mats.chrome);
  handle.rotation.z = Math.PI / 2;
  handle.position.set(0, 0.96, 0.72);
  chassisGroup.add(driverSeat, rearSeat, handle);

  const leftSide = new THREE.Group();
  leftSide.name = 'left_side';
  const rightSide = new THREE.Group();
  rightSide.name = 'right_side';
  const doorPivot = new THREE.Group();
  doorPivot.name = 'door_rr';
  doorPivot.position.set(-0.66, 0.62, -0.2);
  const doorBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.66), mats.yellowAccent);
  doorBar.position.set(0, 0, -0.33);
  doorPivot.add(doorBar);
  rightSide.add(doorPivot);
  chassisGroup.add(leftSide, rightSide);

  // Front & Rear bumpers + round headlamp + tail clusters
  const frontBumper = new THREE.Group();
  frontBumper.name = 'bumper_front';
  frontBumper.position.set(0, 0.48, 1.38);
  const fLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 14), mats.headlightL);
  fLamp.rotation.x = Math.PI / 2;
  fLamp.position.set(0, 0.18, -0.02);
  const fender = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.34), mats.yellowAccent);
  frontBumper.add(fLamp, fender);
  chassisGroup.add(frontBumper);

  const rearBumper = new THREE.Group();
  rearBumper.name = 'bumper_rear';
  rearBumper.position.set(0, 0.34, -1.38);
  const rBar = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.14, 0.12), mats.trim);
  const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.06), mats.taillight);
  tlL.position.set(0.46, 0.18, 0);
  const tlR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.06), mats.taillight);
  tlR.position.set(-0.46, 0.18, 0);
  const bl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.07), mats.brakelight);
  bl.position.set(0, 0.18, 0);
  rearBumper.add(rBar, tlL, tlR, bl);
  chassisGroup.add(rearBumper);

  // 3 Articulated wheels (centered front + left/right rear)
  const wFront = buildWheelAssembly('wheel_fl', cfg.wheelRadius, cfg.wheelWidth, mats);
  wFront.position.set(0, cfg.wheelRadius, halfWb);
  const wRL = buildWheelAssembly('wheel_rl', cfg.wheelRadius, cfg.wheelWidth * 1.1, mats);
  wRL.position.set(halfTr, cfg.wheelRadius, -halfWb);
  const wRR = buildWheelAssembly('wheel_rr', cfg.wheelRadius, cfg.wheelWidth * 1.1, mats);
  wRR.position.set(-halfTr, cfg.wheelRadius, -halfWb);
  root.add(wFront, wRL, wRR);

  return root;
}

/**
 * Builds detailed two-wheel Motorcycle or Scooter GLB.
 */
function buildTwoWheelVehicle(cfg) {
  const root = new THREE.Group();
  root.name = cfg.id;
  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'chassis';
  root.add(chassisGroup);

  const mats = createVehicleMaterials(cfg.paintHex);
  const halfWb = cfg.wheelbase / 2;

  // Frame spine + Engine block / Floorboard
  if (cfg.isScooter) {
    const floorboard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.72), mats.trim);
    floorboard.position.set(0, 0.24, 0.02);
    const frontApron = buildSculptedBodyGeometry([
      { z: 0.22, halfW: 0.22, bottomY: 0.22, beltY: 0.88, shoulderW: 0.19, crownW: 0.12 },
      { z: 0.56, halfW: 0.2, bottomY: 0.26, beltY: 0.94, shoulderW: 0.18, crownW: 0.1 },
      { z: 0.78, halfW: 0.13, bottomY: 0.34, beltY: 0.82, shoulderW: 0.11, crownW: 0.06 },
    ], { hasArches: false });
    const apronMesh = new THREE.Mesh(frontApron, mats.paint);
    const rearCowl = buildSculptedBodyGeometry([
      { z: -0.86, halfW: 0.16, bottomY: 0.42, beltY: 0.74, shoulderW: 0.15, crownW: 0.1 },
      { z: -0.35, halfW: 0.24, bottomY: 0.36, beltY: 0.76, shoulderW: 0.22, crownW: 0.14 },
      { z: -0.05, halfW: 0.22, bottomY: 0.28, beltY: 0.68, shoulderW: 0.2, crownW: 0.12 },
    ], { hasArches: false });
    const cowlMesh = new THREE.Mesh(rearCowl, mats.paint);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.58), mats.interior);
    seat.position.set(0, 0.79, -0.4);
    const cargoBox = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.28, 0.34), mats.trim);
    cargoBox.position.set(0, 0.96, -0.78);
    chassisGroup.add(floorboard, apronMesh, cowlMesh, seat, cargoBox);
  } else {
    // Sport / Street Motorcycle: sculpted fuel tank, tail fairing, engine fins, twin exhaust
    const tankGeo = buildSculptedBodyGeometry([
      { z: -0.22, halfW: 0.14, bottomY: 0.68, beltY: 0.94, shoulderW: 0.13, crownW: 0.08 },
      { z: 0.08, halfW: 0.21, bottomY: 0.72, beltY: 1.04, shoulderW: 0.19, crownW: 0.11 },
      { z: 0.36, halfW: 0.17, bottomY: 0.7, beltY: 0.96, shoulderW: 0.14, crownW: 0.08 },
    ], { hasArches: false });
    const tank = new THREE.Mesh(tankGeo, mats.paint);
    const fairing = buildSculptedBodyGeometry([
      { z: 0.25, halfW: 0.22, bottomY: 0.56, beltY: 0.96, shoulderW: 0.2, crownW: 0.12 },
      { z: 0.62, halfW: 0.18, bottomY: 0.58, beltY: 0.98, shoulderW: 0.15, crownW: 0.09 },
      { z: 0.84, halfW: 0.1, bottomY: 0.66, beltY: 0.9, shoulderW: 0.08, crownW: 0.05 },
    ], { hasArches: false });
    const fairingMesh = new THREE.Mesh(fairing, mats.paint);
    const windscreen = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.32), mats.glass);
    windscreen.position.set(0, 1.08, 0.56);
    windscreen.rotation.x = -0.78;
    const engine = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.42), mats.chrome);
    engine.position.set(0, 0.48, 0.02);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.1, 0.52), mats.interior);
    seat.position.set(0, 0.81, -0.34);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.48), mats.paint);
    tail.position.set(0, 0.84, -0.68);
    tail.rotation.x = -0.22;
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.72, 10), mats.chrome);
    exhaust.rotation.x = Math.PI / 2 - 0.12;
    exhaust.position.set(-0.2, 0.38, -0.45);
    chassisGroup.add(tank, fairingMesh, windscreen, engine, seat, tail, exhaust);
  }

  // Front forks + handlebars + mirrors
  const forkGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.78, 8);
  for (const s of [-1, 1]) {
    const fork = new THREE.Mesh(forkGeo, mats.chrome);
    fork.position.set(s * 0.09, cfg.wheelRadius + 0.28, halfWb - 0.12);
    fork.rotation.x = -0.34;
    chassisGroup.add(fork);
  }
  const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.66, 8), mats.trim);
  handlebar.rotation.z = Math.PI / 2;
  handlebar.position.set(0, 1.02, halfWb - 0.26);
  chassisGroup.add(handlebar);

  // Stylized helmeted rider figure so street bikes & scooters never look unmanned
  const riderJacketMat = new THREE.MeshStandardMaterial({
    color: cfg.isScooter ? 0x334155 : 0x1e293b,
    roughness: 0.72,
  });
  const riderHelmetMat = new THREE.MeshPhysicalMaterial({
    color: cfg.isScooter ? 0xf8fafc : 0x111827,
    roughness: 0.24,
    clearcoat: 0.8,
  });
  const rPelvis = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.26), mats.trim);
  rPelvis.position.set(0, 0.88, -0.26);
  const rTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.42, 12), riderJacketMat);
  rTorso.position.set(0, 1.15, -0.14);
  rTorso.rotation.x = cfg.isScooter ? 0.12 : 0.42;
  const rHelmet = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 12), riderHelmetMat);
  rHelmet.position.set(0, cfg.isScooter ? 1.48 : 1.42, cfg.isScooter ? -0.06 : 0.04);
  const rVisor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.08), mats.glass);
  rVisor.position.set(0, cfg.isScooter ? 1.47 : 1.41, cfg.isScooter ? 0.06 : 0.16);
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.46, 8), mats.trim);
    leg.position.set(s * 0.14, 0.65, -0.1);
    leg.rotation.x = -0.55;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.48, 8), riderJacketMat);
    arm.position.set(s * 0.2, 1.14, 0.12);
    arm.rotation.x = -1.15;
    chassisGroup.add(leg, arm);
  }
  chassisGroup.add(rPelvis, rTorso, rHelmet, rVisor);

  // Required compatibility nodes for VehicleModelInstance
  const hoodMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.2), mats.paint);
  hoodMesh.name = 'hood';
  hoodMesh.position.set(0, 0.86, 0.35);
  chassisGroup.add(hoodMesh);

  const frontBumper = new THREE.Group();
  frontBumper.name = 'bumper_front';
  frontBumper.position.set(0, 0.78, halfWb + 0.04);
  const hl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.08), mats.headlightL);
  frontBumper.add(hl);
  chassisGroup.add(frontBumper);

  const rearBumper = new THREE.Group();
  rearBumper.name = 'bumper_rear';
  rearBumper.position.set(0, 0.76, -halfWb - 0.06);
  const tl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.06), mats.taillight);
  const bl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.07), mats.brakelight);
  bl.position.y = 0.06;
  rearBumper.add(tl, bl);
  chassisGroup.add(rearBumper);

  const leftSide = new THREE.Group();
  leftSide.name = 'left_side';
  const rightSide = new THREE.Group();
  rightSide.name = 'right_side';
  const doorPivot = new THREE.Group();
  doorPivot.name = 'door_rr';
  rightSide.add(doorPivot);
  chassisGroup.add(leftSide, rightSide);

  // Two centered wheels (+ dummy outer references merged cleanly into wheel_fl / wheel_rl for steering & spin)
  const frontWheel = buildWheelAssembly('wheel_fl', cfg.wheelRadius, cfg.wheelWidth, mats, false);
  frontWheel.position.set(0, cfg.wheelRadius, halfWb);
  const rearWheel = buildWheelAssembly('wheel_rl', cfg.wheelRadius, cfg.wheelWidth * 1.15, mats, false);
  rearWheel.position.set(0, cfg.wheelRadius, -halfWb);
  root.add(frontWheel, rearWheel);

  return root;
}

const THREE_WHEEL_SPECS = [
  {
    id: 'tuk_tuk',
    paintHex: '#15803d',
    length: 2.86,
    width: 1.42,
    height: 1.72,
    wheelbase: 2.04,
    trackWidth: 1.24,
    wheelRadius: 0.25,
    wheelWidth: 0.14,
  },
];

const TWO_WHEEL_SPECS = [
  {
    id: 'motorcycle',
    paintHex: '#ef4444',
    wheelbase: 1.38,
    wheelRadius: 0.31,
    wheelWidth: 0.14,
    isScooter: false,
  },
  {
    id: 'scooter',
    paintHex: '#facc15',
    wheelbase: 1.24,
    wheelRadius: 0.22,
    wheelWidth: 0.12,
    isScooter: true,
  },
];

/**
 * Builds a rigged anatomical human GLB with SkinnedMesh + 15-bone Skeleton + 7 AnimationClips.
 */
function buildRiggedHumanGLB() {
  const root = new THREE.Group();
  root.name = 'human_root';

  // Bone Hierarchy (Y up, +Z forward)
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  hips.position.set(0, 0.92, 0);

  const spine = new THREE.Bone();
  spine.name = 'Spine';
  spine.position.set(0, 0.14, 0);
  hips.add(spine);

  const chest = new THREE.Bone();
  chest.name = 'Chest';
  chest.position.set(0, 0.26, 0);
  spine.add(chest);

  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, 0.2, 0);
  chest.add(head);

  const shoulderL = new THREE.Bone();
  shoulderL.name = 'Shoulder_L';
  shoulderL.position.set(0.22, 0.12, 0);
  chest.add(shoulderL);

  const elbowL = new THREE.Bone();
  elbowL.name = 'Elbow_L';
  elbowL.position.set(0, -0.27, 0);
  shoulderL.add(elbowL);

  const handL = new THREE.Bone();
  handL.name = 'Hand_L';
  handL.position.set(0, -0.25, 0);
  elbowL.add(handL);

  const shoulderR = new THREE.Bone();
  shoulderR.name = 'Shoulder_R';
  shoulderR.position.set(-0.22, 0.12, 0);
  chest.add(shoulderR);

  const elbowR = new THREE.Bone();
  elbowR.name = 'Elbow_R';
  elbowR.position.set(0, -0.27, 0);
  shoulderR.add(elbowR);

  const handR = new THREE.Bone();
  handR.name = 'Hand_R';
  handR.position.set(0, -0.25, 0);
  elbowR.add(handR);

  const hipL = new THREE.Bone();
  hipL.name = 'Hip_L';
  hipL.position.set(0.1, -0.04, 0);
  hips.add(hipL);

  const kneeL = new THREE.Bone();
  kneeL.name = 'Knee_L';
  kneeL.position.set(0, -0.43, 0);
  hipL.add(kneeL);

  const ankleL = new THREE.Bone();
  ankleL.name = 'Ankle_L';
  ankleL.position.set(0, -0.41, 0);
  kneeL.add(ankleL);

  const hipR = new THREE.Bone();
  hipR.name = 'Hip_R';
  hipR.position.set(-0.1, -0.04, 0);
  hips.add(hipR);

  const kneeR = new THREE.Bone();
  kneeR.name = 'Knee_R';
  kneeR.position.set(0, -0.43, 0);
  hipR.add(kneeR);

  const ankleR = new THREE.Bone();
  ankleR.name = 'Ankle_R';
  ankleR.position.set(0, -0.41, 0);
  kneeR.add(ankleR);

  const bones = [
    hips, spine, chest, head,
    shoulderL, elbowL, handL,
    shoulderR, elbowR, handR,
    hipL, kneeL, ankleL,
    hipR, kneeR, ankleR,
  ];
  const skeleton = new THREE.Skeleton(bones);
  root.add(hips);
  hips.updateMatrixWorld(true);

  const bindPart = (geo, boneIdxA, boneIdxB = boneIdxA, splitY = null) => {
    const pos = geo.attributes.position;
    const count = pos.count;
    const indices = new Uint16Array(count * 4);
    const weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const y = pos.getY(i);
      let wA = 1;
      let wB = 0;
      if (splitY !== null && boneIdxA !== boneIdxB) {
        wB = THREE.MathUtils.clamp((y - splitY[0]) / (splitY[1] - splitY[0]), 0, 1);
        wA = 1 - wB;
      }
      indices[i * 4] = boneIdxA;
      indices[i * 4 + 1] = boneIdxB;
      weights[i * 4] = wA;
      weights[i * 4 + 1] = wB;
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    return geo;
  };

  // Sculpted tapered anatomical segments
  const makeTaperLimb = (rTop, rBot, len, x, yTop, z = 0) => {
    const g = new THREE.CylinderGeometry(rTop, rBot, len, 14, 4);
    g.translate(x, yTop - len / 2, z);
    return g;
  };

  // Shirt variant 1: Tailored Crewneck T-Shirt (upper arm sleeves bound cleanly to Shoulder bones)
  const torsoGeo = new THREE.CylinderGeometry(0.185, 0.148, 0.44, 16, 4);
  torsoGeo.scale(1.06, 1, 0.66);
  torsoGeo.translate(0, 1.24, 0);
  bindPart(torsoGeo, 1, 2, [1.05, 1.38]);

  const collarGeo = bindPart(
    new THREE.TorusGeometry(0.068, 0.02, 8, 14).rotateX(Math.PI / 2).translate(0, 1.46, 0.01),
    2
  );
  const sleeveL = bindPart(makeTaperLimb(0.058, 0.046, 0.23, 0.22, 1.44), 4);
  const sleeveR = bindPart(makeTaperLimb(0.058, 0.046, 0.23, -0.22, 1.44), 7);
  const shirtTeeGeo = safeMerge([torsoGeo, collarGeo, sleeveL, sleeveR], true);

  // Shirt variant 2: Collared Button-Down Dress Shirt (upper sleeve -> Shoulder, lower sleeve -> Elbow)
  const longSleeveL = bindPart(makeTaperLimb(0.058, 0.04, 0.42, 0.22, 1.44), 5, 4, [1.14, 1.22]);
  const longSleeveR = bindPart(makeTaperLimb(0.058, 0.04, 0.42, -0.22, 1.44), 8, 7, [1.14, 1.22]);
  const lapelL = bindPart(new THREE.BoxGeometry(0.045, 0.08, 0.04).translate(0.04, 1.45, 0.055), 2);
  const lapelR = bindPart(new THREE.BoxGeometry(0.045, 0.08, 0.04).translate(-0.04, 1.45, 0.055), 2);
  const shirtDressGeo = safeMerge([torsoGeo, collarGeo, lapelL, lapelR, longSleeveL, longSleeveR], true);

  // Pants geometry (Pelvis -> Hips, Thighs -> Hip_L/R, Calves -> Knee_L/R)
  const pelvisGeo = bindPart(new THREE.CylinderGeometry(0.152, 0.162, 0.17, 16).scale(1.06, 1, 0.68).translate(0, 0.94, 0), 0);
  const thighL = bindPart(makeTaperLimb(0.08, 0.058, 0.44, 0.1, 0.89), 10);
  const shinL = bindPart(makeTaperLimb(0.057, 0.042, 0.42, 0.1, 0.46), 11);
  const thighR = bindPart(makeTaperLimb(0.08, 0.058, 0.44, -0.1, 0.89), 13);
  const shinR = bindPart(makeTaperLimb(0.057, 0.042, 0.42, -0.1, 0.46), 14);
  const pantsGeo = safeMerge([pelvisGeo, thighL, shinL, thighR, shinR], true);

  // Sculpted UV-mapped Face & Head (mesh_head -> human_face)
  const craniumGeo = bindPart(new THREE.SphereGeometry(0.112, 24, 18).scale(0.88, 1.05, 0.96).translate(0, 1.655, 0.005), 3);
  const jawGeo = bindPart(new THREE.CylinderGeometry(0.075, 0.042, 0.095, 16).scale(0.92, 1, 0.9).translate(0, 1.565, 0.025), 3);
  const noseGeo = bindPart(new THREE.ConeGeometry(0.015, 0.04, 8).rotateX(Math.PI * 0.44).translate(0, 1.628, 0.11), 3);
  const headGeo = safeMerge([craniumGeo, jawGeo, noseGeo], true);
  // Assign crisp front-projected UVs aligned to buildHumanFaceTexture (eyes y=1.666, lips y=1.624)
  const hPos = headGeo.attributes.position;
  const hUv = headGeo.attributes.uv;
  for (let i = 0; i < hPos.count; i++) {
    const vx = hPos.getX(i);
    const vy = hPos.getY(i);
    const vz = hPos.getZ(i);
    if (vz > 0.01) {
      const u = THREE.MathUtils.clamp(0.5 + Math.atan2(vx, vz) * 0.21, 0.08, 0.92);
      const v = THREE.MathUtils.clamp(0.5 + (vy - 1.655) / 0.24, 0.08, 0.92);
      hUv.setXY(i, u, v);
    } else {
      // Sides & back map to clean skin-only corner of texture
      hUv.setXY(i, 0.04, 0.95);
    }
  }
  hUv.needsUpdate = true;

  // Exposed Skin (Neck, Ears, Forearms, Hands+Thumbs)
  const neckGeo = bindPart(new THREE.CylinderGeometry(0.048, 0.056, 0.11, 12).translate(0, 1.5, 0), 3);
  const earLGeo = bindPart(new THREE.SphereGeometry(0.023, 8, 8).scale(0.45, 1.15, 0.75).translate(0.098, 1.635, -0.005), 3);
  const earRGeo = bindPart(new THREE.SphereGeometry(0.023, 8, 8).scale(0.45, 1.15, 0.75).translate(-0.098, 1.635, -0.005), 3);
  const foreL = bindPart(makeTaperLimb(0.043, 0.032, 0.25, 0.22, 1.19), 5);
  const palmL = bindPart(new THREE.SphereGeometry(0.038, 10, 8).scale(0.8, 1.2, 0.65).translate(0.22, 0.91, 0.01), 6);
  const thumbL = bindPart(new THREE.CapsuleGeometry(0.012, 0.03, 4, 6).translate(0.20, 0.91, 0.038), 6);
  const foreR = bindPart(makeTaperLimb(0.043, 0.032, 0.25, -0.22, 1.19), 8);
  const palmR = bindPart(new THREE.SphereGeometry(0.038, 10, 8).scale(0.8, 1.2, 0.65).translate(-0.22, 0.91, 0.01), 9);
  const thumbR = bindPart(new THREE.CapsuleGeometry(0.012, 0.03, 4, 6).translate(-0.20, 0.91, 0.038), 9);
  const skinGeo = safeMerge([neckGeo, earLGeo, earRGeo, foreL, palmL, thumbL, foreR, palmR, thumbR], true);

  // Hairstyle 1: Short Fade Crop
  const hairCrownShort = bindPart(
    new THREE.SphereGeometry(0.116, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.92, 1.06, 0.98).translate(0, 1.665, -0.008),
    3
  );
  const hairBackShort = bindPart(
    new THREE.CylinderGeometry(0.095, 0.082, 0.1, 12).scale(0.92, 1, 0.75).translate(0, 1.615, -0.045),
    3
  );
  const hairShortGeo = safeMerge([hairCrownShort, hairBackShort], true);

  // Hairstyle 2: Shoulder-Length Layered Bob
  const hairBobBack = bindPart(
    new THREE.CylinderGeometry(0.105, 0.118, 0.22, 14).scale(0.98, 1, 0.85).translate(0, 1.56, -0.032),
    3
  );
  const hairBobL = bindPart(new THREE.CapsuleGeometry(0.038, 0.14, 4, 8).translate(0.092, 1.57, 0.005), 3);
  const hairBobR = bindPart(new THREE.CapsuleGeometry(0.038, 0.14, 4, 8).translate(-0.092, 1.57, 0.005), 3);
  const hairBobGeo = safeMerge([hairCrownShort, hairBobBack, hairBobL, hairBobR], true);

  // Contoured Sneakers/Shoes + Belt + Off-White Soles
  const belt = bindPart(new THREE.CylinderGeometry(0.156, 0.156, 0.045, 16).scale(1.06, 1, 0.69).translate(0, 1.02, 0), 0);
  const shoeL = bindPart(new THREE.CapsuleGeometry(0.048, 0.11, 6, 10).rotateX(Math.PI / 2).scale(1.0, 0.74, 1.12).translate(0.1, 0.048, 0.045), 12);
  const shoeR = bindPart(new THREE.CapsuleGeometry(0.048, 0.11, 6, 10).rotateX(Math.PI / 2).scale(1.0, 0.74, 1.12).translate(-0.1, 0.048, 0.045), 15);
  const shoesGeo = safeMerge([belt, shoeL, shoeR], true);

  const soleL = bindPart(new THREE.BoxGeometry(0.098, 0.022, 0.225).translate(0.1, 0.011, 0.045), 12);
  const soleR = bindPart(new THREE.BoxGeometry(0.098, 0.022, 0.225).translate(-0.1, 0.011, 0.045), 15);
  const solesGeo = safeMerge([soleL, soleR], true);

  // Optional Crossbody Messenger Bag
  const bagBody = bindPart(new THREE.BoxGeometry(0.08, 0.22, 0.24).translate(-0.19, 1.02, -0.02), 1);
  const bagStrap = bindPart(new THREE.TorusGeometry(0.22, 0.014, 6, 16).rotateY(Math.PI / 2).rotateX(0.45).translate(0, 1.24, 0), 2);
  const bagGeo = safeMerge([bagBody, bagStrap], true);

  const shirtMat = new THREE.MeshStandardMaterial({ name: 'human_shirt', color: '#8aa8cc', roughness: 0.8 });
  const pantsMat = new THREE.MeshStandardMaterial({ name: 'human_pants', color: '#1e293b', roughness: 0.84 });
  const faceMat = new THREE.MeshStandardMaterial({ name: 'human_face', color: '#e0a57c', roughness: 0.58 });
  const skinMat = new THREE.MeshStandardMaterial({ name: 'human_skin', color: '#e0a57c', roughness: 0.62 });
  const hairMat = new THREE.MeshStandardMaterial({ name: 'human_hair', color: '#1c1917', roughness: 0.85 });
  const shoeMat = new THREE.MeshStandardMaterial({ name: 'human_shoes', color: '#1e293b', roughness: 0.52 });
  const soleMat = new THREE.MeshStandardMaterial({ name: 'human_soles', color: '#f1f5f9', roughness: 0.65 });
  const bagMat = new THREE.MeshStandardMaterial({ name: 'human_bag', color: '#334155', roughness: 0.72 });

  const makeSkinned = (name, geo, mat) => {
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.bind(skeleton);
    root.add(mesh);
  };

  makeSkinned('mesh_shirt_tee', shirtTeeGeo, shirtMat);
  makeSkinned('mesh_shirt_dress', shirtDressGeo, shirtMat);
  makeSkinned('mesh_pants', pantsGeo, pantsMat);
  makeSkinned('mesh_head', headGeo, faceMat);
  makeSkinned('mesh_skin', skinGeo, skinMat);
  makeSkinned('mesh_hair_short', hairShortGeo, hairMat);
  makeSkinned('mesh_hair_bob', hairBobGeo, hairMat);
  makeSkinned('mesh_shoes', shoesGeo, shoeMat);
  makeSkinned('mesh_soles', solesGeo, soleMat);
  makeSkinned('mesh_bag', bagGeo, bagMat);

  // Keyframe AnimationClip helper
  const qTrack = (boneName, times, eulerAngles) => {
    const values = [];
    const q = new THREE.Quaternion();
    const e = new THREE.Euler(0, 0, 0, 'YXZ');
    for (const [rx, ry, rz] of eulerAngles) {
      e.set(rx, ry, rz);
      q.setFromEuler(e);
      values.push(q.x, q.y, q.z, q.w);
    }
    return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
  };

  const pTrack = (boneName, times, positions) => {
    const values = [];
    for (const p of positions) values.push(p[0], p[1], p[2]);
    return new THREE.VectorKeyframeTrack(`${boneName}.position`, times, values);
  };

  // 1. IDLE
  const idleClip = new THREE.AnimationClip('idle', 2.4, [
    pTrack('Hips', [0, 1.2, 2.4], [[0, 0.92, 0], [0, 0.932, 0], [0, 0.92, 0]]),
    qTrack('Chest', [0, 1.2, 2.4], [[0, 0, 0], [0.03, 0.04, 0], [0, 0, 0]]),
    qTrack('Head', [0, 0.8, 1.6, 2.4], [[0, 0, 0], [0.02, 0.14, 0], [0, -0.1, 0], [0, 0, 0]]),
    qTrack('Shoulder_L', [0, 1.2, 2.4], [[0.03, 0, 0.08], [-0.03, 0, 0.08], [0.03, 0, 0.08]]),
    qTrack('Shoulder_R', [0, 1.2, 2.4], [[-0.03, 0, -0.08], [0.03, 0, -0.08], [-0.03, 0, -0.08]]),
  ]);

  // 2. WALK (natural stride cycle)
  const wt = [0, 0.25, 0.5, 0.75, 1.0];
  const walkClip = new THREE.AnimationClip('walk', 1.0, [
    pTrack('Hips', wt, [[0, 0.9, 0], [0, 0.93, 0], [0, 0.9, 0], [0, 0.93, 0], [0, 0.9, 0]]),
    qTrack('Spine', wt, [[0.04, 0.06, 0], [0.04, 0, 0], [0.04, -0.06, 0], [0.04, 0, 0], [0.04, 0.06, 0]]),
    qTrack('Hip_L', wt, [[0.46, 0, 0], [0.0, 0, 0], [-0.44, 0, 0], [0.05, 0, 0], [0.46, 0, 0]]),
    qTrack('Knee_L', wt, [[0.08, 0, 0], [0.12, 0, 0], [0.18, 0, 0], [0.68, 0, 0], [0.08, 0, 0]]),
    qTrack('Hip_R', wt, [[-0.44, 0, 0], [0.05, 0, 0], [0.46, 0, 0], [0.0, 0, 0], [-0.44, 0, 0]]),
    qTrack('Knee_R', wt, [[0.18, 0, 0], [0.68, 0, 0], [0.08, 0, 0], [0.12, 0, 0], [0.18, 0, 0]]),
    qTrack('Shoulder_L', wt, [[-0.36, 0, 0.08], [0, 0, 0.08], [0.36, 0, 0.08], [0, 0, 0.08], [-0.36, 0, 0.08]]),
    qTrack('Elbow_L', wt, [[-0.28, 0, 0], [-0.2, 0, 0], [-0.42, 0, 0], [-0.22, 0, 0], [-0.28, 0, 0]]),
    qTrack('Shoulder_R', wt, [[0.36, 0, -0.08], [0, 0, -0.08], [-0.36, 0, -0.08], [0, 0, -0.08], [0.36, 0, -0.08]]),
    qTrack('Elbow_R', wt, [[-0.42, 0, 0], [-0.22, 0, 0], [-0.28, 0, 0], [-0.2, 0, 0], [-0.42, 0, 0]]),
  ]);

  // 3. RUN (fast athletic cycle)
  const rt = [0, 0.16, 0.32, 0.48, 0.64];
  const runClip = new THREE.AnimationClip('run', 0.64, [
    pTrack('Hips', rt, [[0, 0.87, 0], [0, 0.94, 0], [0, 0.87, 0], [0, 0.94, 0], [0, 0.87, 0]]),
    qTrack('Spine', rt, [[0.18, 0.09, 0], [0.16, 0, 0], [0.18, -0.09, 0], [0.16, 0, 0], [0.18, 0.09, 0]]),
    qTrack('Hip_L', rt, [[0.78, 0, 0], [0.0, 0, 0], [-0.72, 0, 0], [0.15, 0, 0], [0.78, 0, 0]]),
    qTrack('Knee_L', rt, [[0.2, 0, 0], [0.35, 0, 0], [0.3, 0, 0], [1.15, 0, 0], [0.2, 0, 0]]),
    qTrack('Hip_R', rt, [[-0.72, 0, 0], [0.15, 0, 0], [0.78, 0, 0], [0.0, 0, 0], [-0.72, 0, 0]]),
    qTrack('Knee_R', rt, [[0.3, 0, 0], [1.15, 0, 0], [0.2, 0, 0], [0.35, 0, 0], [0.3, 0, 0]]),
    qTrack('Shoulder_L', rt, [[-0.75, 0, 0.12], [0, 0, 0.12], [0.72, 0, 0.12], [0, 0, 0.12], [-0.75, 0, 0.12]]),
    qTrack('Elbow_L', rt, [[-1.05, 0, 0], [-0.95, 0, 0], [-1.15, 0, 0], [-0.95, 0, 0], [-1.05, 0, 0]]),
    qTrack('Shoulder_R', rt, [[0.72, 0, -0.12], [0, 0, -0.12], [-0.75, 0, -0.12], [0, 0, -0.12], [0.72, 0, -0.12]]),
    qTrack('Elbow_R', rt, [[-1.15, 0, 0], [-0.95, 0, 0], [-1.05, 0, 0], [-0.95, 0, 0], [-1.15, 0, 0]]),
  ]);

  // 4. HAIL (waving for taxi)
  const ht = [0, 0.35, 0.7, 1.05, 1.4];
  const hailClip = new THREE.AnimationClip('hail', 1.4, [
    qTrack('Shoulder_R', ht, [[0.2, 0, -2.5], [0.2, 0, -2.15], [0.2, 0, -2.55], [0.2, 0, -2.15], [0.2, 0, -2.5]]),
    qTrack('Elbow_R', ht, [[-0.35, 0, 0], [-0.65, 0, 0], [-0.3, 0, 0], [-0.65, 0, 0], [-0.35, 0, 0]]),
    qTrack('Shoulder_L', [0, 1.4], [[0, 0, 0.1], [0, 0, 0.1]]),
  ]);

  // 5. BOARD (ducking & stepping into cabin)
  const bt = [0, 0.35, 0.7];
  const boardClip = new THREE.AnimationClip('board', 0.7, [
    pTrack('Hips', bt, [[0, 0.9, 0], [0, 0.72, 0], [0, 0.54, 0]]),
    qTrack('Spine', bt, [[0.08, 0, 0], [0.35, 0.25, 0], [0.1, 0, 0]]),
    qTrack('Hip_L', bt, [[0.25, 0, 0], [-0.95, 0, 0], [-1.4, 0, 0]]),
    qTrack('Knee_L', bt, [[0.15, 0, 0], [1.1, 0, 0], [1.45, 0, 0]]),
    qTrack('Hip_R', bt, [[-0.15, 0, 0], [-0.65, 0, 0], [-1.4, 0, 0]]),
    qTrack('Knee_R', bt, [[0.15, 0, 0], [0.85, 0, 0], [1.45, 0, 0]]),
  ]);

  // 6. SIT (seated inside rear passenger seat)
  const sitClip = new THREE.AnimationClip('sit', 2.0, [
    pTrack('Hips', [0, 1.0, 2.0], [[0, 0.46, 0], [0, 0.468, 0], [0, 0.46, 0]]),
    qTrack('Spine', [0, 2.0], [[-0.08, 0, 0], [-0.08, 0, 0]]),
    qTrack('Hip_L', [0, 2.0], [[-1.48, 0, 0], [-1.48, 0, 0]]),
    qTrack('Knee_L', [0, 2.0], [[1.44, 0, 0], [1.44, 0, 0]]),
    qTrack('Hip_R', [0, 2.0], [[-1.48, 0, 0], [-1.48, 0, 0]]),
    qTrack('Knee_R', [0, 2.0], [[1.44, 0, 0], [1.44, 0, 0]]),
    qTrack('Shoulder_L', [0, 2.0], [[-0.36, 0, 0.08], [-0.36, 0, 0.08]]),
    qTrack('Elbow_L', [0, 2.0], [[-0.82, 0, 0], [-0.82, 0, 0]]),
    qTrack('Shoulder_R', [0, 2.0], [[-0.36, 0, -0.08], [-0.36, 0, -0.08]]),
    qTrack('Elbow_R', [0, 2.0], [[-0.82, 0, 0], [-0.82, 0, 0]]),
  ]);

  // 7. EXIT (stepping out and standing upright)
  const exitClip = new THREE.AnimationClip('exit', 0.7, [
    pTrack('Hips', bt, [[0, 0.54, 0], [0, 0.74, 0], [0, 0.92, 0]]),
    qTrack('Spine', bt, [[0.15, -0.2, 0], [0.25, 0, 0], [0, 0, 0]]),
    qTrack('Hip_L', bt, [[-1.35, 0, 0], [-0.6, 0, 0], [0, 0, 0]]),
    qTrack('Knee_L', bt, [[1.4, 0, 0], [0.7, 0, 0], [0, 0, 0]]),
    qTrack('Hip_R', bt, [[-1.35, 0, 0], [-0.45, 0, 0], [0, 0, 0]]),
    qTrack('Knee_R', bt, [[1.4, 0, 0], [0.55, 0, 0], [0, 0, 0]]),
  ]);

  return {
    root,
    animations: [idleClip, walkClip, runClip, hailClip, boardClip, sitClip, exitClip],
  };
}

// Cars, vans, lorries and the bus come from scripts/build-cars.mjs
async function main() {
  for (const spec of THREE_WHEEL_SPECS) {
    const model = buildTukTukVehicle(spec);
    const glb = await exportGLB(model);
    const outPath = path.join(OUT_DIR, `${spec.id}.glb`);
    fs.writeFileSync(outPath, glb);
    console.log(`Exported ${spec.id}.glb (${(glb.length / 1024).toFixed(1)} KB)`);
  }

  for (const spec of TWO_WHEEL_SPECS) {
    const model = buildTwoWheelVehicle(spec);
    const glb = await exportGLB(model);
    const outPath = path.join(OUT_DIR, `${spec.id}.glb`);
    fs.writeFileSync(outPath, glb);
    console.log(`Exported ${spec.id}.glb (${(glb.length / 1024).toFixed(1)} KB)`);
  }

  const human = buildRiggedHumanGLB();
  const humanGlb = await exportGLB(human.root, human.animations);
  const humanPath = path.join(OUT_DIR, 'human_rigged.glb');
  fs.writeFileSync(humanPath, humanGlb);
  console.log(`Exported human_rigged.glb (${(humanGlb.length / 1024).toFixed(1)} KB, ${human.animations.length} clips)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
