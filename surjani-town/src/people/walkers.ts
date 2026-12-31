import { random } from '../core/random.ts';
import { dye, type Colour } from '../world/layers.ts';
import type { Post } from '../world/streets.ts';
import { Ways, type Way } from '../world/ways.ts';
import { paceOf, turnTo, type Actor, type PeopleTable } from './actor.ts';

const CLOTH: Record<string, Colour[]> = {
  man: ['#e9e6dc', '#cfc6b2', '#8f9aa3', '#5f6b62', '#3c4a63', '#6d5a49', '#b9c4c9', '#48464a', '#9b8d77'].map(dye),
  woman: ['#a8405a', '#3f7d78', '#c98a3a', '#7a4d8c', '#cf6f54', '#4b6aa0', '#d7b3b0', '#58793f'].map(dye),
};

/** Dresses somebody by a number, always the same way */
export function dress(kind: string, n: number): Pick<Actor, 'kind' | 'dye' | 'second' | 'skin' | 'size'> {
  const r = random(n), list = CLOTH[/^(woman|girl)/.test(kind) ? 'woman' : 'man'];
  return { kind, dye: list[Math.floor(r() * list.length)], second: [-0.35, 0, 0.55, 0.85][Math.floor(r() * 4)], skin: 0.9 + r() * 0.18, size: 0.95 + r() * 0.09 };
}

export const MEN = ['man_kameez', 'man_kameez', 'man_jacket', 'man_kurta', 'man_kurta', 'man_shirt', 'man_shirt2', 'man_elder'];
export const WOMEN = ['woman_abaya', 'woman_niqab', 'woman_dupatta', 'woman_dupatta2', 'woman_shawl'];

export interface Walker2 { /** stands or sits here and comes back to it */ post?: Post; a: Actor; way: Way; s: number; side: number; pace: number; v: number; pause: number; dodge: number; mate: Walker2 | null; off: number }
export interface Danger { x: number; z: number; yaw: number; speed: number; wide: number; long: number; /** waits and sounds its horn */ horn?: boolean }

/** People on foot: along the edge of the road, a chat now and then, and out of the way when something comes */
export class Walkers {
  readonly list: Walker2[] = [];
  /** Sellers, customers, men over their tea: all of the sector, and those who are there now */
  readonly posted: Walker2[] = [];
  private manned = new Set<Post>();
  private r = random(777);
  private p = { x: 0, z: 0, dx: 0, dz: 0 };

  constructor(private ways: Ways, private table: PeopleTable, private posts: readonly Post[] = []) {}

  /** The nearest posts are manned; nobody comes or goes before one's eyes unless far off */
  man(want: number, x: number, z: number, hidden: (x: number, z: number) => boolean, first = false): void {
    for (let i = this.posted.length - 1; i >= 0; i--) {
      const p = this.posted[i].post!;
      if (Math.hypot(p.x - x, p.z - z) > 70) { this.manned.delete(p); this.posted.splice(i, 1); }
    }
    const near = this.posts.map((p) => ({ p, d: Math.hypot(p.x - x, p.z - z) })).filter((q) => q.d < 60).sort((a, b) => a.d - b.d).slice(0, want);
    // Behind one's back those further off make room for those one comes to
    if (near.length && near.some((q) => !this.manned.has(q.p))) for (let i = this.posted.length - 1; i >= 0 && this.posted.length + 4 > want; i--) {
      const w = this.posted[i], p = w.post!;
      if (!near.some((q) => q.p === p) && hidden(w.a.x, w.a.z)) { this.manned.delete(p); this.posted.splice(i, 1); }
    }
    for (const { p, d } of near) {
      if (this.posted.length >= want) return;
      if (this.manned.has(p) || !(first || d > 45 || hidden(p.x, p.z))) continue;
      const r = random(p.seed), kinds = p.woman ? WOMEN : MEN, kind = kinds[Math.floor(r() * kinds.length)], look = dress(kind, p.seed);
      const a: Actor = { ...look, x: p.x, y: p.y, z: p.z, heading: p.heading, clip: p.does, t: r() * 4, from: p.does, fade: 0, fromT: 0 };
      this.settle(a, p);
      this.manned.add(p);
      this.posted.push({ post: p, a, way: this.ways.list[0], s: 0, side: 0, off: 0, pace: 1.1, v: 0, pause: 0, dodge: 0, mate: null });
    }
  }

