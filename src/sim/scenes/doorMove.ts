import * as THREE from 'three';
import type { Actor, Side } from '../../3d/actor';
import type { CarFrame, Door } from './carFrame';
import type { Posture } from './posture';
import type { Floor } from './rideScenes';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const mix = THREE.MathUtils.lerp;

/** A door opens at most so far, in radians; a long one less, or nobody could reach it from the seat. */
const WIDE_RAD = 1.28;
/** How far one bends to get under the hood of a rickshaw. */
const DUCK_RAD = 1.05;
/** Neck and head bow with the back, to come in under the edge of a roof. */
const NECK_RAD = 0.42;
/** So much higher than on the bench they are while they climb in with bent knees. */
const CROUCH_M = 0.07;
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
    const hold = this.misses > 1.2 ? 1 : THREE.MathUtils.clamp(((this.seated ? 0.07 : 0.045) - off) / 0.027, 0, 1);
    this.pace = Math.min(hold, this.pace + dt * 4.5);
    const step = ((dt * this.pace) / seconds) * (0.45 + 0.9 * Math.sin(Math.PI * this.amount));
    this.amount = to ? Math.min(1, this.amount + step) : Math.max(0, this.amount - step);
    return this.amount === to;
  }

  /** A little step towards the door, on the ground. */
  private closer = new THREE.Vector2();
  /** And so far they bend their knees, where the handle is too low for their arms. */
  private stoop = 0;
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
    this.sillZ = door ? Math.max(door.rear + (this.long > 1.1 ? 0.35 : 0.2), Math.min(door.front - (clear + 0.37 * Math.cos(this.wide)) / Math.sin(this.wide) - 0.08, seat.z + 0.16)) : seat.z + 0.452;
    // From a high seat the legs go down steeply: they have to begin nearer to the sill, or they would lie in it
    this.edgeX = door ? car.halfW - 0.27 + THREE.MathUtils.clamp((seat.y - 0.24) * 0.6, 0, 0.13) : Math.abs(seat.x) + 0.12;
  }

  /** Beside the car, behind the closed door (0), and beyond the edge of the open one (1). */
  outside(k: number): [x: number, z: number] {
    if (!this.door) return [this.side * (this.car.halfW + 0.58), this.sillZ];
    const r = this.long + BEYOND_M - (this.long > 1.1 ? 0.05 : 0) + (this.car.cabin.roof > 1.8 ? 0.03 : 0);
    const start = Math.asin(Math.min(0.9, (BESIDE_M - (this.long > 1.1 ? 0.05 : 0)) / r));
    const a = mix(start, this.wide, k);
    // Bent knees need room before them
    // Nor may a bent head come over a low roof
    const low = 0.06 * THREE.MathUtils.clamp((0.8 - this.door.closed.y) * 40, 0, 1) * (this.long > 1.1 ? 0 : 1 - THREE.MathUtils.smoothstep(k, 0.3, 0.7)) * (this.actor.hipsM > 0.93 ? 1.6 : 1);
    return [this.side * (this.car.halfW + Math.sin(a) * r + this.stoop * 0.08 + low), this.hinge - Math.cos(a) * r];
  }

  /** From here the last steps lead to the handle: beside the door and well clear of the rear wheel. */
  get approach(): [x: number, z: number] {
    const [x, z] = this.outside(0);
    return [x + this.side * 0.5, z + 0.12];
  }

  /** Back to the seat, before the opening. */
  get before(): [x: number, z: number] {
    // Before the hood of a rickshaw there has to be room to bow
    return [this.side * (this.car.halfW + (this.door ? 0.37 : 0.57)), this.sillZ];
  }

  /** Where the hand holds the door from outside: the handle, and its edge once it stands open. */
  hold(k: number, out: THREE.Vector3): THREE.Vector3 {
    const { door } = this;
    if (!door) return out.copy(this.actor.position);
    const slide = THREE.MathUtils.smoothstep(k, 0.3, 0.75);
    door.pivot.updateWorldMatrix(true, false);
    const o = Math.sign(door.handle.x) || this.side;
    return door.pivot.localToWorld(out.set(door.handle.x + o * mix(0.054, -0.01, slide), door.handle.y + 0.13 * slide, door.handle.z - 0.22 * slide));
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
        this.closer.set(this.closer.x + gx * more, this.closer.y + gz * more).clampLength(0, late ? CLOSER_M * (k < 0.35 && this.door.closed.y < 0.8 ? 0.25 : 1) : Math.max(0.09, this.closer.length()));
      }
      const above = hand.y - this.grip.y;
      if (above > 0.012) this.stoop = Math.min(1.5, this.stoop + Math.min(above * 60, 5) * dt);
      else if (above < 0.004) this.stoop = Math.max(0, this.stoop - 0.8 * dt);
    }
    actor.position.x += this.closer.x;
    actor.position.z += this.closer.y;
    // A tall head stays beside the roof while the door falls shut
    const tall = THREE.MathUtils.clamp((actor.hipsM - 0.9) * 8, 0, 0.45) * (1 - THREE.MathUtils.smoothstep(k, 0.35, 0.8));
    actor.bend(holds ? mix(0.7, 0.5, k) - tall - THREE.MathUtils.clamp((this.door.closed.y - 0.8) * 3, 0, 0.12) + Math.max(0, 0.84 + actor.position.y - this.door.closed.y) * 3.2 * (1 - THREE.MathUtils.smoothstep(k, 0.3, 0.7) * (this.door.closed.y < 0.72 ? 0.45 : 1)) : 0).lean(0);
    if (this.stoop > 0) actor.rise(1, holds ? this.stoop : 0);
    this.gripped = holds;
    if (holds) actor.reach(near, this.grip.copy(p), 22, true).lookAt(p);
    else actor.reach(near, null).lookAt(null);
  }

  /** From beyond the edge of the open door (0) to the place before the seat (1). Returns the way it points. */
  round(k: number, dt: number, leaving = false): void {
    const { car, actor, floor, side, near } = this;
    // What the hand held last is behind now
    this.gripped = this.seated = false;
    this.misses = this.stoop = 0;
    actor.rise(null);
    this.swing(1);
    const [ax, az] = this.outside(1);
    const [bx, bz] = this.before;
    const [cx, cz] = this.door ? [side * (car.halfW + (this.long > 1.1 ? 1.15 : 0.8)), this.hinge - Math.cos(this.wide) * this.long - 0.74] : [(ax + bx) / 2, (az + bz) / 2];
    const q = (a: number, b: number, c: number) => (1 - k) * (1 - k) * a + 2 * k * (1 - k) * c + k * k * b;
    const out = side * (Math.PI / 2);
    // Turns the back to the seat before the last step
    const yaw = leaving ? (k > 0.5 ? out : -side * 0.9) : k > 0.35 ? out : side * -2;
    car.stand(actor, q(ax, bx, cx), q(az, bz, cz), car.heading + yaw, dt, floor);
    actor.position.x += this.closer.x * (1 - k);
    actor.position.z += this.closer.y * (1 - k);
    actor.bend(0).lean(0).slouch(0, 0);
    this.hang();
  }

  /** On the few steps to the seat the arms hang close to the body. */
  private hang(): void {
    const { actor } = this;
    const { x, z } = actor.position;
    const y = (actor.bone('hips')?.getWorldPosition(_v).y ?? actor.position.y + actor.hipsM) - 0.13;
    actor.lookAt(null).handsOnLap(false);
    for (const s of ['l', 'r'] as const) {
      const o = (s === 'l' ? 1 : -1) * 0.2;
      actor.reach(s, _v.set(x + Math.sin(actor.yaw) * 0.1 + Math.cos(actor.yaw) * o, y, z + Math.cos(actor.yaw) * 0.1 - Math.sin(actor.yaw) * o), 12);
    }
  }

  /** One hand on the open door, the other on its thigh. */
  private steady(holds: boolean): void {
    const { car, actor, door, near } = this;
    actor.lookAt(null).handsOnLap(true).reach(near === 'l' ? 'r' : 'l', null);
    if (door && holds) this.reachS = 1;
    actor.reach(near, door && holds ? car.inside(door, _w) : null, 12, true);
  }

  private climbed = 0;

  /** An open vehicle: one step up through the side (0 to 1), with bent knees, for nobody can stand under the hood. */
  private climb(k: number, dt: number): void {
    const { car, actor, side, seat, floor } = this;
    const [x, z] = this.before;
    const ground = floor(actor.position.x, actor.position.z);
    const [down, inward] = [THREE.MathUtils.smoothstep(k, 0, 0.5), THREE.MathUtils.smoothstep(k, 0.22, 1)];
    const p = car.world(side * mix(Math.abs(x), Math.abs(seat.x) + 0.04, inward), seat.y + CROUCH_M, z - 0.03 * Math.sin(k * Math.PI), _v);
    actor.position.set(p.x, mix(ground, p.y, down), p.z);
    actor.hipsTo(mix(ground + actor.hipsM, p.y + actor.hipsM * SITS, down));
    actor.tilt.identity();
    // Out again it turns first and then goes, or the knees would sweep through the post in front
    const leaves = k < this.climbed;
    actor.turnTo(car.heading - side * (Math.PI / 2) * (1 - THREE.MathUtils.smoothstep(k, leaves ? 0.86 : 0.8, 1)), dt, leaves ? 30 : 14);
    // Under the edge of the hood it bows lowest
    // Whoever leaves begins to stand up in time, or would squat in the street
    const sits = leaves ? k > 0.44 : down > 0.3;
    this.climbed = k;
    actor.play({ sit: sits ? 1 : 0, idle: sits ? 0 : 1 }).bend(DUCK_RAD * THREE.MathUtils.smoothstep(k, 0, 0.3) * (1 - 0.62 * THREE.MathUtils.smoothstep(k, 0.72, 1))).slouch(0, NECK_RAD * Math.min(1, Math.sin(k * Math.PI) * 1.6)).lean((this.near === 'r' ? 0.27 : -0.27) * Math.min(1, Math.sin(k * Math.PI) * 1.8));
    // The feet go from the street onto the floor before the body follows
    const feet = mix(ground, car.world(0, car.cabin.floor, z, _w).y, THREE.MathUtils.smoothstep(k, 0.07, 0.38));
    actor.seatLegs(down, feet - actor.position.y, mix(0.34, 0.2, inward), 0.45);
    // The hand away from the post leans on the bench, the other lies on the thigh
    // The way in is as narrow as somebody with broad shoulders: that arm is held in, the hand on the inner side of the knee
    const { x: ax, y: ay, z: az } = actor.position;
    const [sin, cos, o] = [Math.sin(actor.yaw), Math.cos(actor.yaw), this.near === 'l' ? -0.04 : 0.04];
    actor.lookAt(null).handsOnLap(k > 0.12).reach(this.near, k > 0.1 && k < 0.85 ? _w.set(ax + sin * 0.32 + cos * o, ay + actor.hipsM * SITS + 0.06, az + cos * 0.32 - sin * o) : null, 14, false, -3);
    actor.reach(this.near === 'l' ? 'r' : 'l', k > 0.15 && k < 0.85 ? car.world(side * 0.12, car.cabin.seatY + 0.17, seat.z + 0.26, _w) : null, 9);
  }

  /** And back onto the bench behind. */
  private sink(k: number): void {
    const { car, actor, side, seat, sillZ } = this;
    const x = side * mix(Math.abs(seat.x) + 0.04, Math.abs(seat.x), k);
    const back = THREE.MathUtils.smoothstep(k, 0, 0.8);
    const at = _v.set(x, seat.y + CROUCH_M * (1 - THREE.MathUtils.smoothstep(k, 0.4, 1)), mix(sillZ, seat.z, back));
    car.seat(actor, at, 0, 1, car.cabin.floor, mix(0.2, car.footRoom(seat), back));
    actor.play({ sit: 1 }).bend(DUCK_RAD * 0.38 * (1 - k) + 0.25 * Math.sin(Math.min(1, k * 1.1) * Math.PI)).slouch(this.sits.back * k, this.sits.neck * k).lean(0);
    actor.reach('l', null).reach('r', null).lookAt(null).handsOnLap(true);
  }

  /** From standing before the seat (0) to sitting on its edge with the feet outside (1). */
  dip(k: number, dt: number): void {
    if (!this.door) return this.climb(k, dt);
    const { car, actor, side, seat, floor } = this;
    const [x, z] = this.before;
    const stands = floor(actor.position.x, actor.position.z);
    // First down and bent, then in under the edge of the roof
    const [down, inward] = [THREE.MathUtils.smoothstep(k, 0, 0.8), THREE.MathUtils.smoothstep(k, 0.12, 1)];
    const p = car.world(side * mix(Math.abs(x), this.edgeX, inward), seat.y, z, _v);
    actor.position.set(p.x, mix(stands, p.y, down), p.z);
    actor.hipsTo(mix(stands + actor.hipsM, p.y + actor.hipsM * SITS, down));
    actor.tilt.identity();
    actor.turnTo(car.heading + side * (Math.PI / 2), dt, 14);
    actor.play({ sit: down > 0.25 ? 1 : 0, idle: down > 0.25 ? 0 : 1 }).bend(this.bow * THREE.MathUtils.smoothstep(k, 0, 0.6)).slouch(0, NECK_RAD * down);
    // The feet stay on the ground
    actor.seatLegs(down, stands - actor.position.y, 0.42);
    this.steady(k > 0.25);
  }

  /** Across the car, once the legs are in: under the roof, but still near enough for the door. */
  private get inX(): number {
    return Math.max(Math.abs(this.seat.x), this.edgeX - (this.long > 1.1 ? 0.03 : 0.12));
  }

  /** On the edge of the seat: legs outside (0), legs in the car (1). They are lifted over the sill, and the head stays low until it is in. */
  turn(k: number): void {
    if (!this.door) return this.sink(k);
    const { car, actor, side, seat, sillZ } = this;
    const lift = Math.sin(Math.min(1, k * 1.05) * Math.PI);
    const z = mix(sillZ, Math.max(this.backZ, sillZ - 0.12), THREE.MathUtils.smoothstep(k, 0.5, 1));
    const ground = this.floor(actor.position.x, actor.position.z);
    const inside = car.cabin.floor;
    const low = mix(ground, inside, THREE.MathUtils.smoothstep(k, 0, 0.3)) + 0.21 * lift ** 0.6;
    const x = mix(this.edgeX, this.inX, THREE.MathUtils.smoothstep(k, 0, 0.6));
    car.seat(actor, _v.set(side * x, seat.y + 0.03 * lift, z), side * (Math.PI / 2) * (1 - THREE.MathUtils.smoothstep(k, 0.1, 1)), 1, low, mix(0.42, 0.28, THREE.MathUtils.smoothstep(lift, 0.55, 1)));
    actor.play({ sit: 1 }).bend(this.bow * mix(1, 0.7, k)).slouch(0, NECK_RAD).lean(0);
    this.steady(true);
  }

  private reachS = 0;
  /** So far from the door towards the middle of the car, and up. */
  private across(out: THREE.Vector3, far: number): THREE.Vector3 {
    const h = this.car.heading;
    return out.set(-Math.cos(h) * this.side * far, far * 0.6, Math.sin(h) * this.side * far);
  }

  /** The hand from the pull into the lap, away from the door, before the arm hangs as it likes. */
  rest(): void {
    const { car, actor, near } = this;
    car.sit(actor, 'guest');
    this.gripped = false;
    actor.play({ sit: 1 }).bend(0).lean(0).lookAt(null).handsOnLap(true).reach(near, null, 9);
  }

  /** From the edge of the seat (0) into its middle (1), a hand on the pull of the door, which shuts with it. */
  settle(k: number, open: number, dt: number, holds = true): void {
    if (!this.door) return this.sink(1);
    const { car, actor, side, seat, sillZ, near } = this;
    this.swing(open);
    // Slides forward to the edge of the seat for a pull that is far ahead
    const slides = car.cabin.roof > 1.8 ? 0 : this.stretch * (this.long > 1.1 ? 0.24 : 0.14);
    this.seated = true;
    const z = Math.max(this.backZ, sillZ - 0.12) + slides;
    car.seat(actor, _v.set(side * mix(this.inX, Math.abs(seat.x), THREE.MathUtils.smoothstep(k, 0, 0.75)), seat.y - 0.04 * Math.sin(Math.PI * Math.min(1, k)) * THREE.MathUtils.clamp((this.sits.back - 0.3) * 6, 0, 1), mix(z, seat.z + slides * open, THREE.MathUtils.smoothstep(k, 0, 0.5))), 0, 1, car.cabin.floor, mix(0.28, this.sits.feet, k));
    actor.slouch(this.sits.back * THREE.MathUtils.smoothstep(k, 0, 0.7), mix(NECK_RAD, this.sits.neck, THREE.MathUtils.smoothstep(k, 0.5, 1))).handsOnLap(true);
    // Who will lean far back under a low roof is there before the door shuts, or the head would come up on the way
    const settled = 1 - THREE.MathUtils.smoothstep(k, 0.55, 0.95) * THREE.MathUtils.clamp((this.sits.back - 0.3) * 4, 0, 1);
    // Leans out after the door, as far as the pull is away
    const ahead = this.door ? car.model.chassisGroup.worldToLocal(car.inside(this.door, _w)).z - mix(z, seat.z, k) : 0;
    if (holds && this.gripped) {
      const short = actor.hand(near, _w).distanceTo(this.grip);
      if (short > 0.02) this.stretch = Math.min(0.75, this.stretch + Math.min(short * 40, 3) * dt);
    }
    const more = holds ? this.stretch : 0;
    actor.play({ sit: 1 }).bend(holds ? Math.min(1.3, THREE.MathUtils.clamp((ahead - 0.22) * 2.6, Math.max(0.2 + 0.5 * open, 0.65 * (1 - THREE.MathUtils.smoothstep(k, 0.2, 1))) * settled, 1.1 * settled) + more * 0.7) : 0);
    actor.lean(this.door && holds ? side * ((this.long > 1.1 ? 0.5 : 0.25) * open + more * 0.7) : 0);
    // From the lap the hand first comes free of the arm rest, then onto the pull
    this.reachS = holds ? this.reachS + dt : 0;
    const free = 1 - THREE.MathUtils.smoothstep(this.reachS, 0.1, 0.24);
    this.gripped = holds && free === 0;
    if (this.door && holds) actor.reach(near, car.inside(this.door, this.grip).add(this.across(_w, 0.17 * free)), 22, true, -0.8).lookAt(this.grip);
    else actor.reach(near, null).lookAt(null);
  }
}
