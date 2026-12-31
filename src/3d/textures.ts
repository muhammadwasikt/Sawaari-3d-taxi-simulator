import { look } from './look';
import { breathe, rest } from './pace';
import * as THREE from 'three';
import { paintPhoto, type SurfacePhotos } from './surfacePhotos';
import { FACADE_TILE_BAYS, FACADE_TILE_FLOORS } from './worldUv';

export interface TextureBundle {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  puddleRoughness: THREE.CanvasTexture;
  /** Photographed detail; null when the photos could not be loaded. */
  asphaltNormal: THREE.Texture | null;
  pavingNormal: THREE.Texture | null;
  grassMap: THREE.Texture | null;
  barkMap: THREE.Texture | null;
  brickMap: THREE.Texture | null;
  plasterMap: THREE.Texture | null;
  sidewalkMap: THREE.CanvasTexture;
  sidewalkBump: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  checkerStripeMap: THREE.CanvasTexture;
  windshieldCrackMap: THREE.CanvasTexture;
  tireTreadBump: THREE.CanvasTexture;
  policeLiveryMap: THREE.CanvasTexture;
  ambulanceLiveryMap: THREE.CanvasTexture;
  ambulanceBoxMap: THREE.CanvasTexture;
  ambulanceNoseRed: THREE.CanvasTexture;
  ambulanceNoseBlue: THREE.CanvasTexture;
  truckArtMap: THREE.CanvasTexture;
  garbageLiveryMap: THREE.CanvasTexture;
  tokyoGantrySignMap: THREE.CanvasTexture;
  buildingFacades: { map: THREE.CanvasTexture; lights: THREE.CanvasTexture }[];
  dispose: () => void;
}

