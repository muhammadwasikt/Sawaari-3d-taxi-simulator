import * as THREE from 'three';
import type { VehicleModelInstance } from '../../3d/vehicleBuilder';
import cabins from '../../3d/vehicles/cabins.json';
import type { WiperPlan } from '../../3d/wipers';
import type { VehicleSpec } from '../../types';
import type { Actor } from '../../3d/actor';
import { fitPosture, type Posture } from './posture';
import { footpath, type Box, type Ground } from './ground';
import { walkRound, type Point } from './walkRound';

type Cabin = Omit<(typeof cabins)['police_sedan'], 'wipers'> & { wipers: WiperPlan; cushion?: number };

export interface Door {
  pivot: THREE.Object3D;
  /** The handle in the door's own axes, and in the car's with the door closed. */
  handle: THREE.Vector3;
  closed: THREE.Vector3;
  /** What one pulls it shut by from inside, in the door's own axes. */
  pull: THREE.Vector3;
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
const _up = new THREE.Vector3(0, 1, 0);
const _qHeading = new THREE.Quaternion();
const _tmp = new THREE.Vector3();
const WALK_MS = 1.75;
/** How fast somebody comes up a kerb. */
const KERB_MS = 1;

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
  /** Along the car: where somebody outside stands who talks to the driver. */
  readonly besideDriver: number;

  /** What stands round the car, so that people on foot find a way past it. */
  around: { ground: Ground; others: () => Box[] } | null = null;

