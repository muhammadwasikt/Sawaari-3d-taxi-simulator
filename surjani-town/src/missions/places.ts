import type { House } from '../world/house.ts';
import type { Item, Streets } from '../world/streets.ts';
import type { Route, Router, Spot } from './route.ts';

/** Where somebody stands before a door or a shop, and looks out into the street */
export interface Door extends Spot { heading: number; house: House }

/** What to look for: a shop of a kind, or a home in a lane, so many metres of way from somewhere */
export interface Wish { shop?: string; from: number; to: number }

/** Finds places for the jobs in the sector as it is. The same town always gives the same places. */
export class Places {
  private cells = new Map<number, { houses: House[]; items: Item[]; parked: Spot[]; posts: Spot[] }>();
  constructor(private houses: House[], streets: Streets, private router: Router) {
    for (const h of houses) this.cell(h.plot.x, h.plot.z).houses.push(h);
    for (const i of streets.items) if (i.r) this.cell(i.x, i.z).items.push(i);
    for (const p of streets.parked) this.cell(p.x, p.z).parked.push(p);
    for (const p of streets.posts) this.cell(p.x, p.z).posts.push(p);
  }
  private cell(x: number, z: number) {
    const k = Math.floor(x / 24) * 4096 + Math.floor(z / 24);
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = { houses: [], items: [], parked: [], posts: [] }));
    return c;
  }
  /** Is there one of these near a spot? */
  private any<K extends 'houses' | 'items' | 'parked' | 'posts'>(what: K, x: number, z: number, test: (q: { houses: House; items: Item; parked: Spot; posts: Spot }[K]) => boolean | number): boolean {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((this.cells.get((Math.floor(x / 24) + i) * 4096 + Math.floor(z / 24) + j)?.[what] as never[] | undefined)?.some(test as never)) return true;
    return false;
  }

  /** The free spot before an opening, or null */
  private door(h: House, part: string): Door | null {
    const o = h.openings.find((q) => q.part.startsWith(part));
    if (!o || !h.plot.inside) return null;
    const { plot: p } = h, c = Math.cos(p.face), s = Math.sin(p.face), deep = Math.max(0, ...h.steps.map((q) => q.deep));
    for (const side of [0, 0.8, -0.8, 1.5, -1.5]) {
      const out = p.d / 2 + deep + 0.55, along = o.x + side, x = p.x + c * out - s * along, z = p.z + s * out + c * along;
      if (this.any('houses', x, z, ({ plot: q }) => { const dx = x - q.x, dz = z - q.z, a = Math.cos(q.face), b = Math.sin(q.face); return Math.abs(dx * a + dz * b) < q.d / 2 + 0.3 && Math.abs(dz * a - dx * b) < q.w / 2 + 0.3; })) continue;
      if (this.any('items', x, z, (i) => i.r && Math.hypot(i.x - x, i.z - z) < i.r * i.s + 0.75) || this.any('parked', x, z, (q) => Math.hypot(q.x - x, q.z - z) < 1.9)) continue;
      if (this.any('posts', x, z, (q) => Math.hypot(q.x - x, q.z - z) < 0.8)) continue;
      const near = this.router.foot({ x, z });
      if (near.away > 11 || near.away < 0.2) continue;
      return { x, z, heading: Math.atan2(c, s), house: h };
    }
    return null;
  }

  /** Room for a body? `but` is a thing one wants to stand at */
  open({ x, z }: Spot, but?: object): boolean {
    return !this.any('houses', x, z, ({ plot: q }) => { const dx = x - q.x, dz = z - q.z, a = Math.cos(q.face), b = Math.sin(q.face); return Math.abs(dx * a + dz * b) < q.d / 2 + 0.4 && Math.abs(dz * a - dx * b) < q.w / 2 + 0.4; })
      && !this.any('items', x, z, (i) => i !== but && i.r && Math.hypot(i.x - x, i.z - z) < i.r * i.s + 0.5) && !this.any('parked', x, z, (q) => Math.hypot(q.x - x, q.z - z) < 1.6);
  }

  /** `from` metres of way or more from a place, in another direction than the places already taken */
  find(at: Spot, wish: Wish, taken: Spot[] = [], turn = 0): { door: Door; way: Route | null } | null {
    const near = this.houses.filter((h) => (wish.shop ? h.kind === 'shops' : h.kind === 'house' && h.plot.rank === 1) && Math.hypot(h.plot.x - at.x, h.plot.z - at.z) < wish.to + 15)
      .sort((a, b) => Math.hypot(a.plot.x - at.x, a.plot.z - at.z) - Math.hypot(b.plot.x - at.x, b.plot.z - at.z));
    // Every turn begins somewhere else in the list
    if (turn && near.length) { const k = (turn * 37) % near.length; near.push(...near.splice(0, k)); }
    for (const apart of [1, 0.5, 0]) for (const h of near) {
      if (Math.hypot(h.plot.x - at.x, h.plot.z - at.z) * 1.6 + 25 < wish.from) continue; // the streets are never that crooked
      const way = Math.atan2(h.plot.x - at.x, h.plot.z - at.z);
      if (taken.some((t) => { const q = Math.atan2(t.x - at.x, t.z - at.z); return Math.abs(Math.atan2(Math.sin(q - way), Math.cos(q - way))) < apart || Math.hypot(t.x - h.plot.x, t.z - h.plot.z) < 20; })) continue;
      const door = this.door(h, wish.shop ?? 'door');
      if (!door) continue;
      const r = this.router.find(at, door);
      if (r && r.length >= wish.from && r.length <= wish.to) return { door, way: r };
    }
    return null;
  }
}