export async function createTextureBundle(
  maxAnisotropy: number,
  asphaltHex: string,
  sidewalkHex: string,
  buildingTones: string[],
  photos: SurfacePhotos | null = null,
  small = false
): Promise<TextureBundle> {
  const size = small ? 512 : 1024;
  // Photos cover the drawn pictures completely, so these are drawn only where the photos are missing
  // The ground right before the wheels keeps its grain; walls far away do not need it
  // The plainest city wears one picture of 256 for all of it: `layeredCity`
  const ground = look.plainest ? 256 : look.hd ? 1024 : size;
  const asphalt = buildAsphaltTextures(asphaltHex, maxAnisotropy, ground, !photos);
  await breathe();
  const paving = buildPavingTextures(sidewalkHex, maxAnisotropy, ground, !photos);
  await breathe();
  if (photos) {
    // 4 m of photographed road per repeat; 2.4 m of paving
    paintPhoto(asphalt.map.image.getContext('2d')!, photos.asphalt, 2, hexToRgb(asphaltHex));
    await rest();
    paintPhoto(paving.map.image.getContext('2d')!, photos.paving, 1, hexToRgb(sidewalkHex));
  }
  const photoTexture = (image: HTMLImageElement | undefined, isColor: boolean): THREE.Texture | null => {
    if (!image) return null;
    const tex = new THREE.Texture(image);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
    return tex;
  };
  const asphaltNormal = photoTexture(photos?.asphalt_normal, false);
  asphaltNormal?.repeat.set(2, 2);
  const pavingNormal = photoTexture(photos?.paving_normal, false);
  const grassMap = photoTexture(photos?.grass, true);
  const barkMap = photoTexture(photos?.bark, true);
  const brickMap = photoTexture(photos?.brick, true);
  const plasterMap = photoTexture(photos?.plaster, true);
  const asphaltMap = asphalt.map;
  const asphaltBump = asphalt.bump;
  const puddleRoughness = asphalt.puddles;
  const sidewalkMap = paving.map;
  const sidewalkBump = paving.bump;
  await rest();
  const contactShadowMap = buildContactShadowTexture();
  await rest();
  const checkerStripeMap = buildCheckerStripeTexture(maxAnisotropy);
  await rest();
  const windshieldCrackMap = buildWindshieldCrackTexture();
  await rest();
  const tireTreadBump = buildTireTreadBumpTexture(maxAnisotropy);
  await rest();
  const policeLiveryMap = buildPoliceLiveryTexture(maxAnisotropy);
  await rest();
  const ambulanceLiveryMap = buildAmbulanceLiveryTexture(maxAnisotropy);
  await rest();
  const ambulanceBoxMap = buildAmbulanceBoxTexture(maxAnisotropy);
  const ambulanceNoseRed = buildAmbulanceNoseTexture(maxAnisotropy, '#cf1f26');
  const ambulanceNoseBlue = buildAmbulanceNoseTexture(maxAnisotropy, '#17306e');
  await rest();
  const truckArtMap = buildTruckArtTexture(maxAnisotropy);
  await rest();
  const garbageLiveryMap = buildGarbageLiveryTexture(maxAnisotropy);
  await rest();
  const tokyoGantrySignMap = buildTokyoGantrySignTexture(maxAnisotropy);
  const buildingFacades: TextureBundle['buildingFacades'] = [];
  for (const [idx, tone] of buildingTones.entries()) {
    await breathe();
    const facade = buildFacadeTextures(tone, idx, maxAnisotropy, photos);
    if (small) {
      halveCanvas(facade.map);
      halveCanvas(facade.lights);
    }
    buildingFacades.push(facade);
  }

  return {
    asphaltMap,
    asphaltBump,
    puddleRoughness,
    asphaltNormal,
    pavingNormal,
    grassMap,
    barkMap,
    brickMap,
    plasterMap,
    sidewalkMap,
    sidewalkBump,
    contactShadowMap,
    checkerStripeMap,
    windshieldCrackMap,
    tireTreadBump,
    policeLiveryMap,
    ambulanceLiveryMap,
    ambulanceBoxMap,
    ambulanceNoseRed,
    ambulanceNoseBlue,
    truckArtMap,
    garbageLiveryMap,
    tokyoGantrySignMap,
    buildingFacades,
    dispose() {
      asphaltMap.dispose();
      asphaltBump.dispose();
      sidewalkMap.dispose();
      sidewalkBump.dispose();
      puddleRoughness.dispose();
      for (const t of [asphaltNormal, pavingNormal, grassMap, barkMap, brickMap, plasterMap]) t?.dispose();
      contactShadowMap.dispose();
      checkerStripeMap.dispose();
      windshieldCrackMap.dispose();
      tireTreadBump.dispose();
      policeLiveryMap.dispose();
      ambulanceLiveryMap.dispose();
      for (const t of [ambulanceBoxMap, ambulanceNoseRed, ambulanceNoseBlue, truckArtMap]) t.dispose();
      garbageLiveryMap.dispose();
      tokyoGantrySignMap.dispose();
      buildingFacades.forEach((f) => {
        f.map.dispose();
        f.lights.dispose();
      });
    },
  };
}

