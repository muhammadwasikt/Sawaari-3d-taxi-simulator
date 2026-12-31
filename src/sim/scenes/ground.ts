/** What stands where: used to find room for vehicles, people and the camera of a scene. */

/** The outline of a vehicle on the ground. */
export interface Box {
  x: number;
  z: number;
  headingRad: number;
  halfW: number;
  halfL: number;
  /** Only the camera needs to know it. */
  height?: number;
  /** Not a vehicle but ground that people need: a hand's breadth away is far enough. */
  soft?: boolean;
}

export interface Post {
  x: number;
  z: number;
  radius: number;
}

export interface GroundSource {
  isRoad(x: number, z: number): boolean;
  /** Houses, water and everything behind the fence at the end of the map. */
  isSolid(x: number, z: number): boolean;
  /** Within a whole square metre the answer is always the same. */
  inSquares?: boolean;
  posts: readonly Post[];
  /** Benches, stalls and whatever else on the pavement is not round. */
  furniture?: readonly Box[];
  /** Crowns of trees: middle, radius, and from what height on they hide something. */
  crowns?: readonly { x: number; z: number; radius: number; from: number }[];
}

const CELL = 8;
/** Metres of the map from side to side of which answers are kept. */
const SQUARES = 1440;
/** Eight directions round a point. */
const ROUND = Array.from({ length: 8 }, (_, i) => [Math.sin((i * Math.PI) / 4), Math.cos((i * Math.PI) / 4)] as const);

export class Ground {
  private grid = new Map<number, Post[]>();
  private things = new Map<number, Box[]>();

  /** What is known of every square metre so far: nothing 0, free 1, solid 2. Houses and water are drawn in squares of a metre. */
  private squares = new Uint8Array(SQUARES * SQUARES);

  constructor(readonly source: GroundSource) {
    for (const p of source.posts) {
      const key = this.key(p.x, p.z);
      const list = this.grid.get(key);
      if (list) list.push(p);
      else this.grid.set(key, [p]);
    }
    // In every cell that it touches
    for (const b of source.furniture ?? []) {
      const r = Math.hypot(b.halfW, b.halfL);
      for (let i = Math.floor((b.x - r) / CELL); i <= Math.floor((b.x + r) / CELL); i++) for (let j = Math.floor((b.z - r) / CELL); j <= Math.floor((b.z + r) / CELL); j++) {
        const key = i * 65536 + j;
        this.things.set(key, [...(this.things.get(key) ?? []), b]);
      }
    }
  }

  private key(x: number, z: number): number {
    return Math.floor(x / CELL) * 65536 + Math.floor(z / CELL);
  }

  isRoad(x: number, z: number): boolean {
    return this.source.isRoad(x, z);
  }

  isSolid(x: number, z: number): boolean {
    const [i, j] = [Math.floor(x) + SQUARES / 2, Math.floor(z) + SQUARES / 2];
    if (!this.source.inSquares || i < 0 || j < 0 || i >= SQUARES || j >= SQUARES) return this.source.isSolid(x, z);
    const k = j * SQUARES + i;
    const known = this.squares[k];
    if (known) return known === 2;
    const solid = this.source.isSolid(x, z);
    this.squares[k] = solid ? 2 : 1;
    return solid;
  }

