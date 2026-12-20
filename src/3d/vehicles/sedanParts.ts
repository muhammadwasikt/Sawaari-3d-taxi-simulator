import * as THREE from 'three';
import type { SedanMaterialPalette } from './sedanMaterials';

export interface SedanDimensions {
  length: number;
  width: number;
  height: number;
  wheelbase: number;
  trackWidth: number;
  wheelRadius: number;
  wheelWidth: number;
}

/**
 * Helper to create a smooth indexed BufferGeometry from a grid of 3D points
 * `rows[r][c]`. If `flipWinding` is true, reverses triangle winding so normals point outward.
 * With `flipWinding = false`, triangle normal is (+col) × (+row).
 */
function buildLoftedGrid(
  rows: THREE.Vector3[][],
  flipWinding = false
): THREE.BufferGeometry {
  const numRows = rows.length;
  const numCols = rows[0].length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < numRows; r++) {
    const v = numRows > 1 ? r / (numRows - 1) : 0;
    for (let c = 0; c < numCols; c++) {
      const u = numCols > 1 ? c / (numCols - 1) : 0;
      const p = rows[r][c];
      positions.push(p.x, p.y, p.z);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < numRows - 1; r++) {
    for (let c = 0; c < numCols - 1; c++) {
      const a = r * numCols + c;
      const b = a + 1;
      const d = (r + 1) * numCols + c;
      const e = d + 1;
      if (flipWinding) {
        indices.push(a, d, b, b, d, e);
      } else {
        indices.push(a, b, d, b, e, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth 1D piecewise-cubic interpolation along Z */
function sampleCurve(points: [number, number][]): (z: number) => number {
  const sorted = [...points].sort((a, b) => a[0] - b[0]);
  const curve = new THREE.SplineCurve(sorted.map(([z, v]) => new THREE.Vector2(z, v)));
  const lut = curve.getPoints(180);
  return (z: number) => {
    if (z <= lut[0].x) return lut[0].y;
    const last = lut[lut.length - 1];
    if (z >= last.x) return last.y;
    for (let i = 0; i < lut.length - 1; i++) {
      const a = lut[i];
      const b = lut[i + 1];
      if (z >= a.x && z <= b.x) {
        const t = b.x === a.x ? 0 : (z - a.x) / (b.x - a.x);
        return a.y + (b.y - a.y) * t;
      }
    }
    return last.y;
  };
}

/** Returns smooth wheel-arch cutout elevation at longitudinal position z */
function getArchCutout(
  z: number,
  frontAxleZ: number,
  rearAxleZ: number,
  archRadius: number,
  axleY: number
): number {
  let y = 0;
  for (const az of [frontAxleZ, rearAxleZ]) {
    const dz = z - az;
    if (Math.abs(dz) < archRadius) {
      const archY = axleY + Math.sqrt(Math.max(0, archRadius * archRadius - dz * dz));
      if (archY > y) y = archY;
    }
  }
  return y;
}

/** Smooth fender flare bulge peaking around each axle */
function getFenderFlare(z: number, frontAxleZ: number, rearAxleZ: number): number {
  let flare = 0;
  for (const az of [frontAxleZ, rearAxleZ]) {
    const d = Math.abs(z - az);
    if (d < 0.60) {
      const t = 1 - d / 0.60;
      flare = Math.max(flare, 0.036 * t * t * (3 - 2 * t));
    }
  }
  return flare;
}

/** Shared parametric sedan contour equations so every panel, bumper, hood, trunk, glass & trim aligns cleanly */
export function createSedanProfile(dims: SedanDimensions) {
  const halfL = dims.length * 0.5; // 2.29
  const frontAxleZ = dims.wheelbase * 0.5; // 1.37
  const rearAxleZ = -dims.wheelbase * 0.5; // -1.37
  const axleY = dims.wheelRadius; // 0.35
  const archR = dims.wheelRadius + 0.056; // 0.406

  // Half-width at beltline along Z
  const beltHalfW = sampleCurve([
    [-halfL, 0.72],
    [-2.14, 0.84],
    [-1.84, 0.895],
    [-1.37, 0.905],
    [-0.65, 0.885],
    [0.0, 0.885],
    [0.75, 0.885],
    [1.37, 0.898],
    [1.82, 0.878],
    [2.08, 0.825],
    [halfL, 0.67],
  ]);

  // Half-width at roof rail (genuine tumblehome)
  const roofHalfW = sampleCurve([
    [-1.08, 0.615],
    [-0.55, 0.642],
    [0.10, 0.642],
    [0.50, 0.630],
    [0.74, 0.600],
  ]);

  // Beltline / shoulder crease height along Z (gentle forward wedge rake)
  const beltY = sampleCurve([
    [-halfL, 0.91],
    [-2.10, 0.955],
    [-1.50, 0.975],
    [-0.85, 0.955],
    [0.0, 0.93],
    [0.80, 0.905],
    [1.37, 0.87],
    [1.86, 0.80],
    [2.12, 0.725],
    [halfL, 0.66],
  ]);

  // DEDICATED hood curve (never polluted by windshield rise!)
  const hoodY = sampleCurve([
    [0.92, 0.922],
    [1.10, 0.912],
    [1.45, 0.874],
    [1.82, 0.808],
    [2.08, 0.735],
    [2.20, 0.680],
    [2.25, 0.655],
  ]);

  const hoodHalfW = sampleCurve([
    [0.92, 0.785],
    [1.37, 0.768],
    [1.82, 0.71],
    [2.12, 0.62],
    [2.25, 0.52],
  ]);

  // DEDICATED roof curve (smooth arched crown from rear header to windshield header)
  const roofY = sampleCurve([
    [-1.06, 1.335],
    [-0.70, 1.405],
    [-0.25, 1.430],
    [0.25, 1.428],
    [0.58, 1.385],
    [0.74, 1.340],
  ]);

  // DEDICATED trunk decklid curve
  const trunkY = sampleCurve([
    [-2.23, 0.962],
    [-2.14, 0.980],
    [-1.85, 1.012],
    [-1.50, 1.035],
  ]);

  const trunkHalfW = sampleCurve([
    [-2.23, 0.66],
    [-2.05, 0.72],
    [-1.70, 0.74],
    [-1.50, 0.72],
  ]);

  // Rocker/lower body sill height
  const rockerY = sampleCurve([
    [-halfL, 0.25],
    [-1.98, 0.22],
    [-1.37, 0.205],
    [-0.85, 0.19],
    [0.85, 0.19],
    [1.37, 0.205],
    [1.98, 0.22],
    [halfL, 0.23],
  ]);

  const sideX = (z: number, tHeight: number): number => {
    const bw = beltHalfW(z);
    const flare = getFenderFlare(z, frontAxleZ, rearAxleZ) * (1 - tHeight * 0.55);
    const belly = Math.sin(tHeight * Math.PI) * 0.044;
    const tuck = tHeight < 0.24 ? (0.24 - tHeight) * 0.17 : 0;
    const topTuck = tHeight > 0.76 ? (tHeight - 0.76) * 0.18 : 0;
    return bw + flare + belly - tuck - topTuck;
  };

  return {
    halfL,
    frontAxleZ,
    rearAxleZ,
    axleY,
    archR,
    beltHalfW,
    roofHalfW,
    beltY,
    hoodY,
    hoodHalfW,
    roofY,
    trunkY,
    trunkHalfW,
    rockerY,
    sideX,
  };
}

export type SedanProfile = ReturnType<typeof createSedanProfile>;

/** Build smooth sculpted body side panel section between zStart and zEnd */
function buildSideSectionGeometry(
  profile: SedanProfile,
  zStart: number,
  zEnd: number,
  zSteps: number,
  sideSign: 1 | -1,
  inset = 0,
  includeArch = true
): THREE.BufferGeometry {
  const rows: THREE.Vector3[][] = [];
  const vSteps = 7;

  for (let i = 0; i <= zSteps; i++) {
    const tz = i / zSteps;
    const z = zStart + (zEnd - zStart) * tz;
    const baseBottom = profile.rockerY(z);
    const archY = includeArch
      ? getArchCutout(z, profile.frontAxleZ, profile.rearAxleZ, profile.archR, profile.axleY)
      : 0;
    const yBottom = Math.max(baseBottom, archY);
    const yTop = profile.beltY(z);

    const col: THREE.Vector3[] = [];
    for (let j = 0; j <= vSteps; j++) {
      const th = j / vSteps;
      const y = yBottom + (yTop - yBottom) * th;
      const fullH = Math.max(0.001, yTop - baseBottom);
      const normH = Math.min(1, Math.max(0, (y - baseBottom) / fullH));
      // Smooth continuous horizontal character crease along flank (clean reflections!)
      const crease = Math.exp(-Math.pow((normH - 0.76) / 0.12, 2)) * 0.014;
      const xMag = profile.sideX(z, normH) + crease - inset;
      col.push(new THREE.Vector3(sideSign * xMag, y, z));
    }
    rows.push(col);
  }

  return buildLoftedGrid(rows, sideSign === -1);
}

/** Upper shoulder crown curving smoothly inward from beltline to hood/trunk edge */
function buildShoulderRoll(
  profile: SedanProfile,
  zStart: number,
  zEnd: number,
  zSteps: number,
  sideSign: 1 | -1,
  innerHalfWFn: (z: number) => number,
  innerYFn: (z: number) => number
): THREE.BufferGeometry {
  const rows: THREE.Vector3[][] = [];
  for (let i = 0; i <= zSteps; i++) {
    const z = zStart + (zEnd - zStart) * (i / zSteps);
    const ox = profile.sideX(z, 1.0);
    const oy = profile.beltY(z);
    const ix = innerHalfWFn(z);
    const iy = innerYFn(z);
    const row: THREE.Vector3[] = [];
    for (let j = 0; j <= 4; j++) {
      const u = j / 4;
      const xMag = THREE.MathUtils.lerp(ox, ix, u);
      const y = THREE.MathUtils.lerp(oy, iy, u) + Math.sin(u * Math.PI) * 0.016;
      row.push(new THREE.Vector3(sideSign * xMag, y, z));
    }
    rows.push(row);
  }
  return buildLoftedGrid(rows, sideSign === -1);
}

/** Contour-hugging side accent stripe (e.g., taxi checker belt) guaranteed flush outside door panel */
export function buildContourSideStrip(
  profile: SedanProfile,
  sideSign: 1 | -1,
  zStart: number,
  zEnd: number,
  yCenter: number,
  halfHeight: number,
  offsetOut = 0.009
): THREE.BufferGeometry {
  const steps = Math.max(4, Math.ceil(Math.abs(zEnd - zStart) / 0.14));
  const rows: THREE.Vector3[][] = [];
  for (let i = 0; i <= steps; i++) {
    const z = THREE.MathUtils.lerp(zStart, zEnd, i / steps);
    const baseBottom = profile.rockerY(z);
    const yTop = profile.beltY(z);
    const fullH = Math.max(0.001, yTop - baseBottom);

    const col: THREE.Vector3[] = [];
    for (const dy of [-halfHeight, halfHeight]) {
      const y = yCenter + dy;
      const normH = Math.min(1, Math.max(0, (y - baseBottom) / fullH));
      const crease = Math.exp(-Math.pow((normH - 0.76) / 0.12, 2)) * 0.014;
      const xMag = profile.sideX(z, normH) + crease + offsetOut;
      col.push(new THREE.Vector3(sideSign * xMag, y, z));
    }
    rows.push(col);
  }
  const geo = buildLoftedGrid(rows, sideSign === -1);
  const segLen = Math.abs(zEnd - zStart);
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uvAttr.count; i++) {
    const uOld = uvAttr.getX(i); // was dy (0..1)
    const vOld = uvAttr.getY(i); // was z (0..1)
    uvAttr.setXY(i, vOld * (segLen / 1.7), uOld);
  }
  uvAttr.needsUpdate = true;
  return geo;
}

/** Smooth sculpted wheel-arch lip & dark inner well liner */
function buildWheelArchAssembly(
  profile: SedanProfile,
  zCenter: number,
  sideSign: 1 | -1,
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T,
  isSoftwareGl: boolean
): THREE.Group {
  const group = new THREE.Group();
  const rOuter = profile.archR + 0.006;
  const rInner = profile.archR - 0.006;
  const wellDepth = 0.34;
  const segs = 20;

  // Inner curved arch tub liner (matte black so wheels sit inside dark wells!)
  const linerRows: THREE.Vector3[][] = [];
  for (let i = 0; i <= segs; i++) {
    const ang = -0.14 + (Math.PI + 0.28) * (i / segs);
    const lz = zCenter + Math.cos(ang) * rInner;
    const ly = Math.max(0.21, profile.axleY + Math.sin(ang) * rInner);
    const outerX = sideSign * (profile.sideX(lz, Math.min(1, (ly - 0.2) / 0.72)) - 0.008);
    const innerX = sideSign * (Math.abs(outerX) - wellDepth);
    linerRows.push([
      new THREE.Vector3(outerX, ly, lz),
      new THREE.Vector3(innerX, ly, lz),
    ]);
  }
  const linerGeo = track(buildLoftedGrid(linerRows, sideSign === -1));
  const linerMesh = new THREE.Mesh(linerGeo, mats.wheelLiner);
  linerMesh.receiveShadow = true;
  group.add(linerMesh);

  // Back wall sealing inner wheel well
  const wallGeo = track(new THREE.CircleGeometry(rInner, 18, 0, Math.PI));
  wallGeo.rotateY(sideSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  const wallMesh = new THREE.Mesh(wallGeo, mats.wheelLiner);
  wallMesh.position.set(
    sideSign * (profile.beltHalfW(zCenter) - wellDepth + 0.02),
    profile.axleY,
    zCenter
  );
  group.add(wallMesh);

  // Subtle paint-matched fender arch flare lip
  const lipPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const ang = -0.02 + (Math.PI + 0.04) * (i / 18);
    const lz = zCenter + Math.cos(ang) * rOuter;
    const ly = Math.max(0.22, profile.axleY + Math.sin(ang) * rOuter);
    const normH = Math.min(1, Math.max(0, (ly - 0.2) / 0.72));
    const lx = sideSign * (profile.sideX(lz, normH) + 0.01);
    lipPts.push(new THREE.Vector3(lx, ly, lz));
  }
  const lipCurve = new THREE.CatmullRomCurve3(lipPts);
  const lipGeo = track(new THREE.TubeGeometry(lipCurve, 20, 0.02, 6, false));
  const lipMesh = new THREE.Mesh(lipGeo, mats.paint);
  lipMesh.castShadow = !isSoftwareGl;
  lipMesh.receiveShadow = true;
  group.add(lipMesh);

  return group;
}

/** Smooth sculpted hood using dedicated hoodY(z) profile (zero windshield overshoot!) */
function buildSculptedHood(
  profile: SedanProfile,
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T,
  isSoftwareGl: boolean
): THREE.Mesh {
  const zRear = 0.94;
  const zFront = 2.24;
  const zSteps = 14;
  const xSteps = 16;
  const rows: THREE.Vector3[][] = [];

  for (let i = 0; i <= zSteps; i++) {
    const tz = i / zSteps;
    const z = zRear + (zFront - zRear) * tz;
    const halfW = profile.hoodHalfW(z);
    const baseY = profile.hoodY(z);
    const row: THREE.Vector3[] = [];
    for (let j = 0; j <= xSteps; j++) {
      const tx = (j / xSteps) * 2 - 1;
      const x = tx * halfW;
      // Gentle automotive dome camber + crisp dual power-line creases
      const camber = (1 - tx * tx) * 0.032;
      const ridge =
        Math.exp(-Math.pow((Math.abs(tx) - 0.56) / 0.13, 2)) *
        0.018 *
        Math.sin(tz * Math.PI * 0.88);
      const edgeTuck = Math.pow(Math.abs(tx), 6) * 0.014;
      // Subtle forward wrap right at front nose edge
      const frontDrop = tz > 0.88 ? Math.pow((tz - 0.88) / 0.12, 2) * 0.022 : 0;
      // Plan-view curve on front nose lip
      const noseCurveZ = Math.pow(tx, 2) * -0.095 * Math.pow(tz, 2.2);
      row.push(new THREE.Vector3(x, baseY + camber + ridge - edgeTuck - frontDrop, z + noseCurveZ));
    }
    rows.push(row);
  }

  const geo = track(buildLoftedGrid(rows, true));
  const mesh = new THREE.Mesh(geo, mats.paint);
  mesh.name = 'hood';
  mesh.castShadow = !isSoftwareGl;
  mesh.receiveShadow = true;
  return mesh;
}

/** Smooth cambered roof panel flush with roof rails + glossy sunroof + shark-fin antenna */
function buildSculptedRoof(
  profile: SedanProfile,
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T,
  isSoftwareGl: boolean
): THREE.Group {
  const g = new THREE.Group();
  const zRear = -1.06;
  const zFront = 0.72;
  const zSteps = 12;
  const xSteps = 12;
  const rows: THREE.Vector3[][] = [];

  for (let i = 0; i <= zSteps; i++) {
    const tz = i / zSteps;
    const z = zRear + (zFront - zRear) * tz;
    const halfW = profile.roofHalfW(z);
    const topY = profile.roofY(z);
    const row: THREE.Vector3[] = [];
    for (let j = 0; j <= xSteps; j++) {
      const tx = (j / xSteps) * 2 - 1;
      // Subtle crown sitting cleanly flush with painted roof rail tubes
      const camber = (1 - tx * tx) * 0.028;
      row.push(new THREE.Vector3(tx * halfW, topY + camber, z));
    }
    rows.push(row);
  }

  const roofGeo = track(buildLoftedGrid(rows, true));
  const roofMesh = new THREE.Mesh(roofGeo, mats.paint);
  roofMesh.name = 'roof_cap';
  roofMesh.castShadow = !isSoftwareGl;
  roofMesh.receiveShadow = true;
  g.add(roofMesh);

  // Curved recessed panoramic glass sunroof sitting flush on crown
  const sunRows: THREE.Vector3[][] = [];
  for (let i = 0; i <= 4; i++) {
    const z = THREE.MathUtils.lerp(-0.34, 0.44, i / 4);
    const y = profile.roofY(z);
    const r: THREE.Vector3[] = [];
    for (let j = 0; j <= 8; j++) {
      const tx = (j / 8) * 2 - 1;
      const x = tx * 0.44;
      const normX = x / Math.max(0.01, profile.roofHalfW(z));
      r.push(new THREE.Vector3(x, y + (1 - normX * normX) * 0.028 + 0.004, z));
    }
    sunRows.push(r);
  }
  const sunGeo = track(buildLoftedGrid(sunRows, true));
  const sunMesh = new THREE.Mesh(sunGeo, mats.pianoBlack);
  sunMesh.receiveShadow = true;
  g.add(sunMesh);

  // Aerodynamic shark-fin antenna
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(-0.17, 0);
  finShape.quadraticCurveTo(-0.12, 0.064, -0.045, 0.082);
  finShape.quadraticCurveTo(0.0, 0.056, 0, 0);
  const finGeo = track(
    new THREE.ExtrudeGeometry(finShape, {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.007,
      bevelSize: 0.007,
      bevelSegments: 2,
    })
  );
  finGeo.rotateY(Math.PI / 2);
  finGeo.translate(-0.016, 1.39, -0.78);
  const finMesh = new THREE.Mesh(finGeo, mats.pianoBlack);
  finMesh.castShadow = !isSoftwareGl;
  g.add(finMesh);

  return g;
}

/** Smoothly curved trunk decklid, contoured rear fascia panel, lip spoiler, emblem & license plate recess */
function buildSculptedTrunk(
  profile: SedanProfile,
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T,
  isSoftwareGl: boolean
): THREE.Group {
  const g = new THREE.Group();
  const zRear = -2.23;
  const zFront = -1.50;
  const rows: THREE.Vector3[][] = [];

  for (let i = 0; i <= 8; i++) {
    const tz = i / 8;
    const z = zRear + (zFront - zRear) * tz;
    const halfW = profile.trunkHalfW(z);
    const baseY = profile.trunkY(z);
    const duck = tz < 0.22 ? Math.pow(1 - tz / 0.22, 2) * 0.024 : 0;
    const row: THREE.Vector3[] = [];
    for (let j = 0; j <= 12; j++) {
      const tx = (j / 12) * 2 - 1;
      const camber = (1 - tx * tx) * 0.022;
      const planCurveZ = Math.pow(tx, 2) * 0.14 * Math.pow(1 - tz, 1.8);
      row.push(new THREE.Vector3(tx * halfW, baseY + camber + duck, z + planCurveZ));
    }
    rows.push(row);
  }
  const deckGeo = track(buildLoftedGrid(rows, true));
  const deckMesh = new THREE.Mesh(deckGeo, mats.paint);
  deckMesh.castShadow = !isSoftwareGl;
  deckMesh.receiveShadow = true;
  g.add(deckMesh);

  // Curved gloss-black ducktail lip spoiler built centered around origin before scaling!
  const spPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 12; i++) {
    const tx = (i / 12) * 2 - 1;
    const x = tx * 0.61;
    const camber = (1 - tx * tx) * 0.022;
    const planCurveZ = Math.pow(tx, 2) * 0.085;
    spPts.push(new THREE.Vector3(x, camber, planCurveZ));
  }
  const spCurve = new THREE.CatmullRomCurve3(spPts);
  const spGeo = track(new THREE.TubeGeometry(spCurve, 16, 0.017, 6, false));
  spGeo.scale(1, 0.68, 1.85);
  const spMesh = new THREE.Mesh(spGeo, mats.pianoBlack);
  spMesh.position.set(0, 0.986, -2.185);
  spMesh.castShadow = !isSoftwareGl;
  g.add(spMesh);

  // Smoothly lofted rear vertical trunk fascia panel connecting trunk lip down to rear bumper (y = 0.65..0.97)
  const fasciaRows: THREE.Vector3[][] = [];
  for (let i = 0; i <= 4; i++) {
    const ty = i / 4;
    const y = THREE.MathUtils.lerp(0.65, 0.968, ty);
    const bulgeZ = -Math.sin(ty * Math.PI) * 0.035;
    const r: THREE.Vector3[] = [];
    for (let j = 0; j <= 16; j++) {
      const tx = (j / 16) * 2 - 1;
      const hw = THREE.MathUtils.lerp(0.84, 0.72, ty);
      const x = tx * hw;
      const wrapFwd = Math.pow(Math.abs(tx), 2.1) * THREE.MathUtils.lerp(0.32, 0.24, ty);
      r.push(new THREE.Vector3(x, y, -2.23 + bulgeZ + wrapFwd));
    }
    fasciaRows.push(r);
  }
  const fasciaGeo = track(buildLoftedGrid(fasciaRows, true));
  const fasciaMesh = new THREE.Mesh(fasciaGeo, mats.paint);
  fasciaMesh.castShadow = !isSoftwareGl;
  fasciaMesh.receiveShadow = true;
  g.add(fasciaMesh);

  // Slim full-width modern chrome garnish bar + Sawari crest centered proudly above plate
  const barPts = [
    new THREE.Vector3(-0.39, 0.875, -2.248),
    new THREE.Vector3(0, 0.875, -2.275),
    new THREE.Vector3(0.39, 0.875, -2.248),
  ];
  const barGeo = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(barPts), 12, 0.009, 5, false));
  g.add(new THREE.Mesh(barGeo, mats.chrome));

  const emblemGeo = track(new THREE.PlaneGeometry(0.115, 0.08));
  const emblemMesh = new THREE.Mesh(emblemGeo, mats.emblemMat);
  emblemMesh.position.set(0, 0.922, -2.262);
  emblemMesh.rotation.y = Math.PI;
  g.add(emblemMesh);

  // Recessed rear license plate surround & crisp plate on trunk lid center
  const pBackGeo = track(new THREE.BoxGeometry(0.46, 0.132, 0.018));
  const pBack = new THREE.Mesh(pBackGeo, mats.pianoBlack);
  pBack.position.set(0, 0.765, -2.272);
  g.add(pBack);

  const plateGeo = track(new THREE.PlaneGeometry(0.42, 0.102));
  const rPlate = new THREE.Mesh(plateGeo, mats.plateMat);
  rPlate.position.set(0, 0.765, -2.283);
  rPlate.rotation.y = Math.PI;
  g.add(rPlate);

  return g;
}

/** Curved tangent-continuous A/B/C pillars + roof rails + split chrome beltline (door_rr has its own piece!) */
function buildPillars(
  profile: SedanProfile,
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T,
  isSoftwareGl: boolean
): THREE.Group {
  const g = new THREE.Group();

  for (const s of [1, -1] as const) {
    // Continuous smooth swept A-pillar -> roof arch -> C-pillar curve (zero kink!)
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.805, 0.905, 1.00),
      new THREE.Vector3(s * 0.725, 1.13, 0.86),
      new THREE.Vector3(s * 0.645, 1.30, 0.74),
      new THREE.Vector3(s * 0.612, 1.365, 0.56),
      new THREE.Vector3(s * 0.638, 1.425, 0.15),
      new THREE.Vector3(s * 0.642, 1.422, -0.45),
      new THREE.Vector3(s * 0.618, 1.345, -0.96),
      new THREE.Vector3(s * 0.705, 1.15, -1.32),
      new THREE.Vector3(s * 0.765, 1.01, -1.54),
    ]);
    const archGeo = track(new THREE.TubeGeometry(archCurve, 32, 0.036, 7, false));
    const archMesh = new THREE.Mesh(archGeo, mats.paint);
    archMesh.castShadow = !isSoftwareGl;
    g.add(archMesh);

    // Fixed chrome window beltline trim:
    // Left side (+X): continuous across front & rear doors.
    // Right side (-X): front door ONLY (-0.20..+0.96) + rear quarter (-1.46..-1.04);
    // the middle door section is attached directly onto `door_rr` so it swings open cleanly!
    if (s === 1) {
      const beltCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.868, 0.91, 0.96),
        new THREE.Vector3(0.878, 0.932, 0.0),
        new THREE.Vector3(0.872, 0.96, -0.95),
        new THREE.Vector3(0.832, 0.988, -1.46),
      ]);
      const beltGeo = track(new THREE.TubeGeometry(beltCurve, 18, 0.011, 5, false));
      g.add(new THREE.Mesh(beltGeo, mats.chrome));
    } else {
      const frontBelt = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.868, 0.91, 0.96),
        new THREE.Vector3(-0.878, 0.928, 0.35),
        new THREE.Vector3(-0.878, 0.938, -0.19),
      ]);
      g.add(new THREE.Mesh(track(new THREE.TubeGeometry(frontBelt, 10, 0.011, 5, false)), mats.chrome));

      const rearBelt = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.865, 0.962, -1.04),
        new THREE.Vector3(-0.832, 0.988, -1.46),
      ]);
      g.add(new THREE.Mesh(track(new THREE.TubeGeometry(rearBelt, 6, 0.011, 5, false)), mats.chrome));
    }

    // Gloss Piano-Black B-Pillar separating front & rear doors
    const bCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.84, 0.93, -0.18),
      new THREE.Vector3(s * 0.74, 1.18, -0.195),
      new THREE.Vector3(s * 0.642, 1.405, -0.21),
    ]);
    const bGeo = track(new THREE.TubeGeometry(bCurve, 6, 0.032, 6, false));
    const bMesh = new THREE.Mesh(bGeo, mats.pianoBlack);
    bMesh.scale.set(0.65, 1, 1.85);
    g.add(bMesh);

    // Lower B-pillar inner dark jamb column (makes open door entry look solid!)
    const jambGeo = track(new THREE.BoxGeometry(0.08, 0.72, 0.06));
    const jamb = new THREE.Mesh(jambGeo, mats.mattePlastic);
    jamb.position.set(s * 0.81, 0.57, -0.19);
    g.add(jamb);

    // Rear C-pillar inner sill jamb on right side for clean open doorway
    if (s === -1) {
      const rJambGeo = track(new THREE.BoxGeometry(0.09, 0.70, 0.07));
      const rJamb = new THREE.Mesh(rJambGeo, mats.mattePlastic);
      rJamb.position.set(-0.81, 0.58, -1.04);
      g.add(rJamb);
    }

    // Sculpted body-colored triangular C-pillar sail panel
    const cRows = [
      [
        new THREE.Vector3(s * 0.84, 0.96, -1.04),
        new THREE.Vector3(s * 0.80, 0.985, -1.52),
      ],
      [
        new THREE.Vector3(s * 0.72, 1.20, -1.00),
        new THREE.Vector3(s * 0.71, 1.155, -1.32),
      ],
      [
        new THREE.Vector3(s * 0.62, 1.345, -0.96),
        new THREE.Vector3(s * 0.64, 1.325, -1.08),
      ],
    ];
    const cGeo = track(buildLoftedGrid(cRows, s === -1));
    const cMesh = new THREE.Mesh(cGeo, mats.paint);
    cMesh.castShadow = !isSoftwareGl;
    g.add(cMesh);
  }

  // Windshield upper header frame tucked neatly behind roof arch
  const fHeaderGeo = track(new THREE.BoxGeometry(1.16, 0.026, 0.06));
  const fHeader = new THREE.Mesh(fHeaderGeo, mats.mattePlastic);
  fHeader.position.set(0, 1.388, 0.72);
  g.add(fHeader);

  return g;
}

