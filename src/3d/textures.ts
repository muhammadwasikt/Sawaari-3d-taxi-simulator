import * as THREE from 'three';
import { FACADE_TILE_BAYS, FACADE_TILE_FLOORS } from './worldUv';

export interface TextureBundle {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  puddleRoughness: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  sidewalkBump: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  checkerStripeMap: THREE.CanvasTexture;
  windshieldCrackMap: THREE.CanvasTexture;
  humanFaceMap: THREE.CanvasTexture;
  humanShirtWeaveMap: THREE.CanvasTexture;
  humanPantsWeaveMap: THREE.CanvasTexture;
  humanFabricBump: THREE.CanvasTexture;
  tireTreadBump: THREE.CanvasTexture;
  policeLiveryMap: THREE.CanvasTexture;
  ambulanceLiveryMap: THREE.CanvasTexture;
  firetruckLiveryMap: THREE.CanvasTexture;
  garbageLiveryMap: THREE.CanvasTexture;
  tokyoGantrySignMap: THREE.CanvasTexture;
  buildingFacades: { map: THREE.CanvasTexture; lights: THREE.CanvasTexture }[];
  dispose: () => void;
}

export function createTextureBundle(
  maxAnisotropy: number,
  asphaltHex: string,
  sidewalkHex: string,
  buildingTones: string[]
): TextureBundle {
  const asphalt = buildAsphaltTextures(asphaltHex, maxAnisotropy);
  const paving = buildPavingTextures(sidewalkHex, maxAnisotropy);
  const asphaltMap = asphalt.map;
  const asphaltBump = asphalt.bump;
  const puddleRoughness = asphalt.puddles;
  const sidewalkMap = paving.map;
  const sidewalkBump = paving.bump;
  const contactShadowMap = buildContactShadowTexture();
  const checkerStripeMap = buildCheckerStripeTexture(maxAnisotropy);
  const windshieldCrackMap = buildWindshieldCrackTexture();
  const humanFaceMap = buildHumanFaceTexture(maxAnisotropy);
  const humanShirtWeaveMap = buildFabricWeaveTexture('#f8fafc', 0.08, maxAnisotropy);
  const humanPantsWeaveMap = buildFabricWeaveTexture('#e2e8f0', 0.14, maxAnisotropy);
  const humanFabricBump = buildFabricBumpTexture(maxAnisotropy);
  const tireTreadBump = buildTireTreadBumpTexture(maxAnisotropy);
  const policeLiveryMap = buildPoliceLiveryTexture(maxAnisotropy);
  const ambulanceLiveryMap = buildAmbulanceLiveryTexture(maxAnisotropy);
  const firetruckLiveryMap = buildFiretruckLiveryTexture(maxAnisotropy);
  const garbageLiveryMap = buildGarbageLiveryTexture(maxAnisotropy);
  const tokyoGantrySignMap = buildTokyoGantrySignTexture(maxAnisotropy);
  const buildingFacades = buildingTones.map((tone, idx) =>
    buildFacadeTextures(tone, idx, maxAnisotropy)
  );

  return {
    asphaltMap,
    asphaltBump,
    puddleRoughness,
    sidewalkMap,
    sidewalkBump,
    contactShadowMap,
    checkerStripeMap,
    windshieldCrackMap,
    humanFaceMap,
    humanShirtWeaveMap,
    humanPantsWeaveMap,
    humanFabricBump,
    tireTreadBump,
    policeLiveryMap,
    ambulanceLiveryMap,
    firetruckLiveryMap,
    garbageLiveryMap,
    tokyoGantrySignMap,
    buildingFacades,
    dispose() {
      asphaltMap.dispose();
      asphaltBump.dispose();
      sidewalkMap.dispose();
      sidewalkBump.dispose();
      puddleRoughness.dispose();
      contactShadowMap.dispose();
      checkerStripeMap.dispose();
      windshieldCrackMap.dispose();
      humanFaceMap.dispose();
      humanShirtWeaveMap.dispose();
      humanPantsWeaveMap.dispose();
      humanFabricBump.dispose();
      tireTreadBump.dispose();
      policeLiveryMap.dispose();
      ambulanceLiveryMap.dispose();
      firetruckLiveryMap.dispose();
      garbageLiveryMap.dispose();
      tokyoGantrySignMap.dispose();
      buildingFacades.forEach((f) => {
        f.map.dispose();
        f.lights.dispose();
      });
    },
  };
}

