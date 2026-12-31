import type { Kit, KitPart, Palette } from './kit.ts';
import { REPEAT, type Colour } from './layers.ts';

export interface MeshData { pos: Float32Array; nor: Int8Array; uv: Float32Array; col: Uint8Array; idx: Uint32Array; /** first index of the leaves */ leaves: number }

/** Where a thing stands: r points to its right as seen from the street, o out towards the street. */
export interface Frame { x: number; y: number; z: number; rx: number; rz: number; ox: number; oz: number }
export function frame(x: number, z: number, face: number, y = 0): Frame {
  const c = Math.cos(face), s = Math.sin(face);
  return { x, y, z, rx: -s, rz: c, ox: c, oz: s };
}

export interface Paint { layer: number; colour: Colour }
const NONE: Palette = [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]];

function grow<T extends Float32Array | Int8Array | Uint8Array | Uint32Array>(a: T, need: number): T {
  if (need <= a.length) return a;
  const b = new (a.constructor as new (n: number) => T)(Math.max(need, a.length * 2));
  b.set(a);
  return b;
}

/** Collects one mesh for a whole square of the town. Local axes: x right, y up, z out to the street. */
export class Sink {
  private pos = new Float32Array(3 << 12); private nor = new Int8Array(4 << 12); private uv = new Float32Array(2 << 12); private col = new Uint8Array(4 << 12);
  private idx = new Uint32Array(3 << 12); private leaf = new Uint32Array(3 << 8);
  private n = 0; private i = 0; private l = 0;

  constructor(readonly kit: Kit) {}

  private room(v: number, i: number, l = 0): void {
    this.pos = grow(this.pos, (this.n + v) * 3); this.nor = grow(this.nor, (this.n + v) * 4);
    this.uv = grow(this.uv, (this.n + v) * 2); this.col = grow(this.col, (this.n + v) * 4);
    this.idx = grow(this.idx, this.i + i); this.leaf = grow(this.leaf, this.l + l);
  }