/** Transparent curved laminated front windshield, rear backlight & fixed side glass */
function buildGreenhouseGlass(
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T
): THREE.Group {
  const g = new THREE.Group();

  // Raked curved front windshield spanning cowl cleanly to roof header
  const wsRows: THREE.Vector3[][] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const z = THREE.MathUtils.lerp(1.01, 0.71, t);
    const y = THREE.MathUtils.lerp(0.925, 1.352, t);
    const halfW = THREE.MathUtils.lerp(0.79, 0.60, t);
    const row: THREE.Vector3[] = [];
    for (let j = 0; j <= 10; j++) {
      const tx = (j / 10) * 2 - 1;
      const curveZ = (1 - tx * tx) * 0.06;
      row.push(new THREE.Vector3(tx * halfW, y, z + curveZ));
    }
    wsRows.push(row);
  }
  const wsMesh = new THREE.Mesh(track(buildLoftedGrid(wsRows, false)), mats.glass);
  wsMesh.renderOrder = 3;
  g.add(wsMesh);

  // Fastback curved rear window glass meeting trunk decklid cleanly
  const rwRows: THREE.Vector3[][] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const z = THREE.MathUtils.lerp(-1.52, -1.03, t);
    const y = THREE.MathUtils.lerp(1.03, 1.35, t);
    const halfW = THREE.MathUtils.lerp(0.73, 0.60, t);
    const row: THREE.Vector3[] = [];
    for (let j = 0; j <= 10; j++) {
      const tx = (j / 10) * 2 - 1;
      const curveZ = -(1 - tx * tx) * 0.05;
      row.push(new THREE.Vector3(tx * halfW, y, z + curveZ));
    }
    rwRows.push(row);
  }
  const rwMesh = new THREE.Mesh(track(buildLoftedGrid(rwRows, true)), mats.glassDark);
  rwMesh.renderOrder = 3;
  g.add(rwMesh);

  // High-mounted center LED brake strip (CHMSL) inside top of rear glass
  const chmslGeo = track(new THREE.BoxGeometry(0.42, 0.024, 0.028));
  const chmslMesh = new THREE.Mesh(chmslGeo, mats.brakeLight);
  chmslMesh.position.set(0, 1.315, -1.09);
  g.add(chmslMesh);

  // Fixed front side door windows (both sides)
  for (const s of [1, -1] as const) {
    const fgRows = [
      [
        new THREE.Vector3(s * 0.85, 0.935, -0.17),
        new THREE.Vector3(s * 0.84, 0.92, 0.35),
        new THREE.Vector3(s * 0.81, 0.908, 0.91),
      ],
      [
        new THREE.Vector3(s * 0.642, 1.39, -0.19),
        new THREE.Vector3(s * 0.638, 1.39, 0.28),
        new THREE.Vector3(s * 0.618, 1.34, 0.66),
      ],
    ];
    const fgMesh = new THREE.Mesh(track(buildLoftedGrid(fgRows, s === 1)), mats.glass);
    fgMesh.renderOrder = 3;
    g.add(fgMesh);
  }

  // Rear-left fixed side glass (+X)
  const rlgRows = [
    [
      new THREE.Vector3(0.842, 0.96, -1.02),
      new THREE.Vector3(0.848, 0.945, -0.60),
      new THREE.Vector3(0.848, 0.935, -0.20),
    ],
    [
      new THREE.Vector3(0.625, 1.325, -0.94),
      new THREE.Vector3(0.636, 1.385, -0.56),
      new THREE.Vector3(0.642, 1.39, -0.20),
    ],
  ];
  const rlgMesh = new THREE.Mesh(track(buildLoftedGrid(rlgRows, true)), mats.glassDark);
  rlgMesh.renderOrder = 3;
  g.add(rlgMesh);

  // Dual parked windshield wipers resting along cowl
  for (const offset of [-0.28, 0.16]) {
    const wiperGeo = track(new THREE.BoxGeometry(0.46, 0.016, 0.02));
    const wiper = new THREE.Mesh(wiperGeo, mats.mattePlastic);
    wiper.position.set(offset, 0.942, 1.035);
    wiper.rotation.set(0.55, 0.14, 0.08);
    g.add(wiper);
  }

  return g;
}