  /** Nothing solid within `r`. */
  clear(x: number, z: number, r: number): boolean {
    if (this.isSolid(x, z)) return false;
    // Mostly all of it lies in one square that is known to be free
    if (!this.source.inSquares || Math.floor(x - r) !== Math.floor(x + r) || Math.floor(z - r) !== Math.floor(z + r)) {
      for (const [sin, cos] of ROUND) if (this.isSolid(x + sin * r, z + cos * r)) return false;
    }
    // Asked a hundred thousand times while a city is prepared, so no lists are made
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
      const things = this.things.get(i * 65536 + j);
      if (things) for (const b of things) {
        // A box reaches no further than its two halves together
        const most = b.halfW + b.halfL + r;
        if (Math.abs(b.x - x) < most && Math.abs(b.z - z) < most && toBox(b, x, z) < r) return false;
      }
    }
    const reach = r + 1;
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
      const posts = this.grid.get(i * 65536 + j);
      if (posts) for (const p of posts) {
        const [dx, dz, near] = [p.x - x, p.z - z, p.radius + r];
        if (dx * dx + dz * dz < near * near) return false;
      }
    }
    return true;
  }

  /** It no longer stands there. */
  remove(thing: Box): void {
    for (const [key, list] of this.things) if (list.includes(thing)) this.things.set(key, list.filter((b) => b !== thing));
  }

  /** Furniture that may be within `r`. */
  thingsNear(x: number, z: number, r: number): Box[] {
    const out: Box[] = [];
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
      for (const b of this.things.get(i * 65536 + j) ?? []) if (!out.includes(b)) out.push(b);
    }
    return out;
  }

  private crownGrid: Map<number, { x: number; z: number; radius: number; from: number }[]> | null = null;
  /** Crowns of trees within `r`; a city has over a thousand. */
  crownsNear(x: number, z: number, r: number): { x: number; z: number; radius: number; from: number }[] {
    if (!this.crownGrid) {
      this.crownGrid = new Map();
      for (const c of this.source.crowns ?? []) {
        const key = Math.floor(c.x / 16) * 65536 + Math.floor(c.z / 16);
        const list = this.crownGrid.get(key);
        if (list) list.push(c);
        else this.crownGrid.set(key, [c]);
      }
    }
    const out: { x: number; z: number; radius: number; from: number }[] = [];
    for (let i = Math.floor((x - r) / 16); i <= Math.floor((x + r) / 16); i++) for (let j = Math.floor((z - r) / 16); j <= Math.floor((z + r) / 16); j++) {
      for (const c of this.crownGrid.get(i * 65536 + j) ?? []) if (Math.abs(c.x - x) <= r && Math.abs(c.z - z) <= r) out.push(c);
    }
    return out;
  }

  postsNear(x: number, z: number, r: number): Post[] {
    const out: Post[] = [];
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        for (const p of this.grid.get(i * 65536 + j) ?? []) if (Math.hypot(p.x - x, p.z - z) <= r + p.radius) out.push(p);
      }
    }
    return out;
  }

  /** Whether a vehicle has room here, with `room` metres to spare towards houses and posts. */
  fits(box: Box, room = 0.15): boolean {
    const [w, l] = [box.halfW + room, box.halfL + room];
    const [sin, cos] = [Math.sin(box.headingRad), Math.cos(box.headingRad)];
    const nl = Math.ceil((2 * l) / 0.9);
    const nw = Math.ceil((2 * w) / 0.9);
    for (let i = 0; i <= nl; i++) {
      for (let j = 0; j <= nw; j++) {
        const [a, b] = [-w + (2 * w * j) / nw, -l + (2 * l * i) / nl];
        if (this.isSolid(box.x + cos * a + sin * b, box.z - sin * a + cos * b)) return false;
      }
    }
    for (const b of this.thingsNear(box.x, box.z, Math.hypot(w, l))) if (gapBetween(box, b) <= room) return false;
    for (const p of this.postsNear(box.x, box.z, Math.hypot(w, l))) if (toBox(box, p.x, p.z) < p.radius + room) return false;
    return true;
  }

  /** The part of a vehicle that stands beside the carriageway, from 0 to 1. */
  offRoad(box: Box): number {
    const [sin, cos] = [Math.sin(box.headingRad), Math.cos(box.headingRad)];
    let off = 0;
    let all = 0;
    for (const k of [-1, -0.5, 0, 0.5, 1]) {
      for (const s of [-1, 0, 1]) {
        all++;
        if (!this.isRoad(box.x + cos * box.halfW * s + sin * box.halfL * k, box.z - sin * box.halfW * s + cos * box.halfL * k)) off++;
      }
    }
    return off / all;
  }
}

