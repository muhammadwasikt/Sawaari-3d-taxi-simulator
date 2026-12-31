import type { SectorPack } from './pack.ts';

/** One direction of a road piece. Points of its middle line, in the order of travel */
export interface Way { road: number; from: number; to: number; p: number[]; length: number; w: number; rank: number; both: boolean; inside: boolean }

const RANK: Record<string, number> = { trunk: 4, primary: 4, secondary: 3, tertiary: 2, residential: 1, unclassified: 1, service: 0 };

/** The roads as something to travel on, for wheels and for feet */
export class Ways {
  readonly list: Way[] = [];
  private out = new Map<number, Way[]>();

  constructor(pack: SectorPack) {
    pack.roads.forEach((r, i) => {
      const add = (from: number, to: number, p: number[]) => {
        let length = 0;
        for (let k = 0; k + 3 < p.length; k += 2) length += Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]);
        const w: Way = { road: i, from, to, p, length, w: r.w, rank: RANK[r.k] ?? 1, both: !r.o, inside: !!r.in };
        this.list.push(w);
        const l = this.out.get(from);
        if (l) l.push(w); else this.out.set(from, [w]);
      };
      add(r.a, r.b, r.p);
      const back: number[] = [];
      for (let k = r.p.length - 2; k >= 0; k -= 2) back.push(r.p[k], r.p[k + 1]);
      add(r.b, r.a, back); // walkers go both ways; wheels ask `allowed`
    });
    this.oneWay = new Set(this.list.filter((w, i) => i % 2 === 1 && !w.both));
  }
  private oneWay: Set<Way>;
  /** Against a one-way road? */
  allowed(w: Way): boolean { return !this.oneWay.has(w); }

  /** Ways that pass within `far` metres of a point; wide roads are listed more often, for there is more life on them */
  around(x: number, z: number, far: number): Way[] {
    const out: Way[] = [];
    for (const w of this.list) {
      if (!w.inside || w.rank < 1) continue;
      for (let k = 0; k < w.p.length; k += 2) if (Math.hypot(w.p[k] - x, w.p[k + 1] - z) < far + w.length / 2) { for (let n = 0; n < w.rank * (w.length > 25 ? 2 : 1); n++) out.push(w); break; }
    }
    return out;
  }

  from(node: number): readonly Way[] { return this.out.get(node) ?? []; }

  /** Point on a way after `s` metres, `off` metres to the left of its middle. Writes x, z, direction */
  static at(w: Way, s: number, off: number, out: { x: number; z: number; dx: number; dz: number }): void {
    const p = w.p;
    let k = 0, left = Math.max(0, Math.min(w.length, s));
    for (; k + 5 < p.length; k += 2) {
      const l = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]);
      if (left <= l) break;
      left -= l;
    }
    const ex = p[k + 2] - p[k], ez = p[k + 3] - p[k + 1], l = Math.hypot(ex, ez) || 1;
    out.dx = ex / l; out.dz = ez / l;
    out.x = p[k] + out.dx * left - out.dz * off; out.z = p[k + 1] + out.dz * left + out.dx * off;
  }

  /** Which way next: rather straight on, back only from a dead end */
  next(w: Way, r: number, good: (n: Way) => boolean): Way | null {
    const n = w.p.length, ax = w.p[n - 2] - w.p[n - 4], az = w.p[n - 1] - w.p[n - 3], al = Math.hypot(ax, az) || 1;
    const c: [Way, number][] = [];
    let sum = 0;
    for (const o of this.from(w.to)) {
      if (o.road === w.road || !good(o)) continue;
      const bx = o.p[2] - o.p[0], bz = o.p[3] - o.p[1], cos = (ax * bx + az * bz) / (al * (Math.hypot(bx, bz) || 1));
      const k = cos > 0.8 ? 3 : cos > -0.4 ? 1 : 0.02;
      c.push([o, k]); sum += k;
    }
    let v = r * sum;
    for (const [o, k] of c) if ((v -= k) <= 0) return o;
    return c.at(-1)?.[0] ?? null;
  }
}
