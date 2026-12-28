import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Actor, Side } from '../../3d/actor';
import type { CarFrame } from './carFrame';

const _v = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** A picture that belongs to the car and not to the street. */
export interface Close {
  eye: THREE.Vector3;
  aim: THREE.Vector3;
  fov: number;
}

/** From somebody's shoulder to the palm, with the arm almost straight. */
const ARM_M = 0.33;

/** Three notes of no country's currency, spread like a fan so that one sees what they are. */
export function banknotes(): THREE.Mesh {
  const one = new THREE.BoxGeometry(0.2, 0.004, 0.095);
  const fan = [-0.24, 0, 0.24].map((a, i) => one.clone().translate(0.02, i * 0.005, 0).rotateY(a));
  const mesh = new THREE.Mesh(mergeGeometries(fan)!, new THREE.MeshStandardMaterial({ color: 0x8fd08a, roughness: 0.8, emissive: 0x2c5a2a }));
  mesh.castShadow = true;
  return mesh;
}

/** Money that goes from one hand to another through an open window of the taxi. */
export class HandOver {
  readonly note = banknotes();

  constructor(
    private car: CarFrame,
    private driver: Actor,
    private other: Actor,
    /** The side of the car on which the other one stands. */
    private side: 1 | -1,
    private otherHand: Side
  ) {
    this.note.visible = false;
  }

  /** The hand of the driver that is next to the window. */
  get driverHand(): Side {
    return this.side > 0 ? 'l' : 'r';
  }

  /** Where the hands meet: just inside the window that lies across the car, just outside the driver's own. */
  meet(out: THREE.Vector3): THREE.Vector3 {
    const { car, side } = this;
    const own = side === car.driverSide;
    return car.world(side * (car.halfW + (own ? 0.05 : -0.3)), (car.spec.vehicleClass === 'tuk_tuk' ? 0.93 : car.cabin.base) + (own ? 0.17 : 0.23), car.driverSeat.z + (own ? 0.28 : 0.3), out);
  }

  /** The driver leans to the window as far as the arm needs, `k` from 0 to 1, and holds out the hand. */
  driverReaches(k: number, hold = true): void {
    const { car, driver, side } = this;
    const own = side === car.driverSide;
    const need = own ? car.halfW + 0.05 - car.cabin.seatX - 0.16 - ARM_M + 0.06 : car.halfW - 0.3 + car.cabin.seatX - 0.16 - ARM_M;
    const shift = Math.min(own ? 0.08 : car.frameless ? 0.46 : 0.36, need * (own ? 0.5 : 0.68));
    car.seat(driver, _v.copy(car.driverSeat).setX(car.driverSeat.x + side * shift * k));
    driver.play({ sit: 1 }).bend(0.1 * k).lean(side * Math.asin(THREE.MathUtils.clamp((need - shift) / 0.4, 0, own ? 0.5 : 0.99)) * k);
    if (hold && k > 0.05) driver.reach(this.driverHand, this.meet(_a).addScaledVector(this.across(_b), -0.05), 14, true).palm(this.driverHand, 1);
  }

  /** The other one holds out the hand to the same place. */
  otherReaches(): void {
    this.other.reach(this.otherHand, this.meet(_a).addScaledVector(this.across(_b), 0.05), 14, true, 0.62);
  }

  /** From the driver to the other one. */
  private across(out: THREE.Vector3): THREE.Vector3 {
    const h = this.car.heading;
    return out.set(Math.cos(h) * this.side, 0, -Math.sin(h) * this.side);
  }

  /** The notes lie in one hand, or between both while they change hands. */
  carry(by: 'driver' | 'other' | 'both'): void {
    const { note, driver, other } = this;
    note.visible = true;
    const a = driver.hand(this.driverHand, _a);
    const b = other.hand(this.otherHand, _b);
    if (by === 'both') note.position.lerpVectors(a, b, 0.5);
    else note.position.copy(by === 'driver' ? a : b);
    note.position.y += 0.012;
    note.rotation.set(0.12, this.car.heading, 0.06);
  }

  /** From over the bonnet: both faces and the hands between them, and never a post or a wall before it. */
  get picture(): Close {
    const { car, side } = this;
    const { cabin, driverSeat: seat } = car;
    const own = side === car.driverSide;
    // Whoever stands beside a rickshaw is taller than its roof: seen from before it both faces are free
    if (car.spec.vehicleClass === 'tuk_tuk') return {
      eye: car.model.root.localToWorld(new THREE.Vector3(side * 1.05, 1.68, cabin.cowl + 1.4)),
      aim: car.model.root.localToWorld(new THREE.Vector3(side * 0.42, 1.26, seat.z + 0.1)),
      fov: 46,
    };
    // The upright pillar of the 4x4 would stand before the passenger's face
    if (!own && car.spec.vehicleClass === 'jeep_4x4') return {
      eye: car.model.root.localToWorld(new THREE.Vector3(-side * 0.6, cabin.base + 0.56, cabin.cowl + 0.75)),
      aim: car.model.root.localToWorld(new THREE.Vector3(side * 0.5, cabin.base + 0.2, seat.z + 0.2)),
      fov: 46,
    };
    return {
      eye: car.model.root.localToWorld(new THREE.Vector3(own ? side * 0.12 : -side * 0.3, cabin.base + (own ? 0.6 : 0.56), cabin.cowl + (own ? 1.02 : 0.78))),
      aim: car.model.root.localToWorld(new THREE.Vector3(side * (own ? 0.84 : 0.5), cabin.base + (own ? 0.24 : 0.17), seat.z + 0.25)),
      fov: 44,
    };
  }

  dispose(): void {
    this.note.removeFromParent();
    this.note.geometry.dispose();
    (this.note.material as THREE.Material).dispose();
  }
}

/** A small wave beside the shoulder, the elbow bent, to somebody one looks at. `t` in seconds. */
export function smallWave(actor: Actor, side: Side, t: number, shoulderM: number): void {
  const s = side === 'l' ? 1 : -1;
  const [sin, cos] = [Math.sin(actor.yaw), Math.cos(actor.yaw)];
  const [across, ahead] = [s * (0.34 + 0.055 * Math.sin(t * 13)), 0.2];
  actor.reach(side, _v.set(actor.position.x + cos * across + sin * ahead, actor.position.y + shoulderM + 0.1, actor.position.z - sin * across + cos * ahead), 12);
}
