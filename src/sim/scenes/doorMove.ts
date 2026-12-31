import * as THREE from 'three';
import type { Actor, Side } from '../../3d/actor';
import type { CarFrame, Door } from './carFrame';
import type { Posture } from './posture';
import type { Floor } from './rideScenes';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _u = new THREE.Vector3();
const mix = THREE.MathUtils.lerp;

/** A door opens at most so far, in radians; a long one less, or nobody could reach it from the seat. */
const WIDE_RAD = 1.28;
/** How far one bends to get under the hood of a rickshaw. */
const DUCK_RAD = 1.05;
/** Neck and head bow with the back, to come in under the edge of a roof. */
const NECK_RAD = 0.42;
/** So much higher than on the bench they are while they climb in with bent knees. */
const CROUCH_M = 0.07;
/** Under a roof lower than this the chin stays down until the back is at the rest. */
const LOW_M = 1.44;
/** Room a body needs beyond the free edge of the door. */
const BEYOND_M = 0.265;
/** From the side of the car to somebody who stands beside it. */
const BESIDE_M = 0.35;
/** So much nearer than planned somebody with short arms may stand to the door. */
const CLOSER_M = 0.2;
/** Height of the hips above the root in the sitting clip, as a share of that of somebody who stands. */
const SITS = 0.38;

/**
 * Getting in and out of a car by a door that somebody holds. Everything is worked out from the hinge: the
 * hand stays on the door for as long as it moves, and whoever stands outside walks round its free edge.
 * Lengths are in the car's axes, x mirrored for the kerb side.
 */
export class DoorMove {
  /** How far the door stands open now. */
  amount = 0;
  private pace = 0;
  /** Where the hand was to hold it in the last picture. */
  private grip = new THREE.Vector3();
  private gripped = false;
  /** Seconds for which the hand has not come to the door. */
  private misses = 0;

  /** Moves the door towards `to`, only while the hand really is on it. Returns whether it has got there. */
  pull(to: 0 | 1, dt: number, seconds = 0.46): boolean {
    if (!this.door) {
      this.amount = to;
      return true;
    }
    // The better the hand is on it the faster the door goes, so that it neither runs away from the hand nor stops and starts
    const off = this.gripped ? this.actor.hand(this.near, _w).distanceTo(this.grip) : 1;
    this.misses = off < (this.seated ? 0.065 : 0.044) ? 0 : this.misses + dt;
    // Should an arm be too short after all, the door still moves the whole way, never all at once
    const hold = this.misses > 1.6 ? 1 : THREE.MathUtils.clamp(((this.seated ? 0.07 : 0.045) - off) / 0.027, 0, 1);
    this.pace = Math.min(hold, this.pace + dt * 4.5);
    const step = ((dt * this.pace) / seconds) * (0.45 + 0.9 * Math.sin(Math.PI * this.amount));
    this.amount = to ? Math.min(1, this.amount + step) : Math.max(0, this.amount - step);
    return this.amount === to;
  }

  /** A little step towards the door, on the ground. */
  private closer = new THREE.Vector2();
  /** And so far they bend their knees, where the handle is too low for their arms. */
  private stoop = 0;
  /** And so much deeper they bow when the hand still does not come to it. */
  private effort = 0;
  /** So much further than usual somebody who sits leans out after the door. */
  private stretch = 0;
  private seated = false;

  readonly side: 1 | -1;
  /** The hand next to the hinge. */
  readonly near: Side;
  private hinge: number;
  private long: number;
  private wide: number;
  /** Where the sill is crossed, along the car. */
  readonly sillZ: number;
  readonly edgeX: number;

  private readonly seat: THREE.Vector3;
  private readonly bow: number;
  /** Nobody slides forward before the door is shut: there would be the post in front of the face. */
  private readonly backZ: number;
  /** How this person will sit in the end. */
  private readonly sits: Posture;

