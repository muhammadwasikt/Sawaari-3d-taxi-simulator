import * as THREE from 'three';
import type { VehicleModelInstance } from '../../3d/vehicleBuilder';
import cabins from '../../3d/vehicles/cabins.json';
import type { VehicleSpec } from '../../types';
import type { Actor } from '../../3d/actor';
import { walkRound, type Point } from './walkRound';

type Cabin = (typeof cabins)['hatchback'];

export interface Door {
  pivot: THREE.Object3D;
  /** The handle in the door's own axes, and in the car's with the door closed. */
  handle: THREE.Vector3;
  closed: THREE.Vector3;
  /** Front and rear edge of the opening. */
  front: number;
  rear: number;
  opens: number;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _s = new THREE.Vector3();
const _ahead = new THREE.Vector3();
const WALK_MS = 1.75;

/** Places on and around the player's car, in its own axes: x to the car's left, z ahead. */
export class CarFrame {
  readonly halfW: number;
  readonly halfL: number;
  /** 1 when the driver sits on the left. The pavement is on the other side. */
  readonly driverSide: 1 | -1;
  readonly kerb: 1 | -1;
  readonly cabin: Cabin;
  readonly rearDoor: Door | null;
  readonly driverDoor: Door | null;
  readonly driverSeat: THREE.Vector3;
  readonly rearSeat: THREE.Vector3;

  constructor(readonly model: VehicleModelInstance, readonly spec: VehicleSpec, drivingSide: 'left' | 'right') {
    this.driverSide = drivingSide === 'left' ? -1 : 1;
    this.kerb = (-this.driverSide) as 1 | -1;
    this.halfW = spec.chassisWidth / 2;
    this.halfL = spec.chassisLength / 2;
    const c = (cabins as Record<string, Cabin>)[spec.vehicleClass] ?? cabins.sedan;
    this.cabin = c;
    model.root.updateWorldMatrix(true, true);
    this.rearDoor = this.readDoor(model.passengerDoorPivot);
    this.driverDoor = model.driverDoorPivot ? this.readDoor(model.driverDoorPivot) : null;
    const [front, rear = front - 0.85] = c.seats;
    // The hips of the sitting clip are 0.32 above its feet; tall people must fit under the roof
    const y = (roof: number) => Math.min(c.seatY - 0.15, roof - 1.235);
    this.driverSeat = new THREE.Vector3(this.driverSide * c.seatX, y(c.roof), front - 0.17);
    this.rearSeat = new THREE.Vector3(this.kerb * (spec.vehicleClass === 'tuk_tuk' ? 0.2 : c.seatX * 0.92), y(c.roof), rear - 0.1);
  }

  private readDoor(pivot: THREE.Object3D): Door | null {
    const box = new THREE.Box3();
    const back = _m.copy(pivot.matrixWorld).invert();
    const saved = back.clone();
    pivot.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.computeBoundingBox();
      box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(saved, mesh.matrixWorld)));
    });
    if (box.isEmpty()) return null;
    const at = this.model.chassisGroup.worldToLocal(pivot.getWorldPosition(new THREE.Vector3()));
    const side = Math.sign(at.x) || 1;
    const outer = side > 0 ? box.max.x : box.min.x;
    const handle = new THREE.Vector3(outer, this.cabin.base - 0.11 - at.y, box.min.z + 0.17);
    return { pivot, handle, closed: handle.clone().add(at), front: at.z + box.max.z, rear: at.z + box.min.z, opens: -side };
  }

  /** From the car's axes to the world, with the tilt of the body on its springs. */
  world(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    return this.model.chassisGroup.localToWorld(out.set(x, y, z));
  }

  local(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return this.model.root.worldToLocal(out.copy(p));
  }

  get heading(): number {
    _ahead.set(0, 0, 1).applyQuaternion(this.model.root.quaternion);
    return Math.atan2(_ahead.x, _ahead.z);
  }

  handleAt(door: Door, out = new THREE.Vector3()): THREE.Vector3 {
    door.pivot.updateWorldMatrix(true, false);
    return door.pivot.localToWorld(out.copy(door.handle));
  }

  swing(door: Door | null, amount: number): void {
    if (door) door.pivot.rotation.y = amount * 1.05 * door.opens;
  }

  /** Seats somebody, moving and leaning with the car. `turn` is the way they face: 0 is ahead. */
  seat(actor: Actor, at: THREE.Vector3, turn = 0): void {
    this.model.chassisGroup.updateWorldMatrix(true, false);
    this.model.chassisGroup.matrixWorld.decompose(_v, _q, _s);
    const p = this.world(at.x, at.y, at.z, _w);
    const { heading } = this;
    actor.position.copy(p);
    actor.yaw = heading + turn;
    // What is left of the car's attitude once its heading is taken out
    actor.tilt.copy(_q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -heading));
  }

  /** On the ground beside the car. */
  stand(actor: Actor, x: number, z: number, yaw: number, dt: number, floor: (x: number, z: number) => number): void {
    this.model.root.updateWorldMatrix(true, false);
    const p = this.model.root.localToWorld(_w.set(x, 0, z));
    actor.position.set(p.x, floor(p.x, p.z), p.z);
    actor.turnTo(yaw, dt);
    actor.tilt.identity();
  }
}