/** Smooth sculpted body-color door handle with dark recessed pocket & chrome upper edge */
function buildDoorHandle(
  sideSign: 1 | -1,
  x: number,
  y: number,
  z: number,
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T
): THREE.Group {
  const h = new THREE.Group();
  h.position.set(x, y, z);

  // Subtle recessed dark finger cup flush against panel
  const cupGeo = track(new THREE.CapsuleGeometry(0.022, 0.095, 4, 8));
  cupGeo.rotateX(Math.PI / 2);
  cupGeo.scale(0.32, 0.95, 1);
  const cup = new THREE.Mesh(cupGeo, mats.pianoBlack);
  cup.position.x = -sideSign * 0.002;
  h.add(cup);

  // Sleek rounded pull bar
  const barGeo = track(new THREE.CapsuleGeometry(0.014, 0.135, 4, 8));
  barGeo.rotateX(Math.PI / 2);
  barGeo.scale(0.85, 0.95, 1);
  const bar = new THREE.Mesh(barGeo, mats.paint);
  bar.position.x = sideSign * 0.019;
  h.add(bar);

  // Thin chrome accent blade along upper edge
  const trimGeo = track(new THREE.BoxGeometry(0.008, 0.006, 0.125));
  const trim = new THREE.Mesh(trimGeo, mats.chrome);
  trim.position.set(sideSign * 0.028, 0.006, 0);
  h.add(trim);

  return h;
}