  constructor(readonly model: VehicleModelInstance, readonly spec: VehicleSpec, drivingSide: 'left' | 'right') {
    this.driverSide = drivingSide === 'left' ? -1 : 1;
    this.kerb = (-this.driverSide) as 1 | -1;
    this.halfW = spec.chassisWidth / 2;
    this.halfL = spec.chassisLength / 2;
    const all = cabins as Record<string, Cabin>;
    const c = all[spec.model ?? ''] ?? all[spec.vehicleClass] ?? all.sedan;
    this.cabin = c;
    model.root.updateWorldMatrix(true, true);
    this.rearDoor = this.readDoor(model.passengerDoorPivot);
    this.driverDoor = model.driverDoorPivot ? this.readDoor(model.driverDoorPivot) : null;
    const [front, rear = front - 0.85] = c.seats;
    // The hips of the sitting clip are 0.32 above its feet; tall people must fit under the roof
    // Where the seats are made to measure, they sit on the cushion and before the upright, not in them
    const fits = c.cushion !== undefined;
    const seatRootY = fits ? c.cushion! - (spec.vehicleClass === 'tuk_tuk' ? 0.225 : 0.165) : Math.min(c.seatY - 0.15, c.roof - 1.235);
    this.besideDriver = front - 0.17;
    this.driverSeat = new THREE.Vector3(this.driverSide * c.seatX, seatRootY, front - (spec.vehicleClass === 'tuk_tuk' ? 0.1 : fits ? 0.065 : 0.17));
    // Through the one long door of a coupe nobody gets to the back: the guest rides in front
    const two = this.rearDoor !== null && this.rearDoor.front > c.doorFront - 0.2;
    this.rearSeat = new THREE.Vector3(this.kerb * (spec.vehicleClass === 'tuk_tuk' ? 0.2 : c.seatX * 0.92), seatRootY, (two ? front : rear) - (spec.vehicleClass === 'tuk_tuk' ? 0.06 : fits ? 0.075 : 0.1));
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
    // The same place as in scripts/build-cars.mjs
    const [zf, zr] = [box.max.z, box.min.z];
    const isRear = pivot === this.model.passengerDoorPivot && at.z + zf < this.cabin.doorFront - 0.2;
    const pull = new THREE.Vector3(outer - side * 0.139, this.cabin.base - 0.13 - at.y, (zf + zr) / 2 + (isRear ? 0.14 : -0.06));
    return { pivot, handle, pull, closed: handle.clone().add(at), front: at.z + box.max.z, rear: at.z + box.min.z, opens: -side };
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

  /** The pull on the inner side of a door. */
  inside(door: Door, out = new THREE.Vector3()): THREE.Vector3 {
    door.pivot.updateWorldMatrix(true, false);
    return door.pivot.localToWorld(out.copy(door.pull));
  }

  /** Clear panes while somebody looks at the people behind them, tinted ones on the road. */
  clearGlass(on: boolean): void {
    if (this.glassClear === on) return;
    this.glassClear = on;
    this.model.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
      if (m?.name !== 'glass_tinted') return;
      m.userData.tint ??= m.opacity;
      m.opacity = on ? 0.16 : (m.userData.tint as number);
    });
  }
  private glassClear = false;

  /** A window begins to move. */
  onWindow?: () => void;
  /** A door leaves its catch, or falls shut. */
  onDoor?: (shuts: boolean) => void;
  private ajar = new Set<Door>();

  /** Lets the front window of a side down into the door (1), or shuts it (0). */
  window(which: 'driver' | 'kerb', open: number): void {
    const pane = this.model.root.getObjectByName(which === 'driver' ? 'pane_drv' : 'pane_kerb');
    if (!pane) return;
    const { slide, lean, home } = pane.userData as { slide: number; lean: number; home?: number };
    pane.userData.home ??= pane.position.y;
    const was = (pane.userData.open as number | undefined) ?? 0;
    if ((was === 0 && open > 0) || (was === 1 && open < 1)) this.onWindow?.();
    pane.userData.open = open;
    pane.position.y = (home ?? pane.position.y) - open * slide;
    // Upright inside the door, leaning in above it
    pane.rotation.z = -Math.sign(pane.position.x || 1) * lean * open * -1;
    pane.visible = open < 0.985;
  }

  get frameless(): boolean {
    return this.spec.vehicleClass === 'sport_coupe';
  }

  /** Whether this side has a window that can be opened. */
  hasWindow(which: 'driver' | 'kerb'): boolean {
    return Boolean(this.model.root.getObjectByName(which === 'driver' ? 'pane_drv' : 'pane_kerb'));
  }

  swing(door: Door | null, amount: number): void {
    if (!door) return;
    if (amount > 0.004 !== this.ajar.has(door)) {
      if (!this.ajar.delete(door)) this.ajar.add(door);
      this.onDoor?.(!this.ajar.has(door));
    }
    door.pivot.rotation.y = amount * 1.05 * door.opens;
  }

  /** How high the bench is over the floor, beyond that of a low car: 0 to 0.12. */
  get highSeat(): number {
    return THREE.MathUtils.clamp(((this.cabin.cushion ?? 0) - this.cabin.floor - 0.15) * 0.6, 0, 0.12);
  }

  /** How far before the hips the feet can stand: up to the pedals, or under the seat in front. */
  footRoom(at: THREE.Vector3): number {
    const { cabin: c } = this;
    const front = c.seats[0];
    const driver = at.z > front - 0.4;
    const behind = this.spec.vehicleClass === 'tuk_tuk' ? c.pillar - 0.2 : front - 0.42;
    // From a high bench the feet stand nearer, or the thighs would lie in its edge
    const high = 0.56 - (this.spec.vehicleClass === 'tuk_tuk' ? 0 : this.highSeat * 0.75);
    return THREE.MathUtils.clamp((driver ? c.doorFront - 0.12 : behind) - at.z, 0.3, driver ? (this.spec.vehicleClass === 'tuk_tuk' ? 0.3 : this.spec.vehicleClass === 'van' ? 0.56 : 0.66) : high);
  }

  private postures = { driver: new WeakMap<Actor, Posture>(), guest: new WeakMap<Actor, Posture>() };
  /** How this person has to sit here; found out once, for people and roofs differ in height. */
  postureOf(actor: Actor, who: 'driver' | 'guest'): Posture {
    let p = this.postures[who].get(actor);
    if (!p) {
      const { cabin: c, spec } = this;
      const seat = who === 'driver' ? this.driverSeat : this.rearSeat;
      const infront = seat.z > c.seats[0] - 0.4;
      const z = infront ? c.seats[0] : c.seats[1] ?? c.seats[0] - 0.85;
      p = fitPosture(actor, spec.model ?? spec.vehicleClass, who, {
        seat, floor: c.floor, before: infront ? Math.min(c.doorFront - 0.1, who === 'driver' ? Infinity : c.seats[0] + 0.5) : spec.vehicleClass === 'tuk_tuk' ? c.pillar - 0.05 : c.seats[0] - (c.cushion ? 0.35 : 0.29),
        // The upright leans back a little, away from hips that sit right before it
        rest: spec.vehicleClass === 'tuk_tuk' ? z - 0.2 : c.cushion ? z - 0.255 : z - 0.2,
        slide: spec.vehicleClass === 'tuk_tuk' ? 0 : who === 'driver' ? 0.09 : infront ? 0.16 : 0.32, feet: this.footRoom(seat),
        toes: infront ? Infinity : spec.vehicleClass === 'tuk_tuk' ? c.pillar - 0.2 : c.seats[0] - 0.45,
      });
      this.postures[who].set(actor, p);
    }
    return p;
  }

  /** Seats somebody in their own posture, leaning with the car. */
  sit(actor: Actor, who: 'driver' | 'guest'): void {
    const { seat, back, neck, feet } = this.postureOf(actor, who);
    this.seat(actor, seat, 0, 1, this.cabin.floor, feet);
    actor.plantFoot('l', null).plantFoot('r', null);
    actor.slouch(back, neck);
  }

  /** Seats somebody, moving and leaning with the car. `turn` is the way they face: 0 is ahead. */
  seat(actor: Actor, at: THREE.Vector3, turn = 0, legs = 1, floor = this.cabin.floor, ahead = this.footRoom(at)): void {
    this.model.chassisGroup.updateWorldMatrix(true, false);
    this.model.chassisGroup.matrixWorld.decompose(_v, _q, _s);
    const p = this.world(at.x, at.y, at.z, _w);
    const { heading } = this;
    actor.position.copy(p);
    actor.yaw = heading + turn;
    // What is left of the car's attitude once its heading is taken out
    actor.tilt.copy(_q).multiply(_qHeading.setFromAxisAngle(_up, -heading));
    actor.seatLegs(legs, floor - at.y + 0.012, ahead);
  }

  /** On the ground beside the car. */
  stand(actor: Actor, x: number, z: number, yaw: number, dt: number, floor: (x: number, z: number) => number): void {
    this.model.root.updateWorldMatrix(true, false);
    const p = this.model.root.localToWorld(_w.set(x, 0, z));
    const y = floor(p.x, p.z);
    // Up a kerb and down again takes a moment; only whoever comes from elsewhere is there at once
    const up = y - actor.position.y;
    actor.position.set(p.x, Math.abs(up) < 0.2 ? actor.position.y + THREE.MathUtils.clamp(up, -KERB_MS * dt, KERB_MS * dt) : y, p.z);
    actor.turnTo(yaw, dt);
    actor.tilt.identity();
    actor.seatLegs(0).plantFoot('l', null).plantFoot('r', null).slouch(0, 0).handsOnLap(false);
  }
}