/** Seamless value noise in 0..1, sampled at `cells` lattice points per tile. */
function tileableNoise(size: number, cells: number, seed: number): Float32Array {
  const lattice = new Float32Array(cells * cells);
  let s = (seed * 7919 + 17) % 2147483647;
  for (let i = 0; i < lattice.length; i++) {
    s = (s * 16807) % 2147483647;
    lattice[i] = s / 2147483647;
  }
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells;
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    const sy = ty * ty * (3 - 2 * ty);
    const r0 = (y0 % cells) * cells;
    const r1 = ((y0 + 1) % cells) * cells;
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells;
      const x0 = Math.floor(fx);
      const tx = fx - x0;
      const sx = tx * tx * (3 - 2 * tx);
      const c0 = x0 % cells;
      const c1 = (x0 + 1) % cells;
      const top = lattice[r0 + c0] + (lattice[r0 + c1] - lattice[r0 + c0]) * sx;
      const bottom = lattice[r1 + c0] + (lattice[r1 + c1] - lattice[r1 + c0]) * sx;
      out[y * size + x] = top + (bottom - top) * sy;
    }
  }
  return out;
}

function tilingTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

function paintPixels(
  size: number,
  shade: (index: number) => [number, number, number]
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const [r, g, b] = shade(i);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** One tile is 8 m of road: stone aggregate, faint patches and hairline cracks. */
function buildAsphaltTextures(
  baseHex: string,
  anisotropy: number
): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture; puddles: THREE.CanvasTexture } {
  const size = 1024;
  const [r, g, b] = hexToRgb(baseHex);
  const grain = tileableNoise(size, 512, 3);
  const stones = tileableNoise(size, 256, 11);
  const patches = tileableNoise(size, 6, 5);
  const stains = tileableNoise(size, 17, 23);
  const map = paintPixels(size, (i) => {
    const k =
      1.18 + (grain[i] - 0.5) * 0.5 + (stones[i] - 0.5) * 0.42 + (patches[i] - 0.5) * 0.3 + (stains[i] - 0.5) * 0.16;
    return [r * k + 6, g * k + 5, b * k + 3];
  });
  const ctx = map.getContext('2d')!;
  ctx.lineCap = 'round';
  let seed = 4242;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let c = 0; c < 7; c++) {
    let x = 120 + rand() * (size - 240);
    let y = 120 + rand() * (size - 240);
    let dir = rand() * Math.PI * 2;
    ctx.strokeStyle = `rgba(8,8,10,${0.22 + rand() * 0.2})`;
    ctx.lineWidth = 1 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 16; s++) {
      dir += (rand() - 0.5) * 0.9;
      x = Math.min(size - 8, Math.max(8, x + Math.cos(dir) * 15));
      y = Math.min(size - 8, Math.max(8, y + Math.sin(dir) * 15));
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const half = 512;
  const grainHalf = tileableNoise(half, 256, 3);
  const stonesHalf = tileableNoise(half, 128, 11);
  const bump = paintPixels(half, (i) => {
    const v = 90 + grainHalf[i] * 80 + stonesHalf[i] * 80;
    return [v, v, v];
  });

  // Green channel is roughness: smooth standing water in the low spots, damp stone elsewhere
  const low = tileableNoise(256, 5, 77);
  const mid = tileableNoise(256, 13, 78);
  const fine = tileableNoise(256, 48, 79);
  const puddles = paintPixels(256, (i) => {
    const depth = low[i] * 0.62 + mid[i] * 0.3 + fine[i] * 0.08;
    const t = Math.min(1, Math.max(0, (depth - 0.42) / 0.14));
    const rough = 0.05 + t * t * (3 - 2 * t) * 0.42;
    return [0, rough * 255, 0];
  });

  return {
    map: tilingTexture(map, anisotropy, true),
    bump: tilingTexture(bump, anisotropy, false),
    puddles: tilingTexture(puddles, anisotropy, false),
  };
}