  constructor(private car: CarFrame, private actor: Actor, readonly door: Door | null, private floor: Floor) {
    this.sits = car.postureOf(actor, 'guest');
    const seat = (this.seat = this.sits.seat);
    this.backZ = Math.min(seat.z, car.rearSeat.z);
    // As far as it takes from the hips on the edge of the seat to a crown under the frame of the door
    const long = (actor.build?.thigh ?? 0.4) * 1.62;
    this.bow = Math.acos(THREE.MathUtils.clamp((car.cabin.roof - 0.46 - (seat.y + (actor.build?.sitsAt ?? 0.31))) / long, 0.5, 0.85));
    this.side = car.kerb;
    this.near = this.side < 0 ? 'r' : 'l';
    this.hinge = door?.front ?? seat.z + 0.6;
    this.long = door ? door.front - door.rear : 0.84;
    // The frame of a tall door would come over whoever pulls it shut
    this.wide = Math.min(car.cabin.roof > 1.8 ? 1.2 : WIDE_RAD, Math.asin(Math.min(1, 1.02 / this.long)));
    // Clear of the open door, whose window leans in the more the flatter the car is
    const leans = car.cabin.baseHalf - car.cabin.roofHalf - 0.12;
    const clear = car.cabin.roof > 1.8 ? 0.38 : this.long > 1.1 ? 0.48 : 0.394 + THREE.MathUtils.clamp(leans, 0, 0.045);
    this.sillZ = door ? Math.max(door.rear + (this.long > 1.1 ? 0.35 : 0.27), Math.min(door.front - (clear + 0.37 * Math.cos(this.wide)) / Math.sin(this.wide) - 0.08, seat.z + 0.16)) : seat.z + 0.452;
    // From a high seat the legs go down steeply: they have to begin nearer to the sill, or they would lie in it
    this.edgeX = door ? car.halfW - 0.27 + THREE.MathUtils.clamp((seat.y - 0.24) * 0.6, 0, 0.13) : Math.abs(seat.x) + 0.12;
  }

  /** Beside the car, behind the closed door (0), and beyond the edge of the open one (1). */
  outside(k: number): [x: number, z: number] {
    if (!this.door) return [this.side * (this.car.halfW + 0.46), this.sillZ];
    const r = this.long + BEYOND_M - (this.long > 1.1 ? 0.05 : 0) + (this.car.cabin.roof > 1.8 ? (this.isTall ? 0.065 : 0.05) : 0);
    const start = Math.asin(Math.min(0.9, (BESIDE_M - (this.long > 1.1 ? 0.05 : 0)) / r));
    const a = mix(start, this.wide, k);
    // Bent knees need room before them
    // Nor may a bent head come over a low roof
    const low = 0.06 * THREE.MathUtils.clamp((0.8 - this.door.closed.y) * 40, 0, 1) * (this.long > 1.1 ? 0 : 1 - THREE.MathUtils.smoothstep(k, 0.3, 0.7)) * (this.actor.hipsM > 0.93 ? 1.6 : 1);
    return [this.side * (this.car.halfW + Math.sin(a) * r + this.stoop * (this.car.cabin.roof > 1.8 ? 0.15 : 0.08) + low), this.hinge - Math.cos(a) * r];
  }

  /** From here the last steps lead to the handle: beside the door and well clear of the rear wheel. */
  get approach(): [x: number, z: number] {
    const [x, z] = this.outside(0);
    return [x + this.side * 0.5, z + 0.12];
  }

  /** Back to the seat, before the opening. */
  get before(): [x: number, z: number] {
    // Before the hood of a rickshaw there has to be room to bow
    return [this.side * (this.car.halfW + (this.door ? (this.car.cabin.roof < LOW_M && !this.car.frameless ? 0.44 : this.isTall && !this.car.frameless ? 0.41 : 0.37) : this.isTall ? 0.54 : 0.45)), this.sillZ - (this.door && this.car.cabin.roof < 1.6 && (this.actor.hipsM > 0.9 || this.car.cabin.roof < LOW_M) ? (this.car.cabin.roof < 1.42 && !this.car.frameless ? 0.08 : 0.06) : 0)];
  }