/** Build hinged rear-right passenger door (`door_rr`) with its OWN window, frame, handle & chrome beltline! */
export function buildRearRightDoorPivot(
  profile: SedanProfile,
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T,
  isSoftwareGl: boolean
): THREE.Group {
  const pivotX = -0.865;
  const pivotY = 0.59;
  const pivotZ = -0.20;
  const pivot = new THREE.Group();
  pivot.name = 'door_rr';
  pivot.position.set(pivotX, pivotY, pivotZ);

  // Outer sculpted door sheet metal
  const doorGeo = track(buildSideSectionGeometry(profile, -1.04, -0.20, 8, -1, -0.004, false));
  doorGeo.translate(-pivotX, -pivotY, -pivotZ);
  const doorMesh = new THREE.Mesh(doorGeo, mats.paint);
  doorMesh.castShadow = !isSoftwareGl;
  doorMesh.receiveShadow = true;
  pivot.add(doorMesh);

  // Solid inner dark leather door card trim
  const innerGeo = track(buildSideSectionGeometry(profile, -1.02, -0.22, 4, -1, 0.058, false));
  innerGeo.translate(-pivotX, -pivotY, -pivotZ);
  const innerMat = track(mats.interiorDash.clone());
  innerMat.side = THREE.DoubleSide;
  pivot.add(new THREE.Mesh(innerGeo, innerMat));

  // Vertical edge closure seal so open door has real thickness
  const sealGeo = track(new THREE.BoxGeometry(0.058, 0.72, 0.028));
  const sealMesh = new THREE.Mesh(sealGeo, mats.mattePlastic);
  sealMesh.position.set(0.02, -0.01, -0.835);
  pivot.add(sealMesh);

  // Chrome beltline trim segment attached directly to swinging door!
  const beltCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.878 - pivotX, 0.938 - pivotY, -0.20 - pivotZ),
    new THREE.Vector3(-0.876 - pivotX, 0.950 - pivotY, -0.62 - pivotZ),
    new THREE.Vector3(-0.865 - pivotX, 0.962 - pivotY, -1.04 - pivotZ),
  ]);
  pivot.add(new THREE.Mesh(track(new THREE.TubeGeometry(beltCurve, 8, 0.011, 5, false)), mats.chrome));

  // Rear-right window glass attached to door pivot
  const gRows = [
    [
      new THREE.Vector3(-0.848, 0.935, -0.20),
      new THREE.Vector3(-0.848, 0.945, -0.60),
      new THREE.Vector3(-0.842, 0.96, -1.02),
    ],
    [
      new THREE.Vector3(-0.642, 1.39, -0.20),
      new THREE.Vector3(-0.636, 1.385, -0.56),
      new THREE.Vector3(-0.625, 1.325, -0.94),
    ],
  ];
  const gGeo = track(buildLoftedGrid(gRows, false));
  gGeo.translate(-pivotX, -pivotY, -pivotZ);
  const gMesh = new THREE.Mesh(gGeo, mats.glassDark);
  gMesh.renderOrder = 3;
  pivot.add(gMesh);

  // Upper door window frame
  const frameCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.642 - pivotX, 1.39 - pivotY, -0.20 - pivotZ),
    new THREE.Vector3(-0.636 - pivotX, 1.385 - pivotY, -0.56 - pivotZ),
    new THREE.Vector3(-0.625 - pivotX, 1.325 - pivotY, -0.94 - pivotZ),
    new THREE.Vector3(-0.842 - pivotX, 0.96 - pivotY, -1.02 - pivotZ),
  ]);
  pivot.add(new THREE.Mesh(track(new THREE.TubeGeometry(frameCurve, 12, 0.018, 5, false)), mats.pianoBlack));

  // Door handle positioned flush on door surface curve
  const handleX = -(profile.sideX(-0.80, 0.85) + 0.008);
  pivot.add(buildDoorHandle(-1, handleX - pivotX, 0.855 - pivotY, -0.80 - pivotZ, mats, track));

  return pivot;
}

