import * as THREE from 'three';
import { createLicensePlateTexture } from '../textures';

export interface SedanMaterialPalette {
  paint: THREE.MeshPhysicalMaterial;
  glass: THREE.MeshPhysicalMaterial;
  glassDark: THREE.MeshPhysicalMaterial;
  pianoBlack: THREE.MeshPhysicalMaterial;
  chrome: THREE.MeshStandardMaterial;
  darkChrome: THREE.MeshStandardMaterial;
  mattePlastic: THREE.MeshStandardMaterial;
  wheelLiner: THREE.MeshStandardMaterial;
  tireRubber: THREE.MeshStandardMaterial;
  alloyRim: THREE.MeshStandardMaterial;
  brakeRotor: THREE.MeshStandardMaterial;
  brakeCaliper: THREE.MeshStandardMaterial;
  headlightHousing: THREE.MeshStandardMaterial;
  headlightLens: THREE.MeshPhysicalMaterial;
  headlightLeft: THREE.MeshStandardMaterial;
  headlightRight: THREE.MeshStandardMaterial;
  drlFront: THREE.MeshStandardMaterial;
  taillightLens: THREE.MeshPhysicalMaterial;
  taillight: THREE.MeshStandardMaterial;
  brakeLight: THREE.MeshStandardMaterial;
  reverseLight: THREE.MeshStandardMaterial;
  indicatorLeft: THREE.MeshStandardMaterial;
  indicatorRight: THREE.MeshStandardMaterial;
  reflectorRed: THREE.MeshStandardMaterial;
  mirrorGlass: THREE.MeshStandardMaterial;
  grilleMesh: THREE.MeshStandardMaterial;
  interiorDash: THREE.MeshStandardMaterial;
  interiorSeat: THREE.MeshStandardMaterial;
  interiorTrim: THREE.MeshStandardMaterial;
  interiorScreen: THREE.MeshStandardMaterial;
  interiorCarpet: THREE.MeshStandardMaterial;
  steeringLeather: THREE.MeshStandardMaterial;
  taxiSign: THREE.MeshStandardMaterial;
  taxiHousing: THREE.MeshStandardMaterial;
  plateMat: THREE.MeshStandardMaterial;
  emblemMat: THREE.MeshStandardMaterial;
  stripeMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function createMetallicFlakeBump(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  let seed = 9187;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const v = 114 + (seed % 28);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

function createTireTextures(): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;
  const cA = document.createElement('canvas');
  cA.width = w;
  cA.height = h;
  const ctxA = cA.getContext('2d')!;
  ctxA.fillStyle = '#1b1d22';
  ctxA.fillRect(0, 0, w, h);

  const cB = document.createElement('canvas');
  cB.width = w;
  cB.height = h;
  const ctxB = cB.getContext('2d')!;
  ctxB.fillStyle = '#808080';
  ctxB.fillRect(0, 0, w, h);

  // Subtle sidewall grain bands near edges + raised tread blocks in center
  ctxA.fillStyle = '#101216';
  ctxA.fillRect(0, 56, w, 14);
  ctxA.fillRect(0, 121, w, 14);
  ctxA.fillRect(0, 186, w, 14);

  ctxB.fillStyle = '#202020';
  ctxB.fillRect(0, 56, w, 14);
  ctxB.fillRect(0, 121, w, 14);
  ctxB.fillRect(0, 186, w, 14);

  // Directional sipes & tread blocks
  for (let x = 0; x < w; x += 24) {
    // Outer shoulder blocks
    ctxA.fillStyle = '#24272e';
    ctxB.fillStyle = '#d8d8d8';
    ctxA.fillRect(x + 2, 16, 18, 36);
    ctxB.fillRect(x + 2, 16, 18, 36);
    ctxA.fillRect(x + 6, 204, 18, 36);
    ctxB.fillRect(x + 6, 204, 18, 36);

    // Center angled blocks
    ctxA.beginPath();
    ctxA.moveTo(x + 4, 74);
    ctxA.lineTo(x + 19, 74);
    ctxA.lineTo(x + 13, 117);
    ctxA.lineTo(x - 2, 117);
    ctxA.closePath();
    ctxA.fill();

    ctxB.beginPath();
    ctxB.moveTo(x + 4, 74);
    ctxB.lineTo(x + 19, 74);
    ctxB.lineTo(x + 13, 117);
    ctxB.lineTo(x - 2, 117);
    ctxB.closePath();
    ctxB.fill();

    ctxA.beginPath();
    ctxA.moveTo(x + 6, 139);
    ctxA.lineTo(x + 21, 139);
    ctxA.lineTo(x + 27, 182);
    ctxA.lineTo(x + 12, 182);
    ctxA.closePath();
    ctxA.fill();

    ctxB.beginPath();
    ctxB.moveTo(x + 6, 139);
    ctxB.lineTo(x + 21, 139);
    ctxB.lineTo(x + 27, 182);
    ctxB.lineTo(x + 12, 182);
    ctxB.closePath();
    ctxB.fill();
  }

  const albedo = new THREE.CanvasTexture(cA);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.ClampToEdgeWrapping;
  albedo.repeat.set(4, 1);

  const bump = new THREE.CanvasTexture(cB);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.ClampToEdgeWrapping;
  bump.repeat.set(4, 1);

  return { albedo, bump };
}

function createBrakeRotorTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#333740';
  ctx.fillRect(0, 0, size, size);

