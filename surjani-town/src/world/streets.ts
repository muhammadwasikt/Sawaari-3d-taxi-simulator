import { random } from '../core/random.ts';
import type { House } from './house.ts';
import { dye, type Colour } from './layers.ts';
import { inBazaar, insidePolygon, type SectorPack } from './pack.ts';

/** A thing beside the road. `face` is the way its front looks, as for houses. r, h: round collider, if any */
export interface Item { part: string; x: number; y: number; z: number; face: number; s: number; r: number; h: number; tint: number; /** colour of what can be dyed */ dye?: Colour }
export interface Wire { a: [number, number, number]; b: [number, number, number]; sag: number; thick: number }
export interface Parked { kind: string; x: number; z: number; yaw: number; look: number }
/** Somebody whose place this is: a seller, a customer, a man over his tea. y: the floor under the feet; seat: height of what one sits on */
export interface Post { x: number; y: number; z: number; heading: number; does: 'idle' | 'talk' | 'sit'; seat: number; woman: boolean; seed: number; /** behind a counter: stays whatever comes */ inside: boolean }
export interface Streets { items: Item[]; wires: Wire[]; parked: Parked[]; posts: Post[] }

/** Is this spot free of houses, by a margin? */
class Plots {
  private cells = new Map<number, House[]>();
  constructor(houses: House[]) {
    for (const h of houses) {
      const k = this.key(h.plot.x, h.plot.z), c = this.cells.get(k);
      if (c) c.push(h); else this.cells.set(k, [h]);
    }
  }
  private key(x: number, z: number): number { return Math.floor(x / 32) * 8192 + Math.floor(z / 32); }
  /** Distance to the nearest house wall, up to 30 m */
  room(x: number, z: number): number {
    let best = 30;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const { plot: p } of this.cells.get(this.key(x + i * 32, z + j * 32)) ?? []) {
      const dx = x - p.x, dz = z - p.z, c = Math.cos(p.face), s = Math.sin(p.face);
      const u = Math.abs(dx * c + dz * s) - p.d / 2, v = Math.abs(dz * c - dx * s) - p.w / 2;
      best = Math.min(best, u > 0 && v > 0 ? Math.hypot(u, v) : Math.max(u, v));
    }
    return best;
  }
}

/** Distance from a point to the nearest road edge; below nought on the road */
class Roads {
  private cells = new Map<number, number[]>();
  constructor(pack: SectorPack) {
    for (const r of pack.roads) for (let i = 0; i + 3 < r.p.length; i += 2) {
      const s = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.w / 2];
      const n = Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) / 16) + 1, seen = new Set<number>();
      for (let k = 0; k <= n; k++) seen.add(this.key(s[0] + ((s[2] - s[0]) * k) / n, s[1] + ((s[3] - s[1]) * k) / n));
      for (const k of seen) { const c = this.cells.get(k); if (c) c.push(...s); else this.cells.set(k, [...s]); }
    }
  }
  private key(x: number, z: number): number { return Math.floor(x / 24) * 8192 + Math.floor(z / 24); }
  room(x: number, z: number): number {
    let best = 20;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = this.cells.get(this.key(x + i * 24, z + j * 24));
      if (!c) continue;
      for (let k = 0; k < c.length; k += 5) {
        const ex = c[k + 2] - c[k], ez = c[k + 3] - c[k + 1], t = Math.max(0, Math.min(1, ((x - c[k]) * ex + (z - c[k + 1]) * ez) / (ex * ex + ez * ez || 1)));
        best = Math.min(best, Math.hypot(x - c[k] - t * ex, z - c[k + 1] - t * ez) - c[k + 4]);
      }
    }
    return best;
  }
}

const TARPS = ['#3a6ea5', '#c9c2ae', '#b5542f', '#3f7f5f', '#d8cfb8', '#5b86b0', '#a5894f'].map(dye);

const rankOf = (k: string): number => ({ trunk: 4, primary: 4, secondary: 3, tertiary: 2 })[k] ?? 1;