/** Swept aerodynamic side mirrors with mirror glass & LED turn-signal blade */
function buildSideMirrors(
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T,
  isSoftwareGl: boolean
): THREE.Group {
  const g = new THREE.Group();

  for (const s of [1, -1] as const) {
    const m = new THREE.Group();
    m.position.set(s * 0.868, 0.915, 0.64);

    const baseGeo = track(new THREE.BoxGeometry(0.072, 0.082, 0.13));
    const base = new THREE.Mesh(baseGeo, mats.mattePlastic);
    base.position.set(-s * 0.012, 0.02, 0.02);
    m.add(base);

    const stalkGeo = track(new THREE.BoxGeometry(0.11, 0.036, 0.052));
    const stalk = new THREE.Mesh(stalkGeo, mats.pianoBlack);
    stalk.position.set(s * 0.06, 0.04, 0.0);
    stalk.rotation.z = s * 0.24;
    m.add(stalk);

    const capGeo = track(new THREE.SphereGeometry(0.092, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62));
    capGeo.rotateX(Math.PI / 2);
    capGeo.scale(1.16, 0.66, 1.0);
    const cap = new THREE.Mesh(capGeo, mats.paint);
    cap.position.set(s * 0.145, 0.076, 0.02);
    cap.rotation.y = s * 0.16;
    cap.castShadow = !isSoftwareGl;
    m.add(cap);

    const glassGeo = track(new THREE.PlaneGeometry(0.18, 0.10));
    const glass = new THREE.Mesh(glassGeo, mats.mirrorGlass);
    glass.position.set(s * 0.145, 0.074, -0.025);
    glass.rotation.y = Math.PI + s * 0.16;
    m.add(glass);

    const sigGeo = track(new THREE.BoxGeometry(0.135, 0.012, 0.016));
    const sig = new THREE.Mesh(sigGeo, s > 0 ? mats.indicatorLeft : mats.indicatorRight);
    sig.position.set(s * 0.165, 0.072, 0.062);
    sig.rotation.y = s * 0.2;
    m.add(sig);

    g.add(m);
  }

  return g;
}

/**
 * Seamless curved front bumper meeting hood lip & front fenders cleanly with
 * recessed hexagonal chrome-framed grille, solid dark radiator backing, sleek splitter,
 * angled foglight air curtains & flush license plate.
 */
export function buildFrontBumper(
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T,
  isSoftwareGl: boolean
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'bumper_front';
  g.position.set(0, 0.33, 2.25);

  // Swept curved front fascia running from world y=0.20 (local -0.13) up to world y=0.695 (local +0.365)
  const bRows: THREE.Vector3[][] = [];
  const xSteps = 20;
  const ySteps = 6;
  for (let i = 0; i <= ySteps; i++) {
    const ty = i / ySteps;
    const y = THREE.MathUtils.lerp(-0.13, 0.365, ty);
    // Gentle automotive nose profile: rounded belly at mid-bumper, tucks back cleanly under hood lip at top
    const noseZ = 0.025 + Math.sin(ty * Math.PI * 0.86) * 0.045 - Math.pow(ty, 3) * 0.055;
    const row: THREE.Vector3[] = [];
    for (let j = 0; j <= xSteps; j++) {
      const tx = (j / xSteps) * 2 - 1;
      const hw = THREE.MathUtils.lerp(0.84, 0.88, Math.sin(ty * Math.PI * 0.6));
      const x = tx * hw;
      const wrapBack = Math.pow(Math.abs(tx), 2.15) * 0.44;
      row.push(new THREE.Vector3(x, y, noseZ - wrapBack));
    }
    bRows.push(row);
  }
  const bumperMesh = new THREE.Mesh(track(buildLoftedGrid(bRows, false)), mats.paint);
  bumperMesh.castShadow = !isSoftwareGl;
  bumperMesh.receiveShadow = true;
  g.add(bumperMesh);

  // Compact dark radiator core tucked strictly behind the hexagonal grille (never pokes through bumper corners!)
  const coreGeo = track(new THREE.BoxGeometry(0.88, 0.23, 0.08));
  const core = new THREE.Mesh(coreGeo, mats.wheelLiner);
  core.position.set(0, 0.20, -0.02);
  g.add(core);

  // Flush contoured lower matte-black front aero splitter lip
  const splitRows: THREE.Vector3[][] = [];
  for (let i = 0; i <= 1; i++) {
    const y = i === 0 ? -0.145 : -0.105;
    const row: THREE.Vector3[] = [];
    for (let j = 0; j <= 18; j++) {
      const tx = (j / 18) * 2 - 1;
      const x = tx * 0.84;
      const z = (i === 0 ? 0.058 : 0.032) - Math.pow(Math.abs(tx), 2.15) * 0.42;
      row.push(new THREE.Vector3(x, y, z));
    }
    splitRows.push(row);
  }
  const splitMesh = new THREE.Mesh(track(buildLoftedGrid(splitRows, false)), mats.mattePlastic);
  splitMesh.castShadow = !isSoftwareGl;
  g.add(splitMesh);

  // Hexagonal main grille frame nestled cleanly flush on front nose (y local 0.14..0.34 => world 0.47..0.67)
  const outerShape = new THREE.Shape();
  outerShape.moveTo(-0.40, 0.115);
  outerShape.lineTo(0.40, 0.115);
  outerShape.lineTo(0.46, 0.015);
  outerShape.lineTo(0.36, -0.095);
  outerShape.lineTo(-0.36, -0.095);
  outerShape.lineTo(-0.46, 0.015);
  outerShape.closePath();

  const innerHole = new THREE.Path();
  innerHole.moveTo(-0.378, 0.095);
  innerHole.lineTo(0.378, 0.095);
  innerHole.lineTo(0.432, 0.015);
  innerHole.lineTo(0.338, -0.074);
  innerHole.lineTo(-0.338, -0.074);
  innerHole.lineTo(-0.432, 0.015);
  innerHole.closePath();
  outerShape.holes.push(innerHole);

  const frameGeo = track(
    new THREE.ExtrudeGeometry(outerShape, {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.007,
      bevelSegments: 2,
    })
  );
  const frameMesh = new THREE.Mesh(frameGeo, mats.chrome);
  frameMesh.position.set(0, 0.215, 0.038);
  g.add(frameMesh);

  // Solid dark honeycomb mesh backing filling entire hexagon
  const backShape = new THREE.Shape();
  backShape.moveTo(-0.39, 0.105);
  backShape.lineTo(0.39, 0.105);
  backShape.lineTo(0.445, 0.015);
  backShape.lineTo(0.348, -0.084);
  backShape.lineTo(-0.348, -0.084);
  backShape.lineTo(-0.445, 0.015);
  backShape.closePath();
  const backingMesh = new THREE.Mesh(track(new THREE.ShapeGeometry(backShape)), mats.grilleMesh);
  backingMesh.position.set(0, 0.215, 0.062);
  g.add(backingMesh);

  // 4 sleek horizontal slats
  for (let i = 0; i < 4; i++) {
    const sy = 0.275 - i * 0.042;
    const sw = 0.78 - Math.abs(i - 1.2) * 0.06;
    const slat = new THREE.Mesh(
      track(new THREE.BoxGeometry(sw, 0.012, 0.018)),
      i === 0 ? mats.chrome : mats.darkChrome
    );
    slat.position.set(0, sy, 0.068);
    g.add(slat);
  }

  // Stylized front Sawari crest emblem
  const emblem = new THREE.Mesh(track(new THREE.PlaneGeometry(0.115, 0.08)), mats.emblemMat);
  emblem.position.set(0, 0.245, 0.082);
  g.add(emblem);

  // Lower central cooling intake flush against lower fascia
  const lowerIn = new THREE.Mesh(track(new THREE.BoxGeometry(0.72, 0.072, 0.025)), mats.grilleMesh);
  lowerIn.position.set(0, -0.052, 0.046);
  g.add(lowerIn);

  // Sleek recessed corner air-curtain pockets & LED foglights matching curved bumper tangent
  for (const s of [1, -1] as const) {
    const pocket = new THREE.Mesh(track(new THREE.BoxGeometry(0.19, 0.08, 0.026)), mats.pianoBlack);
    pocket.position.set(s * 0.56, -0.02, -0.095);
    pocket.rotation.y = s * -0.44;
    g.add(pocket);

    const fogGeo = track(new THREE.CylinderGeometry(0.023, 0.023, 0.015, 12));
    fogGeo.rotateX(Math.PI / 2);
    const fog = new THREE.Mesh(fogGeo, s > 0 ? mats.headlightLeft : mats.headlightRight);
    fog.position.set(s * 0.575, -0.02, -0.08);
    fog.rotation.y = s * -0.44;
    g.add(fog);

    const fogTrim = new THREE.Mesh(track(new THREE.TorusGeometry(0.027, 0.005, 6, 14)), mats.chrome);
    fogTrim.position.set(s * 0.578, -0.02, -0.073);
    fogTrim.rotation.y = s * -0.44;
    g.add(fogTrim);
  }

  // Flush front license plate centered cleanly between main & lower grilles
  const pBack = new THREE.Mesh(track(new THREE.BoxGeometry(0.43, 0.116, 0.014)), mats.mattePlastic);
  pBack.position.set(0, 0.052, 0.072);
  g.add(pBack);

  const fPlate = new THREE.Mesh(track(new THREE.PlaneGeometry(0.41, 0.10)), mats.plateMat);
  fPlate.position.set(0, 0.052, 0.081);
  g.add(fPlate);

  return g;
}