  /** Where the hand holds the door from outside: the handle, and its edge once it stands open. */
  hold(k: number, out: THREE.Vector3): THREE.Vector3 {
    const { door } = this;
    if (!door) return out.copy(this.actor.position);
    const slide = THREE.MathUtils.smoothstep(k, 0.3, 0.75);
    door.pivot.updateWorldMatrix(true, false);
    const o = Math.sign(door.handle.x) || this.side;
    return door.pivot.localToWorld(out.set(door.handle.x + o * mix(0.05, -0.01, slide), door.handle.y + 0.13 * slide, door.handle.z - 0.22 * slide));
  }

  swing(k: number): void {
    // A door without a frame opens with its window down
    if (this.car.frameless) this.car.window('kerb', THREE.MathUtils.smoothstep(k, 0, 0.12));
    this.car.swing(this.door, (k * this.wide) / 1.05);
  }

  /** Standing outside with a hand on the door, which is open by `k`. */
  stand(k: number, dt: number, holds = true): void {
    const { car, actor, floor, near } = this;
    this.swing(k);
    const [x, z] = this.outside(k);
    const p = this.hold(k, _v);
    const at = car.model.root.localToWorld(_w.set(x, 0, z));
    const yaw = this.door ? Math.atan2(p.x - at.x, p.z - at.z) - this.side * 0.25 : car.heading - this.side * (Math.PI / 2);
    car.stand(actor, x, z, yaw, dt, floor);
    if (!this.door) return;
    // Whose arm is too short for a wide door comes closer
    if (holds && this.gripped) {
      const hand = actor.hand(near, _w);
      const [gx, gz] = [this.grip.x - hand.x, this.grip.z - hand.z];
      const late = this.misses > 0.12 || (this.door.closed.y < 0.82 && k < 0.6 && k > 0);
      if (Math.hypot(gx, gz) > (late ? 0.03 : 0.05)) {
        const more = Math.min(1, dt * 6);
        this.closer.set(this.closer.x + gx * more, this.closer.y + gz * more).clampLength(0, late ? CLOSER_M * (k < 0.35 && this.door.closed.y < 0.8 ? 0.25 : 1) : Math.max(0.09 + 0.07 * this.effort, this.closer.length()));
      }
      if (this.stoop > 0.9 && hand.distanceTo(this.grip) > 0.025) this.effort = Math.min(1, this.effort + dt * 4);
      const above = hand.y - this.grip.y;
      if (above > 0.012) this.stoop = Math.min(1.3 + (this.car.cabin.roof > 1.8 ? 0.2 : 0.7) * this.effort + THREE.MathUtils.clamp(actor.position.y * 3, 0, 0.4), this.stoop + Math.min(above * 60, 5) * dt);
      else if (above < 0.004) this.stoop = Math.max(0, this.stoop - 0.8 * dt);
    }
    actor.position.x += this.closer.x;
    actor.position.z += this.closer.y;
    // A tall head stays beside the roof while the door falls shut
    const tall = THREE.MathUtils.clamp((actor.hipsM - 0.9) * 8, 0, 0.45) * (1 - THREE.MathUtils.smoothstep(k, 0.35, 0.8));
    actor.bend(holds ? 0.2 * this.effort + Math.max(0.3, (0.62 + 0.38 * THREE.MathUtils.smoothstep(this.stoop, 0.5, 1.1)) * (mix(0.7, 0.5, k) - tall - THREE.MathUtils.clamp((this.door.closed.y - 0.8) * 3, 0, 0.12) + Math.max(0, 0.84 + actor.position.y - this.door.closed.y) * 3.2 * (1 - THREE.MathUtils.smoothstep(k, 0.3, 0.7) * (this.door.closed.y < 0.72 ? 0.45 : 1)))) : 0).lean(0);
    if (this.stoop > 0) actor.rise(1, holds ? this.stoop : 0);
    this.gripped = holds;
    actor.palm('l', 0).palm('r', 0).reach(near === 'l' ? 'r' : 'l', null);
    if (holds) actor.reach(near, this.grip.copy(p), 22, true).lookAt(p);
    else actor.reach(near, null).lookAt(null);
  }

