import * as THREE from 'three';
import type { Actor, Side } from '../../3d/actor';
import type { CarFrame, Door } from './carFrame';
import type { Floor } from './rideScenes';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const mix = THREE.MathUtils.lerp;

/** A door opens at most so far, in radians; a long one less, or nobody could reach it from the seat. */
const WIDE_RAD = 1.2;
/** Room a body needs beyond the free edge of the door. */
/** How far one bends to get under the hood of a rickshaw. */
const DUCK_RAD = 0.8;
/** So much higher than on the bench they are while they climb in with bent knees. */
const CROUCH_M = 0.07;
const BEYOND_M = 0.25;
/** From the side of the car to somebody who stands beside it. */
const BESIDE_M = 0.35;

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

  /** Moves the door towards `to`, only while the hand really is on it. Returns whether it has got there. */
  pull(to: 0 | 1, dt: number, seconds = 0.4): boolean {
    if (!this.door) {
      this.amount = to;
      return true;
    }
    // Closes round the handle first; a moving door may pull a few centimetres ahead of the hand without standing still again
    const held = this.gripped && this.actor.hand(this.near, _w).distanceTo(this.grip) < (this.pace > 0 ? 0.07 : 0.045);
    this.pace = held ? Math.min(1, this.pace + dt * 7) : 0;
    const step = ((dt * this.pace) / seconds) * (0.45 + 0.9 * Math.sin(Math.PI * this.amount));
    this.amount = to ? Math.min(1, this.amount + step) : Math.max(0, this.amount - step);
    return this.amount === to;
  }

  /** A little step towards the door, on the ground. */
  private closer = new THREE.Vector2();

  readonly side: 1 | -1;
  /** The hand next to the hinge. */
  readonly near: Side;
  private hinge: number;
  private long: number;
  private wide: number;
  /** Where the sill is crossed, along the car. */
  readonly sillZ: number;
  readonly edgeX: number;

  constructor(private car: CarFrame, private actor: Actor, readonly door: Door | null, private seat: THREE.Vector3, private floor: Floor) {
    this.side = car.kerb;
    this.near = this.side < 0 ? 'r' : 'l';
    this.hinge = door?.front ?? seat.z + 0.6;
    this.long = door ? door.front - door.rear : 0.84;
    this.wide = Math.min(WIDE_RAD, Math.asin(Math.min(1, 1.02 / this.long)));
    // Clear of the open door, whose window leans in the more the flatter the car is
    const clear = 0.36 + Math.max(0, car.cabin.baseHalf - car.cabin.roofHalf - 0.14) * 1.2;
    this.sillZ = door ? Math.max(door.rear + 0.2, Math.min(door.front - (clear + 0.37 * Math.cos(this.wide)) / Math.sin(this.wide) - 0.08, seat.z + 0.16)) : seat.z + 0.46;
    this.edgeX = door ? car.halfW - 0.27 : Math.abs(seat.x) + 0.12;
  }

  /** Beside the car, behind the closed door (0), and beyond the edge of the open one (1). */
  outside(k: number): [x: number, z: number] {
    if (!this.door) return [this.side * (this.car.halfW + 0.38), this.sillZ];
    const r = this.long + BEYOND_M - (this.long > 1.1 ? 0.1 : 0);
    const start = Math.asin(Math.min(0.9, (BESIDE_M - (this.long > 1.1 ? 0.05 : 0)) / r));
    const a = mix(start, this.wide, k);
    return [this.side * (this.car.halfW + Math.sin(a) * r), this.hinge - Math.cos(a) * r];
  }

  /** Back to the seat, before the opening. */
  get before(): [x: number, z: number] {
    return [this.side * (this.car.halfW + 0.37), this.sillZ];
  }

  /** Where the hand holds the door from outside: the handle, and its edge once it stands open. */
  hold(k: number, out: THREE.Vector3): THREE.Vector3 {
    const { door } = this;
    if (!door) return out.copy(this.actor.position);
    const slide = THREE.MathUtils.smoothstep(k, 0.3, 0.75);
    door.pivot.updateWorldMatrix(true, false);
    const o = Math.sign(door.handle.x) || this.side;
    return door.pivot.localToWorld(out.set(door.handle.x + o * mix(0.045, -0.03, slide), door.handle.y + 0.13 * slide, door.handle.z - 0.17 * slide - 0.03 * slide));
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
      if (Math.hypot(gx, gz) > 0.05) {
        const more = Math.min(1, dt * 6);
        this.closer.set(this.closer.x + gx * more, this.closer.y + gz * more).clampLength(0, 0.09);
      }
    }
    actor.position.x += this.closer.x;
    actor.position.z += this.closer.y;
    actor.bend(holds ? mix(0.72, 0.5, k) + Math.max(0, 0.78 - this.door.closed.y) * 3.2 : 0).lean(0);
    this.gripped = holds;
    if (holds) actor.reach(near, this.grip.copy(p), 22, true).lookAt(p);
    else actor.reach(near, null).lookAt(null);
  }

  /** From beyond the edge of the open door (0) to the place before the seat (1). Returns the way it points. */
  round(k: number, dt: number, leaving = false): void {
    const { car, actor, floor, side, near } = this;
    this.swing(1);
    const [ax, az] = this.outside(1);
    const [bx, bz] = this.before;
    const [cx, cz] = this.door ? [side * (car.halfW + 0.6), this.hinge - Math.cos(this.wide) * this.long - 0.68] : [(ax + bx) / 2, (az + bz) / 2];
    const q = (a: number, b: number, c: number) => (1 - k) * (1 - k) * a + 2 * k * (1 - k) * c + k * k * b;
    const out = side * (Math.PI / 2);
    // Turns the back to the seat before the last step
    const yaw = leaving ? (k > 0.5 ? out : -side * 0.9) : k > 0.35 ? out : side * -2;
    car.stand(actor, q(ax, bx, cx), q(az, bz, cz), car.heading + yaw, dt, floor);
    actor.position.x += this.closer.x * (1 - k);
    actor.position.z += this.closer.y * (1 - k);
    // The arm on the side of the door does not swing against it
    const { x: px, y: py, z: pz } = actor.position;
    actor.bend(0).lean(0).reach('l', null).reach('r', null).lookAt(null);
    for (const s of ['l', 'r'] as const) {
      const o = s === 'l' ? 0.07 : -0.07;
      actor.reach(s, _v.set(px + Math.sin(actor.yaw) * 0.22 + Math.cos(actor.yaw) * o, py + 1.0, pz + Math.cos(actor.yaw) * 0.22 - Math.sin(actor.yaw) * o), 16);
    }
  }

  private get far(): Side {
    return this.near === 'l' ? 'r' : 'l';
  }

  private climbed = 0;

  /** An open vehicle: one step up through the side (0 to 1), with bent knees, for nobody can stand under the hood. */
  private climb(k: number, dt: number): void {
    const { car, actor, side, seat, floor } = this;
    const [x, z] = this.before;
    const ground = floor(actor.position.x, actor.position.z);
    const [down, inward] = [THREE.MathUtils.smoothstep(k, 0, 0.5), THREE.MathUtils.smoothstep(k, 0.3, 1)];
    const p = car.world(side * mix(Math.abs(x), Math.abs(seat.x) + 0.04, inward), seat.y + CROUCH_M, z, _v);
    actor.position.set(p.x, mix(ground, p.y, down), p.z);
    actor.tilt.identity();
    actor.turnTo(car.heading - side * (Math.PI / 2) * (1 - THREE.MathUtils.smoothstep(k, 0.55, 1)), dt, 14);
    // Under the edge of the hood it bows lowest
    // Whoever leaves begins to stand up in time, or would squat in the street
    const sits = k < this.climbed ? k > 0.44 : down > 0.3;
    this.climbed = k;
    actor.play({ sit: sits ? 1 : 0, idle: sits ? 0 : 1 }).bend(DUCK_RAD * Math.sin(Math.min(1, k * 1.05) * Math.PI) ** 0.7).lean(0);
    // The feet go from the street onto the floor before the body follows
    const feet = mix(ground, car.world(0, car.cabin.floor, z, _w).y, THREE.MathUtils.smoothstep(k, 0.2, 0.55));
    actor.seatLegs(down, feet - actor.position.y, mix(0.34, 0.2, inward));
    actor.reach('l', null).reach('r', null).lookAt(null);
  }

  /** And back onto the bench behind. */
  private sink(k: number): void {
    const { car, actor, side, seat, sillZ } = this;
    const x = side * mix(Math.abs(seat.x) + 0.04, Math.abs(seat.x), k);
    const back = THREE.MathUtils.smoothstep(k, 0, 0.8);
    const at = _v.set(x, seat.y + CROUCH_M * (1 - THREE.MathUtils.smoothstep(k, 0.4, 1)), mix(sillZ, seat.z, back));
    car.seat(actor, at, 0, 1, car.cabin.floor, mix(0.2, car.footRoom(seat), back));
    actor.play({ sit: 1 }).bend(0.45 * Math.sin(Math.min(1, k * 1.1) * Math.PI)).lean(0);
    actor.reach('l', null).reach('r', null).lookAt(null);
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
    actor.tilt.identity();
    actor.turnTo(car.heading + side * (Math.PI / 2), dt, 14);
    actor.play({ sit: down > 0.25 ? 1 : 0, idle: down > 0.25 ? 0 : 1 }).bend(0.85 * Math.sin(Math.min(1, k * 1.15) * Math.PI));
    // The feet stay on the ground
    actor.seatLegs(down, stands - actor.position.y, 0.42);
    actor.reach('l', null).reach('r', null).lookAt(null);
  }

  /** On the edge of the seat: legs outside (0), legs in the car (1). They are lifted over the sill. */
  turn(k: number): void {
    if (!this.door) return this.sink(k);
    const { car, actor, side, seat, sillZ } = this;
    const lift = Math.sin(Math.min(1, k * 1.05) * Math.PI);
    const z = mix(sillZ, Math.max(seat.z, sillZ - 0.12), k);
    const ground = this.floor(actor.position.x, actor.position.z);
    const inside = car.cabin.floor;
    const low = mix(ground, inside, THREE.MathUtils.smoothstep(k, 0, 0.4)) + 0.13 * lift;
    car.seat(actor, _v.set(side * this.edgeX, seat.y + 0.03 * lift, z), side * (Math.PI / 2) * (1 - k), 1, low, mix(0.42, 0.34, lift));
    actor.play({ sit: 1 }).bend(-0.12 * lift).lean(0);
    actor.reach('l', null).reach('r', null).lookAt(null);
  }

  /** From the edge of the seat (0) into its middle (1), a hand on the pull of the door, which shuts with it. */
  settle(k: number, open: number, holds = true): void {
    if (!this.door) return this.sink(1);
    const { car, actor, side, seat, sillZ, near } = this;
    this.swing(open);
    const z = Math.max(seat.z, sillZ - 0.12);
    car.seat(actor, _v.set(side * mix(this.edgeX, Math.abs(seat.x), k), seat.y, mix(z, seat.z, k)));
    // Leans out after the door, as far as the pull is away
    const ahead = this.door ? car.model.chassisGroup.worldToLocal(car.inside(this.door, _w)).z - mix(z, seat.z, k) : 0;
    actor.play({ sit: 1 }).bend(holds ? THREE.MathUtils.clamp((ahead - 0.22) * 2.6, 0.2, 1.1) : 0);
    actor.lean(this.door && holds ? side * 0.5 * open : 0);
    this.gripped = holds;
    if (this.door && holds) actor.reach(near, car.inside(this.door, this.grip), 22, true).lookAt(this.grip);
    else actor.reach(near, null).lookAt(null);
  }
}