function halveCanvas(tex: THREE.CanvasTexture): void {
  const from = tex.image as HTMLCanvasElement;
  const to = document.createElement('canvas');
  to.width = from.width / 2;
  to.height = from.height / 2;
  to.getContext('2d')!.drawImage(from, 0, 0, to.width, to.height);
  tex.image = to;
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

function blank(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return canvas;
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
  anisotropy: number,
  size: number,
  drawn: boolean
): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture; puddles: THREE.CanvasTexture } {
  // Green channel is roughness: smooth standing water in the low spots, damp stone elsewhere
  const low = tileableNoise(256, 5, 77);
  const mid = tileableNoise(256, 13, 78);
  const fine = tileableNoise(256, 48, 79);
  const puddles = tilingTexture(paintPixels(256, (i) => {
    const depth = low[i] * 0.62 + mid[i] * 0.3 + fine[i] * 0.08;
    const t = Math.min(1, Math.max(0, (depth - 0.42) / 0.14));
    const rough = 0.05 + t * t * (3 - 2 * t) * 0.42;
    return [0, rough * 255, 0];
  }), anisotropy, false);
  if (!drawn) return { map: tilingTexture(blank(size), anisotropy, true), bump: tilingTexture(blank(1), anisotropy, false), puddles };

  const unit = size / 1024;
  const [r, g, b] = hexToRgb(baseHex);
  const grain = tileableNoise(size, size / 2, 3);
  const stones = tileableNoise(size, size / 4, 11);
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
    let x = (120 + rand() * 784) * unit;
    let y = (120 + rand() * 784) * unit;
    let dir = rand() * Math.PI * 2;
    ctx.strokeStyle = `rgba(8,8,10,${0.22 + rand() * 0.2})`;
    ctx.lineWidth = (1 + rand() * 1.4) * unit;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 16; s++) {
      dir += (rand() - 0.5) * 0.9;
      x = Math.min(size - 8, Math.max(8, x + Math.cos(dir) * 15 * unit));
      y = Math.min(size - 8, Math.max(8, y + Math.sin(dir) * 15 * unit));
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const half = size / 2;
  const grainHalf = tileableNoise(half, half / 2, 3);
  const stonesHalf = tileableNoise(half, half / 4, 11);
  const bump = paintPixels(half, (i) => {
    const v = 90 + grainHalf[i] * 80 + stonesHalf[i] * 80;
    return [v, v, v];
  });

  return {
    map: tilingTexture(map, anisotropy, true),
    bump: tilingTexture(bump, anisotropy, false),
    puddles,
  };
}

