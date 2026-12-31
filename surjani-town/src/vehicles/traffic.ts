import type { Physics } from '../core/physics.ts';
import { random } from '../core/random.ts';
import { dye, type Colour } from '../world/layers.ts';
import { Ways, type Way } from '../world/ways.ts';
import { Car, NATURE } from './drive.ts';
import type { CarTable } from './fleet.ts';

export const DYES: Record<string, Colour[]> = {
  motorcycle: ['#a31c1c', '#1d1f22', '#1d1f22', '#a31c1c', '#24407c'].map(dye),
  rickshaw: ['#eeb01c', '#f0b723', '#e4a21a'].map(dye),
  hatchback: ['#dcdcd8', '#b9bcbe', '#7c2a2a', '#33475e', '#e4e0d2', '#5b6a5a'].map(dye),
  van: ['#3f9a3a', '#e2dfd5', '#2c5d92', '#7a2630', '#d9d6cb'].map(dye),
};

/** Someone the traffic must not run over */
export interface Soft { x: number; z: number }

export interface Driver {
  car: Car; way: Way; s: number; ahead: Way | null; v: number; cruise: number; stuck: number; /** at an end from where no way leads back */ lost?: boolean; bold: number; riders: number; look: number;
  /** to the side of the lane, to get round somebody who will not move; and for how long */ swerve: number; round: number;
}

/** Vehicles that follow the roads on the left side, brake for what is before them and never stand for good */
export class Traffic {
  readonly list: Driver[] = [];
  private r = random(20261231);
  private p = { x: 0, z: 0, dx: 0, dz: 0 };
  /** Longest standstill so far, for the checks */
  worst = 0;

  constructor(private physics: Physics, private ways: Ways, private table: CarTable) {}

  private good(kind: string): (w: Way) => boolean {
    const least = kind === 'motorcycle' ? 3.6 : kind === 'rickshaw' ? 4.2 : 5;
    return (w) => w.inside && w.w >= least && w.rank > 0 && this.ways.allowed(w);
  }
  /** How far left of the middle one keeps */
  private lane(w: Way, kind: string): number { return w.both ? Math.max(0, Math.min(w.w / 4, w.w / 2 - this.table[kind].size[0] - 0.25)) : kind === 'motorcycle' || kind === 'rickshaw' ? w.w * 0.22 : -w.w * 0.08; }