  /** Four points against the clock as seen from the front; `shade` darkens single corners. */
  quad(f: Frame, p: readonly number[], paint: Paint, shade: readonly number[] | null = null, uv: readonly number[] | null = null): void {
    this.room(4, 6);
    const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2], vx = p[6] - p[0], vy = p[7] - p[1], vz = p[8] - p[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const m = Math.hypot(nx, ny, nz) || 1;
    nx /= m; ny /= m; nz /= m;
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), rep = REPEAT[paint.layer];
    const base = this.n;
    for (let k = 0; k < 4; k++) {
      const x = p[k * 3], y = p[k * 3 + 1], z = p[k * 3 + 2], v = this.n++;
      this.pos[v * 3] = f.x + f.rx * x + f.ox * z; this.pos[v * 3 + 1] = f.y + y; this.pos[v * 3 + 2] = f.z + f.rz * x + f.oz * z;
      this.nor[v * 4] = 127 * (f.rx * nx + f.ox * nz); this.nor[v * 4 + 1] = 127 * ny; this.nor[v * 4 + 2] = 127 * (f.rz * nx + f.oz * nz);
      if (uv) { this.uv[v * 2] = uv[k * 2]; this.uv[v * 2 + 1] = uv[k * 2 + 1]; }
      else if (ay >= ax && ay >= az) { this.uv[v * 2] = x / rep; this.uv[v * 2 + 1] = z / rep; }
      else { this.uv[v * 2] = (ax > az ? z : x) / rep; this.uv[v * 2 + 1] = y / rep; }
      const s = 255 * (shade ? Math.sqrt(shade[k]) : 1);
      this.col[v * 4] = paint.colour[0] * s; this.col[v * 4 + 1] = paint.colour[1] * s; this.col[v * 4 + 2] = paint.colour[2] * s; this.col[v * 4 + 3] = paint.layer;
    }
    const q = this.idx;
    q[this.i++] = base; q[this.i++] = base + 1; q[this.i++] = base + 2; q[this.i++] = base; q[this.i++] = base + 2; q[this.i++] = base + 3;
  }

  /** Upright rectangle in the plane z, looking at the street */
  wall(f: Frame, x0: number, x1: number, y0: number, y1: number, z: number, paint: Paint, low = 1, high = 1): void {
    this.quad(f, [x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z], paint, [low, low, high, high]);
  }

  /** Sides to leave out: l r b t n f, as in shapes.py */
  box(f: Frame, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, paint: Paint, skip = 'b', low = 1): void {
    const s = [low, low, 1, 1];
    if (!skip.includes('n')) this.quad(f, [x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1], paint, s);
    if (!skip.includes('f')) this.quad(f, [x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0], paint, s);
    if (!skip.includes('l')) this.quad(f, [x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0], paint, s);
    if (!skip.includes('r')) this.quad(f, [x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1], paint, s);
    if (!skip.includes('t')) this.quad(f, [x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0], paint);
    if (!skip.includes('b')) this.quad(f, [x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1], paint, [0.6, 0.6, 0.6, 0.6]);
  }

  /** A part of the kit at (x, y, z) of a frame, stretched and turned by `turn` about its upright axis */
  part(name: string, f: Frame, x: number, y: number, z: number, palette: Palette = NONE, { turn = 0, sx = 1, sy = 1, sz = 1, du = 0, dv = 0 } = {}): void {
    const p: KitPart | undefined = this.kit[name];
    if (!p) return;
    const nv = p.pos.length / 3, all = p.idx.length;
    this.room(nv, p.solid, all - p.solid);
    const c = Math.cos(turn), s = Math.sin(turn), base = this.n;
    const ax = f.rx * c - f.ox * s, az = f.rz * c - f.oz * s, bx = f.rx * s + f.ox * c, bz = f.rz * s + f.oz * c; // own x and z in the world
    const wx = f.x + f.rx * x + f.ox * z, wy = f.y + y, wz = f.z + f.rz * x + f.oz * z;
    const { pos, nor, uv, col } = this;
    for (let k = 0; k < nv; k++) {
      const v = base + k, px = p.pos[k * 3] * sx, pz = p.pos[k * 3 + 2] * sz;
      pos[v * 3] = wx + ax * px + bx * pz; pos[v * 3 + 1] = wy + p.pos[k * 3 + 1] * sy; pos[v * 3 + 2] = wz + az * px + bz * pz;
      const nx = sx < 0 ? -p.nor[k * 3] : p.nor[k * 3], nz = p.nor[k * 3 + 2];
      nor[v * 4] = ax * nx + bx * nz; nor[v * 4 + 1] = p.nor[k * 3 + 1]; nor[v * 4 + 2] = az * nx + bz * nz;
      uv[v * 2] = p.uv[k * 2] + du; uv[v * 2 + 1] = p.uv[k * 2 + 1] + dv;
      const slot = p.kind[k * 2 + 1], t = slot ? palette[slot - 1] : NONE[0], a = p.col[k * 4 + 3] / 255;
      col[v * 4] = p.col[k * 4] * t[0] * a; col[v * 4 + 1] = p.col[k * 4 + 1] * t[1] * a; col[v * 4 + 2] = p.col[k * 4 + 2] * t[2] * a; col[v * 4 + 3] = p.kind[k * 2];
    }
    this.n += nv;
    const flip = sx < 0;
    for (let k = 0; k < all; k += 3) {
      const a = base + p.idx[k], b = base + p.idx[k + (flip ? 2 : 1)], d = base + p.idx[k + (flip ? 1 : 2)];
      if (k < p.solid) { this.idx[this.i++] = a; this.idx[this.i++] = b; this.idx[this.i++] = d; }
      else { this.leaf[this.l++] = a; this.leaf[this.l++] = b; this.leaf[this.l++] = d; }
    }
  }

  /** A sagging wire as a thin three-sided tube between two points of the world */
  wire(a: readonly number[], b: readonly number[], sag: number, r: number, pieces: number, paint: Paint): void {
    const dx = b[0] - a[0], dz = b[2] - a[2], n = Math.hypot(dx, dz) || 1, sx = -dz / n, sz = dx / n;
    this.room((pieces + 1) * 3, pieces * 18);
    const base = this.n;
    for (let k = 0; k <= pieces; k++) {
      const t = k / pieces, y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t);
      for (let j = 0; j < 3; j++) {
        const w = (j / 3) * Math.PI * 2 + 0.5, u = Math.cos(w), h = Math.sin(w), v = this.n++;
        this.pos[v * 3] = a[0] + dx * t + sx * u * r; this.pos[v * 3 + 1] = y + h * r; this.pos[v * 3 + 2] = a[2] + dz * t + sz * u * r;
        this.nor[v * 4] = sx * u * 127; this.nor[v * 4 + 1] = h * 127; this.nor[v * 4 + 2] = sz * u * 127;
        this.uv[v * 2] = this.uv[v * 2 + 1] = 0;
        this.col[v * 4] = paint.colour[0] * 255; this.col[v * 4 + 1] = paint.colour[1] * 255; this.col[v * 4 + 2] = paint.colour[2] * 255; this.col[v * 4 + 3] = paint.layer;
      }
    }
    for (let k = 0; k < pieces; k++) for (let j = 0; j < 3; j++) {
      const p = base + k * 3 + j, q = base + k * 3 + ((j + 1) % 3);
      for (const v of [p, q, p + 3, q, q + 3, p + 3]) this.idx[this.i++] = v;
    }
  }

  done(): MeshData {
    const idx = new Uint32Array(this.i + this.l);
    idx.set(this.idx.subarray(0, this.i));
    idx.set(this.leaf.subarray(0, this.l), this.i);
    return { pos: this.pos.slice(0, this.n * 3), nor: this.nor.slice(0, this.n * 4), uv: this.uv.slice(0, this.n * 2), col: this.col.slice(0, this.n * 4), idx, leaves: this.i };
  }
}
