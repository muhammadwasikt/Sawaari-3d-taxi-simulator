import * as THREE from 'three';
import { asset } from '../config/paths';
import { look } from './look';
import { rest } from './pace';
import { drawGoods, FRONT_H, FRONT_W, type Trade } from './shopGoods';

/** Everyday shop words, never real brands. */
interface RegionStyle {
  shopWords: string[];
  /** What each of them sells. */
  trades: Trade[];
  signWords: string[];
  signColors: [string, string][];
  shutterChance: number;
  /** Signs of glowing tubes on dark boards: every second one. */
  neon?: [string, string][];
}

const JAPAN: RegionStyle = {
  shopWords: ['カフェ', '薬局', 'ラーメン', '本屋', '花屋', 'パン工房', '定食屋', '眼鏡店'],
  trades: ['cafe', 'pharmacy', 'diner', 'books', 'flowers', 'bakery', 'diner', 'optician'],
  signWords: ['居酒屋', '焼肉', 'カラオケ', '歯科', '喫茶', '美容室', '書店', '寿司', '整体院', '英会話', 'ホテル', '不動産', '占い', '古着', '鍋料理', '麺処'],
  signColors: [['#c81e1e', '#fff'], ['#f5f5f0', '#b91c1c'], ['#0f4c9c', '#fff'], ['#111', '#facc15'], ['#0a7d4b', '#fff'], ['#f7c600', '#1a1a1a'], ['#f8f8f8', '#1d3f8f'], ['#d9480f', '#fff']],
  shutterChance: 0.2,
  neon: [['#16061c', '#ff46bd'], ['#04131c', '#38deff'], ['#160806', '#ff5b34'], ['#05140b', '#54ff9b'], ['#0e0824', '#a585ff'], ['#161204', '#ffd23c']],
};
/** Loud and mixed, with tubes in the windows of bars and corner shops. */
const NEW_YORK: RegionStyle = {
  shopWords: ['COFFEE', 'DRUGSTORE', 'DELI', 'BOOKS', 'FLORIST', 'BAGELS', 'EYEWEAR', 'MENSWEAR'],
  trades: ['cafe', 'pharmacy', 'deli', 'books', 'flowers', 'bakery', 'optician', 'clothes'],
  signWords: ['HOTEL', 'PIZZA', 'DINER', 'BAR', 'PARKING', 'LIQUOR', 'THEATER', 'STEAKS', 'NAILS', 'JAZZ', 'GARAGE', 'OPEN', 'DONUTS', 'BURGERS', 'PAWN', 'BARBER'],
  signColors: [['#b3261e', '#fff'], ['#f4c21b', '#1b1b1b'], ['#0b3d91', '#fff'], ['#101113', '#ffffff'], ['#0d6b3f', '#ffe9a3'], ['#f3f1ea', '#b3261e'], ['#d35a12', '#fff'], ['#1a1a1a', '#ffcf33']],
  shutterChance: 0.14,
  neon: [['#14060a', '#ff3b4e'], ['#04101a', '#4cc3ff'], ['#150a03', '#ff9a2e'], ['#0b0716', '#ff62c8']],
};
/** Painted wooden fronts in dark colours with gold or cream letters. */
const LONDON: RegionStyle = {
  shopWords: ['Tea Room', 'Chemist', 'Grocer', 'Bookshop', 'Florist', 'Bakery', 'Optician', 'Tailor'],
  trades: ['cafe', 'pharmacy', 'deli', 'books', 'flowers', 'bakery', 'optician', 'clothes'],
  signWords: ['HOTEL', 'PUB', 'THEATRE', 'TAVERN', 'DENTIST', 'SALON', 'CAR PARK', 'GALLERY', 'CAFE', 'BOOKS', 'MUSIC', 'CURRY', 'BARBER', 'REPAIRS', 'OPTICS', 'ALE HOUSE'],
  signColors: [['#16283d', '#e9d9a8'], ['#5c1720', '#f1e2bd'], ['#143a2a', '#e6cf86'], ['#17181a', '#e2c46a'], ['#ece5d3', '#2b2a27'], ['#33241b', '#efdcb4'], ['#1d4650', '#f3ead2'], ['#3a1f45', '#eadcc0']],
  shutterChance: 0.12,
};
const EGYPT: RegionStyle = {
  shopWords: ['مقهى', 'صيدلية', 'مخبز', 'مكتبة', 'زهور', 'عصير', 'أقمشة', 'مطعم'],
  trades: ['cafe', 'pharmacy', 'bakery', 'books', 'flowers', 'juice', 'cloth', 'diner'],
  signWords: ['فندق', 'مطعم', 'عيادة', 'محامي', 'صيدلية', 'مكتبة', 'كشري', 'عصير', 'بصريات', 'ملابس', 'حلويات', 'مقهى', 'أحذية', 'هدايا', 'سياحة', 'مخبز'],
  signColors: [['#0b6e4f', '#fff'], ['#b45309', '#fff'], ['#b91c1c', '#fff'], ['#f6efdc', '#7c2d12'], ['#0f4c81', '#fff'], ['#1f2937', '#fcd34d'], ['#f8f8f8', '#0b6e4f'], ['#7c2d12', '#fff']],
  shutterChance: 0.35,
};

