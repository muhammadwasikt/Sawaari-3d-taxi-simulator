import { insidePolygon, type SectorPack } from './pack.ts';

const SLOPE = 0.8;

/** Height of the ground: nought, except in the sunken strips between two carriageways. Same shape as the drawn ground. */
export class Heights {
  private strips: { p: number[]; depth: number; box: [number, number, number, number] }[] = [];

  constructor(pack: SectorPack) {
    for (const s of pack.strips) {
      if (!s.sunk) continue;
      const xs = s.p.filter((_, i) => i % 2 === 0), ys = s.p.filter((_, i) => i % 2 === 1);
      this.strips.push({ p: s.p, depth: s.w > 4 ? -0.35 : -0.18, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
    }
  }

  touches(x0: number, z0: number, x1: number, z1: number): boolean {
    return this.strips.some((s) => s.box[0] < x1 && s.box[2] > x0 && s.box[1] < z1 && s.box[3] > z0);
  }

  at(x: number, z: number): number {
    for (const { p, depth, box } of this.strips) {
      if (x < box[0] || x > box[2] || z < box[1] || z > box[3] || !insidePolygon(p, x, z)) continue;
      let near = Infinity;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const ex = p[i] - p[j], ez = p[i + 1] - p[j + 1];
        const t = Math.max(0, Math.min(1, ((x - p[j]) * ex + (z - p[j + 1]) * ez) / (ex * ex + ez * ez || 1)));
        near = Math.min(near, Math.hypot(x - p[j] - t * ex, z - p[j + 1] - t * ez));
      }
      return depth * Math.min(1, near / SLOPE);
    }
    return 0;
  }
}