/** Distance from a point to a box; 0 inside. */
export function toBox(box: Box, x: number, z: number): number {
  const [dx, dz, sin, cos] = [x - box.x, z - box.z, Math.sin(box.headingRad), Math.cos(box.headingRad)];
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - box.halfW), Math.max(0, Math.abs(dx * sin + dz * cos) - box.halfL));
}

/** Free space between two boxes; 0 when they touch or overlap. Far apart a little less than there is. */
export function gapBetween(a: Box, b: Box): number {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const rough = Math.hypot(dx, dz) - a.halfL - a.halfW - b.halfL - b.halfW;
  if (rough > 20) return rough;
  const [sa, ca, sb, cb] = [Math.sin(a.headingRad), Math.cos(a.headingRad), Math.sin(b.headingRad), Math.cos(b.headingRad)];
  // Turned against each other: how wide the one is in the directions of the other
  const cross = Math.abs(sa * cb - ca * sb);
  const same = Math.abs(sa * sb + ca * cb);
  // The middle of the one, seen from the other, sideways and lengthwise
  const [ax, az] = [Math.abs(dx * ca - dz * sa), Math.abs(dx * sa + dz * ca)];
  const [bx, bz] = [Math.abs(dx * cb - dz * sb), Math.abs(dx * sb + dz * cb)];
  const apart =
    ax > a.halfW + b.halfW * same + b.halfL * cross ||
    az > a.halfL + b.halfL * same + b.halfW * cross ||
    bx > b.halfW + a.halfW * same + a.halfL * cross ||
    bz > b.halfL + a.halfL * same + a.halfW * cross;
  if (!apart) return 0;
  let least = Infinity;
  for (let k = 0; k < 4; k++) {
    const [u, v] = [k & 1 ? 1 : -1, k & 2 ? 1 : -1];
    least = Math.min(
      least,
      toBox(b, a.x + ca * a.halfW * u + sa * a.halfL * v, a.z - sa * a.halfW * u + ca * a.halfL * v),
      toBox(a, b.x + cb * b.halfW * u + sb * b.halfL * v, b.z - sb * b.halfW * u + cb * b.halfL * v)
    );
  }
  return least;
}

/** Whether `box` keeps `gap` metres from another, or a little from ground that people need. */
export const keeps = (box: Box, other: Box, gap: number): boolean =>
  Math.hypot(other.x - box.x, other.z - box.z) > box.halfL + other.halfL + box.halfW + other.halfW + gap || gapBetween(box, other) >= (other.soft ? Math.min(gap, 0.2) : gap);

/** The nearest place where something of this size fits, turned as it is. */
export const nearestRoom = (...args: Parameters<typeof nearestRoomSteps>): { x: number; z: number } | null => atOnce(nearestRoomSteps(...args));

export function* nearestRoomSteps(ground: Ground, box: Box, others: readonly Box[], gap: number, reach = 6, also: (at: Box) => boolean = () => true): Generator<void, { x: number; z: number } | null> {
  const ok = (x: number, z: number) => {
    const at = { ...box, x, z };
    return others.every((o) => keeps(at, o, gap)) && ground.fits(at) && also(at);
  };
  if (ok(box.x, box.z)) return { x: box.x, z: box.z };
  for (let r = 0.3; r <= reach; r += r < 1.5 ? 0.3 : 0.5) {
    const n = Math.max(8, Math.round(r * 7));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const [x, z] = [box.x + Math.sin(a) * r, box.z + Math.cos(a) * r];
      if (ok(x, z)) return { x, z };
      if (i % 6 === 5) yield;
    }
  }
  return null;
}

/** Long searches stop every now and then, so that they can be spread over several pictures. This does them in one go. */
export function atOnce<T>(work: Generator<unknown, T>): T {
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}

/** A way on foot round everything, or null. `room` is what a person, or two with a stretcher, need to each side. */
export const footpath = (...args: Parameters<typeof footpathSteps>): { x: number; z: number }[] | null => atOnce(footpathSteps(...args));

