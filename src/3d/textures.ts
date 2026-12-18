import * as THREE from 'three';

export interface TextureBundle {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  sidewalkBump: THREE.CanvasTexture;
  buildingBump: THREE.CanvasTexture;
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
  buildingFacades: THREE.CanvasTexture[];
  dispose: () => void;
}

export function createTextureBundle(
  maxAnisotropy: number,
  asphaltHex: string,
  sidewalkHex: string,
  buildingTones: string[]
): TextureBundle {
  const asphaltMap = buildAsphaltTexture(asphaltHex, maxAnisotropy);
  const asphaltBump = buildNoiseBumpTexture(256, maxAnisotropy);
  const sidewalkMap = buildSidewalkTexture(sidewalkHex, maxAnisotropy);
  const sidewalkBump = buildSidewalkBumpTexture(maxAnisotropy);
  const buildingBump = buildBuildingFacadeBumpTexture(maxAnisotropy);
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
    buildBuildingFacadeTexture(tone, idx, maxAnisotropy)
  );

  return {
    asphaltMap,
    asphaltBump,
    sidewalkMap,
    sidewalkBump,
    buildingBump,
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
      buildingBump.dispose();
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
      buildingFacades.forEach((t) => t.dispose());
    },
  };
}

function buildAsphaltTexture(baseHex: string, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle aggregate grain
  for (let i = 0; i < 6000; i++) {
    const x = (i * 73) % 512;
    const y = ((i * 197) % 512);
    const v = (i % 3 === 0) ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
    ctx.fillStyle = v;
    ctx.fillRect(x, y, 2, 2);
  }
  // Subtle tire wear tracks
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(105, 0, 48, 512);
  ctx.fillRect(359, 0, 48, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildNoiseBumpTexture(size: number, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  let seed = 1337;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const val = 100 + (seed % 70);
    img.data[i] = val;
    img.data[i + 1] = val;
    img.data[i + 2] = val;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildSidewalkTexture(baseHex: string, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle stone paver variation
  for (let y = 0; y < 256; y += 64) {
    for (let x = 0; x < 256; x += 64) {
      const shade = ((x * 7 + y * 13) % 3 === 0) ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
      ctx.fillStyle = shade;
      ctx.fillRect(x + 2, y + 2, 60, 60);
    }
  }

  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 3;
  for (let x = 0; x <= 256; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 0; y <= 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = anisotropy;
  return tex;
}

function buildSidewalkBumpTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c8c8c8';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#383838';
  ctx.lineWidth = 5;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = anisotropy;
  return tex;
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

function buildBuildingFacadeTexture(
  toneHex: string,
  seed: number,
  anisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = toneHex;
  ctx.fillRect(0, 0, 256, 512);

  // Architectural masonry / concrete grain
  for (let i = 0; i < 2400; i++) {
    const x = (i * 97) % 256;
    const y = (i * 193) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Structural vertical pilasters & horizontal floor spandrels
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  for (let x = 0; x < 256; x += 64) {
    ctx.fillRect(x, 0, 6, 512);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  for (let x = 6; x < 256; x += 64) {
    ctx.fillRect(x, 0, 2, 512);
  }
  for (let y = 0; y < 512; y += 48) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, y, 256, 5);
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fillRect(0, y + 5, 256, 2);
  }

  // Recessed multi-pane architectural windows with sills & blinds
  const cols = 4;
  const rows = 10;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = 13 + c * 64;
      const wy = 11 + r * 48;
      const lit = ((r * 7 + c * 13 + seed * 3) % 5) === 0;
      // Outer recessed shadow frame
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(wx - 3, wy - 3, 44, 34);
      // Stone sill underneath
      ctx.fillStyle = 'rgba(226,232,240,0.35)';
      ctx.fillRect(wx - 4, wy + 30, 46, 3);
      // Window glass pane
      ctx.fillStyle = lit ? '#f8d57e' : '#1e324a';
      ctx.fillRect(wx, wy, 38, 28);
      // Top interior blind/curtain shadow
      ctx.fillStyle = lit ? 'rgba(180,120,40,0.35)' : 'rgba(10,18,30,0.45)';
      ctx.fillRect(wx, wy, 38, 8);
      // Center vertical mullion
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(wx + 18, wy, 2, 28);
      // Subtle glass specular streak
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + 16, wy);
      ctx.lineTo(wx, wy + 19);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildBuildingFacadeBumpTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#b8b8b8';
  ctx.fillRect(0, 0, 256, 512);
  for (let y = 0; y < 512; y += 48) {
    ctx.fillStyle = '#dcdcdc';
    ctx.fillRect(0, y, 256, 6);
  }
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 4; c++) {
      const wx = 13 + c * 64;
      const wy = 11 + r * 48;
      ctx.fillStyle = '#404040';
      ctx.fillRect(wx, wy, 38, 28);
      ctx.fillStyle = '#eaeaea';
      ctx.fillRect(wx - 4, wy + 30, 46, 3);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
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

