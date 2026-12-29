import * as THREE from 'three';

/** Length and width of a note, in metres. */
export const NOTE_M = [0.15, 0.07] as const;
const NOTES = 3;
/** Along a note the paper bends, across it it does not. */
const STEPS = 8;

/** What the game pays with in each city: a colour of its own and a number. No country prints these. */
const PRINT: Record<string, { paper: string; ink: string; tint: string; value: string }> = {
  metro_central: { paper: '#dfe7d6', ink: '#3f6b57', tint: '#a9c7a6', value: '20' },
  london_thames: { paper: '#e3e0ec', ink: '#59508a', tint: '#b3a9d2', value: '20' },
  tokyo_shibuya: { paper: '#ece5d3', ink: '#80613a', tint: '#d5bd8c', value: '1000' },
  cairo_nile: { paper: '#efe0d6', ink: '#94513f', tint: '#dfae94', value: '100' },
};

const pictures = new Map<string, THREE.CanvasTexture>();

/** Both sides of a note, one over the other: a frame, a number, and ornaments drawn with one turning line. */
function picture(city: string): THREE.CanvasTexture {
  const key = city in PRINT ? city : 'metro_central';
  const before = pictures.get(key);
  if (before) return before;
  const { paper, ink, tint, value } = PRINT[key];
  const [W, H] = [256, 120];
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = paper;
  c.fillRect(0, 0, W, 256);
  const rosette = (x: number, y: number, r: number, turns: number, deep: number, colour: string) => {
    c.strokeStyle = colour;
    c.lineWidth = 0.8;
    for (const shift of [0, 0.5]) {
      c.beginPath();
      for (let i = 0; i <= 360; i++) {
        const a = (i / 180) * Math.PI;
        const q = r * (1 - deep + deep * Math.cos(turns * a + shift * Math.PI * 2));
        c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
      }
      c.stroke();
    }
  };
  for (const back of [0, 1]) {
    c.save();
    c.translate(0, back * 128 + 4);
    c.beginPath();
    c.rect(0, 0, W, H);
    c.clip();
    // Waves under everything
    c.strokeStyle = tint;
    c.lineWidth = 1;
    for (let k = -2; k < 26; k++) {
      c.beginPath();
      for (let x = 0; x <= W; x += 4) c.lineTo(x, k * 5 + Math.sin(x * 0.045 + k * (back ? 0.5 : 0.24)) * 5);
      c.stroke();
    }
    c.fillStyle = tint;
    c.globalAlpha = 0.75;
    c.beginPath();
    c.ellipse(back ? 128 : 92, 60, back ? 58 : 40, 40, 0, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
    rosette(back ? 128 : 92, 60, back ? 48 : 38, back ? 14 : 11, 0.24, ink);
    rosette(back ? 128 : 92, 60, 22, 8, 0.34, ink);
    c.strokeStyle = ink;
    c.lineWidth = 3;
    c.strokeRect(6, 6, W - 12, H - 12);
    c.lineWidth = 1;
    c.strokeRect(11, 11, W - 22, H - 22);
    c.fillStyle = ink;
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    c.font = `700 ${value.length > 3 ? 32 : 42}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    if (!back) c.fillText(value, 194, 62);
    c.font = '700 17px "Barlow Condensed", "Arial Narrow", sans-serif';
    for (const [x, y] of [[28, 24], [W - 28, H - 24]]) c.fillText(value, x, y);
    if (back) for (const x of [44, W - 44]) rosette(x, 60, 17, 9, 0.3, ink);
    c.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  pictures.set(key, map);
  return map;
}

/**
 * A few notes, lying on each other a little askew. Their long side is the x axis, their top is y. At both ends they
 * are flat, where fingers take them; what nobody holds hangs down a little.
 */
export class Banknotes {
  /** Whose money it is; set when a city begins. */
  static city = 'metro_central';
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private slack = [-1, -1];

  constructor(city: string) {
    const count = NOTES * 2 * (STEPS + 1) * 2;
    const geometry = new THREE.BufferGeometry();
    const uv = new Float32Array(count * 2);
    const index: number[] = [];
    let v = 0;
    for (let note = 0; note < NOTES; note++) for (const back of [0, 1]) {
      for (let i = 0; i <= STEPS; i++) for (const w of [0, 1]) {
        // The lower half of the picture is the back, the other way round
        const u = back ? 1 - i / STEPS : i / STEPS;
        uv.set([u, 1 - (back * 128 + 4 + w * 120) / 256], (v + i * 2 + w) * 2);
        if (i < STEPS && w === 0) {
          const [a, b, c, d] = [v + i * 2, v + i * 2 + 1, v + i * 2 + 2, v + i * 2 + 3];
          index.push(...(back ? [a, c, b, c, d, b] : [a, b, c, c, b, d]));
        }
      }
      v += (STEPS + 1) * 2;
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: picture(city), roughness: 0.85 }));
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.hang(0, 1);
  }

  /** How loose each end is, 0 to 1: the near one at -x, the far one at +x. */
  hang(near: number, far: number): void {
    if (Math.abs(near - this.slack[0]) + Math.abs(far - this.slack[1]) < 0.004) return;
    this.slack = [near, far];
    const { position, normal } = this.mesh.geometry.attributes;
    const [L, W] = NOTE_M;
    let v = 0;
    for (let note = 0; note < NOTES; note++) {
      const k = note - (NOTES - 1) / 2;
      const [sin, cos] = [Math.sin(k * 0.085), Math.cos(k * 0.085)];
      for (const back of [0, 1]) for (let i = 0; i <= STEPS; i++) for (const w of [-0.5, 0.5]) {
        const x = (i / STEPS - 0.5) * L;
        const z = w * W;
        // Flat where it is held, a low arch in between; a loose end sinks, each sheet by its own weight
        const arch = 0.0035 * (1 - THREE.MathUtils.smoothstep(Math.abs(x), 0.008, 0.036));
        const loose = x > 0 ? far : near;
        const past = Math.max(0, Math.abs(x) + 0.03) / (L / 2 + 0.03);
        const drop = loose * past * past * (0.012 - 0.0045 * k);
        position.setXYZ(v, x * cos + z * sin, arch - drop + k * 0.00045 + (back ? -0.00008 : 0.00008), z * cos - x * sin);
        v++;
      }
    }
    position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    normal.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
