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
function buildSculptedBodyGeometry(stations, options = {}) {
  const wheelFrontZ = options.wheelFrontZ ?? 1.35;
  const wheelRearZ = options.wheelRearZ ?? -1.35;
  const wheelArchR = options.wheelArchR ?? 0.42;
  const hasArches = options.hasArches ?? true;

  // Cross-section perimeter (12 points around cross-section from bottom-center -> right -> belt -> top -> left -> bottom-center)
  // Using symmetric profile per station so vertex count matches across all stations
  const ringPoints = (st) => {
    const hw = st.halfW;
    const sw = st.shoulderW ?? hw * 0.94;
    const cw = st.crownW ?? sw * 0.72;
    let botY = st.bottomY;
    // Slight arch carve near wheel wells at outer rocker edge
    let outerBotY = botY;
    if (hasArches) {
      const df = Math.abs(st.z - wheelFrontZ);
      const dr = Math.abs(st.z - wheelRearZ);
      const d = Math.min(df, dr);
      if (d < wheelArchR) {
        const lift = Math.sqrt(Math.max(0, wheelArchR * wheelArchR - d * d)) * 0.85;
        outerBotY = Math.max(outerBotY, botY + lift);
      }
    }
    const midY = (outerBotY + st.beltY) * 0.52;
    return [
      [0, botY],
      [-hw * 0.78, botY],
      [-hw, outerBotY + 0.04],
      [-hw * 1.02, midY],
      [-sw, st.beltY - 0.04],
      [-cw, st.beltY + 0.02],
      [0, st.beltY + (st.centerCrown ?? 0.03)],
      [cw, st.beltY + 0.02],
      [sw, st.beltY - 0.04],
      [hw * 1.02, midY],
      [hw, outerBotY + 0.04],
      [hw * 0.78, botY],
    ];
  };

  const positions = [];
  const uvs = [];
  const indices = [];
  const rings = stations.map(ringPoints);
  const ringLen = rings[0].length;

  for (let s = 0; s < stations.length; s++) {
    const z = stations[s].z;
    const vCoord = s / (stations.length - 1);
    for (let i = 0; i < ringLen; i++) {
      const [x, y] = rings[s][i];
      positions.push(x, y, z);
      uvs.push(i / ringLen, vCoord);
    }
  }

  for (let s = 0; s < stations.length - 1; s++) {
    for (let i = 0; i < ringLen; i++) {
      const ni = (i + 1) % ringLen;
      const a = s * ringLen + i;
      const b = s * ringLen + ni;
      const c = (s + 1) * ringLen + ni;
      const d = (s + 1) * ringLen + i;
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  // Front and rear caps
  const rearCenterIdx = positions.length / 3;
  const rSt = stations[0];
  positions.push(0, (rSt.bottomY + rSt.beltY) * 0.5, rSt.z);
  uvs.push(0.5, 0);
  for (let i = 0; i < ringLen; i++) {
    const ni = (i + 1) % ringLen;
    indices.push(rearCenterIdx, i, ni);
  }

  const frontCenterIdx = positions.length / 3;
  const fSt = stations[stations.length - 1];
  const fOff = (stations.length - 1) * ringLen;
  positions.push(0, (fSt.bottomY + fSt.beltY) * 0.5, fSt.z);
  uvs.push(0.5, 1);
  for (let i = 0; i < ringLen; i++) {
    const ni = (i + 1) % ringLen;
    indices.push(frontCenterIdx, fOff + ni, fOff + i);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sculpted upper greenhouse/cabin loft between beltline and roof.
 */
function buildSculptedCabinGeometry(stations) {
  const ringPoints = (st) => {
    const bw = st.beltW;
    const rw = st.roofW;
    return [
      [-bw, st.beltY],
      [-rw, st.roofY - 0.03],
      [-rw * 0.55, st.roofY],
      [0, st.roofY + 0.02],
      [rw * 0.55, st.roofY],
      [rw, st.roofY - 0.03],
      [bw, st.beltY],
      [0, st.beltY],
    ];
  };

  const positions = [];
  const uvs = [];
  const indices = [];
  const rings = stations.map(ringPoints);
  const ringLen = rings[0].length;

  for (let s = 0; s < stations.length; s++) {
    const z = stations[s].z;
    const vCoord = s / (stations.length - 1);
    for (let i = 0; i < ringLen; i++) {
      const [x, y] = rings[s][i];
      positions.push(x, y, z);
      uvs.push(i / ringLen, vCoord);
    }
  }

  for (let s = 0; s < stations.length - 1; s++) {
    for (let i = 0; i < ringLen; i++) {
      const ni = (i + 1) % ringLen;
      const a = s * ringLen + i;
      const b = s * ringLen + ni;
      const c = (s + 1) * ringLen + ni;
      const d = (s + 1) * ringLen + i;
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const rearCenterIdx = positions.length / 3;
  const rSt = stations[0];
  positions.push(0, (rSt.beltY + rSt.roofY) * 0.5, rSt.z);
  uvs.push(0.5, 0);
  for (let i = 0; i < ringLen; i++) {
    const ni = (i + 1) % ringLen;
    indices.push(rearCenterIdx, i, ni);
  }

  const frontCenterIdx = positions.length / 3;
  const fSt = stations[stations.length - 1];
  const fOff = (stations.length - 1) * ringLen;
  positions.push(0, (fSt.beltY + fSt.roofY) * 0.5, fSt.z);
  uvs.push(0.5, 1);
  for (let i = 0; i < ringLen; i++) {
    const ni = (i + 1) % ringLen;
    indices.push(frontCenterIdx, fOff + ni, fOff + i);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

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

function buildFourWheelVehicle(cfg) {
  const root = new THREE.Group();
  root.name = cfg.id;
  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'chassis';
  root.add(chassisGroup);

  const mats = createVehicleMaterials(cfg.paintHex);
  const hl = cfg.length / 2;
  const hw = cfg.width / 2;
  const h = cfg.height;
  const beltY = cfg.beltY ?? h * 0.55;

  // 1. Sculpted multi-station lower body hull
  const bodyGeo = buildSculptedBodyGeometry(cfg.bodyStations, {
    wheelFrontZ: cfg.wheelbase / 2,
    wheelRearZ: -cfg.wheelbase / 2,
    wheelArchR: cfg.wheelRadius * 1.28,
    hasArches: cfg.hasArches ?? true,
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, mats.paint);
  bodyMesh.name = 'body_hull';
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  chassisGroup.add(bodyMesh);

  // Rocker skirts, solid underbody floorpan & dark inner wheel-well arch liners (never hollow underneath!)
  const floorpan = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width * 0.84, 0.08, cfg.length * 0.88),
    mats.trim
  );
  floorpan.position.set(0, cfg.groundClearance + 0.05, 0);
  const skirtGeo = new THREE.BoxGeometry(cfg.width * 0.95, 0.09, cfg.wheelbase * 0.64);
  const skirtMesh = new THREE.Mesh(skirtGeo, mats.trim);
  skirtMesh.position.set(0, cfg.groundClearance + 0.03, 0);
  chassisGroup.add(floorpan, skirtMesh);

  // Recessed dark inner wheel-well backing plates & arch tops (tucked cleanly inside trackWidth)
  for (const side of [-1, 1]) {
    for (const wz of [cfg.wheelbase / 2, -cfg.wheelbase / 2]) {
      const linerBack = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, cfg.wheelRadius * 1.45, cfg.wheelRadius * 1.8),
        mats.trim
      );
      linerBack.position.set(side * (cfg.trackWidth * 0.39), cfg.wheelRadius + 0.12, wz);
      const linerTop = new THREE.Mesh(
        new THREE.BoxGeometry(cfg.wheelWidth * 1.02, 0.05, cfg.wheelRadius * 1.65),
        mats.trim
      );
      linerTop.position.set(side * (cfg.trackWidth * 0.46), cfg.wheelRadius * 1.84, wz);
      chassisGroup.add(linerBack, linerTop);
    }
  }

  // 2. Sculpted Glasshouse & Solid Roof / Pillars / Interior Backdrop (for vehicles with closed cabin)
  if (cfg.cabinStations) {
    // Slightly inset glass inside painted roof & pillar frames so glass sits recessed, never floating
    const insetGlassStations = cfg.cabinStations.map((st) => ({
      z: st.z,
      beltW: st.beltW * 0.955,
      roofW: st.roofW * 0.955,
      beltY: st.beltY + 0.01,
      roofY: st.roofY - 0.025,
    }));
    const glassGeo = buildSculptedCabinGeometry(insetGlassStations);
    const glassMesh = new THREE.Mesh(glassGeo, mats.glass);
    glassMesh.name = 'cabin_glass';
    chassisGroup.add(glassMesh);

    // Sculpted Roof Cap across all full-height cabin stations
    const roofStations = cfg.cabinStations
      .filter((st) => st.roofY > st.beltY + 0.25)
      .map((st) => ({
        z: st.z,
        halfW: st.roofW * 0.99,
        shoulderW: st.roofW * 0.95,
        crownW: st.roofW * 0.72,
        bottomY: st.roofY - 0.045,
        beltY: st.roofY + 0.02,
        centerCrown: 0.025,
      }));
    if (roofStations.length >= 2) {
      const roofGeo = buildSculptedBodyGeometry(roofStations, { hasArches: false });
      const roofMesh = new THREE.Mesh(roofGeo, mats.paint);
      roofMesh.name = 'roof_cap';
      roofMesh.castShadow = true;
      chassisGroup.add(roofMesh);

      // Solid opaque dark headliner panel directly under roof so no sky bleeds through roofline
      const rStart = roofStations[0].z;
      const rEnd = roofStations[roofStations.length - 1].z;
      const headliner = new THREE.Mesh(
        new THREE.BoxGeometry(roofStations[0].halfW * 1.76, 0.04, Math.max(0.4, rEnd - rStart)),
        mats.interior
      );
      headliner.position.set(0, h - 0.065, (rStart + rEnd) * 0.5);
      chassisGroup.add(headliner);
    }

    // Flush Solid Opaque A/B/C Pillars, Roof Cantrails & Inner Door Bolsters framing the glasshouse
    const rearSt = cfg.cabinStations[0];
    const midSt = cfg.cabinStations[1];
    const frontTopSt = cfg.cabinStations[cfg.cabinStations.length - 2];
    const frontBotSt = cfg.cabinStations[cfg.cabinStations.length - 1];

    for (const side of [-1, 1]) {
      // A-pillar flush along front windshield corner edge
      const slopedFront = frontBotSt.roofY < frontTopSt.roofY - 0.25;
      const p0 = slopedFront
        ? new THREE.Vector3(side * frontBotSt.roofW * 0.95, frontBotSt.roofY - 0.02, frontBotSt.z)
        : new THREE.Vector3(side * frontBotSt.beltW * 0.96, frontBotSt.beltY, frontBotSt.z);
      const p1 = slopedFront
        ? new THREE.Vector3(side * frontTopSt.roofW * 0.96, frontTopSt.roofY - 0.025, frontTopSt.z)
        : new THREE.Vector3(side * frontBotSt.roofW * 0.96, frontBotSt.roofY - 0.025, frontBotSt.z);
      const aLen = Math.max(0.15, p0.distanceTo(p1) - 0.04);
      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.065, aLen, 0.07), mats.paint);
      aPillar.position.copy(p0).lerp(p1, 0.5);
      aPillar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
      chassisGroup.add(aPillar);

      // B-pillar mid-cabin structural post
      const bBot = new THREE.Vector3(side * midSt.beltW * 0.96, midSt.beltY, cfg.cabinCenterZ + 0.02);
      const bTop = new THREE.Vector3(side * midSt.roofW * 0.96, midSt.roofY - 0.025, cfg.cabinCenterZ + 0.02);
      const bLen = Math.max(0.15, bBot.distanceTo(bTop) - 0.03);
      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.065, bLen, 0.11), mats.trim);
      bPillar.position.copy(bBot).lerp(bTop, 0.5);
      bPillar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), bTop.clone().sub(bBot).normalize());
      chassisGroup.add(bPillar);

      // Flush C-pillar sloping inward from belt shoulder to roof corner
      const slopedRear = rearSt.roofY < midSt.roofY - 0.25;
      const cBot = slopedRear
        ? new THREE.Vector3(side * (rearSt.beltW * 0.91), rearSt.beltY + 0.01, rearSt.z * 0.92)
        : new THREE.Vector3(side * (rearSt.beltW * 0.94), rearSt.beltY + 0.01, rearSt.z);
      const cTop = slopedRear
        ? new THREE.Vector3(side * (midSt.roofW * 0.95), midSt.roofY - 0.025, midSt.z)
        : new THREE.Vector3(side * (rearSt.roofW * 0.95), rearSt.roofY - 0.025, rearSt.z);
      const cLen = Math.max(0.15, cBot.distanceTo(cTop) - 0.05);
      const cPillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, cLen, cfg.isBus ? 0.09 : 0.065),
        mats.paint
      );
      cPillar.position.copy(cBot).lerp(cTop, 0.5);
      cPillar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), cTop.clone().sub(cBot).normalize());
      chassisGroup.add(cPillar);

      // Solid painted upper door/roof side rail & dark window weatherstrip molding
      const railLen = Math.max(0.5, frontTopSt.z - midSt.z + 0.15);
      const roofRail = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.065, railLen), mats.paint);
      roofRail.position.set(side * (midSt.roofW * 0.96), midSt.roofY - 0.04, (frontTopSt.z + midSt.z) * 0.5);
      const stripLen = Math.max(0.6, frontBotSt.z - rearSt.z - 0.15);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.05, stripLen), mats.trim);
      strip.position.set(side * (hw * 0.93), beltY + 0.01, (frontBotSt.z + rearSt.z) * 0.5);
      // Inner solid door trim bolster below beltline
      const doorCard = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.36, stripLen), mats.interior);
      doorCard.position.set(side * (hw * 0.85), beltY - 0.16, (frontBotSt.z + rearSt.z) * 0.5);
      chassisGroup.add(roofRail, strip, doorCard);
    }

    // Solid opaque rear parcel shelf / trunk bulkhead behind rear seats (blocks transparent rear see-through)
    const parcelShelf = new THREE.Mesh(
      new THREE.BoxGeometry(cfg.width * 0.84, 0.22, Math.max(0.35, Math.abs(rearSt.z - midSt.z) * 0.65)),
      mats.interior
    );
    parcelShelf.position.set(0, beltY - 0.04, (rearSt.z + midSt.z) * 0.5);
    chassisGroup.add(parcelShelf);

    // Twin windshield wipers + shark-fin antenna
    for (const wx of [-0.26, 0.22]) {
      const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.025), mats.trim);
      wiper.position.set(wx, frontBotSt.beltY + 0.035, frontBotSt.z - 0.04);
      wiper.rotation.y = 0.18;
      chassisGroup.add(wiper);
    }
    if (!cfg.isBus) {
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.11, 4), mats.trim);
      fin.rotation.x = -0.35;
      fin.position.set(0, h + 0.04, midSt.z + 0.22);
      chassisGroup.add(fin);
    }

    // Sculpted Interior Cabin (Dashboard + Instrument Hood + Steering Wheel + Bucket Seats w/ Headrests)
    const dash = new THREE.Mesh(new THREE.BoxGeometry(cfg.width * 0.78, 0.3, 0.44), mats.interior);
    dash.position.set(0, beltY - 0.01, cfg.cabinCenterZ + 0.68);
    const binnacle = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.22), mats.trim);
    binnacle.position.set(0.32, beltY + 0.14, cfg.cabinCenterZ + 0.65);
    const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.022, 8, 18), mats.trim);
    steerWheel.position.set(0.32, beltY + 0.14, cfg.cabinCenterZ + 0.45);
    steerWheel.rotation.x = -0.5;

    const makeSeat = (sx, sz) => {
      const sg = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.46), mats.interior);
      base.position.set(sx, beltY - 0.16, sz);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 0.14), mats.interior);
      back.position.set(sx, beltY + 0.08, sz - 0.16);
      back.rotation.x = -0.16;
      const headRest = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.15, 0.1), mats.trim);
      headRest.position.set(sx, beltY + 0.36, sz - 0.2);
      sg.add(base, back, headRest);
      return sg;
    };
    const seatFL = makeSeat(0.32, cfg.cabinCenterZ + 0.16);
    const seatFR = makeSeat(-0.32, cfg.cabinCenterZ + 0.16);
    const rearSeat = new THREE.Mesh(
      new THREE.BoxGeometry(cfg.width * 0.78, 0.5, 0.46),
      mats.interior
    );
    rearSeat.position.set(0, beltY - 0.02, cfg.cabinCenterZ - 0.56);
    chassisGroup.add(dash, binnacle, steerWheel, seatFL, seatFR, rearSeat);

    // Pickup open bed liner + tailgate
    if (cfg.isPickup) {
      const bedFloor = new THREE.Mesh(
        new THREE.BoxGeometry(cfg.width * 0.76, 0.08, cfg.length * 0.34),
        mats.trim
      );
      bedFloor.position.set(0, beltY - 0.16, -hl * 0.56);
      const rollBar = new THREE.Mesh(
        new THREE.TorusGeometry(cfg.width * 0.38, 0.04, 8, 16, Math.PI),
        mats.chrome
      );
      rollBar.position.set(0, beltY + 0.06, -hl * 0.24);
      chassisGroup.add(bedFloor, rollBar);
    }

    // Bus extra side pillar mullions, roof AC pods, and destination board
    if (cfg.isBus) {
      for (let z = -hl * 0.72; z <= hl * 0.65; z += 1.25) {
        for (const side of [-1, 1]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, h - beltY, 0.09), mats.trim);
          post.position.set(side * (hw * 0.94), (beltY + h) * 0.5, z);
          chassisGroup.add(post);
        }
      }
      for (const zPod of [-1.4, 1.1]) {
        const acPod = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.22, 1.5), mats.trim);
        acPod.position.set(0, h + 0.11, zPod);
        chassisGroup.add(acPod);
      }
      const destBoard = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.18, 0.08), mats.taxiSign);
      destBoard.position.set(0, h - 0.18, hl - 0.08);
      chassisGroup.add(destBoard);
    }

    // SUV / Jeep Roof Rails
    if (cfg.isSuv || cfg.isJeep) {
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, cfg.length * 0.42, 8), mats.trim);
        rail.rotation.x = Math.PI / 2;
        rail.position.set(side * (hw * 0.62), h + 0.05, -0.2);
        chassisGroup.add(rail);
      }
    }

    // Sport Coupe aerodynamic rear wing & twin rear diffuser tips
    if (cfg.isSport) {
      const wingDeck = new THREE.Mesh(new THREE.BoxGeometry(cfg.width * 0.86, 0.04, 0.24), mats.trim);
      wingDeck.position.set(0, beltY + 0.22, -hl + 0.24);
      wingDeck.rotation.x = 0.14;
      for (const sx of [-0.48, 0.48]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.2, 0.12), mats.trim);
        strut.position.set(sx, beltY + 0.12, -hl + 0.24);
        chassisGroup.add(strut);
      }
      chassisGroup.add(wingDeck);
    }

    // Police Cruiser white doors, roof emergency lightbar & bull-bar
    if (cfg.isPolice) {
      const barGroup = new THREE.Group();
      barGroup.position.set(0, h + 0.075, cfg.cabinCenterZ + 0.06);
      const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.22), mats.lightbarRed);
      redPod.position.set(0.26, 0, 0);
      const midPod = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.2), mats.chrome);
      const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.22), mats.lightbarBlue);
      bluePod.position.set(-0.26, 0, 0);
      barGroup.add(redPod, midPod, bluePod);
      chassisGroup.add(barGroup);
    }

    // Off-road 4x4 Jeep flared fenders, roof basket & rear-mounted full-size spare tire
    if (cfg.isJeep) {
      for (const side of [-1, 1]) {
        for (const wz of [cfg.wheelbase / 2, -cfg.wheelbase / 2]) {
          const flare = new THREE.Mesh(
            new THREE.CylinderGeometry(cfg.wheelRadius * 1.18, cfg.wheelRadius * 1.18, 0.14, 16, 1, false, 0, Math.PI),
            mats.trim
          );
          flare.rotation.z = Math.PI / 2;
          flare.rotation.y = Math.PI / 2;
          flare.position.set(side * (hw - 0.04), cfg.wheelRadius + 0.05, wz);
          chassisGroup.add(flare);
        }
      }
      const spareTire = buildWheelAssembly('spare_tire', cfg.wheelRadius * 0.92, cfg.wheelWidth * 0.9, mats);
      spareTire.rotation.y = Math.PI / 2;
      spareTire.position.set(0, beltY + 0.06, -hl - 0.12);
      chassisGroup.add(spareTire);
    }

    // Ambulance medical roof beacons & rear step
    if (cfg.isAmbulance) {
      const bar = new THREE.Group();
      bar.position.set(0, h + 0.08, cfg.cabinCenterZ + 0.65);
      const rPod = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.24), mats.lightbarRed);
      rPod.position.set(0.32, 0, 0);
      const bPod = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.24), mats.lightbarBlue);
      bPod.position.set(-0.32, 0, 0);
      bar.add(rPod, bPod);
      chassisGroup.add(bar);
    }

    // Fire Engine equipment shutters, side hoses, top extension ladder & siren lightbar
    if (cfg.isFiretruck) {
      for (const side of [-1, 1]) {
        for (const sz of [-2.4, -0.9, 0.5]) {
          const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.05, 1.18), mats.chrome);
          shutter.position.set(side * (hw + 0.01), beltY + 0.26, sz);
          chassisGroup.add(shutter);
        }
        const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 3.8, 10), mats.trim);
        hose.rotation.x = Math.PI / 2;
        hose.position.set(side * (hw + 0.04), h - 0.3, -1.1);
        chassisGroup.add(hose);
      }
      // Extension ladder rack on roof
      for (const lx of [-0.28, 0.28]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, cfg.length * 0.64), mats.chrome);
        rail.position.set(lx, h + 0.12, -0.8);
        chassisGroup.add(rail);
      }
      for (let rz = -3.2; rz <= 1.6; rz += 0.42) {
        const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.56, 6), mats.chrome);
        rung.rotation.z = Math.PI / 2;
        rung.position.set(0, h + 0.12, rz);
        chassisGroup.add(rung);
      }
      const sirenR = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.11, 0.24), mats.lightbarRed);
      sirenR.position.set(0.38, h + 0.08, hl - 0.7);
      const sirenB = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.11, 0.24), mats.lightbarBlue);
      sirenB.position.set(-0.38, h + 0.08, hl - 0.7);
      chassisGroup.add(sirenR, sirenB);
    }

    // Garbage Truck ribbed compactor body & sloped rear packer hopper
    if (cfg.isGarbageTruck) {
      const packer = new THREE.Mesh(
        new THREE.BoxGeometry(cfg.width * 0.96, 1.38, 1.45),
        mats.trim
      );
      packer.position.set(0, beltY + 0.38, -hl + 0.78);
      packer.rotation.x = 0.22;
      const beaconL = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.14, 10), mats.indicatorL);
      beaconL.position.set(hw * 0.7, h + 0.08, hl - 0.6);
      const beaconR = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.14, 10), mats.indicatorR);
      beaconR.position.set(-hw * 0.7, h + 0.08, hl - 0.6);
      chassisGroup.add(packer, beaconL, beaconR);
    }
  }

  // 3. Sculpted Hood Mesh (named 'hood' for buckling damage), aligned flush to nose slope
  const sampleHullBeltY = (zTarget) => {
    const sts = cfg.bodyStations;
    if (zTarget <= sts[0].z) return sts[0].beltY;
    for (let i = 0; i < sts.length - 1; i++) {
      if (zTarget <= sts[i + 1].z) {
        const span = Math.max(0.001, sts[i + 1].z - sts[i].z);
        const alpha = (zTarget - sts[i].z) / span;
        return sts[i].beltY + (sts[i + 1].beltY - sts[i].beltY) * alpha;
      }
    }
    return sts[sts.length - 1].beltY;
  };
  const hoodZRear = cfg.hoodZ - cfg.hoodLen * 0.42;
  const hoodZFront = cfg.hoodZ + cfg.hoodLen * 0.42;
  const hoodYRear = sampleHullBeltY(hoodZRear);
  const hoodYFront = sampleHullBeltY(hoodZFront);
  const hoodGeo = new THREE.BoxGeometry(cfg.width * 0.64, 0.045, cfg.hoodLen * 0.88);
  const hoodMesh = new THREE.Mesh(hoodGeo, mats.paint);
  hoodMesh.name = 'hood';
  hoodMesh.position.set(
    0,
    cfg.isBus ? beltY - 0.14 : (hoodYRear + hoodYFront) * 0.5 - 0.012,
    cfg.hoodZ
  );
  hoodMesh.rotation.x = cfg.isBus
    ? 0.25
    : Math.atan2(hoodYRear - hoodYFront, Math.max(0.1, hoodZFront - hoodZRear));
  hoodMesh.castShadow = true;
  chassisGroup.add(hoodMesh);

  // 4. Left & Right Side Assemblies (Mirrors + Door Handles + Rear Passenger Door Pivot)
  const leftSide = new THREE.Group();
  leftSide.name = 'left_side';
  const rightSide = new THREE.Group();
  rightSide.name = 'right_side';
  chassisGroup.add(leftSide, rightSide);

  if (!cfg.isBus) {
    const mirrorArmGeo = new THREE.BoxGeometry(0.14, 0.04, 0.05);
    const mirrorCapGeo = new THREE.BoxGeometry(0.16, 0.1, 0.12);
    for (const [sideSign, parent] of [[1, leftSide], [-1, rightSide]]) {
      const arm = new THREE.Mesh(mirrorArmGeo, mats.trim);
      arm.position.set(sideSign * (hw + 0.02), beltY + 0.08, cfg.cabinCenterZ + 0.65);
      const cap = new THREE.Mesh(mirrorCapGeo, mats.paint);
      cap.position.set(sideSign * (hw + 0.1), beltY + 0.1, cfg.cabinCenterZ + 0.62);
      parent.add(arm, cap);

      const handleGeo = new THREE.BoxGeometry(0.04, 0.035, 0.14);
      const fh = new THREE.Mesh(handleGeo, mats.chrome);
      fh.position.set(sideSign * (hw * 0.98), beltY - 0.12, cfg.cabinCenterZ + 0.25);
      const rh = new THREE.Mesh(handleGeo, mats.chrome);
      rh.position.set(sideSign * (hw * 0.98), beltY - 0.12, cfg.cabinCenterZ - 0.45);
      parent.add(fh, rh);
    }
  }

  // Complete Multi-Part Passenger Door (outer skin + inner door card + upper window frame + recessed glass + chrome handle)
  const doorPivot = new THREE.Group();
  doorPivot.name = 'door_rr';
  doorPivot.position.set(-(hw * 0.94), beltY * 0.72, cfg.cabinCenterZ - 0.05);
  const doorH = beltY * 0.58;
  const doorSkin = new THREE.Mesh(new THREE.BoxGeometry(0.06, doorH, 0.78), mats.paint);
  doorSkin.position.set(0, 0, -0.39);
  const doorInner = new THREE.Mesh(new THREE.BoxGeometry(0.04, doorH * 0.88, 0.74), mats.interior);
  doorInner.position.set(0.035, 0, -0.39);
  const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.14), mats.chrome);
  doorHandle.position.set(-0.03, doorH * 0.25, -0.62);
  doorPivot.add(doorSkin, doorInner, doorHandle);
  if (!cfg.isBus && cfg.cabinStations) {
    const midCabin = cfg.cabinStations[1] ?? cfg.cabinStations[0];
    const deltaX = Math.max(0.04, hw * 0.94 - midCabin.roofW * 0.95);
    const deltaY = Math.max(0.25, h - beltY);
    const tumbleAngle = Math.atan2(deltaX, deltaY);
    const winH = Math.max(0.26, Math.hypot(deltaX, deltaY) * 0.84);

    const doorWindowGroup = new THREE.Group();
    doorWindowGroup.position.set(0.01, doorH * 0.47, 0);
    doorWindowGroup.rotation.z = -tumbleAngle;

    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.04, 0.68), mats.trim);
    frameTop.position.set(0, winH, -0.39);
    const frameFront = new THREE.Mesh(new THREE.BoxGeometry(0.036, winH, 0.04), mats.trim);
    frameFront.position.set(0, winH * 0.5, -0.06);
    const frameBack = new THREE.Mesh(new THREE.BoxGeometry(0.036, winH, 0.045), mats.trim);
    frameBack.position.set(0, winH * 0.5, -0.72);
    const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.018, winH * 0.92, 0.62), mats.glass);
    doorGlass.position.set(0, winH * 0.48, -0.39);

    doorWindowGroup.add(frameTop, frameFront, frameBack, doorGlass);
    doorPivot.add(doorWindowGroup);
  }
  rightSide.add(doorPivot);

  // 5. Wrap-Around Front Bumper + Sculpted Grille + Headlights + Front Indicators
  const frontBumper = new THREE.Group();
  frontBumper.name = 'bumper_front';
  frontBumper.position.set(0, cfg.groundClearance + 0.14, hl - 0.04);
  chassisGroup.add(frontBumper);

  const fBumperCore = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width * 0.9, 0.24, 0.2),
    mats.trim
  );
  const fUpperFascia = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width * 0.88, 0.14, 0.16),
    mats.paint
  );
  fUpperFascia.position.set(0, 0.17, -0.03);
  const fSplitter = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width * 0.86, 0.05, 0.22),
    mats.trim
  );
  fSplitter.position.set(0, -0.1, 0.02);
  const fSkid = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width * 0.46, 0.07, 0.2),
    mats.chrome
  );
  fSkid.position.set(0, -0.05, 0.02);
  // Slatted radiator grille frame
  const grilleBacking = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width * 0.46, 0.18, 0.08),
    mats.trim
  );
  grilleBacking.position.set(0, 0.16, 0.025);
  frontBumper.add(fBumperCore, fUpperFascia, fSplitter, fSkid, grilleBacking);
  for (let gi = -1; gi <= 1; gi++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(cfg.width * 0.44, 0.022, 0.085), mats.chrome);
    slat.position.set(0, 0.16 + gi * 0.048, 0.04);
    frontBumper.add(slat);
  }
  // Push-bar / bull-bar for Police Cruiser & 4x4 Jeep
  if (cfg.isPolice || cfg.isJeep) {
    for (const px of [-0.3, 0.3]) {
      const upright = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.34, 0.09), mats.trim);
      upright.position.set(px, 0.1, 0.11);
      frontBumper.add(upright);
    }
    const crossBar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.72, 10), mats.trim);
    crossBar.rotation.z = Math.PI / 2;
    crossBar.position.set(0, 0.22, 0.13);
    frontBumper.add(crossBar);
  }

  const hlGeo = new THREE.BoxGeometry(0.26, 0.11, 0.09);
  const hlL = new THREE.Mesh(hlGeo, mats.headlightL);
  hlL.name = 'headlight_l';
  hlL.position.set(hw * 0.6, 0.19, 0.02);
  const hlR = new THREE.Mesh(hlGeo, mats.headlightR);
  hlR.name = 'headlight_r';
  hlR.position.set(-hw * 0.6, 0.19, 0.02);
  frontBumper.add(hlL, hlR);

  // Fog lamps in lower bumper corners
  const fogGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.06, 10);
  fogGeo.rotateX(Math.PI / 2);
  const fogL = new THREE.Mesh(fogGeo, mats.headlightL);
  fogL.position.set(hw * 0.64, 0.0, 0.08);
  const fogR = new THREE.Mesh(fogGeo, mats.headlightR);
  fogR.position.set(-hw * 0.64, 0.0, 0.08);
  frontBumper.add(fogL, fogR);

  const indGeo = new THREE.BoxGeometry(0.09, 0.065, 0.07);
  const indFL = new THREE.Mesh(indGeo, mats.indicatorL);
  indFL.position.set(hw * 0.76, 0.18, 0.01);
  const indFR = new THREE.Mesh(indGeo, mats.indicatorR);
  indFR.position.set(-hw * 0.76, 0.18, 0.01);
  frontBumper.add(indFL, indFR);

  // 6. Full-Width Wrap-Around Rear Bumper + Solid Trunk Fascia + Taillights + Brake Lights + Twin Exhaust
  const rearBumper = new THREE.Group();
  rearBumper.name = 'bumper_rear';
  rearBumper.position.set(0, cfg.groundClearance + 0.14, -(hl - 0.04));
  chassisGroup.add(rearBumper);

  const rBumperCore = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width * 0.92, 0.24, 0.2),
    mats.trim
  );
  const rTrunkFascia = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width * 0.88, 0.22, 0.12),
    mats.paint
  );
  rTrunkFascia.position.set(0, 0.2, 0.03);
  const rCenterGarnish = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width * 0.34, 0.12, 0.04),
    mats.trim
  );
  rCenterGarnish.position.set(0, 0.2, -0.042);
  const exhaustL = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.04, 0.16, 10),
    mats.chrome
  );
  exhaustL.rotation.x = Math.PI / 2;
  exhaustL.position.set(hw * 0.58, -0.09, -0.09);
  const exhaustR = exhaustL.clone();
  exhaustR.position.set(-hw * 0.58, -0.09, -0.09);
  rearBumper.add(rBumperCore, rTrunkFascia, rCenterGarnish, exhaustL, exhaustR);

  const tlGeo = new THREE.BoxGeometry(0.21, 0.105, 0.05);
  const tlL = new THREE.Mesh(tlGeo, mats.taillight);
  tlL.position.set(hw * 0.72, 0.21, -0.055);
  const tlR = new THREE.Mesh(tlGeo, mats.taillight);
  tlR.position.set(-hw * 0.72, 0.21, -0.055);

  const blGeo = new THREE.BoxGeometry(0.12, 0.08, 0.05);
  const blL = new THREE.Mesh(blGeo, mats.brakelight);
  blL.position.set(hw * 0.5, 0.21, -0.055);
  const blR = new THREE.Mesh(blGeo, mats.brakelight);
  blR.position.set(-hw * 0.5, 0.21, -0.055);

  const revGeo = new THREE.BoxGeometry(0.09, 0.065, 0.05);
  const revL = new THREE.Mesh(revGeo, mats.reverselight);
  revL.position.set(hw * 0.36, 0.21, -0.055);
  const revR = new THREE.Mesh(revGeo, mats.reverselight);
  revR.position.set(-hw * 0.36, 0.21, -0.055);
  rearBumper.add(tlL, tlR, blL, blR, revL, revR);

  // 7. Taxi Roof Sign
  if (cfg.hasTaxiSign) {
    const signGroup = new THREE.Group();
    signGroup.name = 'taxi_sign_group';
    signGroup.position.set(0, h + 0.07, cfg.cabinCenterZ + 0.05);
    const signBase = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.22), mats.trim);
    const signDome = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.12, 0.17), mats.taxiSign);
    signDome.position.y = 0.07;
    signGroup.add(signBase, signDome);
    chassisGroup.add(signGroup);
  }

  // 8. Four Articulated Wheel Assemblies
  const halfWb = cfg.wheelbase / 2;
  const halfTr = cfg.trackWidth / 2;
  const isHeavyTruck = Boolean(cfg.isBus || cfg.isFiretruck || cfg.isGarbageTruck);
  const wheelDefs = [
    { name: 'wheel_fl', x: halfTr, z: halfWb, dual: false },
    { name: 'wheel_fr', x: -halfTr, z: halfWb, dual: false },
    { name: 'wheel_rl', x: halfTr, z: -halfWb, dual: isHeavyTruck },
    { name: 'wheel_rr', x: -halfTr, z: -halfWb, dual: isHeavyTruck },
  ];
  for (const wd of wheelDefs) {
    const wAsm = buildWheelAssembly(wd.name, cfg.wheelRadius, cfg.wheelWidth, mats, wd.dual, isHeavyTruck);
    wAsm.position.set(wd.x, cfg.wheelRadius, wd.z);
    root.add(wAsm);
  }

  return root;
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

