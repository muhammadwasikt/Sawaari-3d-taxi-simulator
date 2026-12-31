import { planHouse } from './house.ts';
import type { Plot } from './pack.ts';

export interface MeshData { pos: Float32Array; nor: Float32Array; col: Float32Array; idx: Uint32Array }

/** Grows typed lists; makes boxes and quads in the axes of a house. */
export class Builder {
  pos: number[] = []; nor: number[] = []; col: number[] = []; idx: number[] = [];

  quad(a: number[], b: number[], c: number[], d: number[], n: number[], t: number[]): void {
    const i = this.pos.length / 3;
    this.pos.push(...a, ...b, ...c, ...d);
    for (let k = 0; k < 4; k++) { this.nor.push(...n); this.col.push(t[0], t[1], t[2], 1); }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** x along the front (hx), z depth (hz), turned like a collider block. No bottom. */
  box(x: number, z: number, y0: number, y1: number, hx: number, hz: number, a: number, t: number[]): void {
    const c = Math.cos(a), s = Math.sin(a);
    const p = (u: number, y: number, v: number) => [x + c * u - s * v, y, z + s * u + c * v];
    const n = (u: number, v: number) => [c * u - s * v, 0, s * u + c * v];
    this.quad(p(hx, y0, -hz), p(hx, y1, -hz), p(hx, y1, hz), p(hx, y0, hz), n(1, 0), t);
    this.quad(p(-hx, y0, hz), p(-hx, y1, hz), p(-hx, y1, -hz), p(-hx, y0, -hz), n(-1, 0), t);
    this.quad(p(hx, y0, hz), p(hx, y1, hz), p(-hx, y1, hz), p(-hx, y0, hz), n(0, 1), t);
    this.quad(p(-hx, y0, -hz), p(-hx, y1, -hz), p(hx, y1, -hz), p(hx, y0, -hz), n(0, -1), t);
    this.quad(p(-hx, y1, -hz), p(-hx, y1, hz), p(hx, y1, hz), p(hx, y1, -hz), [0, 1, 0], t);
  }

  done(): MeshData {
    return { pos: new Float32Array(this.pos), nor: new Float32Array(this.nor), col: new Float32Array(this.col), idx: new Uint32Array(this.idx) };
  }
}

export function greyHouse(b: Builder, plot: Plot): void {
  const h = planHouse(plot);
  const g = 0.45 + (plot.seed % 97) / 400;
  b.box(plot.x, plot.z, 0, h.height, plot.w / 2, plot.d / 2, plot.face + Math.PI / 2, [g, g * 0.97, g * 0.92]);
}