/** One tile is 2.4 m of pavement: 8 x 8 staggered 30 cm slabs. */
function buildPavingTextures(
  baseHex: string,
  anisotropy: number,
  size: number,
  drawn: boolean
): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  if (!drawn) return { map: tilingTexture(blank(size), anisotropy, true), bump: tilingTexture(blank(1), anisotropy, false) };
  const line = size / 512;
  const slab = size / 8;
  const [r, g, b] = hexToRgb(baseHex);
  const grain = tileableNoise(size, size / 2, 31);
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
    const joint = jointDistance(x, y) < line ? 0.62 : 1;
    const k = (0.94 + slabTone(x, y) + (grain[i] - 0.5) * 0.2 + (dirt[i] - 0.5) * 0.16) * joint;
    return [r * k, g * k, b * k];
  });
  const bump = paintPixels(size, (i) => {
    const d = jointDistance(i % size, Math.floor(i / size));
    const v = d < line ? 70 : Math.min(200, 160 + (d * 12) / line) + grain[i] * 26;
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
  // Dark all the way between the wheels, soft from the outline of the car on
  const img = ctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const [u, v] = [Math.abs(x - 63.5) / 63.5, Math.abs(y - 63.5) / 63.5];
    const d = (u ** 3.2 + v ** 3.2) ** (1 / 3.2);
    const k = Math.max(0, Math.min(1, (1 - d) / 0.38));
    img.data[(y * 128 + x) * 4 + 3] = 255 * 0.86 * k * k * (3 - 2 * k);
  }
  ctx.putImageData(img, 0, 0);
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

/** Thin jagged cracks from one stone's impact, low in the middle, where neither driver looks through. */
function buildWindshieldCrackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 448;
  const ctx = canvas.getContext('2d')!;
  let s = 4711;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const [cx, cy] = [520, 392];
  const crack = (x: number, y: number, angle: number, length: number, width: number) => {
    const points: [number, number][] = [[x, y]];
    let a = angle;
    for (let gone = 0; gone < length; ) {
      const step = 9 + rand() * 20;
      a = angle + (rand() - 0.5) * 0.75;
      x += Math.cos(a) * step;
      y += Math.sin(a) * step;
      gone += step;
      points.push([x, y]);
      if (width > 0.9 && rand() < 0.16) crack(x, y, a + (rand() < 0.5 ? -1 : 1) * (0.4 + rand() * 0.5), (length - gone) * 0.45, width * 0.6);
    }
    // A dark line beside a bright one: the edge of broken glass
    for (const [colour, off, w] of [['rgba(10,14,18,0.55)', 1.2, width], ['rgba(232,240,244,0.95)', 0, width]] as const) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = w;
      ctx.beginPath();
      points.forEach(([px, py], i) => (i ? ctx.lineTo(px + off, py + off) : ctx.moveTo(px + off, py + off)));
      ctx.stroke();
    }
  };
  for (const [angle, length] of [[-2.75, 150], [-2.2, 190], [-1.75, 130], [-1.3, 210], [-0.85, 140], [-0.35, 165], [2.6, 60], [0.6, 55]]) crack(cx, cy, angle, length, 1.6);
  ctx.fillStyle = 'rgba(236,243,246,0.9)';
  ctx.beginPath();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = 5 + rand() * 6;
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** One tile is 8 floors by 4 window bays. Lit windows live in a separate map so they can be off by day. */
function buildFacadeTextures(
  toneHex: string,
  seed: number,
  anisotropy: number,
  photos: SurfacePhotos | null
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
  if (!photos) {
    const grain = tileableNoise(512, 256, seed + 1);
    const weather = tileableNoise(512, 7, seed + 2);
    const wall = paintPixels(512, (i) => {
      const k = 1 + (grain[i] - 0.5) * 0.14 + (weather[i] - 0.5) * 0.16;
      return [r * k, g * k, b * k];
    });
    for (let y = 0; y < height; y += 512) for (let x = 0; x < width; x += 512) ctx.drawImage(wall, x, y);
  } else {
    // Warm reddish tones are brick, everything else is render
    const brick = r - b > 42 && r < 190;
    paintPhoto(ctx, brick ? photos.brick : photos.plaster, brick ? 4 : 2, [r, g, b]);
  }

  const style = seed % 3; // 0 punched windows, 1 ribbon windows, 2 tall French windows
  const winW = style === 1 ? 118 : style === 2 ? 58 : 76;
  const winH = style === 1 ? 72 : style === 2 ? 96 : 74;
  for (let row = 0; row < FACADE_TILE_FLOORS; row++) {
    const top = row * bay;
    // A ledge between the floors: lit on top, its shadow fading out on the wall below
    const under = ctx.createLinearGradient(0, top, 0, top + 13);
    under.addColorStop(0, 'rgba(0,0,0,0.4)');
    under.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = under;
    ctx.fillRect(0, top, width, 13);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(0, top + bay - 8, width, 2.5);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fillRect(0, top + bay - 5.5, width, 5.5);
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
      // The wall is thick: its edge throws a shadow on frame and glass, and the far jamb catches the light
      const deep = ctx.createLinearGradient(0, y - 5, 0, y + 15);
      deep.addColorStop(0, 'rgba(0,0,0,0.72)');
      deep.addColorStop(0.55, 'rgba(0,0,0,0.5)');
      deep.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = deep;
      ctx.fillRect(x - 4, y - 5, winW + 8, 20);
      const beside = ctx.createLinearGradient(x - 4, 0, x + 8, 0);
      beside.addColorStop(0, 'rgba(0,0,0,0.6)');
      beside.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = beside;
      ctx.fillRect(x - 4, y - 5, 12, winH + 8);
      ctx.fillStyle = `rgba(${Math.min(255, r * 1.15)},${Math.min(255, g * 1.15)},${Math.min(255, b * 1.15)},0.85)`;
      ctx.fillRect(x + winW + 1, y + 4, 4, winH - 2);
      // The sill throws a shadow as well
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(x - 3, y + winH + 5, winW + 10, 5);
      // Sill with a rain streak below it
      ctx.fillStyle = 'rgba(225,225,220,0.7)';
      ctx.fillRect(x - 5, y + winH + 1, winW + 10, 4);
      ctx.fillStyle = 'rgba(0,0,0,0.07)';
      ctx.fillRect(x + rand() * winW * 0.7, y + winH + 5, 10 + rand() * 16, bay - winH - 24);

      // What people hang and put there. Dice of its own, so that the lit windows stay where they were
      const own = ((seed * 31 + row * 17 + col * 53 + row * col * 7) * 2654435761) % 100;
      if (own < 14 && style !== 1) {
        // An air unit under the window
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(x + winW * 0.52 + 3, y + winH - 4, 34, 24);
        ctx.fillStyle = '#d4d6d3';
        ctx.fillRect(x + winW * 0.52, y + winH - 8, 34, 24);
        ctx.fillStyle = '#7d8284';
        for (let k = 0; k < 5; k++) ctx.fillRect(x + winW * 0.52 + 3, y + winH - 5 + k * 4, 20, 1.6);
      } else if (own < 30) {
        // A box with plants
        ctx.fillStyle = '#6b4a34';
        ctx.fillRect(x + 4, y + winH - 6, winW - 8, 9);
        for (let k = 0; k < winW / 5; k++) {
          ctx.fillStyle = ['#3d6b35', '#55833f', '#2f5a30', '#c2504a', '#e0b54a'][(k * 7 + own) % 5];
          ctx.beginPath();
          ctx.arc(x + 7 + k * 5, y + winH - 8 - ((k * 5 + own) % 4) * 2, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (own < 38 && style === 0) {
        // Washing on a line
        ctx.fillStyle = '#3a3a38';
        ctx.fillRect(x - 6, y + winH + 6, winW + 12, 1.5);
        for (let k = 0; k < 5; k++) {
          ctx.fillStyle = ['#e9e6dc', '#7c98b5', '#c2655a', '#d8c07a', '#5d7a62'][(k + own) % 5];
          ctx.fillRect(x - 3 + k * 17, y + winH + 7, 13, 14 + ((k * 3 + own) % 3) * 4);
        }
      } else if (own < 50) {
        // One half of the blind is down
        ctx.fillStyle = 'rgba(196,188,170,0.85)';
        ctx.fillRect(x + 3, y + 3, winW / 2 - 5, (winH - 6) * (0.4 + (own % 5) * 0.12));
      }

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

function painted(width: number, height: number, anisotropy: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/** A red swoosh that rises to the back, slanted dashes behind it, blue and red lines along the sill. */
function buildAmbulanceLiveryTexture(anisotropy: number): THREE.CanvasTexture {
  return painted(1024, 192, anisotropy, (ctx) => {
    ctx.fillStyle = '#f7f8f8';
    ctx.fillRect(0, 0, 1024, 192);
    ctx.fillStyle = '#cf1f26';
    ctx.beginPath();
    ctx.moveTo(1024, 120);
    ctx.bezierCurveTo(800, 118, 640, 96, 430, 14);
    ctx.lineTo(560, 14);
    ctx.bezierCurveTo(720, 70, 860, 88, 1024, 92);
    ctx.fill();
    for (let i = 0; i < 7; i++) {
      const x = 372 - i * 44;
      const h = 44 - i * 4;
      ctx.beginPath();
      ctx.moveTo(x, 14);
      ctx.lineTo(x + 28 - i * 2, 14);
      ctx.lineTo(x + 28 - i * 2 + h * 0.8, 14 + h);
      ctx.lineTo(x + h * 0.8, 14 + h);
      ctx.fill();
    }
    ctx.fillStyle = '#17306e';
    ctx.fillRect(0, 150, 1024, 14);
    ctx.fillStyle = '#cf1f26';
    ctx.fillRect(0, 169, 1024, 8);
    ctx.font = '700 58px Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('AMBULANCE', 60, 108);
  });
}

function buildAmbulanceNoseTexture(anisotropy: number, colour: string): THREE.CanvasTexture {
  // Only the letters: a ground of its own would show as a patch on the paint
  return painted(512, 128, anisotropy, (ctx) => {
    ctx.clearRect(0, 0, 512, 128);
    ctx.fillStyle = colour;
    ctx.font = '700 76px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('AMBULANCE', 256, 68, 490);
  });
}

/** Orange band with a blue line below it, for the box body. */
function buildAmbulanceBoxTexture(anisotropy: number): THREE.CanvasTexture {
  return painted(1024, 192, anisotropy, (ctx) => {
    ctx.fillStyle = '#f7f8f8';
    ctx.fillRect(0, 0, 1024, 192);
    ctx.fillStyle = '#e8641b';
    ctx.fillRect(0, 98, 1024, 50);
    ctx.fillStyle = '#17306e';
    ctx.fillRect(0, 154, 1024, 12);
    ctx.font = '700 74px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('AMBULANCE', 512, 50);
  });
}

/** Bright painted panels as on decorated trucks: frames, rosettes, leaves and diamonds, all drawn for this game. */
function buildTruckArtTexture(anisotropy: number): THREE.CanvasTexture {
  const tex = painted(512, 512, anisotropy, (ctx) => {
    ctx.fillStyle = '#b3141f';
    ctx.fillRect(0, 0, 512, 512);
    const diamond = (x: number, y: number, s: number, colour: string) => {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.lineTo(x + s, y);
      ctx.lineTo(x, y + s);
      ctx.lineTo(x - s, y);
      ctx.fill();
    };
    const colours = ['#f5c518', '#0f7a4b', '#1c4fb0', '#f27a1a', '#f3ede0'];
    for (const y of [22, 490]) {
      ctx.fillStyle = '#11224f';
      ctx.fillRect(0, y - 22, 512, 44);
      for (let i = 0; i < 16; i++) {
        diamond(16 + i * 32, y, 15, colours[i % 5]);
        diamond(16 + i * 32, y, 7, '#b3141f');
      }
    }
    const rosette = (x: number, y: number, r: number, petals: number, a: string, b: string) => {
      for (let i = 0; i < petals; i++) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate((i / petals) * Math.PI * 2);
        ctx.fillStyle = i % 2 ? a : b;
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.62, r * 0.2, r * 0.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#f5c518';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b3141f';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const [x, ground, a, b] of [[128, '#0d5c3a', '#f3ede0', '#f27a1a'], [384, '#173f92', '#f5c518', '#f3ede0']] as const) {
      ctx.fillStyle = '#f5c518';
      ctx.beginPath();
      ctx.roundRect(x - 116, 58, 232, 396, 60);
      ctx.fill();
      ctx.fillStyle = ground;
      ctx.beginPath();
      ctx.roundRect(x - 104, 70, 208, 372, 52);
      ctx.fill();
      rosette(x, 256, 92, 14, a, b);
      for (const sy of [-1, 1]) {
        rosette(x, 256 + sy * 136, 40, 8, '#f27a1a', '#f3ede0');
        for (const sx of [-1, 1]) {
          ctx.strokeStyle = '#5fbf6a';
          ctx.lineWidth = 7;
          ctx.beginPath();
          ctx.moveTo(x + sx * 84, 256 + sy * 40);
          ctx.quadraticCurveTo(x + sx * 92, 256 + sy * 120, x + sx * 40, 256 + sy * 160);
          ctx.stroke();
          for (let i = 0; i < 4; i++) {
            ctx.fillStyle = '#5fbf6a';
            ctx.beginPath();
            ctx.ellipse(x + sx * (88 - i * 10), 256 + sy * (64 + i * 26), 13, 6, sx * sy * 0.9, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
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