  /** From beyond the edge of the open door (0) to the place before the seat (1). Returns the way it points. */
  round(k: number, dt: number, leaving = false): void {
    const { car, actor, floor, side, near } = this;
    // What the hand held last is behind now
    this.gripped = this.seated = false;
    this.misses = this.stoop = this.effort = 0;
    actor.rise(null);
    this.swing(1);
    const [ax, az] = this.outside(1);
    const [bx, bz] = this.before;
    const [cx, cz] = this.door ? [side * (car.halfW + (this.long > 1.1 ? 1.15 : this.isTall && car.cabin.roof > 1.6 ? 1.01 : 0.95)), this.hinge - Math.cos(this.wide) * this.long - 0.74] : [(ax + bx) / 2, (az + bz) / 2];
    const q = (a: number, b: number, c: number) => (1 - k) * (1 - k) * a + 2 * k * (1 - k) * c + k * k * b;
    const out = side * (Math.PI / 2);
    // Turns the back to the seat before the last step
    const yaw = leaving ? (k > 0.5 ? out : -side * 0.9) : k > 0.35 ? out : side * -2;
    // The last step is one down the kerb, where there is one: the feet are there before the body
    const low = this.low;
    car.stand(actor, q(ax, bx, cx), q(az, bz, cz), car.heading + yaw, dt * (k > 0.32 ? 2 : 1), k > 0.32 ? () => low : floor);
    actor.position.x += this.closer.x * (1 - k);
    actor.position.z += this.closer.y * (1 - k);
    actor.bend(0).lean(0).slouch(0, 0);
    this.hang();
  }

  private get duck(): number {
    return NECK_RAD + (this.car.frameless ? 0.58 : this.car.cabin.roof < LOW_M ? 0.4 : 0);
  }

  private get crouch(): number {
    return this.isTall ? 0.045 : CROUCH_M;
  }

  private get isTall(): boolean {
    return this.actor.hipsM > (this.door ? 0.93 : 0.89);
  }

  /** The ground before the seat: the lower of what is under the body and what is under the feet once it sits. */
  private get low(): number {
    const [x, z] = this.before;
    const { root } = this.car.model;
    const a = root.localToWorld(_w.set(x, 0, z));
    const under = this.floor(a.x, a.z);
    if (!this.door) return under;
    return Math.min(under, ...[-0.25, 0, 0.25].map((d) => {
      const b = root.localToWorld(_w.set(this.side * this.feetX, 0, this.sillZ + d));
      return this.floor(b.x, b.z);
    }));
  }

  /** On the few steps to the seat the arms hang beside the thighs, close to the body: there is a door on one side and a car on the other. */
  private hang(): void {
    const { actor } = this;
    const [sin, cos] = [Math.sin(actor.yaw), Math.cos(actor.yaw)];
    actor.lookAt(null).handsOnLap(false);
    for (const hand of ['l', 'r'] as const) {
      const s = hand === 'l' ? 0.2 : -0.2;
      actor.reach(hand, _u.set(actor.position.x + cos * s + sin * 0.07, actor.position.y + actor.hipsM * 0.86, actor.position.z - sin * s + cos * 0.07), 12).palm(hand, -0.7);
    }
  }

  /** One hand on the open door, the other on its thigh. Whoever has the back to the seat has the door on the other side than from outside. */
  private steady(holds: boolean, far = 0, tucked: Side | null = null): void {
    const { car, actor, door, near } = this;
    const front = near === 'l' ? 'r' : 'l';
    this.reachS = 0;
    actor.palm('l', 0).palm('r', 0).lookAt(null).handsOnLap(true, tucked ?? (car.cabin.roof > 1.6 ? near : null)).reach(front, door && holds ? car.inside(door, _w).add(this.off(_u, 0.16 * far)) : null, holds ? 9 : 15, far === 0, -0.4);
    actor.reach(near, null);
  }

