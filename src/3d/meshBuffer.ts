import * as THREE from 'three';

/** Numbers in one growing block of memory: much quicker than a list, and ready for the graphics chip. */
class Numbers<T extends Float32Array | Uint32Array> {
  length = 0;
  constructor(private data: T) {}

  /** Makes room for `n` more and tells where they go. */
  private room(n: number): number {
    const at = this.length;
    this.length += n;
    if (this.length > this.data.length) {
      const next = new (this.data.constructor as new (n: number) => T)(Math.max(this.length, this.data.length * 2));
      next.set(this.data);
      this.data = next;
    }
    return at;
  }

  add2(a: number, b: number): void {
    const at = this.room(2);
    this.data[at] = a;
    this.data[at + 1] = b;
  }

  add3(a: number, b: number, c: number): void {
    const at = this.room(3);
    this.data[at] = a;
    this.data[at + 1] = b;
    this.data[at + 2] = c;
  }

  get used(): T {
    return this.data.slice(0, this.length) as T;
  }
}

/** Collects quads and triangles that share one material into a single geometry. */
export class MeshBuffer {
  private position = new Numbers(new Float32Array(192));
  private normal = new Numbers(new Float32Array(192));
  private uv = new Numbers(new Float32Array(128));
  private color = new Numbers(new Float32Array(3));
  private index = new Numbers(new Uint32Array(96));

  constructor(private readonly tinted = false) {}

  get isEmpty(): boolean {
    return this.index.length === 0;
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, tint = 1): number {
    this.position.add3(x, y, z);
    this.normal.add3(nx, ny, nz);
    this.uv.add2(u, v);
    if (this.tinted) this.color.add3(tint, tint, tint);
    return this.position.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.index.add3(a, b, c);
  }

  /** Upright wall from (ax, az) to (bx, bz), facing the right-hand side of that direction. */
  wall(
    ax: number, az: number, bx: number, bz: number,
    y0: number, y1: number,
    u0: number, u1: number, v0: number, v1: number,
    tint = 1,
    /** Its upper edge is lit as if it were rounded towards the top. */
    round = false
  ): void {
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const nx = -(bz - az) / len;
    const nz = (bx - ax) / len;
    const a = this.vertex(ax, y0, az, nx, 0, nz, u0, v0, tint);
    const b = this.vertex(bx, y0, bz, nx, 0, nz, u1, v0, tint);
    const [out, up] = round ? [0.6, 0.8] : [1, 0];
    const c = this.vertex(bx, y1, bz, nx * out, up, nz * out, u1, v1, tint);
    const d = this.vertex(ax, y1, az, nx * out, up, nz * out, u0, v1, tint);
    this.index.add3(a, b, c);
    this.index.add3(a, c, d);
  }

  /** Flat upward-facing polygon with holes; UVs are metres divided by `tile`. */
  floor(rings: THREE.Vector2[][], y: number, tile: number, tint = 1): void {
    const [outline, ...holes] = rings;
    const base = this.position.length / 3;
    for (const p of rings.flat()) this.vertex(p.x, y, p.y, 0, 1, 0, p.x / tile, p.y / tile, tint);
    const all = rings.flat();
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(outline, holes)) {
      const [a, b, c] = [all[i], all[j], all[k]];
      const up = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y) > 0;
      this.index.add3(base + i, base + (up ? j : k), base + (up ? k : j));
    }
  }

  /** Thin flat strip on the ground along a direction. */
  strip(x: number, z: number, dirX: number, dirZ: number, length: number, width: number, y: number, round = false, wear = -1): void {
    const hx = (-dirZ * width) / 2;
    const hz = (dirX * width) / 2;
    const ex = dirX * length;
    const ez = dirZ * length;
    const [ox, up, oz] = round ? [-dirZ * 0.6, 0.8, dirX * 0.6] : [0, 1, 0];
    // Paint on a road is measured in metres, from a start of its own, with the wear in the whole steps of two (`wearPaint` in look.ts)
    const [u, v] = wear < 0 ? [0, 0] : [2 * Math.round(wear * 8), Math.abs((x * 7.3 + z * 3.1) % 500)];
    const [uw, vl] = wear < 0 ? [1, 1] : [width, length];
    const a = this.vertex(x + hx, y, z + hz, ox, up, oz, u, v);
    const b = this.vertex(x - hx, y, z - hz, 0, 1, 0, u + uw, v);
    const c = this.vertex(x - hx + ex, y, z - hz + ez, 0, 1, 0, u + uw, v + vl);
    const d = this.vertex(x + hx + ex, y, z + hz + ez, ox, up, oz, u, v + vl);
    this.index.add3(a, c, b);
    this.index.add3(a, d, c);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.position.used, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.normal.used, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.used, 2));
    if (this.tinted) g.setAttribute('color', new THREE.BufferAttribute(this.color.used, 3));
    const index = this.index.used;
    g.setIndex(new THREE.BufferAttribute(this.position.length / 3 > 65535 ? index : new Uint16Array(index), 1));
    g.computeBoundingSphere();
    return g;
  }

  /** Raw triangles for a physics mesh. */
  toCollider(): { vertices: Float32Array; indices: Uint32Array } {
    return { vertices: this.position.used, indices: this.index.used };
  }
}