/** One tile is 2.4 m of pavement: 8 x 8 staggered 30 cm slabs. */
function buildPavingTextures(
  baseHex: string,
  anisotropy: number
): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 1024;
  const slab = size / 8;
  const [r, g, b] = hexToRgb(baseHex);
  const grain = tileableNoise(size, 512, 31);
  const dirt = tileableNoise(size, 9, 37);
  const slabTone = (x: number, y: number) => {
    const row = Math.floor(y / slab);
    const col = Math.floor(((x + (row % 2) * slab * 0.5) % size) / slab);
    return (((row * 73 + col * 151 + row * col * 19) % 97) / 97 - 0.5) * 0.13;
  };
  const jointDistance = (x: number, y: number) => {
    const row = Math.floor(y / slab);
    const lx = (x + (row % 2) * slab * 0.5) % slab;
    const ly = y % slab;
    return Math.min(lx, slab - lx, ly, slab - ly);
  };
  const map = paintPixels(size, (i) => {
    const x = i % size;
    const y = Math.floor(i / size);
    const joint = jointDistance(x, y) < 2 ? 0.62 : 1;
    const k = (0.94 + slabTone(x, y) + (grain[i] - 0.5) * 0.2 + (dirt[i] - 0.5) * 0.16) * joint;
    return [r * k, g * k, b * k];
  });
  const bump = paintPixels(size, (i) => {
    const d = jointDistance(i % size, Math.floor(i / size));
    const v = d < 2 ? 70 : Math.min(200, 160 + d * 6) + grain[i] * 26;
    return [v, v, v];
  });
  return {
    map: tilingTexture(map, anisotropy, true),
    bump: tilingTexture(bump, anisotropy, false),
  };
}

function buildContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.32)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

function buildCheckerStripeTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const sq = 32;
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 8; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#111827' : '#fbbf24';
      ctx.fillRect(x * sq, y * sq, sq, sq);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  tex.anisotropy = anisotropy;
  return tex;
}

function buildWindshieldCrackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(235, 248, 255, 0.85)';
  ctx.lineWidth = 2.2;
  const cx = 148;
  const cy = 132;
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2 + (i % 2) * 0.14;
    const len = 35 + ((i * 29) % 75);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    const mx = cx + Math.cos(angle) * len * 0.5 + ((i % 3) - 1) * 8;
    const my = cy + Math.sin(angle) * len * 0.5;
    ctx.lineTo(mx, my);
    ctx.lineTo(cx + Math.cos(angle + 0.08) * len, cy + Math.sin(angle + 0.08) * len);
    ctx.stroke();
  }
  for (let r = 18; r <= 54; r += 18) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** One tile is 8 floors by 4 window bays. Lit windows live in a separate map so they can be off by day. */