/** Proud, swept wraparound LED projector headlights with DRL blades & amber indicators */
export function buildHeadlights(
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T
): THREE.Group {
  const g = new THREE.Group();

  for (const s of [1, -1] as const) {
    const unit = new THREE.Group();
    unit.position.set(s * 0.605, 0.612, 2.095);
    unit.rotation.y = s * 0.36;
    unit.rotation.x = 0.06;

    // Dark recessed housing bucket proud of curved fender corner
    const bucket = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.38, 0.102, 0.105)),
      mats.headlightHousing
    );
    unit.add(bucket);

    // Dual optical LED projectors + chrome rings
    const hlMat = s > 0 ? mats.headlightLeft : mats.headlightRight;
    for (const ox of [-0.085, 0.045]) {
      const barrelGeo = track(new THREE.CylinderGeometry(0.036, 0.036, 0.042, 14));
      barrelGeo.rotateX(Math.PI / 2);
      const barrel = new THREE.Mesh(barrelGeo, hlMat);
      barrel.position.set(s * ox, 0.01, 0.046);
      unit.add(barrel);

      const bezel = new THREE.Mesh(track(new THREE.TorusGeometry(0.038, 0.006, 6, 16)), mats.chrome);
      bezel.position.set(s * ox, 0.01, 0.062);
      unit.add(bezel);
    }

    // Crisp signature lower LED DRL blade
    const drl = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.015, 0.018)), mats.drlFront);
    drl.position.set(0, -0.04, 0.06);
    unit.add(drl);

    // Amber turn signal indicator at outer fender corner
    const ind = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.072, 0.026, 0.02)),
      s > 0 ? mats.indicatorLeft : mats.indicatorRight
    );
    ind.position.set(s * 0.155, 0.024, 0.06);
    unit.add(ind);

    // Sloped clear outer polycarbonate lens cover
    const lens = new THREE.Mesh(track(new THREE.BoxGeometry(0.41, 0.12, 0.016)), mats.headlightLens);
    lens.position.set(0, 0, 0.068);
    lens.renderOrder = 4;
    unit.add(lens);

    g.add(unit);
  }

  return g;
}

/** Seamless curved rear bumper with sculpted gloss-black diffuser, 4 fins & twin oval chrome exhausts */
export function buildRearBumper(
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T,
  isSoftwareGl: boolean
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'bumper_rear';
  g.position.set(0, 0.33, -2.25);

  // Curved lower bumper wrap running from world y=0.22 (local -0.11) up to world y=0.69 (local +0.36)
  const bRows: THREE.Vector3[][] = [];
  for (let i = 0; i <= 5; i++) {
    const ty = i / 5;
    const y = THREE.MathUtils.lerp(-0.11, 0.36, ty);
    const bulge = Math.sin(ty * Math.PI * 0.85) * 0.045;
    const row: THREE.Vector3[] = [];
    for (let j = 0; j <= 20; j++) {
      const tx = (j / 20) * 2 - 1;
      const hw = THREE.MathUtils.lerp(0.84, 0.87, Math.sin(ty * Math.PI * 0.55));
      const x = tx * hw;
      const wrapFwd = Math.pow(Math.abs(tx), 2.15) * 0.44;
      row.push(new THREE.Vector3(x, y, -0.02 - bulge + wrapFwd));
    }
    bRows.push(row);
  }
  const bumperMesh = new THREE.Mesh(track(buildLoftedGrid(bRows, true)), mats.paint);
  bumperMesh.castShadow = !isSoftwareGl;
  bumperMesh.receiveShadow = true;
  g.add(bumperMesh);

  // Curved gloss-black aerodynamic diffuser valence hugged flush along bottom center
  const diffRows: THREE.Vector3[][] = [];
  for (let i = 0; i <= 1; i++) {
    const y = i === 0 ? -0.115 : 0.015;
    const r: THREE.Vector3[] = [];
    for (let j = 0; j <= 12; j++) {
      const tx = (j / 12) * 2 - 1;
      const x = tx * 0.68;
      const wrapFwd = Math.pow(Math.abs(tx), 2.15) * 0.16;
      r.push(new THREE.Vector3(x, y, -0.042 + wrapFwd));
    }
    diffRows.push(r);
  }
  const diffMesh = new THREE.Mesh(track(buildLoftedGrid(diffRows, true)), mats.pianoBlack);
  diffMesh.castShadow = !isSoftwareGl;
  g.add(diffMesh);

  // 4 subtle vertical diffuser strakes/fins
  for (const fx of [-0.30, -0.10, 0.10, 0.30]) {
    const fin = new THREE.Mesh(track(new THREE.BoxGeometry(0.022, 0.11, 0.048)), mats.mattePlastic);
    fin.position.set(fx, -0.055, -0.06);
    g.add(fin);
  }

  // Twin beveled oval chrome exhaust tips with dark hollow bores
  for (const s of [1, -1] as const) {
    const tipGeo = track(new THREE.CylinderGeometry(0.04, 0.044, 0.12, 16, 1, true));
    tipGeo.rotateX(Math.PI / 2);
    tipGeo.scale(1.32, 0.78, 1);
    const tip = new THREE.Mesh(tipGeo, mats.chrome);
    tip.position.set(s * 0.50, -0.052, 0.015);
    g.add(tip);

    const boreGeo = track(new THREE.CircleGeometry(0.036, 14));
    boreGeo.rotateY(Math.PI);
    boreGeo.scale(1.3, 0.76, 1);
    const bore = new THREE.Mesh(boreGeo, mats.wheelLiner);
    bore.position.set(s * 0.50, -0.052, -0.025);
    g.add(bore);

    // Slim horizontal red lower bumper reflector strip hugged flush onto curved bumper corner
    const ref = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.02, 0.016)), mats.reflectorRed);
    ref.position.set(s * 0.60, 0.095, 0.105);
    ref.rotation.y = s * -0.44;
    g.add(ref);
  }

  return g;
}

/** Proud, unmistakable wraparound 3D LED taillight bars (tail, brake, reverse & indicator optics) */
export function buildTaillights(
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T
): THREE.Group {
  const g = new THREE.Group();

  for (const s of [1, -1] as const) {
    const unit = new THREE.Group();
    unit.position.set(s * 0.495, 0.848, -2.185);
    unit.rotation.y = -s * 0.22;

    // Dark recessed interior housing sitting flush inside rear trunk & quarter curve
    const housing = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.42, 0.10, 0.088)),
      mats.headlightHousing
    );
    unit.add(housing);

    // Signature glowing red upper LED taillight guide bar
    const tailBar = new THREE.Mesh(track(new THREE.BoxGeometry(0.39, 0.022, 0.02)), mats.taillight);
    tailBar.position.set(0, 0.026, -0.044);
    unit.add(tailBar);

    // Bright dedicated outer brake light cluster
    const brakeBar = new THREE.Mesh(track(new THREE.BoxGeometry(0.23, 0.035, 0.02)), mats.brakeLight);
    brakeBar.position.set(s * 0.075, -0.008, -0.044);
    unit.add(brakeBar);

    // Crisp white LED reverse light block
    const revBar = new THREE.Mesh(track(new THREE.BoxGeometry(0.098, 0.026, 0.02)), mats.reverseLight);
    revBar.position.set(-s * 0.122, -0.012, -0.044);
    unit.add(revBar);

    // Amber turn signal strip along lower edge
    const indBar = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.16, 0.017, 0.02)),
      s > 0 ? mats.indicatorLeft : mats.indicatorRight
    );
    indBar.position.set(s * 0.108, -0.038, -0.044);
    unit.add(indBar);

    // Ruby clear outer polycarbonate lens cover
    const lens = new THREE.Mesh(track(new THREE.BoxGeometry(0.43, 0.108, 0.016)), mats.taillightLens);
    lens.position.set(0, 0, -0.054);
    lens.renderOrder = 4;
    unit.add(lens);

    g.add(unit);
  }

  return g;
}

/**
 * Realistic multi-part wheel:
 * - LatheGeometry rounded tire with directional tread texture
 * - 10-spoke (5 twin-spoke) diamond-cut alloy rim
 * - Spinning ventilated cross-drilled steel brake rotor
 * - Non-spinning red multi-piston brake caliper attached to steerPivot
 */