const styleOf = (cityId: string): RegionStyle => (cityId === 'tokyo_shibuya' ? JAPAN : cityId === 'cairo_nile' ? EGYPT : cityId === 'london_thames' ? LONDON : NEW_YORK);

export const SHOP_BAYS = 8;
export const SIGN_COLUMNS = 8;
export const SIGN_ROWS = 2;

export interface CityDetailTextures {
  /** Row 0 (top): shops. Row 1: homes and offices at street level. */
  street: { map: THREE.CanvasTexture; lights: THREE.CanvasTexture };
  /** What stands in the shop windows: one picture for each word of `street`, clear where one looks past it. */
  goods: THREE.CanvasTexture;
  /** The colour that each shop throws on a wet road: its board and its light. */
  shopGlow: string[];
  /** Atlas of upright signs, SIGN_COLUMNS x SIGN_ROWS. */
  signs: THREE.CanvasTexture;
  /** The strongest colour of each of them, for the light it throws. */
  signGlow: string[];
  glass: { map: THREE.CanvasTexture; lights: THREE.CanvasTexture };
  leaves: THREE.Texture;
  dispose(): void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext('2d')!];
}

function toTexture(canvas: HTMLCanvasElement, anisotropy: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

function random(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, size: number): void {
  ctx.font = `700 ${size}px "Noto Sans JP", "Noto Sans Arabic", system-ui, sans-serif`;
  const width = ctx.measureText(text).width;
  if (width > maxWidth) ctx.font = ctx.font.replace(`${size}px`, `${Math.floor((size * maxWidth) / width)}px`);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

function streetLevel(style: RegionStyle, anisotropy: number): CityDetailTextures['street'] {
  const bay = 256;
  const [canvas, ctx] = makeCanvas(bay * SHOP_BAYS, bay * 2);
  const [lightCanvas, lit] = makeCanvas(bay * SHOP_BAYS, bay * 2);
  lit.fillStyle = '#000';
  lit.fillRect(0, 0, lightCanvas.width, lightCanvas.height);
  const rand = random(4711);

  let trade = 0;
  const interior = (x: number, y: number, w: number, h: number) => {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#59544a');
    g.addColorStop(1, '#25231f');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    const glow = lit.createLinearGradient(0, y, 0, y + h);
    glow.addColorStop(0, '#ffe2b0');
    glow.addColorStop(1, '#8a6a42');
    lit.fillStyle = glow;
    lit.fillRect(x, y, w, h);
    // The same goods as in the modelled windows near by
    for (const c of [ctx, lit]) {
      c.save();
      c.beginPath();
      c.rect(x, y, w, h);
      c.clip();
      drawGoods(c, style.trades[trade], trade * bay, bay, bay / FRONT_W, 91 + trade * 37);
      c.restore();
    }
    ctx.fillStyle = 'rgba(190,215,235,0.16)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w * 0.55, y);
    ctx.lineTo(x + w * 0.2, y + h);
    ctx.lineTo(x, y + h);
    ctx.fill();
  };

  for (let i = 0; i < SHOP_BAYS; i++) {
    const x = i * bay;
    trade = i;
    // --- shop
    const [board, ink] = style.signColors[i % style.signColors.length];
    ctx.fillStyle = ['#8c8a84', '#b9b4aa', '#6d6a66', '#a49b8c'][i % 4];
    ctx.fillRect(x, 0, bay, bay);
    ctx.fillStyle = board;
    ctx.fillRect(x + 6, 14, bay - 12, 56);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x + 6, 70, bay - 12, 7);
    ctx.fillStyle = ink;
    fitText(ctx, style.shopWords[i], x + bay / 2, 43, bay - 40, 40);
    lit.globalAlpha = 0.75;
    lit.fillStyle = board;
    lit.fillRect(x + 6, 14, bay - 12, 56);
    lit.fillStyle = ink;
    fitText(lit, style.shopWords[i], x + bay / 2, 43, bay - 40, 40);
    lit.globalAlpha = 1;
    if (rand() < style.shutterChance) {
      ctx.fillStyle = '#8f959a';
      ctx.fillRect(x + 14, 84, bay - 28, bay - 88);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      for (let y = 88; y < bay; y += 9) ctx.fillRect(x + 14, y, bay - 28, 2);
    } else {
      const doorLeft = i % 2 === 0;
      const doorW = 74;
      const winX = doorLeft ? x + 18 + doorW + 8 : x + 18;
      interior(winX, 88, bay - 36 - doorW - 8, bay - 88 - 26);
      interior(doorLeft ? x + 18 : x + bay - 18 - doorW, 88, doorW, bay - 90);
      ctx.strokeStyle = '#2b2e31';
      ctx.lineWidth = 5;
      ctx.strokeRect(winX, 88, bay - 36 - doorW - 8, bay - 88 - 26);
      ctx.strokeRect(doorLeft ? x + 18 : x + bay - 18 - doorW, 88, doorW, bay - 90);
    }
    // --- homes / offices
    const y0 = bay;
    ctx.fillStyle = ['#a8a196', '#c2bcb0', '#8f8c88', '#b3a591'][(i * 3) % 4];
    ctx.fillRect(x, y0, bay, bay);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = 0; y < bay; y += 32) ctx.fillRect(x, y0 + y, bay, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(x, y0 + bay - 20, bay, 20);
    if (i % 3 === 0) {
      ctx.fillStyle = '#4b4239';
      ctx.fillRect(x + 88, y0 + 74, 80, bay - 74);
      ctx.fillStyle = '#c9c2b4';
      ctx.fillRect(x + 152, y0 + 160, 5, 18);
      ctx.fillStyle = '#8a8f92';
      ctx.fillRect(x + 72, y0 + 56, 112, 9);
      lit.fillStyle = '#d8b783';
      lit.fillRect(x + 120, y0 + 66, 16, 6);
    } else if (i % 3 === 1) {
      ctx.fillStyle = '#7f858a';
      ctx.fillRect(x + 26, y0 + 60, bay - 52, bay - 64);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let y = 66; y < bay; y += 14) ctx.fillRect(x + 26, y0 + y, bay - 52, 2);
    } else {
      for (const wx of [30, 140]) {
        ctx.fillStyle = '#e1ddd4';
        ctx.fillRect(x + wx - 5, y0 + 65, 96, 108);
        ctx.fillStyle = '#39434b';
        ctx.fillRect(x + wx, y0 + 70, 86, 98);
        ctx.fillStyle = '#5a6a75';
        ctx.fillRect(x + wx, y0 + 70, 86, 30);
        ctx.fillStyle = '#e1ddd4';
        ctx.fillRect(x + wx + 41, y0 + 70, 4, 98);
      }
      lit.fillStyle = '#b98f58';
      lit.fillRect(x + 30, y0 + 70, 86, 98);
    }
  }
  return { map: toTexture(canvas, anisotropy), lights: toTexture(lightCanvas, anisotropy) };
}