/** Points every `step` metres along a line of numbers, with the way it goes */
function* along(p: number[], step: number, first: number): Generator<[number, number, number, number]> {
  let left = first;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz);
    if (l < 0.01) continue;
    for (; left < l; left += step) yield [p[i] + (dx / l) * left, p[i + 1] + (dz / l) * left, dx / l, dz / l];
    left -= l;
  }
}

export function planStreets(pack: SectorPack, houses: House[]): Streets {
  const plots = new Plots(houses), roads = new Roads(pack), items: Item[] = [], wires: Wire[] = [], parked: Parked[] = [], posts: Post[] = [];
  const taken = new Map<number, [number, number, number][]>();
  const cell = (x: number, z: number) => Math.floor(x / 8) * 8192 + Math.floor(z / 8);
  /** Puts a thing down if nothing else stands there */
  const put = (part: string, x: number, z: number, face: number, { s = 1, r = 0, h = 2, room = 1, y = 0, tint = 0 } = {}): boolean => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b, q] of taken.get(cell(x + i * 8, z + j * 8)) ?? []) if (Math.hypot(a - x, b - z) < q + room) return false;
    const k = cell(x, z), c = taken.get(k);
    if (c) c.push([x, z, room]); else taken.set(k, [[x, z, room]]);
    items.push({ part, x, y, z, face, s, r, h, tint });
    return true;
  };

  const shopsNear = (x: number, z: number) => { let n = 0; for (const h of houses) if (h.kind === 'shops' && Math.abs(h.plot.x - x) < 14 && Math.abs(h.plot.z - z) < 14) n++; return n; };

  // ---- poles first: everything else goes round them. Roads are cut at every crossing, so chain them again
  const chains = chain(pack);
  chains.forEach((c, n) => {
    const r = random(n * 97 + 13), rank = rankOf(c.k);
    if (rank === 1 && c.length < 45 && r() < 0.6) return;
    const side = r() < 0.5 ? -1 : 1;
    let last: Item | null = null, count = 0;
    for (const [x, z, dx, dz] of along(c.p, rank >= 2 ? 38 : 31, 6)) {
      let spot: [number, number] | null = null;
      for (const s of [side, -side]) for (const off of [c.w / 2 + 0.75, c.w / 2 + 0.4, c.w / 2 + 1.6]) {
        const px = x - dz * off * s, pz = z + dx * off * s;
        if (!spot && plots.room(px, pz) > 0.35 && roads.room(px, pz) > 0.25) spot = [px, pz];
      }
      if (!spot) { last = null; continue; }
      const face = Math.atan2(dz, dx); // crossarms stand across the road
      const box = count % 7 === 4 && rank <= 2;
      if (!put(box ? 'transformer' : 'pole', spot[0], spot[1], face, { r: box ? 0 : 0.2, h: 8, room: box ? 1.6 : 0.8 })) { last = null; continue; }
      const now = items.at(-1)!;
      if (box) for (const t of [-1.1, 1.1]) items.push({ part: '', x: now.x - Math.sin(face) * t, y: 0, z: now.z + Math.cos(face) * t, face, s: 1, r: 0.24, h: 8, tint: 0 });
      if (last) {
        const end = (i: Item, t: number, y: number): [number, number, number] => [i.x - Math.sin(i.face) * t, y, i.z + Math.cos(i.face) * t];
        const flip = Math.cos(last.face - now.face) < 0 ? -1 : 1, d = Math.hypot(now.x - last.x, now.z - last.z);
        for (const [t, y] of [[-0.62, 8.62], [0, 8.85], [0.62, 8.62], [-0.62, 7.62], [0.62, 7.62]]) {
          wires.push({ a: end(last, t * flip, last.part === 'transformer' && y > 8 ? 8.3 : y), b: end(now, t, box && y > 8 ? 8.3 : y), sag: d * (0.014 + r() * 0.014), thick: 0.013 });
        }
        if (r() < 0.6) wires.push({ a: end(last, 0.1, 6.9), b: end(now, 0.1, 7.0), sag: d * 0.018, thick: 0.02 });
      }
      last = now; count++;
      // Lines into the houses next to the pole
      let drops = 0;
      for (const h of houses) {
        const d = Math.hypot(h.plot.x - now.x, h.plot.z - now.z);
        if (d > 19 || h.kind === 'shed' || drops > 3 || r() < 0.4) continue;
        // Over a wide road no line crosses to a house: buses pass there, and a kite of the children
        if (rank >= 2 && ((h.plot.x - now.x) * -dz + (h.plot.z - now.z) * dx) * ((now.x - x) * -dz + (now.z - z) * dx) < 0) continue;
        const { plot: p } = h, fx = p.x + (Math.cos(p.face) * p.d) / 2, fz = p.z + (Math.sin(p.face) * p.d) / 2;
        wires.push({ a: [now.x, 7.3, now.z], b: [fx - Math.sin(p.face) * p.w * 0.35, Math.min(h.height - 0.2, 5.4), fz + Math.cos(p.face) * p.w * 0.35], sag: 0.35, thick: 0.011 });
        drops++;
      }
    }
  });

  // ---- lamps the map knows
  for (const [x, z] of pack.lamps) {
    let best = 1e9, face = 0;
    for (const r of pack.roads) for (let i = 0; i + 3 < r.p.length; i += 2) {
      const mx = (r.p[i] + r.p[i + 2]) / 2, mz = (r.p[i + 1] + r.p[i + 3]) / 2;
      if (Math.abs(mx - x) > 90 || Math.abs(mz - z) > 90 || rankOf(r.k) < 2) continue;
      const ex = r.p[i + 2] - r.p[i], ez = r.p[i + 3] - r.p[i + 1], t = Math.max(0, Math.min(1, ((x - r.p[i]) * ex + (z - r.p[i + 1]) * ez) / (ex * ex + ez * ez || 1)));
      const qx = r.p[i] + ex * t, qz = r.p[i + 1] + ez * t, d = Math.hypot(qx - x, qz - z);
      if (d < best) { best = d; face = Math.atan2(qz - z, qx - x); }
    }
    put('lamp', x, z, face, { r: 0.15, h: 7, room: 0.6 });
  }
  for (const [x, z] of pack.pylons) put('pylon', x, z, 0.1, { r: 2.4, h: 6, room: 4 });

  /** Leaves a gap where nothing else may stand */
  const keep = (x: number, z: number, room: number): boolean => {
    const n = items.length, ok = put('', x, z, 0, { room });
    items.length = n;
    return ok;
  };
  const post = (x: number, z: number, heading: number, does: Post['does'], seed: number, more: Partial<Post> = {}) => posts.push({ x, y: 0, z, heading, does, seat: 0, woman: false, seed, inside: false, ...more });

  // ---- barrows and stands of the bazaar, each with its seller and now and then a customer
  chains.forEach((c, n) => {
    if (rankOf(c.k) < 2) return;
    const r = random(n * 61 + 41);
    for (const side of [-1, 1]) for (const [x, z, dx, dz] of along(c.p, 3, r() * 3)) {
      const t = r(), busy = inBazaar(pack, x, z), wide = 1.35;
      const part = t < 0.3 ? 'cart' : t < 0.55 ? 'stall_veg' : t < 0.68 ? 'stall_juice' : t < 0.86 ? 'stall_sacks' : 'stall_cloth';
      if (r() > (busy ? 0.95 : 0.15)) continue;
      for (const off of [c.w / 2 + 1.1, c.w / 2 + 1.8]) {
        const nx = -dz * side, nz = dx * side, px = x + nx * off, pz = z + nz * off;
        const free = Math.min(plots.room(px, pz), plots.room(px + dx * wide, pz + dz * wide), plots.room(px - dx * wide, pz - dz * wide));
        // Shops near by, but a way left between them and the stand
        if (free < 1.9 || free > 9 || roads.room(px, pz) < 0.75 || inStrip(pack, px, pz) || shopsNear(px, pz) < 2) continue;
        if (!put(part, px, pz, Math.atan2(-nz, -nx), { r: 0.85, h: 1.6, room: busy ? 1.4 : 2.1 })) continue;
        const to = Math.atan2(-nx, -nz), seed = Math.floor(r() * 1e9);
        post(px + nx * 1.15 + dx * 0.3, pz + nz * 1.15 + dz * 0.3, to, r() < 0.5 ? 'talk' : 'idle', seed);
        const guests = busy ? 1 + Math.floor(r() * 2) : r() < 0.35 ? 0 : r() < 0.7 ? 1 : 2;
        for (let g = 0; g < guests; g++) { const a = (g ? -0.75 : 0.15) + r() * 0.65, far = 1.0 + r() * r() * 1.1; post(px - nx * far + dx * a, pz - nz * far + dz * a, to + Math.PI + (r() - 0.5) * 1.5, r() < 0.4 ? 'talk' : 'idle', seed + 1 + g, { woman: r() < 0.45 }); }
        break;
      }
    }
  });

  // ---- life of the shops: who sells, who buys, and the row of motorcycles outside
  for (const h of houses) {
    const { plot: p } = h;
    if (!p.inside || (h.kind !== 'shops' && h.kind !== 'flats')) continue;
    const r = random(h.seed ^ 0x51ed270b), c = Math.cos(p.face), s = Math.sin(p.face), deep = Math.max(0, ...h.steps.map((q) => q.deep));
    const spot = (along: number, out: number): [number, number] => [p.x + c * (p.d / 2 + out) - s * along, p.z + s * (p.d / 2 + out) + c * along];
    const outward = Math.atan2(c, s);
    for (const o of h.openings) {
      if (!o.part.startsWith('shop') || o.part === 'shop_shut') continue;
      const seed = Math.floor(r() * 1e9);
      const front = -h.over;
      if (r() < 0.75) { const [x, z] = spot(o.x + (o.part === 'shop_store' ? -0.3 : 0.45), front - (o.part === 'shop_store' ? 0.95 : 0.8)); post(x, z, outward + (r() - 0.5) * 0.5, r() < 0.4 ? 'talk' : 'idle', seed, { y: h.plinth, inside: true }); }
      if (p.apron > deep + 1 && r() < 0.5) {
        const [x, z] = spot(o.x - 0.2 + (r() - 0.5) * 0.8, deep + 0.45);
        if (roads.room(x, z) > 0.1 && plots.room(x, z) > 0.3 && keep(x, z, 0.4)) post(x, z, outward + Math.PI + (r() - 0.5) * 0.7, r() < 0.5 ? 'talk' : 'idle', seed + 1, { woman: r() < 0.35 });
      }
      if (r() < 0.22) { const [x, z] = spot(o.x + 0.2, deep + 0.35); if (p.apron > deep + 1.6 && plots.room(x, z) > 0.3) put('crates', x, z, p.face, { r: 0.4, h: 0.7, room: 0.75 }); }
    }
    // Where the market is thick, tarpaulins hang from the walls out over the way
    if (inBazaar(pack, p.x, p.z) && p.apron > 3.8 && r() < 0.8) {
      const [x, z] = spot(0, 0.02), d = Math.floor(r() * TARPS.length);
      items.push({ part: 'tarp', x, y: 0.28 + r() * 0.25, z, face: p.face, s: 1, r: 0, h: 0, tint: 1, dye: TARPS[d] });
    }
    // Noses to the shop, side by side
    if (p.apron < deep + 2.6 || r() > 0.5) continue;
    const many = Math.min(Math.floor((p.w - 0.6) / 0.85), 2 + Math.floor(r() * 4)), from = (r() - 0.5) * Math.max(0, p.w - many * 0.85);
    for (let k = 0; k < many; k++) {
      if (r() < 0.2) continue;
      const [x, z] = spot(from + (k - (many - 1) / 2) * 0.85, deep + 2.0 + (r() - 0.5) * 0.3);
      if (roads.room(x + c * 0.95, z + s * 0.95) < 0.2 || plots.room(x, z) < 1 || !keep(x, z, 0.42)) continue;
      parked.push({ kind: 'motorcycle', x, z, yaw: outward + Math.PI + (r() - 0.5) * 0.22, look: Math.floor(r() * 1e6) });
    }
  }

  // ---- left at the side of the bigger roads: rickshaws waiting for a fare, cars, vans
  chains.forEach((c, n) => {
    if (rankOf(c.k) < 2) return;
    const r = random(n * 71 + 3);
    for (const side of [-1, 1]) for (const [x, z, dx, dz] of along(c.p, 12, r() * 12)) {
      if (r() > 0.4) continue;
      const t = r(), kind = t < 0.5 ? 'rickshaw' : t < 0.8 ? 'hatchback' : 'van', nx = -dz * side, nz = dx * side, off = c.w / 2 + 0.95, px = x + nx * off, pz = z + nz * off;
      if ([-1.7, 0, 1.7].some((q) => plots.room(px + dx * q, pz + dz * q) < 1.5 || roads.room(px + dx * q, pz + dz * q) < 0.7) || inStrip(pack, px, pz) || !keep(px, pz, 1.9)) continue;
      parked.push({ kind, x: px, z: pz, yaw: Math.atan2(dx, dz) + (side > 0 ? Math.PI : 0) + (r() - 0.5) * 0.1, look: Math.floor(r() * 1e6) });
    }
  });

  // ---- what stands before the houses, for anybody to take
  for (const h of houses) {
    const { plot: p } = h, r = random(h.seed ^ 0x3c6ef372);
    if (!p.inside || p.apron < 1.1 || r() > (h.kind === 'shops' ? 0.5 : 0.2)) continue;
    const t = r(), kind = p.apron < 2.6 || t < 0.62 ? 'motorcycle' : t < 0.75 ? 'rickshaw' : t < 0.9 ? 'hatchback' : 'van';
    const half = { motorcycle: 0.35, rickshaw: 0.7, hatchback: 0.75, van: 0.75 }[kind], long = kind === 'motorcycle' ? 0.95 : 1.7;
    const deep = Math.max(0, ...h.steps.map((q) => q.deep)), out = p.d / 2 + deep + half + 0.3, along = (r() - 0.5) * Math.max(0, p.w - 1.5);
    const c = Math.cos(p.face), s = Math.sin(p.face), x = p.x + c * out - s * along, z = p.z + s * out + c * along;
    if (deep + half * 2 + 0.3 > p.apron + (kind === 'motorcycle' ? 0.5 : 0.2)) continue;
    const yaw = Math.atan2(-s, c) + (r() < 0.5 ? 0 : Math.PI);
    if ([-long, long].some((q) => plots.room(x - s * q, z + c * q) < half + 0.1 || roads.room(x - s * q, z + c * q) < (kind === 'motorcycle' ? -0.4 : 0))) continue;
    if (kind === 'hatchback' && r() < 0.5) { put('car_cover', x, z, Math.PI / 2 - yaw, { r: 0.75, h: 1.3, room: long + 0.2 }); continue; }
    const before = items.length;
    if (!put('', x, z, 0, { room: long + 0.2 })) continue;
    items.length = before;
    parked.push({ kind, x, z, yaw, look: h.seed });
  }

  // ---- strips between carriageways: railing by the bus road, bushes and grass in the sunken ones
  pack.strips.forEach((s, n) => {
    const r = random(n * 31 + 7);
    const xs = s.p.filter((_, i) => i % 2 === 0), zs = s.p.filter((_, i) => i % 2 === 1);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    if (s.main && s.w > 5) {
      const ring = [...s.p, s.p[0], s.p[1]];
      for (const [x, z, dx, dz] of along(ring, 2, 1)) {
        const nx = -dz, nz = dx, k = insidePolygon(s.p, x + nx * 0.7, z + nz * 0.7) ? 1 : -1;
        put('fence', x + nx * 0.6 * k, z + nz * 0.6 * k, Math.atan2(nz, nx), { r: 0.6, h: 1.6, room: 0.35 });
      }
    }
    const area = (x1 - x0) * (z1 - z0);
    for (let i = 0; i < Math.min(1400, area / (s.main ? 26 : 5)); i++) {
      const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0);
      if (!insidePolygon(s.p, x, z) || roads.room(x, z) < 0.9) continue;
      const t = r(), y = s.sunk ? (s.w > 4 ? -0.33 : -0.17) : 0;
      if (t < 0.34) put('bush_a', x, z, r() * 6.3, { s: 0.22 + r() * 0.2, room: 0.5, y, tint: r() }); // tufts of grass
      else if (t < 0.5) put('bush_a', x, z, r() * 6.3, { s: 0.5 + r() * 0.75, room: 1.1, y, tint: r() });
      else if (t < 0.6) put('keekar_a', x, z, r() * 6.3, { s: 0.7 + r() * 0.35, r: 0.12, room: 2.6, y, tint: r() });
      else if (t < 0.65) put('heap_trash', x, z, r() * 6.3, { s: 0.6 + r() * 0.4, room: 1.4, y });
      else if (t < 0.72 && s.w > 3) put('neem_a', x, z, r() * 6.3, { s: 0.8 + r() * 0.3, r: 0.2, room: 4, y, tint: r() });
    }
  });

  // ---- along every road, between its edge and the houses
  pack.roads.forEach((road, n) => {
    const r = random(n * 53 + 29), rank = rankOf(road.k);
    if (road.k === 'service') return;
    for (const [x, z, dx, dz] of along(road.p, 7, r() * 7)) {
      if (rank === 1 && r() < 0.045) { put('manhole', x, z, 0, { room: 1.2 }); continue; }
      const s = r() < 0.5 ? -1 : 1, off = road.w / 2 + 0.7 + r() * 2.6;
      const px = x - dz * off * s, pz = z + dx * off * s, free = plots.room(px, pz), t = r();
      if (roads.room(px, pz) < 0.35 || inStrip(pack, px, pz)) continue;
      const face = Math.atan2(-dx * s, dz * s), turn = r() * 6.3;
      if (free > 5) { // open ground
        if (t < 0.1) put('keekar_a', px, pz, turn, { s: 0.75 + r() * 0.4, r: 0.12, room: 2.4, tint: r() });
        else if (t < 0.32) put('bush_a', px, pz, turn, { s: 0.5 + r() * 0.8, room: 1, tint: r() });
        else if (t < 0.4) put('heap_rubble', px, pz, turn, { s: 0.7 + r() * 0.6, r: 0.5, h: 0.5, room: 1.7 });
        else if (t < 0.46) put('heap_trash', px, pz, turn, { s: 0.7 + r() * 0.5, room: 1.3 });
        else if (t < 0.5) put('neem_a', px, pz, turn, { s: 0.85 + r() * 0.3, r: 0.2, room: 3.5, tint: r() });
      } else if (free > 2.1) {
        if (t < 0.2) put(r() < 0.7 ? (free > 3 ? 'neem_b' : 'neem_a') : 'almond_a', px, pz, turn, { s: 0.7 + r() * 0.3, r: 0.18, room: 3.2, tint: r() });
        else if (t < 0.25) put('heap_sand', px, pz, turn, { s: 0.55 + r() * 0.35, r: 0.6, h: 0.5, room: 1.6 });
        else if (t < 0.28) put('blocks', px, pz, face, { r: 0.8, h: 0.8, room: 1.4 });
        else if (t < 0.31) put('heap_rubble', px, pz, turn, { s: 0.5 + r() * 0.35, r: 0.4, h: 0.4, room: 1.3 });
        else if (t < 0.36) put('heap_trash', px, pz, turn, { s: 0.5 + r() * 0.3, room: 1 });
        else if (t < 0.42 && rank >= 2) put('cart', px, pz, face, { r: 0.8, h: 1, room: 1.7 });
        else if (t < 0.45 && rank === 1 && put('charpai', px, pz, face, { r: 0.5, h: 0.5, room: 1.3 })) { if (r() < 0.7) post(px + Math.cos(face) * 0.15, pz + Math.sin(face) * 0.15, Math.atan2(Math.cos(face), Math.sin(face)), 'sit', Math.floor(r() * 1e9), { seat: 0.42 }); }
        else if (t < 0.47) put('drum', px, pz, turn, { r: 0.3, h: 0.9, room: 0.6 });
        else if (t < 0.51) put('bush_a', px, pz, turn, { s: 0.45 + r() * 0.3, room: 0.9, tint: r() });
      } else if (free > 0.9 && t < 0.08) put('cono_a', px, pz, turn, { s: 0.55 + r() * 0.2, r: 0.14, room: 1.2, tint: r() });
    }
  });

  // ---- chairs and tables before the hotels
  for (const h of houses) {
    if (h.kind !== 'shops' || h.plot.apron < 2) continue;
    for (const o of h.openings) {
      if (o.part !== 'shop_kitchen') continue;
      const { plot: p } = h, r = random(h.seed ^ 77), c = Math.cos(p.face), s = Math.sin(p.face);
      const out = p.d / 2 + Math.min(p.apron - 0.6, 2.2), x = p.x + c * out - s * (o.x + 0.2), z = p.z + s * out + c * (o.x + 0.2);
      if (!put('table', x, z, p.face, { r: 0.4, h: 0.75, room: 1.1 })) continue;
      for (const a of [-0.95, 0.95]) {
        const face = p.face - Math.sign(a) * (Math.PI / 2) + (r() - 0.5) * 0.4, cx = x - s * a, cz = z + c * a;
        items.push({ part: 'chair', x: cx, y: 0, z: cz, face, s: 1, r: 0, h: 0.9, tint: 0 });
        if (r() < 0.65) post(cx, cz, Math.atan2(Math.cos(face), Math.sin(face)), 'sit', Math.floor(r() * 1e9), { seat: 0.45 });
      }
    }
  }

  // ---- the edge: roads are shut by the police, open ground by walls
  for (const [x0, z0, x1, z1] of pack.blocks) {
    const l = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(l / 2.1)), face = Math.atan2(x1 - x0, -(z1 - z0));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      items.push({ part: i % 3 === 1 ? 'jersey' : 'roadblock', x: x0 + (x1 - x0) * t, y: 0, z: z0 + (z1 - z0) * t, face, s: 1, r: 0, h: 1, tint: 0 });
    }
  }
  return { items, wires, parked, posts };
}