/** Walks somebody to a place beside the car, round it where needed. */
export class CarWalk {
  private path: Point[] = [];
  arrived = false;
  readonly at: { x: number; z: number };

  constructor(car: CarFrame, from: THREE.Vector3, to: Point, private speed = WALK_MS) {
    const start = car.local(from, new THREE.Vector3());
    this.at = { x: start.x, z: start.z };
    this.path = walkRound([start.x, start.z], to, Math.min(car.halfW + 0.42, Math.abs(to[0]) - 0.001), car.halfL + 0.45);
  }

  update(dt: number, car: CarFrame, actor: Actor, floor: (x: number, z: number) => number): number {
    let left = this.speed * dt;
    let dir = 0;
    let moved = 0;
    while (left > 0 && this.path.length > 0) {
      const [tx, tz] = this.path[0];
      const [dx, dz] = [tx - this.at.x, tz - this.at.z];
      const d = Math.hypot(dx, dz);
      if (d > 1e-4) dir = Math.atan2(dx, dz);
      const step = Math.min(d, left);
      if (d > 1e-4) {
        this.at.x += (dx / d) * step;
        this.at.z += (dz / d) * step;
      }
      moved += step;
      left -= step;
      if (d - step < 0.02) this.path.shift();
      else break;
    }
    this.arrived = this.path.length === 0;
    car.stand(actor, this.at.x, this.at.z, moved > 0 ? car.heading + dir : actor.yaw, dt, floor);
    return moved > 0 ? this.speed : 0;
  }
}

/** Getting in and out of a seat past an open door: the same movement for driver and passenger. */
export class SeatMove {
  constructor(private car: CarFrame, private actor: Actor, private door: Door | null, private at: THREE.Vector3, private side: 1 | -1) {}

  /** The spot on the ground where the sill is crossed. */
  get step(): Point {
    const { car, side, door, at } = this;
    return [side * (car.halfW + 0.32), door ? THREE.MathUtils.lerp(door.rear, door.front, 0.45) : at.z + 0.32];
  }

  /** The way somebody faces with the legs outside, against the car's heading. */
  get outward(): number {
    return this.side * (Math.PI / 2 - 0.35);
  }

  private get edge(): number {
    return this.side * Math.max(Math.abs(this.at.x) + 0.1, this.car.halfW - 0.42);
  }

  /** Legs in (0) to legs out (1), sitting. */
  legs(k: number): void {
    const { car, actor, at } = this;
    const x = THREE.MathUtils.lerp(at.x, this.edge, k);
    car.seat(actor, new THREE.Vector3(x, at.y, at.z + 0.1 * k), this.outward * k);
    actor.play({ sit: 1 }).bend(0.2 * Math.sin(k * Math.PI));
  }

  /** Sitting on the edge (0) to standing beside the car (1). */
  rise(k: number, dt: number, floor: (x: number, z: number) => number): void {
    const { car, actor, at, step } = this;
    const p = car.world(THREE.MathUtils.lerp(this.edge, step[0], k), at.y, THREE.MathUtils.lerp(at.z + 0.1, step[1], k), new THREE.Vector3());
    actor.position.set(p.x, THREE.MathUtils.lerp(p.y, floor(p.x, p.z), k), p.z);
    actor.tilt.identity();
    actor.turnTo(car.heading + this.outward, dt);
    actor.play(k > 0.1 ? { idle: 1 } : { sit: 1 }).bend(0.5 * Math.sin(k * Math.PI));
  }
}