export function buildRealisticWheel(
  radius: number,
  width: number,
  isLeft: boolean,
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T,
  isSoftwareGl: boolean
): { steerPivot: THREE.Group; spinMesh: THREE.Group } {
  const steerPivot = new THREE.Group();
  const spinMesh = new THREE.Group();
  steerPivot.add(spinMesh);

  const rimR = radius * 0.68;
  const hw = width * 0.5;
  const sideSign = isLeft ? 1 : -1;

  const profilePts = [
    new THREE.Vector2(rimR - 0.005, -hw * 0.90),
    new THREE.Vector2(rimR + 0.032, -hw * 0.99),
    new THREE.Vector2(radius - 0.038, -hw * 1.03),
    new THREE.Vector2(radius - 0.012, -hw * 0.92),
    new THREE.Vector2(radius, -hw * 0.72),
    new THREE.Vector2(radius, 0),
    new THREE.Vector2(radius, hw * 0.72),
    new THREE.Vector2(radius - 0.012, hw * 0.92),
    new THREE.Vector2(radius - 0.038, hw * 1.03),
    new THREE.Vector2(rimR + 0.032, hw * 0.99),
    new THREE.Vector2(rimR - 0.005, hw * 0.90),
  ];
  const tireGeo = track(new THREE.LatheGeometry(profilePts, 28));
  tireGeo.rotateZ(Math.PI / 2);
  const tireMesh = new THREE.Mesh(tireGeo, mats.tireRubber);
  tireMesh.castShadow = !isSoftwareGl;
  tireMesh.receiveShadow = true;
  spinMesh.add(tireMesh);

  const barrelGeo = track(new THREE.CylinderGeometry(rimR, rimR, width * 0.92, 24, 1, true));
  barrelGeo.rotateZ(Math.PI / 2);
  spinMesh.add(new THREE.Mesh(barrelGeo, mats.darkChrome));

  const lipGeo = track(new THREE.TorusGeometry(rimR - 0.006, 0.016, 8, 28));
  lipGeo.rotateY(Math.PI / 2);
  const lipMesh = new THREE.Mesh(lipGeo, mats.alloyRim);
  lipMesh.position.x = sideSign * (hw * 0.84);
  spinMesh.add(lipMesh);

  const spokeShape = new THREE.Shape();
  spokeShape.moveTo(-0.012, 0.052);
  spokeShape.lineTo(0.012, 0.052);
  spokeShape.lineTo(0.020, rimR - 0.016);
  spokeShape.lineTo(-0.016, rimR - 0.016);
  spokeShape.closePath();

  const spokeGeo = track(
    new THREE.ExtrudeGeometry(spokeShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.004,
      bevelSegments: 1,
    })
  );
  spokeGeo.rotateY(sideSign > 0 ? Math.PI / 2 : -Math.PI / 2);

  const hubFaceX = sideSign * (hw * 0.66);
  for (let i = 0; i < 5; i++) {
    const baseAngle = (i / 5) * Math.PI * 2;
    for (const sOff of [-0.14, 0.14]) {
      const spoke = new THREE.Mesh(spokeGeo, mats.alloyRim);
      spoke.position.x = hubFaceX;
      spoke.rotation.x = baseAngle + sOff;
      spoke.castShadow = !isSoftwareGl;
      spinMesh.add(spoke);
    }
  }

  const hubGeo = track(new THREE.CylinderGeometry(0.068, 0.078, 0.05, 16));
  hubGeo.rotateZ(Math.PI / 2);
  const hubMesh = new THREE.Mesh(hubGeo, mats.alloyRim);
  hubMesh.position.x = sideSign * (hw * 0.62);
  spinMesh.add(hubMesh);

  const capGeo = track(new THREE.CylinderGeometry(0.032, 0.032, 0.058, 12));
  capGeo.rotateZ(Math.PI / 2);
  const capMesh = new THREE.Mesh(capGeo, mats.pianoBlack);
  capMesh.position.x = sideSign * (hw * 0.66);
  spinMesh.add(capMesh);

  const lugGeo = track(new THREE.CylinderGeometry(0.01, 0.01, 0.028, 6));
  lugGeo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const lug = new THREE.Mesh(lugGeo, mats.chrome);
    lug.position.set(sideSign * (hw * 0.72), Math.cos(a) * 0.048, Math.sin(a) * 0.048);
    spinMesh.add(lug);
  }

  const rotorGeo = track(new THREE.CylinderGeometry(rimR * 0.76, rimR * 0.76, 0.024, 20));
  rotorGeo.rotateZ(Math.PI / 2);
  const rotorMesh = new THREE.Mesh(rotorGeo, mats.brakeRotor);
  rotorMesh.position.x = sideSign * (hw * 0.24);
  spinMesh.add(rotorMesh);

  const caliper = new THREE.Mesh(track(new THREE.BoxGeometry(0.068, 0.14, 0.088)), mats.brakeCaliper);
  caliper.position.set(sideSign * (hw * 0.26), 0.03, -rimR * 0.56);
  steerPivot.add(caliper);

  return { steerPivot, spinMesh };
}

/** Detailed interior cabin visible through transparent laminated glass (zero wheel/cluster clipping!) */
export function buildInteriorCabin(
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T
): { group: THREE.Group; steeringWheelPivot: THREE.Group } {
  const g = new THREE.Group();

  const floor = new THREE.Mesh(track(new THREE.BoxGeometry(1.52, 0.06, 2.35)), mats.interiorCarpet);
  floor.position.set(0, 0.26, -0.18);
  g.add(floor);

  const shelf = new THREE.Mesh(track(new THREE.BoxGeometry(1.44, 0.18, 0.58)), mats.interiorCarpet);
  shelf.position.set(0, 0.90, -1.36);
  g.add(shelf);

  // Center console & leather armrest
  const consoleMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.34, 1.46)), mats.interiorDash);
  consoleMesh.position.set(0, 0.44, 0.10);
  g.add(consoleMesh);

  const armrest = new THREE.Mesh(track(new THREE.BoxGeometry(0.26, 0.09, 0.48)), mats.interiorSeat);
  armrest.position.set(0, 0.65, -0.16);
  g.add(armrest);

  // Gear shifter
  const shiftBootGeo = track(new THREE.CylinderGeometry(0.024, 0.046, 0.08, 10));
  const shiftBoot = new THREE.Mesh(shiftBootGeo, mats.steeringLeather);
  shiftBoot.position.set(0, 0.64, 0.36);
  g.add(shiftBoot);
  const shiftKnob = new THREE.Mesh(track(new THREE.SphereGeometry(0.032, 10, 8)), mats.chrome);
  shiftKnob.position.set(0, 0.70, 0.35);
  g.add(shiftKnob);

  // Dashboard shifted forward to z = 0.84 so steering wheel sits clearly behind digital cluster
  const dashBase = new THREE.Mesh(track(new THREE.BoxGeometry(1.54, 0.36, 0.44)), mats.interiorDash);
  dashBase.position.set(0, 0.76, 0.84);
  g.add(dashBase);

  const dashTrim = new THREE.Mesh(track(new THREE.BoxGeometry(1.48, 0.024, 0.036)), mats.interiorTrim);
  dashTrim.position.set(0, 0.80, 0.618);
  g.add(dashTrim);

  // Digital gauge cluster hood + glowing cluster & GPS screen cleanly unobstructed above wheel rim
  const hood = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.12, 0.22)), mats.interiorDash);
  hood.position.set(0.36, 1.005, 0.74);
  g.add(hood);

  const screenMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(0.76, 0.16)), mats.interiorScreen);
  screenMesh.position.set(0.16, 0.945, 0.612);
  screenMesh.rotation.y = Math.PI;
  screenMesh.rotation.x = 0.06;
  g.add(screenMesh);

  // Rearview mirror
  const mirrorStemGeo = track(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6));
  const mirrorStem = new THREE.Mesh(mirrorStemGeo, mats.mattePlastic);
  mirrorStem.position.set(0, 1.31, 0.64);
  g.add(mirrorStem);
  const rv = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.054, 0.026)), mats.mattePlastic);
  rv.position.set(0, 1.25, 0.62);
  g.add(rv);

  // Steering column + 3-spoke leather steering wheel cleanly spaced below gauges
  const colGeo = track(new THREE.CylinderGeometry(0.03, 0.034, 0.26, 10));
  colGeo.rotateX(Math.PI / 2 - 0.34);
  const col = new THREE.Mesh(colGeo, mats.mattePlastic);
  col.position.set(0.36, 0.77, 0.56);
  g.add(col);

  const steeringWheelPivot = new THREE.Group();
  steeringWheelPivot.name = 'steering_wheel';
  steeringWheelPivot.position.set(0.36, 0.77, 0.41);
  steeringWheelPivot.rotation.x = 0.34;

  const rim = new THREE.Mesh(track(new THREE.TorusGeometry(0.155, 0.02, 10, 24)), mats.steeringLeather);
  steeringWheelPivot.add(rim);

  const bossGeo = track(new THREE.CylinderGeometry(0.054, 0.048, 0.036, 14));
  bossGeo.rotateX(Math.PI / 2);
  steeringWheelPivot.add(new THREE.Mesh(bossGeo, mats.interiorDash));

  for (const ang of [Math.PI * 0.5, -Math.PI * 0.16, Math.PI * 1.16]) {
    const sp = new THREE.Mesh(track(new THREE.BoxGeometry(0.13, 0.024, 0.02)), mats.interiorTrim);
    sp.position.set(Math.cos(ang) * 0.078, Math.sin(ang) * 0.078, 0);
    sp.rotation.z = ang;
    steeringWheelPivot.add(sp);
  }
  g.add(steeringWheelPivot);

  // Front bucket seats
  for (const sx of [0.36, -0.36]) {
    const seat = new THREE.Group();
    seat.position.set(sx, 0.35, 0.08);
    seat.add(new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.11, 0.48)), mats.interiorSeat));
    for (const bx of [-0.21, 0.21]) {
      const bol = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.14, 0.46)), mats.interiorDash);
      bol.position.set(bx, 0.03, 0);
      seat.add(bol);
    }
    const back = new THREE.Mesh(track(new THREE.BoxGeometry(0.44, 0.56, 0.11)), mats.interiorSeat);
    back.position.set(0, 0.32, -0.22);
    back.rotation.x = -0.2;
    seat.add(back);
    const hr = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.16, 0.095)), mats.interiorDash);
    hr.position.set(0, 0.68, -0.29);
    hr.rotation.x = -0.14;
    seat.add(hr);
    g.add(seat);
  }

  // Rear bench seat + 3 headrests
  const rbCushion = new THREE.Mesh(track(new THREE.BoxGeometry(1.38, 0.13, 0.48)), mats.interiorSeat);
  rbCushion.position.set(0, 0.38, -0.78);
  g.add(rbCushion);
  const rbBack = new THREE.Mesh(track(new THREE.BoxGeometry(1.38, 0.52, 0.13)), mats.interiorSeat);
  rbBack.position.set(0, 0.66, -1.04);
  rbBack.rotation.x = -0.22;
  g.add(rbBack);
  for (const hx of [-0.42, 0, 0.42]) {
    const hr = new THREE.Mesh(track(new THREE.BoxGeometry(0.21, 0.14, 0.09)), mats.interiorDash);
    hr.position.set(hx, 0.96, -1.10);
    g.add(hr);
  }

  return { group: g, steeringWheelPivot };
}