  /** The way of a foot between the road (0) and its place on the floor of the car (1), over the sill. */
  private overSill(foot: Side, k: number, under = false): void {
    const { car, side, seat, sits } = this;
    // Seen from outside the foot next to the hinge goes in first
    const first = foot !== this.near;
    const s = THREE.MathUtils.smoothstep;
    const t = first ? s(k, 0.02, 0.8) : s(k, 0.2, 0.98);
    const x = mix(this.feetX, Math.abs(seat.x) + (first ? -0.1 : 0.1), t);
    const p = car.world(side * x, car.cabin.floor, mix(this.sillZ + (first ? 0.09 : -0.09), seat.z + sits.feet, car.cabin.roof > 1.85 ? s(t, 0.17, 0.75) : s(t, 0.21 - car.highSeat * 2, 0.96 - car.highSeat * 4)), _w);
    const ground = this.floor(p.x, p.z);
    // Out of a high seat the thigh has to clear its edge as well
    const [edge, sill] = [car.halfW, p.y + 0.2 + car.highSeat * (car.cabin.roof < 1.85 ? 1.5 : 1)];
    p.y = x > edge ? mix(sill, ground, s(x, edge + 0.05, this.feetX)) : mix(p.y, sill, s(x, edge - 0.42, edge - 0.26));
    p.y += 0.012 * t;
    // Until the hips are down the knees go forward
    this.actor.plantFoot(foot, p, under);
  }

  /** An open vehicle: one foot onto its floor, the weight over it, the other foot after it, and a turn (0 to 1), bowed under the hood. */
  private climb(k: number, dt: number): void {
    const { car, actor, side, seat, near } = this;
    const [x, z] = this.before;
    const s = THREE.MathUtils.smoothstep;
    const ground = this.floor(actor.position.x, actor.position.z);
    const [from, to] = [Math.abs(x), Math.abs(seat.x) + 0.04];
    const at = k < 0.55 ? mix(from, 0.68, s(k, this.isTall ? 0.3 : 0.22, 0.56)) : mix(0.68, to, s(k, 0.55, 0.95));
    const p = car.world(side * at, seat.y + this.crouch, z - (this.isTall ? 0.08 : 0.045), _v);
    actor.position.set(p.x, actor.position.y, p.z);
    actor.hipsTo(mix(ground + actor.hipsM, p.y + actor.hipsM * SITS, s(k, 0.04, 0.48)));
    actor.tilt.identity();
    actor.turnTo(car.heading - side * (Math.PI / 2) * (1 - 0.2 * s(k, 0.72, 0.98)), dt, 30);
    const sits = k > 0.5;
    actor.play({ sit: sits ? 1 : 0, idle: sits ? 0 : 1 }).bend((this.isTall ? 1.2 : DUCK_RAD) * s(k, 0, this.isTall ? 0.25 : 0.28) * (1 - 0.62 * s(k, 0.72, 1))).slouch(0, NECK_RAD * Math.min(1, Math.sin(k * Math.PI) * 1.6)).lean((near === 'r' ? 0.36 : -0.36) * s(k, 0.2, 0.38) * (1 - s(k, 0.75, 1)));
    // First the foot next to the post, then the one on the road
    actor.seatLegs(0);
    const other = near === 'l' ? 'r' : 'l';
    const step = (foot: Side, a: number, b: number, ahead: number, into: number) => {
      const way = s(k, a, b);
      const on = car.world(side * mix(from, into, way), car.cabin.floor, z + ahead, _w);
      on.y = mix(ground, on.y, s(k, a, mix(a, b, 0.55))) + 0.13 * Math.sin(Math.PI * THREE.MathUtils.clamp((k - a) / (b - a), 0, 1));
      actor.plantFoot(foot, on, true);
    };
    step(near, 0.02, 0.3, -0.04, to + 0.07);
    step(other, 0.5, 0.78, -0.06, to - 0.1);
    // A hand on the post, and in with it before the shoulder comes by; the other one leans on the bench
    actor.lookAt(null).handsOnLap(k > 0.32);
    const [sin, cos, o] = [Math.sin(actor.yaw), Math.cos(actor.yaw), near === 'l' ? -0.04 : 0.04];
    if (k < 0.3) actor.reach(near, k > 0.04 ? car.world(side * (car.halfW - 0.02), 1.12, car.cabin.pillar - 0.015, _w) : null, 10);
    else actor.reach(near, k < 0.88 ? _w.set(actor.position.x + sin * 0.32 + cos * o, p.y + actor.hipsM * SITS + 0.06, actor.position.z + cos * 0.32 - sin * o) : null, 14, false, -1.8);
    actor.reach(other, k > 0.5 && k < 0.88 ? car.world(side * 0.12, car.cabin.seatY + 0.17, seat.z + 0.26, _w) : null, 9);
  }