/** The goods of all eight shops side by side. */
function shopGoods(style: RegionStyle, small: boolean, anisotropy: number): THREE.CanvasTexture {
  const k = small ? 32 : 72;
  const [canvas, ctx] = makeCanvas(FRONT_W * k * SHOP_BAYS, FRONT_H * k);
  style.trades.forEach((t, i) => drawGoods(ctx, t, i * FRONT_W * k, FRONT_H * k, k, 91 + i * 37));
  const tex = toTexture(canvas, anisotropy);
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** The neighbours on a street differ: boards and tubes take turns. */
const signColour = ({ signColors, neon }: RegionStyle, i: number): [string, string] =>
  neon && i % 2 === 1 ? neon[(i >> 1) % neon.length] : signColors[(i * 3 + Math.floor(i / 8)) % signColors.length];

function uprightSigns(style: RegionStyle, vertical: boolean, anisotropy: number, small: boolean): THREE.CanvasTexture {
  const w = 128;
  const h = 512;
  // Half the size on weak devices, which pays for the goods in the shop windows
  const fine = small ? 0.5 : 1;
  const [canvas, ctx] = makeCanvas(w * SIGN_COLUMNS * fine, h * SIGN_ROWS * fine);
  ctx.scale(fine, fine);
  for (let i = 0; i < SIGN_COLUMNS * SIGN_ROWS; i++) {
    const x = (i % SIGN_COLUMNS) * w;
    const y = Math.floor(i / SIGN_COLUMNS) * h;
    const [board, ink] = signColour(style, i);
    ctx.fillStyle = board;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5;
    if (style.neon && i % 2 === 1) {
      // Tubes throw their colour on the board round them
      ctx.shadowColor = ink;
      ctx.shadowBlur = 26 * fine;
    }
    ctx.strokeRect(x + 8, y + 8, w - 16, h - 16);
    ctx.fillStyle = ink;
    const word = style.signWords[i % style.signWords.length];
    if (vertical) {
      const letters = [...word];
      const step = Math.min(104, (h - 70) / letters.length);
      letters.forEach((c, k) =>
        fitText(ctx, c === 'ー' ? '｜' : c, x + w / 2, y + h / 2 + (k - (letters.length - 1) / 2) * step, w - 30, Math.min(86, step * 0.92))
      );
    } else {
      ctx.save();
      ctx.translate(x + w / 2, y + h / 2);
      ctx.rotate(-Math.PI / 2);
      fitText(ctx, word, 0, 0, h - 80, 84);
      ctx.restore();
    }
    ctx.shadowBlur = 0;
  }
  const tex = toTexture(canvas, anisotropy);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Pictures for the big screens over a crossing, 4 by 2: colour fields, figures and words, all made up for this game. */
export function screenPictures(cityId: string, anisotropy: number): THREE.CanvasTexture {
  const style = styleOf(cityId);
  const [w, h] = [512, 288];
  const [canvas, ctx] = makeCanvas(w * 4, h * 2);
  const hues: [string, string, string][] = [['#ff2e88', '#5b1bff', '#fff36b'], ['#00c2ff', '#003a8c', '#ffffff'], ['#ff7a00', '#c4002b', '#fff2d0'], ['#12d18e', '#035f5b', '#f4ffcf'], ['#ffd400', '#ff5a00', '#2a0a3c'], ['#8a5bff', '#1c0f5c', '#7dfff0'], ['#ff5470', '#2b1055', '#ffe9ef'], ['#1fe0d0', '#123a6b', '#ffef9f']];
  hues.forEach(([a, b, c], i) => {
    const [x, y] = [(i % 4) * w, Math.floor(i / 4) * h];
    const rand = random(311 + i * 71);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    for (let k = 0; k < 7; k++) {
      ctx.globalAlpha = 0.16 + rand() * 0.2;
      ctx.fillStyle = k % 2 ? c : a;
      ctx.beginPath();
      if (i % 2) ctx.arc(x + rand() * w, y + rand() * h, 30 + rand() * 110, 0, 7);
      else { const [px, s] = [x + rand() * w, 40 + rand() * 90]; ctx.moveTo(px, y); ctx.lineTo(px + s, y); ctx.lineTo(px + s - 160, y + h); ctx.lineTo(px - 160, y + h); }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = c;
    fitText(ctx, style.shopWords[i % style.shopWords.length], x + w / 2, y + h * 0.46, w - 90, 118);
    ctx.fillRect(x + w * 0.3, y + h * 0.72, w * 0.4, 9);
    fitText(ctx, style.signWords[(i * 5 + 2) % style.signWords.length], x + w / 2, y + h * 0.84, w - 200, 40);
    ctx.restore();
  });
  const tex = toTexture(canvas, anisotropy);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Curtain wall for modern towers: 8 floors by 4 bays, like the other facades. */
function curtainWall(anisotropy: number, small: boolean): CityDetailTextures['glass'] {
  const [canvas, ctx] = makeCanvas(512, 1024);
  // Lit windows are plain fields; weak devices have them at half the size
  const fine = small ? 0.5 : 1;
  const [lightCanvas, lit] = makeCanvas(512 * fine, 1024 * fine);
  lit.scale(fine, fine);
  lit.fillStyle = '#000';
  lit.fillRect(0, 0, 512, 1024);
  const rand = random(977);
  for (let row = 0; row < 8; row++) {
    const officeLit = rand() < 0.62;
    for (let col = 0; col < 8; col++) {
      const x = col * 64;
      const y = row * 128;
      const v = 58 + rand() * 26;
      const g = ctx.createLinearGradient(x, y, x + 40, y + 128);
      g.addColorStop(0, `rgb(${v + 22},${v + 40},${v + 54})`);
      g.addColorStop(1, `rgb(${v - 14},${v},${v + 12})`);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, 64, 128);
      if (officeLit && rand() < 0.75) {
        const l = 0.5 + rand() * 0.5;
        lit.fillStyle = `rgb(${235 * l},${228 * l},${205 * l})`;
        lit.fillRect(x + 3, y + 30, 58, 72);
        lit.fillStyle = `rgba(255,255,255,${0.4 * l})`;
        lit.fillRect(x + 3, y + 30, 58, 7);
      }
      ctx.fillStyle = '#9aa3aa';
      ctx.fillRect(x, y, 3, 128);
    }
    ctx.fillStyle = '#5e666d';
    ctx.fillRect(0, row * 128 + 104, 512, 24);
    ctx.fillStyle = '#a9b1b7';
    ctx.fillRect(0, row * 128 + 102, 512, 3);
  }
  return { map: toTexture(canvas, anisotropy), lights: toTexture(lightCanvas, anisotropy) };
}

/** Photographed leaves on a twig, from `scripts/light/leaf-card.py`; the drawn ones where they do not load. */
async function photoLeaves(anisotropy: number): Promise<THREE.Texture> {
  try {
    const tex = await new THREE.TextureLoader().loadAsync(asset('assets/light/leaves.webp'));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(4, anisotropy);
    tex.userData.photo = true;
    return tex;
  } catch {
    return leafCluster();
  }
}

function leafCluster(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const rand = random(31);
  // Leaves hang on a few twigs, so gaps show between them and the edge is ragged
  for (let t = 0; t < 26; t++) {
    const a = rand() * Math.PI * 2;
    const reach = 45 + rand() * 72;
    for (let i = 0; i < 13; i++) {
      const r = (i / 13) * reach + 6;
      const x = 128 + Math.cos(a) * r + (rand() - 0.5) * 24;
      const y = 128 + Math.sin(a) * r + (rand() - 0.5) * 24;
      ctx.fillStyle = `hsl(0 0% ${58 + rand() * 40}%)`;
      ctx.beginPath();
      ctx.ellipse(x, y, 9 + rand() * 4, 4.2 + rand() * 1.6, a + (rand() - 0.5) * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function createCityDetailTextures(cityId: string, anisotropy: number, small = false): Promise<CityDetailTextures> {
  const style = styleOf(cityId);
  const street = streetLevel(style, anisotropy);
  await rest();
  const goods = shopGoods(style, small, anisotropy);
  await rest();
  const signs = uprightSigns(style, style === JAPAN, anisotropy, small);
  const vivid = (c: string) => { const { r, g, b } = new THREE.Color(c); return Math.max(r, g, b) - Math.min(r, g, b); };
  const signGlow = Array.from({ length: SIGN_COLUMNS * SIGN_ROWS }, (_, i) => {
    const [board, ink] = signColour(style, i);
    return vivid(board) >= vivid(ink) ? board : ink;
  });
  await rest();
  const glass = curtainWall(anisotropy, small);
  await rest();
  const leaves = look.hd ? await photoLeaves(anisotropy) : leafCluster();
  const shopGlow = style.signColors.map(([board]) => `#${new THREE.Color(board).lerp(new THREE.Color('#ffd49a'), 0.55).getHexString()}`);
  return {
    signGlow,
    goods,
    shopGlow,
    street,
    signs,
    glass,
    leaves,
    dispose() {
      for (const t of [street.map, street.lights, goods, signs, glass.map, glass.lights, leaves]) t.dispose();
    },
  };
}
