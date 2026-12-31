import RAPIER from '@dimforge/rapier3d-compat';
import type { Physics } from './core/physics.ts';
import { paceOf, turnTo, type Actor, type Clip, type PeopleTable } from './people/actor.ts';
import { dress, MEN, Walkers, WOMEN, type Danger } from './people/walkers.ts';
import { RUN, WALK, type Walker } from './player/walker.ts';
import { Car } from './vehicles/drive.ts';
import type { CarPose, CarTable } from './vehicles/fleet.ts';
import { DYES, Traffic, type Soft } from './vehicles/traffic.ts';
import { dye } from './world/layers.ts';
import type { SectorPack } from './world/pack.ts';
import type { Me, Use } from './missions/acts.ts';
import type { Parked, Post } from './world/streets.ts';
import { Ways } from './world/ways.ts';

/** What the hands want in this step */
export interface Will { x: number; y: number; run: boolean; jump: boolean; use: boolean; brake: boolean; /** where the eye looks */ yaw: number }
export type Say = 'getIn' | 'getOut' | 'slower' | 'noRoom' | 'talk' | Use | '';
/** Work to be done here: asked before vehicles are */
export interface Desk { offer(me: Me): 'talk' | Use | null; use(me: Me): void }

const SEAT_TIME = 0.45;

/** All that moves in the sector: the player on foot or driving, traffic, people. No drawing here, so that the tests can live in it too. */
export class Life {
  readonly ways: Ways;
  readonly traffic: Traffic;
  readonly walkers: Walkers;
  readonly parked: Car[] = [];
  /** The vehicle the player sits in */
  car: Car | null = null;
  heading = 0;
  readonly me: Actor = { kind: 'man_kameez', x: 0, y: 0, z: 0, heading: 0, clip: 'idle', t: 0, from: 'idle', fade: 0, fromT: 0, dye: dye('#c9d3d8'), second: 0, skin: 1, size: 1 };
  /** Getting in or out: 0 to 1 */
  private seat = 0;
  private stand = { x: 0, y: 0, z: 0, h: 0 };
  private wait: Parked[];
  /** People of a job who walk in the road */
  walking: { x: number; z: number }[] = [];
  desk: Desk | null = null;
  /** Somebody who rides with the player; he stays in his seat when the player steps out */
  guest: { a: Actor; car: Car } | null = null;
  /** The player as the jobs see him */
  get self(): Me {
    const { car, walker } = this, c = car && this.seat >= 1 ? car : null;
    return { x: this.at.x, y: walker.now.y, z: this.at.z, speed: c ? Math.abs(c.speed) : walker.speed, car: c && { kind: c.kind, x: c.x, z: c.z, speed: c.speed, turn: c.turnRate } };
  }
  say: Say = '';
  private sayTime = 0;
  private slowClock = 0;
  private soft: Soft[] = [];
  private danger: Danger[] = [];
  counts = { traffic: 12, people: 20, posts: 14 };
  /** What the eye sees, to let people come and go behind its back */
  eye = { x: 0, z: 0, yaw: 0 };

  constructor(private physics: Physics, pack: SectorPack, parked: Parked[], readonly people: PeopleTable, readonly cars: CarTable, readonly walker: Walker, posts: readonly Post[] = []) {
    this.ways = new Ways(pack);
    this.traffic = new Traffic(physics, this.ways, cars);
    this.walkers = new Walkers(this.ways, people, posts);
    this.wait = [...parked];
  }

  private hidden = (x: number, z: number): boolean => {
    const dx = x - this.eye.x, dz = z - this.eye.z, d = Math.hypot(dx, dz);
    return d > 75 || (dx * Math.sin(this.eye.yaw) + dz * Math.cos(this.eye.yaw)) / d < 0.25;
  };

  get at(): { x: number; z: number } { return this.car && this.seat >= 1 ? this.car : this.walker.now; }