  /** And back onto the bench behind, the feet where they are. */
  private sink(k: number): void {
    const { car, actor, side, seat, sillZ, near } = this;
    const x = side * mix(Math.abs(seat.x) + 0.04, Math.abs(seat.x), k);
    const back = THREE.MathUtils.smoothstep(k, 0, 0.6);
    const at = _v.set(x, seat.y + this.crouch * (1 - THREE.MathUtils.smoothstep(k, 0.4, 1)), mix(sillZ, seat.z, back));
    // The knees come round while the hips go back: turned at once they would go through the partition
    car.seat(actor, at, -side * (Math.PI / 2) * 0.8 * (1 - THREE.MathUtils.smoothstep(k, 0.3, 0.95)), 1, car.cabin.floor, mix(0.2, this.sits.feet, back));
    for (const foot of ['l', 'r'] as const) {
      const out = foot === near ? 0.07 : -0.1;
      actor.plantFoot(foot, k < 0.97 ? car.world(side * (Math.abs(seat.x) + 0.04 + out), car.cabin.floor, mix(this.before[1] - 0.05, seat.z + this.sits.feet, THREE.MathUtils.smoothstep(k, 0.6, 0.95)), _w) : null, true);
    }
    actor.play({ sit: 1 }).bend(DUCK_RAD * 0.38 * (1 - k) + 0.25 * Math.sin(Math.min(1, k * 1.1) * Math.PI)).slouch(this.sits.back * k, this.sits.neck * k).lean(0);
    actor.reach('l', null).reach('r', null).lookAt(null).handsOnLap(true);
  }

  /** From standing before the seat (0) to sitting on its edge with the feet outside (1). */
  dip(k: number, dt: number, leaving = false): void {
    if (!this.door) return this.climb(k, dt);
    const { car, actor, side, seat } = this;
    const [x, z] = this.before;
    const stands = this.low;
    // First down and bent, then in under the edge of the roof
    const [down, inward] = [THREE.MathUtils.smoothstep(k, 0, 0.8), THREE.MathUtils.smoothstep(k, 0.12, 1)];
    const p = car.world(side * mix(Math.abs(x), this.edgeX, inward), seat.y + (this.long > 1.1 ? 0.075 : 0.03), mix(z, this.sillZ, THREE.MathUtils.smoothstep(k, 0, 0.5)), _v);
    actor.position.set(p.x, mix(stands, p.y, down), p.z);
    actor.hipsTo(mix(stands + actor.hipsM, p.y + actor.hipsM * SITS, down));
    actor.tilt.identity();
    actor.turnTo(car.heading + side * (Math.PI / 2), dt, 14);
    actor.play({ sit: down > 0.25 ? 1 : 0, idle: down > 0.25 ? 0 : 1 }).bend(this.bow * THREE.MathUtils.smoothstep(k, 0, 0.6)).slouch(0, NECK_RAD * down);
    // The feet stay on the ground, where they are
    actor.seatLegs(0);
    for (const foot of ['l', 'r'] as const) this.overSill(foot, 0, k < 0.75);
    // Away from the post behind
    actor.lean((this.near === 'r' ? 1 : -1) * (this.isTall && car.cabin.roof > 1.6 && car.cabin.roof < 1.7 ? 0.2 : 0.3) * THREE.MathUtils.smoothstep(k, 0.43, 0.76));
    this.steady(k > (leaving ? 0.9 : 0.55), 1 - THREE.MathUtils.smoothstep(k, leaving ? 0.8 : 0.65, 0.95), leaving && k < 0.75 ? (this.near === 'l' ? 'r' : 'l') : null);
  }