function buildFacadeTextures(
  toneHex: string,
  seed: number,
  anisotropy: number
): { map: THREE.CanvasTexture; lights: THREE.CanvasTexture } {
  const bay = 128;
  const width = bay * FACADE_TILE_BAYS;
  const height = bay * FACADE_TILE_FLOORS;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const lightCanvas = document.createElement('canvas');
  lightCanvas.width = width;
  lightCanvas.height = height;
  const lit = lightCanvas.getContext('2d')!;
  lit.fillStyle = '#000';
  lit.fillRect(0, 0, width, height);

  let s = seed * 7919 + 13;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const [r, g, b] = hexToRgb(toneHex);
  const grain = tileableNoise(512, 256, seed + 1);
  const weather = tileableNoise(512, 7, seed + 2);
  const wall = paintPixels(512, (i) => {
    const k = 1 + (grain[i] - 0.5) * 0.14 + (weather[i] - 0.5) * 0.16;
    return [r * k, g * k, b * k];
  });
  for (let y = 0; y < height; y += 512) for (let x = 0; x < width; x += 512) ctx.drawImage(wall, x, y);

  const style = seed % 3; // 0 punched windows, 1 ribbon windows, 2 tall French windows
  const winW = style === 1 ? 118 : style === 2 ? 58 : 76;
  const winH = style === 1 ? 72 : style === 2 ? 96 : 74;
  for (let row = 0; row < FACADE_TILE_FLOORS; row++) {
    const top = row * bay;
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(0, top + bay - 4, width, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(0, top + bay - 7, width, 3);
    for (let col = 0; col < FACADE_TILE_BAYS; col++) {
      const x = col * bay + (bay - winW) / 2;
      const y = top + (bay - winH) / 2 - 4;
      // Reveal shadow, frame, glass
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.fillRect(x - 4, y - 5, winW + 8, winH + 8);
      ctx.fillStyle = style === 1 ? '#4a5058' : '#c9ccce';
      ctx.fillRect(x - 1, y - 1, winW + 2, winH + 2);
      const glass = ctx.createLinearGradient(x, y, x + winW * 0.35, y + winH);
      const shade = 22 + rand() * 26;
      glass.addColorStop(0, `rgb(${shade + 34},${shade + 46},${shade + 58})`);
      glass.addColorStop(1, `rgb(${shade},${shade + 6},${shade + 13})`);
      ctx.fillStyle = glass;
      ctx.fillRect(x + 3, y + 3, winW - 6, winH - 6);
      const curtain = rand();
      if (curtain > 0.45) {
        ctx.fillStyle = `rgba(214,208,196,${0.25 + rand() * 0.4})`;
        const drop = curtain > 0.8 ? winH - 6 : (winH - 6) * (0.2 + rand() * 0.4);
        if (style === 2) ctx.fillRect(x + 3, y + 3, winW * 0.24, winH - 6);
        else ctx.fillRect(x + 3, y + 3, winW - 6, drop);
      }
      ctx.fillStyle = style === 1 ? '#4a5058' : '#c9ccce';
      ctx.fillRect(x + winW / 2 - 1.5, y, 3, winH);
      if (style === 0) ctx.fillRect(x, y + winH * 0.32, winW, 2.5);
      // Sill with a rain streak below it
      ctx.fillStyle = 'rgba(225,225,220,0.7)';
      ctx.fillRect(x - 5, y + winH + 1, winW + 10, 4);
      ctx.fillStyle = 'rgba(0,0,0,0.07)';
      ctx.fillRect(x + rand() * winW * 0.7, y + winH + 5, 10 + rand() * 16, bay - winH - 24);

      if (rand() < 0.42) {
        const warmth = rand();
        const level = 0.45 + rand() * 0.55;
        const color = warmth > 0.25 ? [255, 206, 138] : [214, 228, 255];
        lit.fillStyle = `rgb(${color.map((c) => Math.round(c * level)).join(',')})`;
        lit.fillRect(x + 3, y + 3, winW - 6, winH - 6);
        lit.fillStyle = 'rgba(0,0,0,0.55)';
        lit.fillRect(x + 3, y + 3, winW - 6, winH * rand() * 0.45);
        lit.fillStyle = '#000';
        lit.fillRect(x + winW / 2 - 1.5, y, 3, winH);
      }
    }
  }
  return {
    map: tilingTexture(canvas, anisotropy, true),
    lights: tilingTexture(lightCanvas, anisotropy, true),
  };
}

export function createLicensePlateTexture(plateText: string, bgColor = '#f8fafc'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 56);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(plateText, 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildHumanFaceTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Neutral warm alabaster base multiplied cleanly by mat.color skin tone
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle facial warmth & cheek blush on front hemisphere (center X = 256)
  for (const cx of [196, 316]) {
    const blush = ctx.createRadialGradient(cx, 286, 4, cx, 286, 46);
    blush.addColorStop(0, 'rgba(218, 125, 110, 0.24)');
    blush.addColorStop(1, 'rgba(218, 125, 110, 0)');
    ctx.fillStyle = blush;
    ctx.fillRect(cx - 50, 236, 100, 100);
  }

  // Subtle eye socket shadow & nose bridge shading
  const noseShade = ctx.createLinearGradient(242, 212, 270, 294);
  noseShade.addColorStop(0, 'rgba(130, 90, 72, 0.14)');
  noseShade.addColorStop(1, 'rgba(130, 90, 72, 0.04)');
  ctx.fillStyle = noseShade;
  ctx.beginPath();
  ctx.ellipse(256, 266, 12, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyebrows & natural eyes (U centered at 0.5, V aligned to mid-head front)
  for (const [ex, dir] of [[218, -1], [294, 1]] as const) {
    // Eyebrow
    ctx.strokeStyle = '#3b261d';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - 20 * dir, 210);
    ctx.quadraticCurveTo(ex, 200, ex + 20 * dir, 207);
    ctx.stroke();

    // Sclera
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(ex, 232, 16, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Iris + pupil
    ctx.fillStyle = '#332219';
    ctx.beginPath();
    ctx.arc(ex, 232, 7.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(ex, 232, 3.6, 0, Math.PI * 2);
    ctx.fill();
    // Catchlight
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex + 2.4, 229.5, 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Upper lash line
    ctx.strokeStyle = '#1f1612';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(ex, 231, 16.5, 8.8, 0, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
  }

  // Nostrils subtle accent
  ctx.fillStyle = 'rgba(110, 68, 52, 0.34)';
  ctx.beginPath();
  ctx.ellipse(249, 286, 4.2, 2.6, -0.2, 0, Math.PI * 2);
  ctx.ellipse(263, 286, 4.2, 2.6, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Lips
  ctx.fillStyle = 'rgba(176, 98, 92, 0.65)';
  ctx.beginPath();
  ctx.moveTo(234, 322);
  ctx.quadraticCurveTo(246, 315, 256, 318);
  ctx.quadraticCurveTo(266, 315, 278, 322);
  ctx.quadraticCurveTo(256, 333, 234, 322);
  ctx.fill();

  ctx.strokeStyle = 'rgba(120, 60, 56, 0.45)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(234, 322);
  ctx.quadraticCurveTo(256, 325, 278, 322);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildFabricWeaveTexture(
  baseHex: string,
  contrast: number,
  anisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? `rgba(0,0,0,${contrast * 0.6})` : `rgba(255,255,255,${contrast * 0.5})`;
    ctx.fillRect(0, y, 128, 2);
  }
  for (let x = 0; x < 128; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? `rgba(0,0,0,${contrast * 0.5})` : `rgba(255,255,255,${contrast * 0.4})`;
    ctx.fillRect(x, 0, 2, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = anisotropy;
  return tex;
}

function buildFabricBumpTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#909090';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#c8c8c8';
  for (let y = 0; y < 128; y += 4) {
    for (let x = 0; x < 128; x += 4) {
      if ((x + y) % 8 === 0) ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.anisotropy = anisotropy;
  return tex;
}

function buildTireTreadBumpTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#606060';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#d4d4d4';
  for (let x = 0; x < 256; x += 16) {
    ctx.fillRect(x + 2, 14, 10, 40);
    ctx.fillRect(x + 6, 74, 10, 40);
  }
  ctx.fillStyle = '#383838';
  ctx.fillRect(0, 60, 256, 8);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  tex.anisotropy = anisotropy;
  return tex;
}

function buildPoliceLiveryTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 128);
  // Crisp white door panel
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(148, 8, 216, 112);
  // Gold & blue trim stripe
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 100, 512, 12);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(0, 94, 512, 6);
  // Badge + POLICE text
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 38px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POLICE', 256, 52);
  ctx.fillStyle = '#eab308';
  ctx.beginPath();
  ctx.arc(178, 52, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1d4ed8';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('PATROL 911', 260, 82);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildAmbulanceLiveryTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 68, 512, 26);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 96, 512, 12);
  // Red medical cross
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(88, 18, 14, 42);
  ctx.fillRect(74, 32, 42, 14);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 36px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AMBULANCE', 300, 40);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildFiretruckLiveryTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 74, 512, 18);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(0, 66, 512, 8);
  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 36px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FIRE RESCUE', 256, 38);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildGarbageLiveryTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#15803d';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 82, 512, 16);
  // Safety chevrons on right end
  for (let x = 400; x < 512; x += 28) {
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.moveTo(x, 82);
    ctx.lineTo(x + 14, 82);
    ctx.lineTo(x + 6, 98);
    ctx.lineTo(x - 8, 98);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CITY SANITATION', 220, 46);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildTokyoGantrySignTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#14532d';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, 496, 112);

  // Route 246 blue/white shield badge
  ctx.fillStyle = '#1d4ed8';
  ctx.beginPath();
  ctx.moveTo(32, 32);
  ctx.lineTo(94, 32);
  ctx.lineTo(94, 72);
  ctx.lineTo(63, 98);
  ctx.lineTo(32, 72);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('246', 63, 62);

  // Japanese + Romanized Tokyo avenue directions
  ctx.textAlign = 'left';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('渋谷駅   Shibuya Sta.', 116, 48);
  ctx.font = 'bold 20px sans-serif';
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText('明治通り  Meiji-dori  新宿方面', 116, 86);

  // Directional up-right white arrow
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(458, 92);
  ctx.lineTo(446, 92);
  ctx.lineTo(446, 56);
  ctx.lineTo(432, 56);
  ctx.lineTo(452, 28);
  ctx.lineTo(472, 56);
  ctx.lineTo(458, 56);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