function inStrip(pack: SectorPack, x: number, z: number): boolean {
  return pack.strips.some((s) => Math.abs(s.p[0] - x) < 400 && Math.abs(s.p[1] - z) < 400 && insidePolygon(s.p, x, z));
}

/** Joins road pieces that go straight on, so that a row of poles does not begin anew at every lane */
function chain(pack: SectorPack): { p: number[]; w: number; k: string; length: number }[] {
  const at = new Map<number, number[]>();
  pack.roads.forEach((r, i) => { for (const n of [r.a, r.b]) { const l = at.get(n); if (l) l.push(i); else at.set(n, [i]); } });
  const used = new Uint8Array(pack.roads.length), out: { p: number[]; w: number; k: string; length: number }[] = [];
  pack.roads.forEach((first, i) => {
    if (used[i] || first.k === 'service') return;
    used[i] = 1;
    const p = [...first.p];
    for (let end = 0; end < 2; end++) {
      let node = end ? first.a : first.b;
      if (end) reverse(p);
      for (;;) {
        const n = p.length, dx = p[n - 2] - p[n - 4], dz = p[n - 1] - p[n - 3], l = Math.hypot(dx, dz) || 1;
        let best = 0.94, next = -1, q: number[] = [];
        for (const j of at.get(node) ?? []) {
          const r = pack.roads[j];
          if (used[j] || r.k !== first.k) continue;
          const c = r.a === node ? [...r.p] : reverse([...r.p]);
          const ex = c[2] - c[0], ez = c[3] - c[1], cos = (dx * ex + dz * ez) / (l * (Math.hypot(ex, ez) || 1));
          if (cos > best) { best = cos; next = j; q = c; }
        }
        if (next < 0) break;
        used[next] = 1;
        p.push(...q.slice(2));
        node = pack.roads[next].a === node ? pack.roads[next].b : pack.roads[next].a;
      }
    }
    let length = 0;
    for (let k = 0; k + 3 < p.length; k += 2) length += Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]);
    out.push({ p, w: first.w, k: first.k, length });
  });
  return out;
}

function reverse(p: number[]): number[] {
  for (let i = 0, j = p.length - 2; i < j; i += 2, j -= 2) { [p[i], p[j]] = [p[j], p[i]]; [p[i + 1], p[j + 1]] = [p[j + 1], p[i + 1]]; }
  return p;
}