/** Walks somebody to a place beside the car, round it where needed. */
export class CarWalk {
  private path: Point[] = [];
  arrived = false;
  readonly at: { x: number; z: number };

  /** `by`: a place through which the last steps lead, so that nobody comes along the wheels. */
  constructor(car: CarFrame, from: THREE.Vector3, to: Point, private speed = WALK_MS, by: Point | null = null) {
    const start = car.local(from, new THREE.Vector3());
    this.at = { x: start.x, z: start.z };
    if (by && Math.hypot(start.x - to[0], start.z - to[1]) > Math.hypot(by[0] - to[0], by[1] - to[1]) + 0.1) {
      const way = this.wayPast(car, from, by);
      if (way) {
        this.path = [...way, to];
        return;
      }
    }
    this.path = this.wayPast(car, from, to) ?? walkRound([start.x, start.z], to, Math.abs(to[1]) > car.halfL + 0.45 ? car.halfW + 0.42 : Math.min(car.halfW + 0.42, Math.abs(to[0]) - 0.001), car.halfL + 0.45);
  }

  /** Round the car and whatever else stands there, in the car's axes. */
  private wayPast(car: CarFrame, from: THREE.Vector3, to: Point): Point[] | null {
    if (!car.around) return null;
    const { ground, others } = car.around;
    const { x, z } = car.model.root.position;
    const goal = car.model.root.localToWorld(new THREE.Vector3(to[0], 0, to[1]));
    // Behind and in front of the car there is room as well
    const room = Math.max(0.1, Math.min(0.42, Math.max(Math.abs(to[0]) - car.halfW, Math.abs(to[1]) - car.halfL) - 0.02));
    const own: Box = { x, z, headingRad: car.heading, halfW: car.halfW, halfL: car.halfL };
    const near = others().filter((b) => Math.hypot(b.x - x, b.z - z) < 20);
    const far = Math.hypot(goal.x - from.x, goal.z - from.z);
    const [a, b] = [{ x: from.x, z: from.z }, { x: goal.x, z: goal.z }];
    const way = footpath(ground, a, b, [own, ...near], room, far + 14) ?? footpath(ground, a, b, [own, ...near], 0.2, far + 14);
    return way && way.slice(1).map((p) => {
      const q = car.local(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3());
      return [q.x, q.z] as Point;
    });
  }

  /** Metres that are left. */
  get left(): number {
    return this.path.reduce(([sum, x, z], [px, pz]) => [sum + Math.hypot(px - x, pz - z), px, pz], [0, this.at.x, this.at.z])[0];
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
    car.seat(actor, _tmp.set(x, at.y, at.z + 0.1 * k), this.outward * k, Math.max(0, 1 - k * 1.4));
    actor.play({ sit: 1 }).bend(0.2 * Math.sin(k * Math.PI));
  }

  /** Sitting on the edge (0) to standing beside the car (1). */
  rise(k: number, dt: number, floor: (x: number, z: number) => number): void {
    const { car, actor, at, step } = this;
    const p = car.world(THREE.MathUtils.lerp(this.edge, step[0], k), at.y, THREE.MathUtils.lerp(at.z + 0.1, step[1], k), _tmp);
    actor.position.set(p.x, THREE.MathUtils.lerp(p.y, floor(p.x, p.z), k), p.z);
    actor.tilt.identity();
    actor.seatLegs(0);
    actor.turnTo(car.heading + this.outward, dt);
    actor.play(k > 0.1 ? { idle: 1 } : { sit: 1 }).bend(0.5 * Math.sin(k * Math.PI));
  }
}