  private settle(a: Actor, p: Post): void {
    if (p.does !== 'sit') { a.x = p.x; a.y = p.y; a.z = p.z; return; }
    const [up, ahead] = this.table.people[a.kind].clips.sit[4];
    a.x = p.x - Math.sin(p.heading) * ahead * a.size; a.z = p.z - Math.cos(p.heading) * ahead * a.size; a.y = p.y + p.seat + 0.1 - up * a.size;
  }

  private stay(dt: number, w: Walker2, dangers: readonly Danger[]): void {
    const { a } = w, p = w.post!;
    a.t += dt;
    if (p.inside) return;
    let run = false;
    for (const d of dangers) {
      const dx = a.x - d.x, dz = a.z - d.z, s = Math.sin(d.yaw), c = Math.cos(d.yaw), f = dx * s + dz * c, l = dx * c - dz * s;
      if ((Math.abs(d.speed) < 1 && !d.horn) || f * d.speed < -0.5 || (d.horn && f < 0) || Math.abs(f) > d.long + (d.horn ? 3 : 1.5) + Math.abs(d.speed) * 1.1 || Math.abs(l) > d.wide + 0.6) continue;
      const away = l >= 0 ? 1 : -1;
      a.x += c * away * 2.6 * dt; a.z -= s * away * 2.6 * dt;
      run = true;
    }
    const dx = p.x - a.x, dz = p.z - a.z, d = Math.hypot(dx, dz), turn = (want: number) => { a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * (1 - Math.exp(-dt * 6)); };
    if (run) { a.y = 0; turnTo(a, 'walk'); a.t += dt * 1.6; } else if (d > 0.3 || (a.clip === 'walk' && d > 0.06)) {
      const m = Math.min(d, w.pace * dt);
      a.x += (dx / d) * m; a.z += (dz / d) * m; a.y = p.does === 'sit' ? 0 : p.y; a.t += m / a.size - dt;
      turnTo(a, 'walk');
      turn(Math.atan2(dx, dz));
    } else { turnTo(a, p.does); this.settle(a, p); turn(p.heading); }
    a.fade = Math.max(0, a.fade - dt / 0.25);
  }

  private good = (w: Way) => w.inside && w.rank <= 3;