const VEHICLE_BUILD_SPECS = [
  {
    id: 'hatchback',
    paintHex: '#f59e0b',
    length: 3.95,
    width: 1.76,
    height: 1.48,
    beltY: 0.84,
    groundClearance: 0.19,
    wheelbase: 2.48,
    trackWidth: 1.56,
    wheelRadius: 0.33,
    wheelWidth: 0.22,
    cabinCenterZ: -0.18,
    hoodZ: 1.24,
    hoodLen: 1.02,
    hasTaxiSign: true,
    bodyStations: [
      { z: -1.97, halfW: 0.74, bottomY: 0.25, beltY: 0.82, shoulderW: 0.72, crownW: 0.56 },
      { z: -1.65, halfW: 0.86, bottomY: 0.21, beltY: 0.88, shoulderW: 0.82, crownW: 0.64 },
      { z: -0.9, halfW: 0.87, bottomY: 0.19, beltY: 0.87, shoulderW: 0.82, crownW: 0.65 },
      { z: 0.55, halfW: 0.87, bottomY: 0.19, beltY: 0.85, shoulderW: 0.82, crownW: 0.65 },
      { z: 1.45, halfW: 0.85, bottomY: 0.2, beltY: 0.81, shoulderW: 0.79, crownW: 0.62 },
      { z: 1.97, halfW: 0.72, bottomY: 0.24, beltY: 0.66, shoulderW: 0.66, crownW: 0.48 },
    ],
    cabinStations: [
      { z: -1.78, beltW: 0.76, roofW: 0.58, beltY: 0.87, roofY: 0.96 },
      { z: -1.24, beltW: 0.78, roofW: 0.63, beltY: 0.87, roofY: 1.48 },
      { z: 0.25, beltW: 0.78, roofW: 0.63, beltY: 0.85, roofY: 1.48 },
      { z: 0.86, beltW: 0.77, roofW: 0.58, beltY: 0.83, roofY: 0.88 },
    ],
  },
  {
    id: 'sedan',
    paintHex: '#fbbf24',
    length: 4.58,
    width: 1.84,
    height: 1.44,
    beltY: 0.82,
    groundClearance: 0.19,
    wheelbase: 2.74,
    trackWidth: 1.64,
    wheelRadius: 0.35,
    wheelWidth: 0.23,
    cabinCenterZ: -0.15,
    hoodZ: 1.52,
    hoodLen: 1.24,
    hasTaxiSign: true,
    bodyStations: [
      { z: -2.29, halfW: 0.76, bottomY: 0.24, beltY: 0.84, shoulderW: 0.74, crownW: 0.58 },
      { z: -1.75, halfW: 0.9, bottomY: 0.2, beltY: 0.88, shoulderW: 0.85, crownW: 0.68 },
      { z: -0.8, halfW: 0.91, bottomY: 0.19, beltY: 0.86, shoulderW: 0.85, crownW: 0.68 },
      { z: 0.7, halfW: 0.91, bottomY: 0.19, beltY: 0.84, shoulderW: 0.85, crownW: 0.68 },
      { z: 1.75, halfW: 0.88, bottomY: 0.2, beltY: 0.78, shoulderW: 0.82, crownW: 0.64 },
      { z: 2.29, halfW: 0.74, bottomY: 0.24, beltY: 0.62, shoulderW: 0.68, crownW: 0.48 },
    ],
    cabinStations: [
      { z: -1.68, beltW: 0.8, roofW: 0.62, beltY: 0.86, roofY: 0.92 },
      { z: -1.05, beltW: 0.82, roofW: 0.66, beltY: 0.86, roofY: 1.44 },
      { z: 0.32, beltW: 0.82, roofW: 0.66, beltY: 0.84, roofY: 1.44 },
      { z: 0.96, beltW: 0.8, roofW: 0.62, beltY: 0.82, roofY: 0.88 },
    ],
  },
  {
    id: 'taxi_modern',
    paintHex: '#10b981',
    length: 4.86,
    width: 1.9,
    height: 1.42,
    beltY: 0.8,
    groundClearance: 0.18,
    wheelbase: 2.92,
    trackWidth: 1.7,
    wheelRadius: 0.37,
    wheelWidth: 0.25,
    cabinCenterZ: -0.14,
    hoodZ: 1.64,
    hoodLen: 1.32,
    hasTaxiSign: true,
    bodyStations: [
      { z: -2.43, halfW: 0.8, bottomY: 0.22, beltY: 0.86, shoulderW: 0.76, crownW: 0.6 },
      { z: -1.85, halfW: 0.93, bottomY: 0.18, beltY: 0.88, shoulderW: 0.88, crownW: 0.7 },
      { z: -0.7, halfW: 0.94, bottomY: 0.18, beltY: 0.85, shoulderW: 0.88, crownW: 0.7 },
      { z: 0.8, halfW: 0.94, bottomY: 0.18, beltY: 0.83, shoulderW: 0.88, crownW: 0.7 },
      { z: 1.88, halfW: 0.9, bottomY: 0.19, beltY: 0.76, shoulderW: 0.84, crownW: 0.65 },
      { z: 2.43, halfW: 0.74, bottomY: 0.22, beltY: 0.58, shoulderW: 0.68, crownW: 0.48 },
    ],
    cabinStations: [
      { z: -1.86, beltW: 0.82, roofW: 0.64, beltY: 0.86, roofY: 0.9 },
      { z: -1.1, beltW: 0.84, roofW: 0.68, beltY: 0.85, roofY: 1.42 },
      { z: 0.34, beltW: 0.84, roofW: 0.68, beltY: 0.83, roofY: 1.42 },
      { z: 1.08, beltW: 0.82, roofW: 0.64, beltY: 0.8, roofY: 0.86 },
    ],
  },
  {
    id: 'suv',
    paintHex: '#e2e8f0',
    length: 4.68,
    width: 1.94,
    height: 1.72,
    beltY: 0.98,
    groundClearance: 0.24,
    wheelbase: 2.82,
    trackWidth: 1.72,
    wheelRadius: 0.39,
    wheelWidth: 0.26,
    cabinCenterZ: -0.18,
    hoodZ: 1.56,
    hoodLen: 1.18,
    hasTaxiSign: true,
    isSuv: true,
    bodyStations: [
      { z: -2.34, halfW: 0.84, bottomY: 0.28, beltY: 1.0, shoulderW: 0.82, crownW: 0.68 },
      { z: -1.8, halfW: 0.95, bottomY: 0.24, beltY: 1.02, shoulderW: 0.91, crownW: 0.74 },
      { z: -0.7, halfW: 0.96, bottomY: 0.24, beltY: 1.0, shoulderW: 0.91, crownW: 0.74 },
      { z: 0.75, halfW: 0.96, bottomY: 0.24, beltY: 0.99, shoulderW: 0.91, crownW: 0.74 },
      { z: 1.78, halfW: 0.93, bottomY: 0.25, beltY: 0.95, shoulderW: 0.88, crownW: 0.7 },
      { z: 2.34, halfW: 0.8, bottomY: 0.28, beltY: 0.78, shoulderW: 0.76, crownW: 0.58 },
    ],
    cabinStations: [
      { z: -2.14, beltW: 0.86, roofW: 0.7, beltY: 0.99, roofY: 1.7 },
      { z: -1.6, beltW: 0.88, roofW: 0.73, beltY: 1.0, roofY: 1.72 },
      { z: 0.38, beltW: 0.88, roofW: 0.73, beltY: 0.99, roofY: 1.72 },
      { z: 1.04, beltW: 0.86, roofW: 0.68, beltY: 0.97, roofY: 1.02 },
    ],
  },
  {
    id: 'van',
    paintHex: '#0ea5e9',
    length: 4.95,
    width: 1.98,
    height: 1.94,
    beltY: 1.04,
    groundClearance: 0.22,
    wheelbase: 3.05,
    trackWidth: 1.76,
    wheelRadius: 0.38,
    wheelWidth: 0.26,
    cabinCenterZ: 0.08,
    hoodZ: 1.96,
    hoodLen: 0.74,
    hasTaxiSign: true,
    bodyStations: [
      { z: -2.47, halfW: 0.9, bottomY: 0.26, beltY: 1.05, shoulderW: 0.88, crownW: 0.76 },
      { z: -1.8, halfW: 0.98, bottomY: 0.22, beltY: 1.06, shoulderW: 0.95, crownW: 0.82 },
      { z: 0.0, halfW: 0.98, bottomY: 0.22, beltY: 1.05, shoulderW: 0.95, crownW: 0.82 },
      { z: 1.45, halfW: 0.97, bottomY: 0.22, beltY: 1.03, shoulderW: 0.94, crownW: 0.8 },
      { z: 2.1, halfW: 0.93, bottomY: 0.24, beltY: 0.96, shoulderW: 0.88, crownW: 0.74 },
      { z: 2.47, halfW: 0.82, bottomY: 0.26, beltY: 0.8, shoulderW: 0.76, crownW: 0.6 },
    ],
    cabinStations: [
      { z: -2.35, beltW: 0.91, roofW: 0.78, beltY: 1.05, roofY: 1.92 },
      { z: -1.8, beltW: 0.92, roofW: 0.8, beltY: 1.06, roofY: 1.94 },
      { z: 1.25, beltW: 0.92, roofW: 0.8, beltY: 1.04, roofY: 1.94 },
      { z: 1.88, beltW: 0.88, roofW: 0.74, beltY: 1.0, roofY: 1.05 },
    ],
  },
  {
    id: 'pickup',
    paintHex: '#dc2626',
    length: 5.1,
    width: 1.98,
    height: 1.76,
    beltY: 1.02,
    groundClearance: 0.26,
    wheelbase: 3.16,
    trackWidth: 1.76,
    wheelRadius: 0.41,
    wheelWidth: 0.28,
    cabinCenterZ: 0.22,
    hoodZ: 1.82,
    hoodLen: 1.18,
    hasTaxiSign: true,
    isPickup: true,
    bodyStations: [
      { z: -2.55, halfW: 0.88, bottomY: 0.3, beltY: 1.04, shoulderW: 0.86, crownW: 0.72 },
      { z: -1.8, halfW: 0.97, bottomY: 0.26, beltY: 1.05, shoulderW: 0.93, crownW: 0.78 },
      { z: -0.7, halfW: 0.98, bottomY: 0.26, beltY: 1.04, shoulderW: 0.94, crownW: 0.78 },
      { z: 0.9, halfW: 0.98, bottomY: 0.26, beltY: 1.03, shoulderW: 0.94, crownW: 0.78 },
      { z: 1.95, halfW: 0.95, bottomY: 0.27, beltY: 1.0, shoulderW: 0.9, crownW: 0.74 },
      { z: 2.55, halfW: 0.84, bottomY: 0.3, beltY: 0.84, shoulderW: 0.8, crownW: 0.62 },
    ],
    cabinStations: [
      { z: -0.45, beltW: 0.88, roofW: 0.74, beltY: 1.04, roofY: 1.76 },
      { z: -0.1, beltW: 0.89, roofW: 0.75, beltY: 1.04, roofY: 1.76 },
      { z: 0.85, beltW: 0.89, roofW: 0.75, beltY: 1.03, roofY: 1.76 },
      { z: 1.32, beltW: 0.87, roofW: 0.7, beltY: 1.01, roofY: 1.06 },
    ],
  },
  {
    id: 'bus',
    paintHex: '#2563eb',
    length: 8.8,
    width: 2.42,
    height: 2.95,
    beltY: 1.34,
    groundClearance: 0.28,
    wheelbase: 5.1,
    trackWidth: 2.1,
    wheelRadius: 0.48,
    wheelWidth: 0.3,
    cabinCenterZ: 1.4,
    hoodZ: 3.9,
    hoodLen: 0.65,
    hasTaxiSign: false,
    isBus: true,
    bodyStations: [
      { z: -4.4, halfW: 1.15, bottomY: 0.3, beltY: 1.34, shoulderW: 1.14, crownW: 1.02 },
      { z: -3.2, halfW: 1.2, bottomY: 0.28, beltY: 1.34, shoulderW: 1.18, crownW: 1.04 },
      { z: 0.0, halfW: 1.2, bottomY: 0.28, beltY: 1.34, shoulderW: 1.18, crownW: 1.04 },
      { z: 3.2, halfW: 1.2, bottomY: 0.28, beltY: 1.34, shoulderW: 1.18, crownW: 1.04 },
      { z: 4.2, halfW: 1.18, bottomY: 0.28, beltY: 1.28, shoulderW: 1.14, crownW: 0.98 },
      { z: 4.4, halfW: 1.12, bottomY: 0.32, beltY: 1.12, shoulderW: 1.08, crownW: 0.9 },
    ],
    cabinStations: [
      { z: -4.3, beltW: 1.14, roofW: 1.04, beltY: 1.34, roofY: 2.92 },
      { z: -3.4, beltW: 1.16, roofW: 1.06, beltY: 1.34, roofY: 2.95 },
      { z: 3.6, beltW: 1.16, roofW: 1.06, beltY: 1.34, roofY: 2.95 },
      { z: 4.28, beltW: 1.12, roofW: 1.0, beltY: 1.28, roofY: 2.86 },
    ],
  },
  {
    id: 'sport_coupe',
    paintHex: '#dc2626',
    length: 4.52,
    width: 1.92,
    height: 1.28,
    beltY: 0.74,
    groundClearance: 0.14,
    wheelbase: 2.7,
    trackWidth: 1.74,
    wheelRadius: 0.35,
    wheelWidth: 0.26,
    cabinCenterZ: -0.22,
    hoodZ: 1.48,
    hoodLen: 1.34,
    hasTaxiSign: true,
    isSport: true,
    bodyStations: [
      { z: -2.26, halfW: 0.82, bottomY: 0.18, beltY: 0.78, shoulderW: 0.8, crownW: 0.62 },
      { z: -1.65, halfW: 0.95, bottomY: 0.14, beltY: 0.8, shoulderW: 0.9, crownW: 0.7 },
      { z: -0.6, halfW: 0.96, bottomY: 0.14, beltY: 0.76, shoulderW: 0.9, crownW: 0.7 },
      { z: 0.7, halfW: 0.96, bottomY: 0.14, beltY: 0.74, shoulderW: 0.9, crownW: 0.7 },
      { z: 1.75, halfW: 0.92, bottomY: 0.15, beltY: 0.66, shoulderW: 0.85, crownW: 0.62 },
      { z: 2.26, halfW: 0.74, bottomY: 0.16, beltY: 0.5, shoulderW: 0.68, crownW: 0.44 },
    ],
    cabinStations: [
      { z: -1.78, beltW: 0.82, roofW: 0.56, beltY: 0.79, roofY: 0.84 },
      { z: -0.95, beltW: 0.84, roofW: 0.62, beltY: 0.77, roofY: 1.28 },
      { z: 0.22, beltW: 0.84, roofW: 0.62, beltY: 0.75, roofY: 1.28 },
      { z: 0.92, beltW: 0.8, roofW: 0.56, beltY: 0.72, roofY: 0.78 },
    ],
  },
  {
    id: 'police_sedan',
    paintHex: '#111827',
    length: 4.76,
    width: 1.88,
    height: 1.46,
    beltY: 0.84,
    groundClearance: 0.19,
    wheelbase: 2.84,
    trackWidth: 1.68,
    wheelRadius: 0.36,
    wheelWidth: 0.24,
    cabinCenterZ: -0.14,
    hoodZ: 1.58,
    hoodLen: 1.26,
    hasTaxiSign: false,
    isPolice: true,
    bodyStations: [
      { z: -2.38, halfW: 0.78, bottomY: 0.24, beltY: 0.85, shoulderW: 0.75, crownW: 0.6 },
      { z: -1.8, halfW: 0.92, bottomY: 0.2, beltY: 0.88, shoulderW: 0.86, crownW: 0.68 },
      { z: -0.7, halfW: 0.93, bottomY: 0.19, beltY: 0.86, shoulderW: 0.86, crownW: 0.68 },
      { z: 0.75, halfW: 0.93, bottomY: 0.19, beltY: 0.84, shoulderW: 0.86, crownW: 0.68 },
      { z: 1.8, halfW: 0.9, bottomY: 0.2, beltY: 0.78, shoulderW: 0.82, crownW: 0.64 },
      { z: 2.38, halfW: 0.76, bottomY: 0.24, beltY: 0.62, shoulderW: 0.68, crownW: 0.48 },
    ],
    cabinStations: [
      { z: -1.72, beltW: 0.82, roofW: 0.64, beltY: 0.87, roofY: 0.92 },
      { z: -1.05, beltW: 0.84, roofW: 0.68, beltY: 0.86, roofY: 1.46 },
      { z: 0.34, beltW: 0.84, roofW: 0.68, beltY: 0.84, roofY: 1.46 },
      { z: 1.02, beltW: 0.82, roofW: 0.64, beltY: 0.82, roofY: 0.88 },
    ],
  },
  {
    id: 'jeep_4x4',
    paintHex: '#d97706',
    length: 4.56,
    width: 1.94,
    height: 1.84,
    beltY: 1.04,
    groundClearance: 0.3,
    wheelbase: 2.86,
    trackWidth: 1.78,
    wheelRadius: 0.42,
    wheelWidth: 0.28,
    cabinCenterZ: -0.22,
    hoodZ: 1.54,
    hoodLen: 1.18,
    hasTaxiSign: true,
    isJeep: true,
    bodyStations: [
      { z: -2.28, halfW: 0.88, bottomY: 0.34, beltY: 1.06, shoulderW: 0.86, crownW: 0.74 },
      { z: -1.7, halfW: 0.94, bottomY: 0.3, beltY: 1.06, shoulderW: 0.9, crownW: 0.76 },
      { z: -0.6, halfW: 0.95, bottomY: 0.3, beltY: 1.04, shoulderW: 0.9, crownW: 0.76 },
      { z: 0.7, halfW: 0.95, bottomY: 0.3, beltY: 1.03, shoulderW: 0.9, crownW: 0.76 },
      { z: 1.75, halfW: 0.9, bottomY: 0.32, beltY: 1.0, shoulderW: 0.84, crownW: 0.7 },
      { z: 2.28, halfW: 0.82, bottomY: 0.34, beltY: 0.92, shoulderW: 0.78, crownW: 0.64 },
    ],
    cabinStations: [
      { z: -2.14, beltW: 0.86, roofW: 0.76, beltY: 1.06, roofY: 1.82 },
      { z: -1.6, beltW: 0.88, roofW: 0.78, beltY: 1.05, roofY: 1.84 },
      { z: 0.42, beltW: 0.88, roofW: 0.78, beltY: 1.03, roofY: 1.84 },
      { z: 0.94, beltW: 0.86, roofW: 0.74, beltY: 1.02, roofY: 1.08 },
    ],
  },
  {
    id: 'ambulance',
    paintHex: '#f8fafc',
    length: 5.75,
    width: 2.14,
    height: 2.48,
    beltY: 1.24,
    groundClearance: 0.24,
    wheelbase: 3.45,
    trackWidth: 1.9,
    wheelRadius: 0.4,
    wheelWidth: 0.26,
    cabinCenterZ: 0.25,
    hoodZ: 2.28,
    hoodLen: 0.86,
    hasTaxiSign: false,
    isAmbulance: true,
    bodyStations: [
      { z: -2.87, halfW: 1.04, bottomY: 0.28, beltY: 1.24, shoulderW: 1.02, crownW: 0.92 },
      { z: -1.9, halfW: 1.06, bottomY: 0.24, beltY: 1.24, shoulderW: 1.04, crownW: 0.94 },
      { z: 0.4, halfW: 1.06, bottomY: 0.24, beltY: 1.24, shoulderW: 1.04, crownW: 0.94 },
      { z: 1.75, halfW: 1.02, bottomY: 0.24, beltY: 1.18, shoulderW: 0.98, crownW: 0.84 },
      { z: 2.42, halfW: 0.94, bottomY: 0.26, beltY: 1.04, shoulderW: 0.88, crownW: 0.74 },
      { z: 2.87, halfW: 0.84, bottomY: 0.28, beltY: 0.86, shoulderW: 0.78, crownW: 0.62 },
    ],
    cabinStations: [
      { z: -2.78, beltW: 1.02, roofW: 0.92, beltY: 1.24, roofY: 2.46 },
      { z: -1.9, beltW: 1.04, roofW: 0.94, beltY: 1.24, roofY: 2.48 },
      { z: 1.15, beltW: 1.02, roofW: 0.92, beltY: 1.22, roofY: 2.46 },
      { z: 1.88, beltW: 0.94, roofW: 0.8, beltY: 1.16, roofY: 1.22 },
    ],
  },
  {
    id: 'firetruck',
    paintHex: '#dc2626',
    length: 8.2,
    width: 2.38,
    height: 2.95,
    beltY: 1.38,
    groundClearance: 0.28,
    wheelbase: 4.6,
    trackWidth: 2.08,
    wheelRadius: 0.48,
    wheelWidth: 0.3,
    cabinCenterZ: 1.8,
    hoodZ: 3.65,
    hoodLen: 0.6,
    hasTaxiSign: false,
    isFiretruck: true,
    bodyStations: [
      { z: -4.1, halfW: 1.16, bottomY: 0.32, beltY: 1.38, shoulderW: 1.14, crownW: 1.02 },
      { z: -2.8, halfW: 1.18, bottomY: 0.28, beltY: 1.38, shoulderW: 1.16, crownW: 1.04 },
      { z: 0.2, halfW: 1.18, bottomY: 0.28, beltY: 1.38, shoulderW: 1.16, crownW: 1.04 },
      { z: 2.7, halfW: 1.18, bottomY: 0.28, beltY: 1.38, shoulderW: 1.16, crownW: 1.04 },
      { z: 3.75, halfW: 1.15, bottomY: 0.3, beltY: 1.3, shoulderW: 1.1, crownW: 0.96 },
      { z: 4.1, halfW: 1.08, bottomY: 0.34, beltY: 1.12, shoulderW: 1.04, crownW: 0.88 },
    ],
    cabinStations: [
      { z: -4.0, beltW: 1.14, roofW: 1.02, beltY: 1.38, roofY: 2.86 },
      { z: -2.6, beltW: 1.15, roofW: 1.04, beltY: 1.38, roofY: 2.88 },
      { z: 3.15, beltW: 1.15, roofW: 1.04, beltY: 1.38, roofY: 2.95 },
      { z: 3.95, beltW: 1.1, roofW: 0.98, beltY: 1.3, roofY: 2.82 },
    ],
  },
  {
    id: 'garbage_truck',
    paintHex: '#15803d',
    length: 7.75,
    width: 2.36,
    height: 2.86,
    beltY: 1.34,
    groundClearance: 0.28,
    wheelbase: 4.35,
    trackWidth: 2.06,
    wheelRadius: 0.47,
    wheelWidth: 0.3,
    cabinCenterZ: 1.75,
    hoodZ: 3.45,
    hoodLen: 0.58,
    hasTaxiSign: false,
    isGarbageTruck: true,
    bodyStations: [
      { z: -3.85, halfW: 1.14, bottomY: 0.32, beltY: 1.34, shoulderW: 1.12, crownW: 1.0 },
      { z: -2.4, halfW: 1.16, bottomY: 0.28, beltY: 1.34, shoulderW: 1.14, crownW: 1.02 },
      { z: 0.4, halfW: 1.16, bottomY: 0.28, beltY: 1.34, shoulderW: 1.14, crownW: 1.02 },
      { z: 2.6, halfW: 1.16, bottomY: 0.28, beltY: 1.34, shoulderW: 1.14, crownW: 1.02 },
      { z: 3.5, halfW: 1.14, bottomY: 0.3, beltY: 1.28, shoulderW: 1.1, crownW: 0.96 },
      { z: 3.85, halfW: 1.06, bottomY: 0.34, beltY: 1.1, shoulderW: 1.02, crownW: 0.86 },
    ],
    cabinStations: [
      { z: -3.15, beltW: 1.12, roofW: 1.0, beltY: 1.34, roofY: 2.82 },
      { z: -2.0, beltW: 1.14, roofW: 1.02, beltY: 1.34, roofY: 2.84 },
      { z: 3.0, beltW: 1.14, roofW: 1.02, beltY: 1.34, roofY: 2.86 },
      { z: 3.72, beltW: 1.08, roofW: 0.96, beltY: 1.26, roofY: 2.74 },
    ],
  },
];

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

async function main() {
  for (const spec of VEHICLE_BUILD_SPECS) {
    const model = buildFourWheelVehicle(spec);
    const glb = await exportGLB(model);
    const outPath = path.join(OUT_DIR, `${spec.id}.glb`);
    fs.writeFileSync(outPath, glb);
    console.log(`Exported ${spec.id}.glb (${(glb.length / 1024).toFixed(1)} KB)`);
  }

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