  /** Everything around a new place at once */
  arrive(): void {
    const { x, z } = this.at;
    this.unpack(x, z);
    this.traffic.fill(this.counts.traffic, x, z, this.hidden, true);
    this.walkers.fill(this.counts.people, x, z, this.hidden, true);
    this.walkers.man(this.counts.posts, x, z, this.hidden, true);
  }

  /** Parked vehicles get a body only when one comes near */
  private unpack(x: number, z: number): void {
    for (let i = this.wait.length - 1; i >= 0; i--) {
      const p = this.wait[i];
      if (Math.hypot(p.x - x, p.z - z) > 95) continue;
      this.parked.push(new Car(this.physics, p.kind, this.cars[p.kind], p.x, p.z, p.yaw, DYES[p.kind][p.look % DYES[p.kind].length], false));
      this.wait.splice(i, 1);
    }
    for (let i = this.parked.length - 1; i >= 0; i--) {
      const c = this.parked[i];
      if (Math.hypot(c.x - x, c.z - z) < 125 || c === this.guest?.car) continue;
      this.wait.push({ kind: c.kind, x: c.x, z: c.z, yaw: c.yaw, look: Math.max(0, DYES[c.kind].indexOf(c.dye)) });
      c.free();
      this.parked.splice(i, 1);
    }
  }

  /** The vehicle within reach, or null */
  reach(): Car | null {
    const { x, z } = this.walker.now;
    let best: Car | null = null, near = 1.25;
    for (const c of this.parked) {
      const dx = x - c.x, dz = z - c.z, s = Math.sin(c.yaw), k = Math.cos(c.yaw), [w, , l] = c.shape.size;
      const d = Math.hypot(Math.max(0, Math.abs(dx * k - dz * s) - w), Math.max(0, Math.abs(dx * s + dz * k) - l));
      if (d < near) { near = d; best = c; }
    }
    return best;
  }

  private tell(s: Say): void { this.say = s; this.sayTime = 1.6; }