  /** Across the car: where the feet stand while somebody sits down. */
  private get feetX(): number {
    // From a high seat the legs would not reach the ground any more
    return this.car.halfW + 0.33 - THREE.MathUtils.clamp((this.seat.y - 0.35) * 0.85, 0, 0.22);
  }

  /** Across the car, once the legs are in: under the roof, but still near enough for the door. */
  private get inX(): number {
    return Math.max(Math.abs(this.seat.x), this.edgeX - (this.long > 1.1 ? 0.03 : 0.12));
  }

  /** So much nearer to the front they are half way in, each car with its own post behind and backrest before. */
  private get ahead(): number {
    const { roof } = this.car.cabin;
    const { highSeat } = this.car;
    if (roof > 1.85) return highSeat * (this.isTall ? 0.3 : 0.5);
    if (roof > 1.7) return highSeat * (this.isTall ? 0 : 0.3);
    return highSeat * 0.25 + (roof > 1.6 ? (this.isTall && roof > 1.68 ? 0.018 : 0.035) : 0);
  }

  /** And along it: on a high seat near its edge, for the shins to hang before it. */
  private get inZ(): number {
    return Math.max(this.backZ, this.sillZ - 0.12) + (this.car.cabin.roof > 1.85 ? this.car.highSeat * 0.6 : 0);
  }

  /** On the edge of the seat: legs outside (0), legs in the car (1). They are lifted over the sill, and the head stays low until it is in. */
  turn(k: number, leaving = false): void {
    if (!this.door) return this.sink(k);
    const { car, actor, side, seat, sillZ } = this;
    // High over the sill, and down only when they are past it
    const lift = Math.sin(k ** 1.5 * Math.PI);
    // By the post behind a high seat the shoulder comes past further ahead
    const z = mix(sillZ, this.inZ, THREE.MathUtils.smoothstep(k, 0.5, 1)) + this.ahead * Math.sin(k * Math.PI);
    const x = mix(this.edgeX, this.inX, THREE.MathUtils.smoothstep(k, 0, this.isTall ? 0.42 : 0.6));
    car.seat(actor, _v.set(side * x, seat.y + mix(this.long > 1.1 ? 0.075 : 0.03, this.raised, THREE.MathUtils.smoothstep(k, 0, 0.35)) + 0.015 * Math.sin(k * Math.PI), z), side * (Math.PI / 2) * (1 - THREE.MathUtils.smoothstep(k, car.cabin.roof > 1.7 && car.cabin.roof < 1.85 ? 0.22 : 0.1, 1)), 1);
    this.overSill('l', k);
    this.overSill('r', k);
    actor.play({ sit: 1 }).bend(this.bow * mix(1, 0.7, k)).slouch(0, NECK_RAD).lean((this.near === 'r' ? 1 : -1) * (this.isTall && car.cabin.roof > 1.6 ? (car.cabin.roof < 1.7 ? 0.255 : 0.17) : 0.3) * (1 - THREE.MathUtils.smoothstep(k, leaving ? 0.75 : 0.4, 1)));
    this.steady(k < (leaving ? 0.45 : 0.55), leaving ? THREE.MathUtils.smoothstep(k, 0.05, 0.3) : THREE.MathUtils.smoothstep(k, 0.25, 0.5));
  }

  /** So much higher than in the end the hips are while the legs come in: they would lie in the edge of a high seat. */
  private get raised(): number {
    return (this.long > 1.1 ? 0.055 : 0.03) + THREE.MathUtils.clamp((this.seat.y - 0.35) * 0.3, 0, this.car.cabin.roof > 1.85 ? 0.045 : 0.015);
  }

  private reachS = 0;
  /** So far off the pull, into the free. */
  private off(out: THREE.Vector3, far: number): THREE.Vector3 {
    if (!this.door) return out.set(0, 0, 0);
    // Away from the inner side of the door, however far that stands open
    out.set(-this.side, 0, 0).transformDirection(this.door.pivot.matrixWorld).multiplyScalar(far);
    out.y += far * 0.5;
    return out;
  }