  /** `want` vehicles around (x, z), coming and going out of sight. hidden(x, z) says whether a place is not seen */
  fill(want: number, x: number, z: number, hidden: (x: number, z: number) => boolean, first = false): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const d = this.list[i], far = Math.hypot(d.car.x - x, d.car.z - z);
      if (far > 150 || this.list.length > want || ((d.stuck > 14 || d.lost) && (far > 60 || hidden(d.car.x, d.car.z)))) { d.car.free(); this.list.splice(i, 1); }
    }
    if (this.list.length >= want) return;
    const near = this.ways.around(x, z, 120);
    if (!near.length) return;
    for (let t = 0; t < (first ? 600 : 10) && this.list.length < want; t++) {
      const k = this.r(), kind = k < 0.56 ? 'motorcycle' : k < 0.76 ? 'rickshaw' : k < 0.9 ? 'hatchback' : 'van';
      const way = near[Math.floor(this.r() * near.length)];
      if (!this.good(kind)(way) || way.length < 12) continue;
      const s = this.r() * way.length;
      Ways.at(way, s, this.lane(way, kind), this.p);
      const far = Math.hypot(this.p.x - x, this.p.z - z);
      if (far > 125 || far < (first ? 8 : 45) || (!first && !hidden(this.p.x, this.p.z))) continue;
      if (this.list.some((o) => Math.hypot(o.car.x - this.p.x, o.car.z - this.p.z) < 9)) continue;
      const list = DYES[kind];
      const car = new Car(this.physics, kind, this.table[kind], this.p.x, this.p.z, Math.atan2(this.p.dx, this.p.dz), list[Math.floor(this.r() * list.length)], false);
      const cruise = NATURE[kind].top * (0.34 + this.r() * 0.16);
      this.list.push({ car, way, s, ahead: null, v: cruise * 0.6, cruise, stuck: 0, bold: 0, riders: kind === 'motorcycle' ? (this.r() < 0.45 ? 1 : this.r() < 0.7 ? 2 : 3) : 1 + Math.floor(this.r() * 3), look: Math.floor(this.r() * 1e6), swerve: 0, round: 0 });
    }
  }

  /** `still` are the vehicles left standing: one drives round them, or turns back */
  step(dt: number, soft: readonly Soft[], player: Car | null, still: readonly Car[] = []): void {
    for (const d of this.list) this.one(d, dt, soft, player, still);
  }

  private one(d: Driver, dt: number, soft: readonly Soft[], player: Car | null, still: readonly Car[]): void {
    const { car } = d, good = this.good(car.kind), half = car.shape.size[2], wide = car.shape.size[0];
    if (!d.ahead) d.ahead = this.ways.next(d.way, this.r(), good);
    // A point some metres on, on this way or already on the next
    const view = 2.4 + d.v * 0.42, over = d.s + view - d.way.length;
    if (over > 0 && d.ahead) Ways.at(d.ahead, over, this.lane(d.ahead, car.kind) + d.swerve, this.p);
    else Ways.at(d.way, d.s + view, this.lane(d.way, car.kind) + d.swerve, this.p);
    const { x: tx, z: tz } = this.p;
    const to = Math.atan2(tx - car.x, tz - car.z), bend = Math.atan2(Math.sin(to - car.yaw), Math.cos(to - car.yaw));
    const dist = Math.max(1.5, Math.hypot(tx - car.x, tz - car.z));
    const steer = Math.max(-car.nature.turn, Math.min(car.nature.turn, Math.atan((2 * car.nature.base * Math.sin(bend)) / dist)));

    // How fast: slower in lanes, in bends and before turns; not at all when something is in the way
    let want = d.cruise * (d.way.rank >= 3 ? 1.25 : d.way.rank === 2 ? 1 : 0.62) * (1 - 0.65 * Math.min(1, Math.abs(bend) * 1.5));
    if (!d.ahead) want = Math.min(want, Math.max(0, d.way.length - d.s - half) * 0.7);
    const s = Math.sin(car.yaw), c = Math.cos(car.yaw), stop = half + 1.1, reach = stop + d.v * 0.9 + (d.v * d.v) / 9;
    let block = false, bar: Soft | null = null, girth = 0;
    const see = (x: number, z: number, room: number, long: number, who: Soft | null = null) => {
      const dx = x - car.x, dz = z - car.z, f = dx * s + dz * c, l = Math.abs(dx * c - dz * s - f * Math.tan(steer) * 0.35);
      if (f < 0 || f - long > reach || l > wide + room) return;
      const free = f - long - stop;
      const v = free <= 0 ? 0 : Math.sqrt(2 * 3.4 * free);
      if (v < want) { want = v; if (v < 0.4) { block = !who; bar = who; } }
    };
    for (const q of soft) see(q.x, q.z, d.round > 0 ? 0.28 : 0.5, 0.25, q);
    const wall = (o: Car) => {
      if (Math.abs(o.x - car.x) > 25 || Math.abs(o.z - car.z) > 25) return;
      const along = Math.abs(Math.cos(o.yaw - car.yaw)), [w, , l] = o.shape.size, broad = w * along + l * (1 - along);
      see(o.x, o.z, broad + (d.round > 0 ? 0.03 : 0.15), l * along + w * (1 - along), o);
      if (bar === o) girth = broad;
    };
    if (player) wall(player);
    for (const o of still) wall(o);
    if (d.bold <= 0) for (const o of this.list) {
      if (o === d) continue;
      const along = Math.abs(Math.cos(o.car.yaw - car.yaw)), [w, , l] = o.car.shape.size;
      see(o.car.x, o.car.z, w * along + l * (1 - along) + 0.12, l * along + w * (1 - along));
    }
    d.v += Math.max(-7 * dt, Math.min(2.2 * dt, want - d.v));
    if (d.v < 0.01) d.v = 0;
    // Two that wait for each other: after a while one of them squeezes through
    d.stuck = d.v < 0.25 ? d.stuck + dt : 0;
    this.worst = Math.max(this.worst, d.stuck);
    if (block && d.stuck > 3 + (d.look % 30) / 10) d.bold = 2.5;
    d.bold = Math.max(0, d.bold - dt);
    // Somebody stands there and stays: back a little, then past on the side with more room
    d.round = Math.max(0, d.round - dt);
    if (d.round <= 0) d.swerve *= Math.exp(-dt * 1.5);
    if (bar && d.stuck > 2.5 && d.round <= 0) {
      const q: Soft = bar, l = (q.x - car.x) * c - (q.z - car.z) * s, lane = this.lane(d.way, car.kind), most = Math.max(0, d.way.w / 2 - wide + 0.35);
      let to2 = lane + (l >= 0 ? 1 : -1) * (wide + girth + 0.75); // left of the lane is plus; l counts to the right
      if (Math.abs(to2) > most) to2 = lane - (l >= 0 ? 1 : -1) * (wide + girth + 0.75);
      d.swerve = Math.max(-most, Math.min(most, to2)) - lane;
      d.round = 6;
    }
    if (bar && d.stuck > 11) { // no way past: back where one came from
      const back = this.ways.from(d.way.to).find((w) => w.road === d.way.road);
      if (back && good(back)) { d.s = Math.max(0, back.length - d.s); d.way = back; d.ahead = null; d.swerve = 0; d.stuck = 0; }
    }
    if (d.round > 3.6 && d.v < 0.3) { // reverse first, or the bend is too tight
      const room = this.list.every((o) => o === d || Math.hypot(o.car.x - (car.x - s * (half + 1.6)), o.car.z - (car.z - c * (half + 1.6))) > o.car.shape.size[2] + 0.6);
      if (room) { car.put(car.x - s * 0.8 * dt, car.z - c * 0.8 * dt, car.yaw, -0.8, 0, dt); d.s = Math.max(0, d.s - 0.8 * dt); return; }
    }

    const yaw = car.yaw + ((d.v * Math.tan(steer)) / car.nature.base) * dt;
    car.put(car.x + Math.sin(yaw) * d.v * dt, car.z + Math.cos(yaw) * d.v * dt, yaw, d.v, steer, dt);
    d.s += d.v * dt * Math.max(0.3, Math.cos(bend));
    if (d.s >= d.way.length - (d.ahead ? 0 : half + 0.4)) { // the brake never quite reaches the very end
      if (d.ahead) { d.s -= d.way.length; d.way = d.ahead; d.ahead = null; }
      else { // a dead end: turn round
        const back = this.ways.from(d.way.to).find((w) => w.road === d.way.road);
        if (back && good(back)) { d.way = back; d.s = half; } else { d.lost = true; }
      }
    }
  }
}
