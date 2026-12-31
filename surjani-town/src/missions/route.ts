import type { SectorPack } from '../world/pack.ts';

export interface Spot { x: number; z: number }
export interface Route { p: number[]; length: number }
interface Foot { road: number; t: number; x: number; z: number; away: number }

/** The way through the streets from one place to another, for the maps and for fair times. One-way roads are ignored: one may walk. */
export class Router {
  private next: { to: number; road: number; l: number }[][] = [];
  private long: number[] = [];
  constructor(private pack: SectorPack) {
    for (let i = 0; i < pack.nodes.length / 2; i++) this.next.push([]);
    pack.roads.forEach((r, i) => {
      let l = 0;
      for (let k = 0; k + 3 < r.p.length; k += 2) l += Math.hypot(r.p[k + 2] - r.p[k], r.p[k + 3] - r.p[k + 1]);
      this.long.push(l);
      if (!r.in) return;
      this.next[r.a].push({ to: r.b, road: i, l }); this.next[r.b].push({ to: r.a, road: i, l });
    });
  }

  /** Nearest point on a street that can be entered */
  foot({ x, z }: Spot): Foot {
    let best: Foot = { road: -1, t: 0, x, z, away: Infinity };
    this.pack.roads.forEach((r, i) => {
      if (!r.in) return;
      let run = 0;
      for (let k = 0; k + 3 < r.p.length; k += 2) {
        const ax = r.p[k], az = r.p[k + 1], ex = r.p[k + 2] - ax, ez = r.p[k + 3] - az, l = Math.hypot(ex, ez) || 1e-6;
        const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (l * l))), px = ax + ex * u, pz = az + ez * u, d = Math.hypot(px - x, pz - z);
        if (d < best.away) best = { road: i, t: run + l * u, x: px, z: pz, away: d };
        run += l;
      }
    });
    return best;
  }

  /** Points of road `i` between two distances along it */
  private piece(i: number, from: number, to: number): number[] {
    const p = this.pack.roads[i].p, a = Math.min(from, to), b = Math.max(from, to), out: number[] = [];
    let run = 0;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const l = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]), at = (d: number) => [p[k] + ((p[k + 2] - p[k]) * d) / (l || 1), p[k + 1] + ((p[k + 3] - p[k + 1]) * d) / (l || 1)];
      if (run + l >= a && run <= b) { if (!out.length) out.push(...at(Math.max(0, a - run))); out.push(...at(Math.min(l, b - run))); }
      run += l;
    }
    if (from <= to) return out;
    const back: number[] = [];
    for (let k = out.length - 2; k >= 0; k -= 2) back.push(out[k], out[k + 1]);
    return back;
  }

  find(from: Spot, to: Spot): Route | null {
    const a = this.foot(from), b = this.foot(to);
    if (a.road < 0 || b.road < 0) return null;
    const ends = [from.x, from.z], close = [to.x, to.z];
    if (a.road === b.road) return measure([...ends, ...this.piece(a.road, a.t, b.t), ...close]);
    const ra = this.pack.roads[a.road], rb = this.pack.roads[b.road], cost = new Float64Array(this.next.length).fill(Infinity), via = new Map<number, { from: number; road: number }>();
    const heap: [number, number][] = [];
    const push = (n: number, c: number) => {
      cost[n] = c; heap.push([c, n]);
      for (let i = heap.length - 1; i > 0;) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) { heap[0] = last; for (let i = 0; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } }
      return top;
    };
    push(ra.a, a.t);
    if (this.long[a.road] - a.t < cost[ra.b]) push(ra.b, this.long[a.road] - a.t);
    const goal = new Map([[rb.a, b.t], [rb.b, this.long[b.road] - b.t]]);
    let end = -1, best = Infinity;
    while (heap.length) {
      const [c, n] = pop();
      if (c > cost[n]) continue;
      if (c >= best) break;
      const g = goal.get(n);
      if (g !== undefined && c + g < best) { best = c + g; end = n; }
      for (const e of this.next[n]) if (c + e.l < cost[e.to]) { push(e.to, c + e.l); via.set(e.to, { from: n, road: e.road }); }
    }
    if (end < 0) return null;
    const parts: number[][] = [this.piece(b.road, end === rb.a && !(rb.a === rb.b && goal.get(end) !== b.t) ? 0 : this.long[b.road], b.t)];
    let n = end;
    for (let v = via.get(n); v; v = via.get(n)) { const r = this.pack.roads[v.road]; parts.push(this.piece(v.road, r.a === v.from ? 0 : this.long[v.road], r.a === v.from ? this.long[v.road] : 0)); n = v.from; }
    parts.push(this.piece(a.road, a.t, n === ra.a ? 0 : this.long[a.road]));
    return measure([...ends, ...parts.reverse().flat(), ...close]);
  }
}

function measure(p: number[]): Route {
  let length = 0;
  for (let k = 0; k + 3 < p.length; k += 2) length += Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]);
  return { p, length };
}