  // Swept metallic friction band
  const grad = ctx.createRadialGradient(cx, cy, 42, cx, cy, 122);
  grad.addColorStop(0, '#2a2e35');
  grad.addColorStop(0.28, '#9ca3af');
  grad.addColorStop(0.6, '#b8bec7');
  grad.addColorStop(0.85, '#8c94a0');
  grad.addColorStop(1, '#3b4049');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 124, 0, Math.PI * 2);
  ctx.fill();

  // Concentric wear rings
  ctx.strokeStyle = 'rgba(20,24,30,0.22)';
  ctx.lineWidth = 1.5;
  for (let r = 60; r <= 114; r += 6) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Cross-drilled cooling holes
  ctx.fillStyle = '#14171c';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    for (let j = 0; j < 3; j++) {
      const r = 68 + j * 18;
      const aOff = a + j * 0.12;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(aOff) * r, cy + Math.sin(aOff) * r, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGrilleMeshTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#252a34';
  ctx.lineWidth = 3;
  const stepX = 16;
  const stepY = 14;
  for (let row = -1; row < 12; row++) {
    for (let col = -1; col < 10; col++) {
      const cx = col * stepX + (row % 2 ? stepX * 0.5 : 0);
      const cy = row * stepY;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        const px = cx + Math.cos(a) * 7.2;
        const py = cy + Math.sin(a) * 6.5;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 2);
  return tex;
}

function createInteriorScreenTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#060a14';
  ctx.fillRect(0, 0, 512, 128);

  // Left: Tachometer + Speedometer digital cluster
  for (const [cx, label, val, color] of [
    [92, 'RPM', '2.1', '#f59e0b'],
    [206, 'KM/H', '0', '#38bdf8'],
  ] as const) {
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, 66, 40, Math.PI * 0.75, Math.PI * 2.25);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, 66, 40, Math.PI * 0.75, Math.PI * 1.45);
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 24px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(val, cx, 72);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(label, cx, 92);
  }

  // Right: Infotainment GPS preview
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(284, 14, 212, 100);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.strokeRect(284, 14, 212, 100);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 3;
  for (let x = 310; x < 485; x += 38) {
    ctx.beginPath();
    ctx.moveTo(x, 16);
    ctx.lineTo(x, 112);
    ctx.stroke();
  }
  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(320, 96);
  ctx.lineTo(395, 96);
  ctx.lineTo(395, 42);
  ctx.lineTo(465, 42);
  ctx.stroke();
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(395, 96, 6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTaxiRoofTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TAXI', 128, 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createEmblemTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.ellipse(64, 64, 54, 38, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#e5e7eb';
  ctx.lineWidth = 8;
  ctx.stroke();

  // Stylized geometric winged S/crest
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.moveTo(30, 62);
  ctx.lineTo(64, 38);
  ctx.lineTo(98, 62);
  ctx.lineTo(64, 88);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(64, 63, 12, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLeatherGrainBump(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  let s = 4211;
  for (let i = 0; i < img.data.length; i += 4) {
    s = (s * 48271) % 2147483647;
    const v = 105 + (s % 46);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

function createTaxiStripeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 64);

  // Clean subtle dual-row modern checker strip
  const sq = 32;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 16; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#0f172a' : '#fef08a';
      ctx.fillRect(c * sq, r * sq, sq, sq);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createSedanMaterials(
  paintHex: string,
  plateText: string,
  isSoftwareGl: boolean
): SedanMaterialPalette {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const flakeBump = track(createMetallicFlakeBump());
  const tireTex = createTireTextures();
  track(tireTex.albedo);
  track(tireTex.bump);
  const rotorTex = track(createBrakeRotorTexture());
  const grilleTex = track(createGrilleMeshTexture());
  const screenTex = track(createInteriorScreenTexture());
  const taxiTex = track(createTaxiRoofTexture());
  const emblemTex = track(createEmblemTexture());
  const leatherBump = track(createLeatherGrainBump());
  const plateTex = track(createLicensePlateTexture(plateText, '#f8fafc'));
  const stripeTex = track(createTaxiStripeTexture());

  const paint = track(
    new THREE.MeshPhysicalMaterial({
      name: 'paint_body',
      color: paintHex,
      metalness: 0.56,
      roughness: 0.24,
      bumpMap: flakeBump,
      bumpScale: 0.0025,
      clearcoat: isSoftwareGl ? 0.55 : 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.45,
    })
  );

  // Transparent laminated auto glass so interior dashboard, seats & steering wheel show clearly!
  const glass = track(
    new THREE.MeshPhysicalMaterial({
      name: 'glass_tinted',
      color: 0x162433,
      metalness: 0.14,
      roughness: 0.04,
      clearcoat: isSoftwareGl ? 0.5 : 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMapIntensity: 1.9,
    })
  );

  const glassDark = track(
    new THREE.MeshPhysicalMaterial({
      name: 'glass_rear_tint',
      color: 0x0d1520,
      metalness: 0.16,
      roughness: 0.05,
      clearcoat: isSoftwareGl ? 0.45 : 1.0,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMapIntensity: 1.75,
    })
  );

  const pianoBlack = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0b0f16,
      metalness: 0.22,
      roughness: 0.12,
      clearcoat: isSoftwareGl ? 0.4 : 0.92,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.2,
    })
  );

  const chrome = track(
    new THREE.MeshStandardMaterial({
      color: 0xe5e9f0,
      metalness: 0.94,
      roughness: 0.14,
      envMapIntensity: 1.65,
    })
  );

  const darkChrome = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b4252,
      metalness: 0.88,
      roughness: 0.24,
      envMapIntensity: 1.35,
    })
  );

  const mattePlastic = track(
    new THREE.MeshStandardMaterial({
      color: 0x181c23,
      metalness: 0.04,
      roughness: 0.78,
    })
  );

  const wheelLiner = track(
    new THREE.MeshStandardMaterial({
      color: 0x0a0c10,
      metalness: 0.02,
      roughness: 0.94,
      side: THREE.DoubleSide,
    })
  );

  const tireRubber = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tireTex.albedo,
      bumpMap: tireTex.bump,
      bumpScale: 0.018,
      metalness: 0.03,
      roughness: 0.86,
    })
  );

  const alloyRim = track(
    new THREE.MeshStandardMaterial({
      color: 0xd4dae3,
      metalness: 0.9,
      roughness: 0.22,
      envMapIntensity: 1.5,
    })
  );

  const brakeRotor = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: rotorTex,
      metalness: 0.82,
      roughness: 0.34,
    })
  );

  const brakeCaliper = track(
    new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      metalness: 0.45,
      roughness: 0.36,
    })
  );

  const headlightHousing = track(
    new THREE.MeshStandardMaterial({
      color: 0x12161f,
      metalness: 0.7,
      roughness: 0.22,
    })
  );

  const headlightLens = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xeef6ff,
      metalness: 0.05,
      roughness: 0.05,
      transparent: true,
      opacity: 0.28,
      clearcoat: 1.0,
      depthWrite: false,
    })
  );

  const headlightLeft = track(
    new THREE.MeshStandardMaterial({
      name: 'headlight_l',
      color: 0xf8fafc,
      emissive: 0xfff3d6,
      emissiveIntensity: 0.85,
      roughness: 0.14,
      metalness: 0.25,
    })
  );

  const headlightRight = track(
    new THREE.MeshStandardMaterial({
      name: 'headlight_r',
      color: 0xf8fafc,
      emissive: 0xfff3d6,
      emissiveIntensity: 0.85,
      roughness: 0.14,
      metalness: 0.25,
    })
  );

  const drlFront = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe2f0ff,
      emissiveIntensity: 1.45,
      roughness: 0.15,
    })
  );

  const taillightLens = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x5c0c14,
      metalness: 0.08,
      roughness: 0.08,
      transparent: true,
      opacity: 0.45,
      clearcoat: 1.0,
      depthWrite: false,
    })
  );

  const taillight = track(
    new THREE.MeshStandardMaterial({
      name: 'taillight',
      color: 0x991b1b,
      emissive: 0xef4444,
      emissiveIntensity: 0.7,
      roughness: 0.2,
    })
  );

  const brakeLight = track(
    new THREE.MeshStandardMaterial({
      name: 'brakelight',
      color: 0x7f1d1d,
      emissive: 0xff2222,
      emissiveIntensity: 0.35,
      roughness: 0.18,
    })
  );

  const reverseLight = track(
    new THREE.MeshStandardMaterial({
      name: 'reverselight',
      color: 0xe2e8f0,
      emissive: 0xf8fafc,
      emissiveIntensity: 0,
      roughness: 0.2,
    })
  );

  const indicatorLeft = track(
    new THREE.MeshStandardMaterial({
      name: 'indicator_l',
      color: 0xd97706,
      emissive: 0xffa500,
      emissiveIntensity: 0,
      roughness: 0.22,
    })
  );

  const indicatorRight = track(
    new THREE.MeshStandardMaterial({
      name: 'indicator_r',
      color: 0xd97706,
      emissive: 0xffa500,
      emissiveIntensity: 0,
      roughness: 0.22,
    })
  );

  const reflectorRed = track(
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0x450a0a,
      emissiveIntensity: 0.4,
      roughness: 0.25,
      metalness: 0.2,
    })
  );

  const mirrorGlass = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.98,
      roughness: 0.04,
      envMapIntensity: 2.0,
    })
  );

  const grilleMesh = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: grilleTex,
      roughness: 0.65,
      metalness: 0.22,
    })
  );

  const interiorDash = track(
    new THREE.MeshStandardMaterial({
      color: 0x1c2028,
      bumpMap: leatherBump,
      bumpScale: 0.008,
      roughness: 0.68,
      metalness: 0.05,
    })
  );

  const interiorSeat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2a2f3a,
      bumpMap: leatherBump,
      bumpScale: 0.012,
      roughness: 0.82,
      metalness: 0.02,
    })
  );

  const interiorTrim = track(
    new THREE.MeshStandardMaterial({
      color: 0x9aa3b2,
      metalness: 0.84,
      roughness: 0.28,
    })
  );

  const interiorScreen = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: screenTex,
      emissiveMap: screenTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.72,
      roughness: 0.14,
      metalness: 0.1,
    })
  );

  const interiorCarpet = track(
    new THREE.MeshStandardMaterial({
      color: 0x121419,
      roughness: 0.96,
      metalness: 0,
    })
  );

  const steeringLeather = track(
    new THREE.MeshStandardMaterial({
      color: 0x15181e,
      bumpMap: leatherBump,
      bumpScale: 0.008,
      roughness: 0.56,
      metalness: 0.06,
    })
  );

  const taxiSign = track(
    new THREE.MeshStandardMaterial({
      name: 'taxi_sign',
      color: 0xffffff,
      map: taxiTex,
      emissiveMap: taxiTex,
      emissive: 0xfde68a,
      emissiveIntensity: 0.85,
      roughness: 0.28,
    })
  );

  const taxiHousing = track(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.35,
      roughness: 0.35,
    })
  );

  const plateMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: plateTex,
      roughness: 0.38,
      metalness: 0.1,
    })
  );

  const emblemMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: emblemTex,
      transparent: true,
      roughness: 0.22,
      metalness: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );

  const stripeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: stripeTex,
      transparent: true,
      roughness: 0.38,
      metalness: 0.18,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );

  return {
    paint,
    glass,
    glassDark,
    pianoBlack,
    chrome,
    darkChrome,
    mattePlastic,
    wheelLiner,
    tireRubber,
    alloyRim,
    brakeRotor,
    brakeCaliper,
    headlightHousing,
    headlightLens,
    headlightLeft,
    headlightRight,
    drlFront,
    taillightLens,
    taillight,
    brakeLight,
    reverseLight,
    indicatorLeft,
    indicatorRight,
    reflectorRed,
    mirrorGlass,
    grilleMesh,
    interiorDash,
    interiorSeat,
    interiorTrim,
    interiorScreen,
    interiorCarpet,
    steeringLeather,
    taxiSign,
    taxiHousing,
    plateMat,
    emblemMat,
    stripeMat,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