/** Build sleek aerodynamic TAXI roof beacon sign */
export function buildTaxiRoofSign(
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T,
  isSoftwareGl: boolean
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'taxi_sign_group';
  g.position.set(0, 1.462, -0.06);

  const base = new THREE.Mesh(track(new THREE.BoxGeometry(0.56, 0.026, 0.24)), mats.taxiHousing);
  base.castShadow = !isSoftwareGl;
  g.add(base);

  const signBody = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.48, 0.132, 0.18)),
    [
      mats.taxiHousing,
      mats.taxiHousing,
      mats.taxiHousing,
      mats.taxiHousing,
      mats.taxiSign,
      mats.taxiSign,
    ]
  );
  signBody.position.y = 0.074;
  signBody.castShadow = !isSoftwareGl;
  g.add(signBody);

  return g;
}

/** Complete assembled body shell: sides, arches, shoulders, underbody, hood, roof, trunk, pillars, glass & door_rr */
export function buildSedanBodyShell(
  profile: SedanProfile,
  mats: SedanMaterialPalette,
  track: <T extends { dispose: () => void }>(item: T) => T,
  isSoftwareGl: boolean
): {
  bodyHull: THREE.Mesh;
  leftSideGroup: THREE.Group;
  rightSideGroup: THREE.Group;
  rearRightDoorPivot: THREE.Group;
  hoodMesh: THREE.Mesh;
  roofGroup: THREE.Group;
  detailGroup: THREE.Group;
} {
  const panMesh = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.52, 0.12, profile.halfL * 1.82)),
    mats.wheelLiner
  );
  panMesh.position.set(0, 0.22, 0);

  const leftSideGroup = new THREE.Group();
  leftSideGroup.name = 'left_side';
  const rightSideGroup = new THREE.Group();
  rightSideGroup.name = 'right_side';

  // Left side (+X): continuous sculpted flank (-2.12 .. +2.10 stops neatly behind bumpers!)
  const bodyHull = new THREE.Mesh(
    track(buildSideSectionGeometry(profile, -2.12, 2.10, 34, 1, 0, true)),
    mats.paint
  );
  bodyHull.name = 'body_hull';
  bodyHull.castShadow = !isSoftwareGl;
  bodyHull.receiveShadow = true;

  // Right side (-X): front fender/door (-0.20 .. +2.10) + rear quarter (-2.12 .. -1.04)
  const rightFrontMesh = new THREE.Mesh(
    track(buildSideSectionGeometry(profile, -0.20, 2.10, 20, -1, 0, true)),
    mats.paint
  );
  rightFrontMesh.castShadow = !isSoftwareGl;
  rightFrontMesh.receiveShadow = true;
  rightSideGroup.add(rightFrontMesh);

  const rightRearMesh = new THREE.Mesh(
    track(buildSideSectionGeometry(profile, -2.12, -1.04, 12, -1, 0, true)),
    mats.paint
  );
  rightRearMesh.castShadow = !isSoftwareGl;
  rightRearMesh.receiveShadow = true;
  rightSideGroup.add(rightRearMesh);

  for (const s of [1, -1] as const) {
    const targetGroup = s === 1 ? leftSideGroup : rightSideGroup;

    // Front fender shoulder curving flush to hood edge (0.94 .. 2.10)
    const fsMesh = new THREE.Mesh(
      track(
        buildShoulderRoll(
          profile,
          0.94,
          2.10,
          12,
          s,
          (z) => profile.hoodHalfW(z),
          (z) => profile.hoodY(z) + 0.004
        )
      ),
      mats.paint
    );
    fsMesh.castShadow = !isSoftwareGl;
    fsMesh.receiveShadow = true;
    targetGroup.add(fsMesh);

    // Rear quarter haunch curving flush to trunk decklid edge (-2.12 .. -1.50)
    const rsMesh = new THREE.Mesh(
      track(
        buildShoulderRoll(
          profile,
          -2.12,
          -1.50,
          8,
          s,
          (z) => profile.trunkHalfW(z),
          (z) => profile.trunkY(z) + 0.004
        )
      ),
      mats.paint
    );
    rsMesh.castShadow = !isSoftwareGl;
    rsMesh.receiveShadow = true;
    targetGroup.add(rsMesh);

    // Wheel-arch liners & subtle flared lips
    targetGroup.add(
      buildWheelArchAssembly(profile, profile.frontAxleZ, s, mats, track, isSoftwareGl),
      buildWheelArchAssembly(profile, profile.rearAxleZ, s, mats, track, isSoftwareGl)
    );

    // Clean lower matte-black aerodynamic side skirt blade
    const skirt = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.044, 1.84)), mats.mattePlastic);
    skirt.position.set(s * 0.862, 0.19, 0.0);
    targetGroup.add(skirt);

    // Ultra-subtle flush door panel gap lines conforming to exact flank contour
    for (const seamZ of [0.74, -0.19, -1.04]) {
      const seamPts: THREE.Vector3[] = [];
      const yB = profile.rockerY(seamZ) + 0.02;
      const yT = profile.beltY(seamZ) - 0.015;
      for (let k = 0; k <= 5; k++) {
        const y = THREE.MathUtils.lerp(yB, yT, k / 5);
        const normH = (y - profile.rockerY(seamZ)) / Math.max(0.001, profile.beltY(seamZ) - profile.rockerY(seamZ));
        const x = s * (profile.sideX(seamZ, normH) + 0.005);
        seamPts.push(new THREE.Vector3(x, y, seamZ));
      }
      const seamGeo = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seamPts), 6, 0.0035, 4, false));
      targetGroup.add(new THREE.Mesh(seamGeo, mats.pianoBlack));
    }
  }

  // Windshield cowl base sealing hood rear edge cleanly to windshield bottom
  const cowl = new THREE.Mesh(track(new THREE.BoxGeometry(1.60, 0.07, 0.18)), mats.mattePlastic);
  cowl.position.set(0, 0.905, 0.98);
  rightSideGroup.add(cowl);

  // Micro-detail LOD group (door handles + fuel filler cap) hidden beyond 28m
  const detailGroup = new THREE.Group();
  const hX1 = profile.sideX(0.06, 0.84) + 0.008;
  const hX2 = profile.sideX(-0.80, 0.85) + 0.008;
  detailGroup.add(buildDoorHandle(1, hX1, 0.835, 0.06, mats, track));
  detailGroup.add(buildDoorHandle(1, hX2, 0.855, -0.80, mats, track));
  detailGroup.add(buildDoorHandle(-1, -hX1, 0.835, 0.06, mats, track));

  const fuelGeo = track(new THREE.RingGeometry(0.052, 0.058, 16));
  fuelGeo.rotateY(Math.PI / 2);
  const fuelCap = new THREE.Mesh(fuelGeo, mats.pianoBlack);
  fuelCap.position.set(profile.sideX(-1.52, 0.78) + 0.008, 0.81, -1.52);
  detailGroup.add(fuelCap);

  const hoodMesh = buildSculptedHood(profile, mats, track, isSoftwareGl);
  const roofGroup = buildSculptedRoof(profile, mats, track, isSoftwareGl);
  const trunkGroup = buildSculptedTrunk(profile, mats, track, isSoftwareGl);
  const pillarsGroup = buildPillars(profile, mats, track, isSoftwareGl);
  const glassGroup = buildGreenhouseGlass(mats, track);
  const mirrorsGroup = buildSideMirrors(mats, track, isSoftwareGl);
  const rearRightDoorPivot = buildRearRightDoorPivot(profile, mats, track, isSoftwareGl);

  leftSideGroup.add(bodyHull);
  rightSideGroup.add(rearRightDoorPivot, panMesh, trunkGroup, pillarsGroup, glassGroup, mirrorsGroup);

  return {
    bodyHull,
    leftSideGroup,
    rightSideGroup,
    rearRightDoorPivot,
    hoodMesh,
    roofGroup,
    detailGroup,
  };
}
