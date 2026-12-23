import * as THREE from 'three';

/** Collects quads and triangles that share one material into a single geometry. */
export class MeshBuffer {
  private position: number[] = [];
  private normal: number[] = [];
  private uv: number[] = [];
  private color: number[] = [];
  private index: number[] = [];

  constructor(private readonly tinted = false) {}

  get isEmpty(): boolean {
    return this.index.length === 0;
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, tint = 1): number {
    this.position.push(x, y, z);
    this.normal.push(nx, ny, nz);
    this.uv.push(u, v);
    if (this.tinted) this.color.push(tint, tint, tint);
    return this.position.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.index.push(a, b, c);
  }

  /** Upright wall from (ax, az) to (bx, bz), facing the right-hand side of that direction. */
  wall(
    ax: number, az: number, bx: number, bz: number,
    y0: number, y1: number,
    u0: number, u1: number, v0: number, v1: number,
    tint = 1
  ): void {
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const nx = -(bz - az) / len;
    const nz = (bx - ax) / len;
    const a = this.vertex(ax, y0, az, nx, 0, nz, u0, v0, tint);
    const b = this.vertex(bx, y0, bz, nx, 0, nz, u1, v0, tint);
    const c = this.vertex(bx, y1, bz, nx, 0, nz, u1, v1, tint);
    const d = this.vertex(ax, y1, az, nx, 0, nz, u0, v1, tint);
    this.index.push(a, b, c, a, c, d);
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
      this.index.push(base + i, base + (up ? j : k), base + (up ? k : j));
    }
  }

  /** Thin flat strip on the ground along a direction. */
  strip(x: number, z: number, dirX: number, dirZ: number, length: number, width: number, y: number): void {
    const hx = (-dirZ * width) / 2;
    const hz = (dirX * width) / 2;
    const ex = dirX * length;
    const ez = dirZ * length;
    const a = this.vertex(x + hx, y, z + hz, 0, 1, 0, 0, 0);
    const b = this.vertex(x - hx, y, z - hz, 0, 1, 0, 1, 0);
    const c = this.vertex(x - hx + ex, y, z - hz + ez, 0, 1, 0, 1, 1);
    const d = this.vertex(x + hx + ex, y, z + hz + ez, 0, 1, 0, 0, 1);
    this.index.push(a, c, b, a, d, c);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.tinted) g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }

  /** Raw triangles for a physics mesh. */
  toCollider(): { vertices: Float32Array; indices: Uint32Array } {
    return { vertices: new Float32Array(this.position), indices: new Uint32Array(this.index) };
  }
}