export function* footpathSteps(ground: Ground, from: { x: number; z: number }, to: { x: number; z: number }, others: readonly Box[], room = 0.45, longest = 18, also: (x: number, z: number) => boolean = () => true): Generator<void, { x: number; z: number }[] | null> {
  const STEP = 0.5;
  const margin = 7;
  const [x0, z0] = [Math.min(from.x, to.x) - margin, Math.min(from.z, to.z) - margin];
  const [nx, nz] = [Math.ceil((Math.abs(from.x - to.x) + 2 * margin) / STEP) + 1, Math.ceil((Math.abs(from.z - to.z) + 2 * margin) / STEP) + 1];
  if (nx * nz > 14000) return null;
  const state = new Int8Array(nx * nz);
  const free = (x: number, z: number) => also(x, z) && ground.clear(x, z, room) && others.every((o) => toBox(o, x, z) >= room);
  const open = (i: number, j: number) => {
    const k = j * nx + i;
    if (state[k] === 0) state[k] = free(x0 + i * STEP, z0 + j * STEP) ? 1 : -1;
    return state[k] === 1;
  };
  const cell = (p: { x: number; z: number }) => [Math.round((p.x - x0) / STEP), Math.round((p.z - z0) / STEP)] as const;
  const [[ai, aj], [bi, bj]] = [cell(from), cell(to)];
  const cost = new Float32Array(nx * nz).fill(Infinity);
  const back = new Int32Array(nx * nz).fill(-1);
  const heap: [number, number][] = [];
  const push = (f: number, k: number) => {
    heap.push([f, k]);
    for (let c = heap.length - 1; c > 0; ) {
      const p = (c - 1) >> 1;
      if (heap[p][0] <= heap[c][0]) break;
      [heap[p], heap[c]] = [heap[c], heap[p]];
      c = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let p = 0; ; ) {
        let c = p * 2 + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[p][0] <= heap[c][0]) break;
        [heap[p], heap[c]] = [heap[c], heap[p]];
        p = c;
      }
    }
    return top;
  };
  const start = aj * nx + ai;
  const goal = bj * nx + bi;
  // Both ends were tested by whoever asks; the grid may round them into something
  state[start] = state[goal] = 1;
  cost[start] = 0;
  push(0, start);
  let looked = 0;
  while (heap.length) {
    if (++looked % 6 === 0) yield;
    const [, k] = pop();
    if (k === goal) break;
    const [i, j] = [k % nx, Math.floor(k / nx)];
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        const [u, v] = [i + di, j + dj];
        if ((!di && !dj) || u < 0 || v < 0 || u >= nx || v >= nz || !open(u, v)) continue;
        const c = cost[k] + Math.hypot(di, dj) * STEP;
        const q = v * nx + u;
        if (c >= cost[q] - 1e-6 || c > longest) continue;
        cost[q] = c;
        back[q] = k;
        push(c + Math.hypot(u - bi, v - bj) * STEP, q);
      }
    }
  }
  if (!Number.isFinite(cost[goal])) return null;
  const raw: { x: number; z: number }[] = [{ ...to }];
  for (let k = back[goal]; k !== -1 && k !== start; k = back[k]) raw.unshift({ x: x0 + (k % nx) * STEP, z: z0 + Math.floor(k / nx) * STEP });
  raw.unshift({ ...from });
  // Pull the string tight
  const straight = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.15);
    for (let i = 1; i < n; i++) if (!free(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
    return true;
  };
  const out = [raw[0]];
  for (let i = 0; i < raw.length - 1; ) {
    let j = raw.length - 1;
    yield;
    while (j > i + 1 && !straight(raw[i], raw[j])) {
      j--;
      yield;
    }
    out.push(raw[j]);
    i = j;
  }
  return out;
}

export const pathLength = (p: readonly { x: number; z: number }[]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - p[i].x, q.z - p[i].z), 0);