  step(dt: number, will: Will): void {
    const { walker, car } = this;
    if (car && this.seat >= 1) {
      if (will.use) this.leave();
      if (this.car) {
        const careful = this.softAhead(car);
        car.step(dt, careful ? Math.min(0, -Math.sign(car.speed)) : will.y, will.x, will.brake || careful);
        this.physics.focus(car.x, car.z);
      }
    } else {
      const strong = Math.hypot(will.x, will.y);
      const pace = strong < 0.05 || car ? 0 : will.run ? RUN * strong : WALK * Math.max(0.35, strong);
      const s = Math.sin(will.yaw), c = Math.cos(will.yaw), n = pace / (strong || 1);
      const dx = (will.x * c + will.y * s) * n, dz = (will.y * c - will.x * s) * n;
      if (!car) {
        if (will.jump) walker.jump();
        walker.step(dt, dx, dz);
        if (pace) { const want = Math.atan2(dx, dz); this.heading += Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading)) * 0.2; }
        const work = this.desk?.offer(this.self) ?? null, near = work ? null : this.reach();
        if (work && will.use) this.desk!.use(this.self);
        else if (will.use && near) this.enter(near);
        else if (this.sayTime <= 0) this.say = work ?? (near ? 'getIn' : '');
      }
    }
    if (this.car && this.seat < 1) this.seat = Math.min(1, this.seat + dt / SEAT_TIME);
    if ((this.sayTime -= dt) <= 0 && this.car) this.say = Math.abs(this.car.speed) < 1.5 ? 'getOut' : '';

    // Who is where, for those who look out
    const at = this.at;
    this.soft.length = 0;
    if (!this.car) this.soft.push(walker.now);
    for (const w of this.walkers.list) this.soft.push(w.a);
    for (const w of this.walkers.posted) if (!w.post!.inside) this.soft.push(w.a);
    for (const w of this.walking) this.soft.push(w);
    this.danger.length = 0;
    const add = (c: Car, horn = false) => this.danger.push({ x: c.x, z: c.z, yaw: c.yaw, speed: c.speed, wide: c.shape.size[0], long: c.shape.size[2], horn });
    if (this.car) add(this.car);
    for (const d of this.traffic.list) add(d.car, d.stuck > 1.5);
    for (const c of this.parked) add(c);
    this.traffic.step(dt, this.soft, this.car, this.parked);
    this.walkers.step(dt, this.danger, at);
    this.physics.step();
    if (this.car && this.seat >= 1) this.car.read(dt);
    if ((this.slowClock -= dt) <= 0) {
      this.slowClock = 0.4;
      this.unpack(at.x, at.z);
      this.traffic.fill(this.counts.traffic, at.x, at.z, this.hidden);
      this.walkers.fill(this.counts.people, at.x, at.z, this.hidden);
      this.walkers.man(this.counts.posts, at.x, at.z, this.hidden);
    }
  }

  /** The player's own feet are on the brake when somebody stands before the bonnet */
  private softAhead(car: Car): boolean {
    const v = Math.abs(car.speed);
    if (v < 0.5) return false;
    const way = Math.sign(car.speed), s = Math.sin(car.yaw), c = Math.cos(car.yaw), [w, , l] = car.shape.size;
    const before = ({ a }: { a: Actor }) => {
      const dx = a.x - car.x, dz = a.z - car.z, f = (dx * s + dz * c) * way;
      return f > 0 && f < l + 0.45 + (v * v) / (2 * car.nature.brake * 1.6) && Math.abs(dx * c - dz * s) < w + 0.3;
    };
    return this.walkers.list.some(before) || this.walkers.posted.some((w) => !w.post!.inside && before(w));
  }

  private enter(c: Car): void {
    this.car = c;
    this.parked.splice(this.parked.indexOf(c), 1);
    this.seat = 0;
    this.stand = { x: this.walker.now.x, y: this.walker.now.y, z: this.walker.now.z, h: this.heading };
    this.walker.enable(false);
    c.setMoving(true);
  }

  /** Out of the vehicle without looking for room: before one is set down somewhere else */
  setDown(): void {
    const c = this.car;
    if (!c) return;
    c.setMoving(false); this.parked.push(c); this.car = null; this.seat = 0; this.walker.enable(true);
  }

  private leave(): void {
    const c = this.car!;
    if (Math.abs(c.speed) > 2.5) { this.tell('slower'); return; }
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw), [w, , l] = c.shape.size, [out, along] = c.shape.door;
    const man = new RAPIER.Capsule(0.55, 0.3), turn = { x: 0, y: 0, z: 0, w: 1 };
    for (const [x, z] of [[out, along], [-out, along], [out, along - 0.8], [-out, along - 0.8], [w + 0.5, -l], [-w - 0.5, -l], [0, -l - 0.6], [0, l + 0.6]]) {
      const px = c.x + k * x + s * z, pz = c.z - s * x + k * z, y = this.physics.heights.at(px, pz);
      const spot = { x: px, y: y + 0.95, z: pz };
      if (this.physics.world.intersectionWithShape(spot, turn, man, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS)) continue;
      // Not through a wall either
      const from = { x: c.x, y: 1, z: c.z }, d = Math.hypot(px - c.x, pz - c.z);
      if (this.physics.world.castRay(new RAPIER.Ray(from, { x: (px - c.x) / d, y: 0, z: (pz - c.z) / d }), d, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, c.body)) continue;
      this.walker.enable(true);
      this.walker.place(px, y + 0.05, pz);
      this.heading = c.yaw;
      c.setMoving(false);
      this.parked.push(c);
      this.car = null;
      this.seat = 0;
      this.tell('');
      return;
    }
    this.tell('noRoom');
  }

  // ---------------------------------------------------------------- for drawing

  /** Sits somebody down in a vehicle */
  private sit(a: Actor, p: CarPose, seat: number): Actor {
    const [clip, sx, sy, sz] = this.cars[p.kind].seats[seat], hips = this.people.people[a.kind].clips[clip][4];
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw), small = this.people.people[a.kind].tall < 1.45;
    const z = sz - hips[1], up = sy - hips[0] * a.size + (small ? 0.03 : 0), lx = sx - Math.sin(p.roll) * sy * (p.kind === 'motorcycle' ? 0.35 : 0.2);
    a.clip = clip as Clip; a.fade = 0; a.t = 0; a.heading = p.yaw; a.lean = p.roll;
    a.x = p.x + c * lx + s * z; a.z = p.z - s * lx + c * z; a.y = p.y + up - Math.sin(p.pitch) * sz;
    return a;
  }

  /** Somebody of no name on a vehicle of a job */
  driver(p: CarPose, look: number): Actor { return this.sit({ ...dress(MEN[look % MEN.length], look), x: 0, y: 0, z: 0, heading: 0, clip: 'ride', t: 0, from: 'ride', fade: 0, fromT: 0 }, p, 0); }

  private riders = new Map<number, Actor[]>();
  /** Calls back with everybody and everything as it stands `t` of the way between two steps */
  draw(dt: number, t: number, person: (a: Actor, standing: boolean) => void, vehicle: (p: CarPose) => void): void {
    for (const c of this.parked) vehicle(c.pose(1));
    for (const d of this.traffic.list) {
      const p = d.car.pose(t);
      vehicle(p);
      let r = this.riders.get(d.look);
      if (!r) {
        r = Array.from({ length: d.riders }, (_, i) => {
          const list = i === 0 || (d.look >> i) % 3 === 0 ? MEN : WOMEN;
          return { ...dress(list[(d.look >> (i * 3)) % list.length], d.look + i), x: 0, y: 0, z: 0, heading: 0, clip: 'sit', t: 0, from: 'sit', fade: 0, fromT: 0 };
        });
        if (this.riders.size > 120) this.riders.clear();
        this.riders.set(d.look, r);
      }
      r.forEach((a, i) => { if (this.cars[p.kind].seats[i]) person(this.sit(a, p, i), false); });
    }
    for (const w of this.walkers.list) person(w.a, true);
    for (const w of this.walkers.posted) person(w.a, w.a.clip !== 'sit' && !w.post!.inside);

    if (this.guest) { const { a, car: c } = this.guest; person(this.sit(a, c.pose(c === this.car && this.seat >= 1 ? t : 1), 1), false); }

    const { me, walker, car } = this;
    if (car) {
      const p = car.pose(this.seat >= 1 ? t : 1);
      vehicle(p);
      this.sit(me, p, 0);
      if (this.seat < 1) {
        const k = this.seat * this.seat * (3 - 2 * this.seat), g = this.stand;
        me.x = g.x + (me.x - g.x) * k; me.y = g.y + (me.y - g.y) * k + Math.sin(k * Math.PI) * 0.12; me.z = g.z + (me.z - g.z) * k;
        me.heading = g.h + Math.atan2(Math.sin(p.yaw - g.h), Math.cos(p.yaw - g.h)) * k;
        me.from = 'idle'; me.fromT = 0; me.fade = 1 - k; me.lean = 0;
      }
      person(me, false);
      return;
    }
    const { now, before } = walker, v = walker.speed;
    me.lean = 0;
    me.x = before.x + (now.x - before.x) * t; me.y = before.y + (now.y - before.y) * t; me.z = before.z + (now.z - before.z) * t; me.heading = this.heading;
    turnTo(me, !walker.grounded && Math.abs(now.y - before.y) > 0.012 ? 'jump' : v < 0.25 ? 'idle' : v < 3.1 ? 'walk' : 'run');
    me.t += paceOf(this.people, me.kind, me.clip) ? v * dt : dt;
    me.fade = Math.max(0, me.fade - dt / 0.18);
    person(me, true);
  }
}