  fill(want: number, x: number, z: number, hidden: (x: number, z: number) => boolean, first = false): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i], far = Math.hypot(w.a.x - x, w.a.z - z);
      if (far > 85 || this.list.length > want) { if (w.mate) w.mate.mate = null; this.list.splice(i, 1); }
    }
    if (this.list.length >= want) return;
    const near = this.ways.around(x, z, 60);
    if (!near.length) return;
    for (let t = 0; t < (first ? 600 : 10) && this.list.length < want; t++) {
      const way = near[Math.floor(this.r() * near.length)];
      if (!this.good(way)) continue;
      const s = this.r() * way.length, side = this.r() < 0.5 ? -1 : 1, off = way.rank === 2 && this.r() < 0.35 ? this.r() * (way.w / 2 - 1) : way.w / 2 - 0.35 - this.r() * 0.5; // on market roads one also walks in the middle
      Ways.at(way, s, side * off, this.p);
      const far = Math.hypot(this.p.x - x, this.p.z - z);
      if (far > 65 || far < (first ? 3 : 28) || (!first && !hidden(this.p.x, this.p.z))) continue;
      const k = this.r(), kinds = k < 0.68 ? MEN : WOMEN;
      const one = this.make(kinds[Math.floor(this.r() * kinds.length)], way, s, side, off);
      this.list.push(one);
      if (this.r() < 0.3 && this.list.length < want) { // two together
        const others = kinds.filter((q) => q !== one.a.kind); // never twins
        const two = this.make(others[Math.floor(this.r() * others.length)], way, s, side, off - 0.75);
        two.pace = one.pace; two.mate = one; one.mate = two;
        this.list.push(two);
      }
    }
  }

  private make(kind: string, way: Way, s: number, side: number, off: number): Walker2 {
    Ways.at(way, s, side * off, this.p);
    const chat = this.r() < 0.18;
    const a: Actor = { ...dress(kind, Math.floor(this.r() * 1e9)), x: this.p.x, y: 0, z: this.p.z, heading: Math.atan2(this.p.dx, this.p.dz), clip: 'idle', t: this.r() * 4, from: 'idle', fade: 0, fromT: 0 };
    return { a, way, s, side, off, pace: paceOf(this.table, kind, 'walk') * (0.92 + this.r() * 0.35), v: 0, pause: chat ? 4 + this.r() * 14 : 0, dodge: 0, mate: null };
  }

  step(dt: number, dangers: readonly Danger[], player: { x: number; z: number }): void {
    for (const w of this.posted) this.stay(dt, w, dangers);
    for (const w of this.list) {
      const { a } = w;
      // Does something come this way?
      let run = 0;
      for (const d of dangers) {
        const dx = a.x - d.x, dz = a.z - d.z, s = Math.sin(d.yaw), c = Math.cos(d.yaw), f = dx * s + dz * c, l = dx * c - dz * s;
        // Round what stands in the way, not through it
        const inX = d.wide + 0.32 - Math.abs(l), inZ = d.long + 0.32 - Math.abs(f);
        if (inX > 0 && inZ > 0) {
          const m = Math.min(4 * dt, Math.min(inX, inZ)), q = inX < inZ ? (l >= 0 ? m : -m) : 0, e = inX < inZ ? m * 0.5 : f >= 0 ? m : -m;
          a.x += c * q + s * e; a.z += -s * q + c * e;
        }
        if ((Math.abs(d.speed) < 1 && !d.horn) || f * d.speed < -0.5 || (d.horn && (f < 0 || f > d.long + 3)) || Math.abs(f) > d.long + 1.5 + Math.abs(d.speed) * 1.1 || Math.abs(l) > d.wide + 0.75) continue;
        const away = l >= 0 ? 1 : -1; // to the side one stands on already
        a.x += c * away * 2.6 * dt; a.z -= s * away * 2.6 * dt;
        run = 1;
        if (d.horn) w.pause = 0;
      }
      w.pause = Math.max(0, w.pause - dt);
      if (!w.pause && this.r() < dt * 0.012) w.pause = 2 + this.r() * 9;
      if (w.mate && w.pause && !w.mate.pause) w.mate.pause = w.pause;
      const near = Math.hypot(player.x - a.x, player.z - a.z);
      const v = run ? Math.max(1.6, w.pace) : w.pause || (near < 0.75 && w.v > 0) ? 0 : w.pace;
      w.v += (v - w.v) * (1 - Math.exp(-dt * 7));
      if (w.v < 0.03) w.v = 0;
      w.s += w.v * dt;
      if (w.s > w.way.length) {
        const n = this.ways.next(w.way, this.r(), this.good) ?? this.ways.from(w.way.to).find((o) => o.road === w.way.road);
        if (n) {
          w.s -= w.way.length; w.way = n; w.off = Math.min(w.off, n.w / 2 - 0.35);
          if (w.mate && w.mate.way !== n) { w.mate.mate = null; w.mate = null; }
        }
      }
      Ways.at(w.way, w.s, w.side * w.off, this.p);
      const dx = this.p.x - a.x, dz = this.p.z - a.z, d = Math.hypot(dx, dz);
      let moved = 0;
      if (w.v && !run && d > 0.02) {
        // Towards the line, never faster than the legs go; the line waits when it is far ahead
        const m = Math.min(d, w.v * dt * (d > 0.4 ? 1.15 : 1));
        a.x += (dx / d) * m; a.z += (dz / d) * m; moved = m;
        if (d > 1.2) w.s -= w.v * dt;
        const want = d > 0.12 ? Math.atan2(dx, dz) : Math.atan2(this.p.dx, this.p.dz);
        a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * (1 - Math.exp(-dt * 6));
      } else if (run) moved = 2.6 * dt;
      else if (w.pause && w.mate) { const want = Math.atan2(w.mate.a.x - a.x, w.mate.a.z - a.z); a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * (1 - Math.exp(-dt * 4)); }
      turnTo(a, moved > 0.004 * (dt * 60) ? 'walk' : w.mate && w.pause ? 'talk' : 'idle');
      a.t += a.clip === 'walk' ? moved / a.size : dt;
      a.fade = Math.max(0, a.fade - dt / 0.25);
    }
  }
}