  /** The hand from the pull into the lap, away from the door, before the arm hangs as it likes. */
  rest(k = 1): void {
    const { car, actor, near } = this;
    car.sit(actor, 'guest');
    // The back comes to the rest first and then the chin comes up: the other way round the crown would be at the roof
    if (car.cabin.roof < LOW_M) actor.slouch(this.sits.back, mix(this.duck, this.sits.neck, THREE.MathUtils.smoothstep(k, 0.2, 0.9)));
    this.gripped = false;
    actor.play({ sit: 1 }).bend(0).lean(0).lookAt(null).handsOnLap(true).reach(near, null, 9);
  }

  /** From the edge of the seat (0) into its middle (1), a hand on the pull of the door, which shuts with it. */
  settle(k: number, open: number, dt: number, holds = true): void {
    if (!this.door) return this.sink(1);
    const { car, actor, side, seat, near } = this;
    this.swing(open);
    // Slides forward to the edge of the seat for a pull that is far ahead
    const slides = car.cabin.roof > 1.8 ? 0 : car.frameless ? 0 : this.stretch * 0.14;
    this.seated = true;
    const z = this.inZ + slides;
    car.seat(actor, _v.set(side * mix(this.inX, Math.abs(seat.x), THREE.MathUtils.smoothstep(k, 0, 0.75)), seat.y + this.raised * (1 - THREE.MathUtils.smoothstep(k, 0, car.cabin.roof < 1.42 && !car.frameless ? 0.18 : 0.32)) - 0.02 * Math.sin(Math.PI * Math.min(1, k)) * THREE.MathUtils.clamp((this.sits.back - 0.3) * 6, 0, 1), mix(z, seat.z + slides * open, THREE.MathUtils.smoothstep(k, 0, 0.5))), 0, 1, car.cabin.floor, this.sits.feet);
    this.overSill('l', 1);
    this.overSill('r', 1);
    actor.slouch(this.sits.back * THREE.MathUtils.smoothstep(k, 0, 0.7), mix(this.duck, car.cabin.roof < LOW_M ? this.duck : this.sits.neck, THREE.MathUtils.smoothstep(k, 0.5, 1))).handsOnLap(true);
    // Who will lean far back under a low roof is there before the door shuts, or the head would come up on the way
    const settled = 1 - THREE.MathUtils.smoothstep(k, 0.55, 0.95) * THREE.MathUtils.clamp((this.sits.back - 0.2) * 5, 0, 1);
    // Leans out after the door, as far as the pull is away
    const ahead = this.door ? car.model.chassisGroup.worldToLocal(car.inside(this.door, _w)).z - mix(z, seat.z, k) : 0;
    if (holds && this.gripped) {
      const short = actor.hand(near, _w).distanceTo(this.grip);
      if (short > 0.02) this.stretch = Math.min(0.75, this.stretch + Math.min(short * 40, 3) * dt);
    }
    const more = holds ? this.stretch : 0;
    actor.play({ sit: 1 }).bend(holds ? Math.min(1.3, THREE.MathUtils.clamp((ahead - 0.22) * 2.6, Math.max(0.2 + 0.5 * open, (car.frameless ? 0.95 : 0.65) * (1 - THREE.MathUtils.smoothstep(k, 0.2, 1))) * settled, 1.1 * settled) + more * (car.frameless ? 0.95 : 0.7)) : 0);
    actor.lean(this.door && holds ? side * (this.isTall ? 0.4 : 1) * ((this.long > 1.1 ? 0.5 : 0.25) * open + more * 0.7) : 0);
    // From the lap the hand first comes free of the arm rest, then onto the pull
    this.reachS = holds ? this.reachS + dt : 0;
    const free = 1 - THREE.MathUtils.smoothstep(this.reachS, 0.1, 0.24);
    this.gripped = holds && free === 0;
    if (this.door && holds) actor.reach(near, car.inside(this.door, this.grip).add(this.off(_u, 0.17 * free)), 22, true, -0.8).lookAt(this.grip);
    else actor.reach(near, null).lookAt(null);
  }
}
