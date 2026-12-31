import * as THREE from 'three';
import type { Actor, Side } from '../../3d/actor';
import { Banknotes } from '../../3d/banknotes';
import type { CarFrame } from './carFrame';

const _v = new THREE.Vector3();
const _a = new THREE.Vector3();

/** A picture that belongs to the car and not to the street. */
export interface Close {
  eye: THREE.Vector3;
  aim: THREE.Vector3;
  fov: number;
}

/** From somebody's shoulder to the palm, with the arm almost straight. */
const ARM_M = 0.33;
const UP = new THREE.Vector3(0, 1, 0);
/** How far ahead of the driver's seat the one who pays stands: clear of the pillar behind the window and of the one before it. */
const AHEAD_M: Record<string, number> = { sport_coupe: 0.58, jeep_4x4: 0.57, van: 0.66 };
const RAD = Math.PI / 180;
const { smoothstep } = THREE.MathUtils;
/** By how much each of the six numbers below may well be changed: metres, then degrees. */
const STEP = [0.05, 0.04, 0.07, 12, 9, 12];

/** Where the notes are and how they lie: the x axis away from the hand that holds them, y to its thumb. */
interface Pose {
  at: THREE.Vector3;
  turn: THREE.Quaternion;
}
const pose = (): Pose => ({ at: new THREE.Vector3(), turn: new THREE.Quaternion() });
/** From one place to another with an own share for the height and for the way across: over the sill of a window, not through the door. */
function overSill(at: THREE.Vector3, to: THREE.Vector3, up: number, across: number): THREE.Vector3 {
  return at.set(THREE.MathUtils.lerp(at.x, to.x, across), THREE.MathUtils.lerp(at.y, to.y, up), THREE.MathUtils.lerp(at.z, to.z, across));
}
/** The same notes, seen from the hand at the other end. */
const HALF_TURN = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI);

function lay(out: Pose, at: THREE.Vector3, along: THREE.Vector3, up: THREE.Vector3): Pose {
  const x = along.clone().normalize();
  const y = up.clone().addScaledVector(x, -up.dot(x)).normalize();
  out.at.copy(at);
  out.turn.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
  return out;
}

/**
 * Notes that go from one hand to another through an open window of the taxi. The one who pays brings them up from
 * below and holds them by one end; the other takes the free end, for a moment both have them, then the first lets go
 * and the second puts them away. The notes always hang on a hand, never in the air.
 */
export class HandOver {
  readonly notes = new Banknotes(Banknotes.city);
  readonly note = this.notes.mesh;
  /**
   * How two people do this with ease in most cars: where the notes are (to the outside, up, ahead) against the middle
   * of the window, and how they lie: turned about the vertical, tipped along, rolled about their long side, in degrees.
   */
  private static readonly FARE = [0.07, 0.04, -0.05, -45, -2, -72];
  private static readonly OPEN = [0.22, 0.05, -0.26, -31, -5, -97];
  private static readonly FINE = [0.12, 0.05, 0.07, -92, 8, 20];
  /** The figures of `?look=old` have no fingers: they pay without anything to be seen. */
  private fine: boolean;
  private first: readonly number[];
  private best: number[];
  private lie: number[];
  private stride = 1;
  /** How far the driver leans over: as far as the arm needs, and it finds out. */
  private over: number;
  private paper = pose();
  private goal = pose();

  constructor(
    private car: CarFrame,
    private driver: Actor,
    private other: Actor,
    /** The side of the car on which the other one stands. */
    private side: 1 | -1,
    private otherHand: Side,
    private driverPays: boolean
  ) {
    this.first = driverPays ? HandOver.FINE : car.spec.vehicleClass === 'tuk_tuk' ? HandOver.OPEN : HandOver.FARE;
    this.over = driverPays ? 0.5 : 0.65;
    this.best = this.first.slice();
    this.lie = this.first.slice();
    this.note.visible = false;
    this.fine = driver.giveFingers() && other.giveFingers();
  }

  /** Where the one who pays the fare stands: metres out from the car and ahead of the driver's seat, radians to the front, and lower than at other cars. */
  get payerAt(): { out: number; ahead: number; turn: number; bend: number } {
    return this.first === HandOver.OPEN ? { out: 0.45, ahead: 0.36, turn: 0.35, bend: 0 } : { out: this.car.cabin.base > 1 ? 0.36 : 0.31, ahead: (AHEAD_M[this.car.spec.vehicleClass] ?? 0.553) - Math.max(0, this.other.hipsM - 0.92) * 1.6, turn: 0.8, bend: 0 };
  }

  /** The hand of the driver that is next to the window. */
  get driverHand(): Side {
    return this.side > 0 ? 'l' : 'r';
  }

  /** Where the hands meet: just inside the window that lies across the car, just outside the driver's own. */
  meet(out: THREE.Vector3): THREE.Vector3 {
    const { car, side } = this;
    const own = side === car.driverSide;
    return car.world(side * (car.halfW + (own ? 0.05 : -0.3)), (car.spec.vehicleClass === 'tuk_tuk' ? 0.93 : car.cabin.base) + (own ? 0.17 : 0.15), car.besideDriver + (own ? 0.28 : car.spec.vehicleClass === 'van' ? 0.42 : 0.3), out);
  }

  /** The driver leans to the window as far as the arm needs, `k` from 0 to 1. */
  driverLeans(k: number): void {
    k *= this.over;
    const { car, driver, side } = this;
    const own = side === car.driverSide;
    const need = own ? car.halfW + 0.05 - car.cabin.seatX - 0.16 - ARM_M + 0.06 : car.halfW - 0.3 + car.cabin.seatX - 0.16 - ARM_M;
    const shift = Math.min(own ? 0.08 : car.frameless ? 0.46 : 0.36, need * (own ? 0.5 : 0.68));
    const { seat, back, neck, feet } = car.postureOf(driver, 'driver');
    car.seat(driver, _v.set(seat.x + side * shift * k, seat.y + (own ? 0 : (car.highSeat > 0.05 ? 0.085 : 0.035) * Math.min(1, Math.max(0, k) * 1.4)), seat.z), 0, 1, car.cabin.floor, feet);
    driver.slouch(back, neck);
    // The feet stay where they are while the hips slide over
    for (const foot of ['l', 'r'] as const) driver.plantFoot(foot, k > 0.02 ? car.world(seat.x * 0.94 + (foot === 'l' ? 0.1 : -0.1), car.cabin.floor + 0.012, seat.z + feet, _v) : null);
    // Leaning across, the other hand goes along the rim to where its arm still reaches
    const pivot = car.model.steeringWheelPivot;
    if (own || !pivot || car.spec.vehicleClass === 'tuk_tuk') return;
    const s = this.driverHand === 'l' ? -1 : 1;
    const a = THREE.MathUtils.lerp(0.35, 1.75, Math.min(1, k * 1.4));
    const turned = pivot.rotation.z - ((pivot.userData.baseRotZ as number | undefined) ?? 0);
    const at = s > 0 ? a - turned : Math.PI - a - turned;
    driver.reach(s > 0 ? 'l' : 'r', pivot.localToWorld(_v.set(Math.cos(at) * 0.18, Math.sin(at) * 0.18, 0)), 12, true);
    driver.play({ sit: 1 }).bend(0.1 * k).lean(side * Math.asin(THREE.MathUtils.clamp((need - shift) / 0.4, 0, own ? 0.5 : 0.99)) * k);
  }

  /** Where the notes are while both hold them, seen from the one who pays. */
  private meeting(out: Pose, [x, y, z, yaw, pitch, roll]: readonly number[] = this.lie): Pose {
    const { side } = this;
    const h = this.car.heading;
    const [sin, cos] = [Math.sin(h), Math.cos(h)];
    const along = new THREE.Vector3(cos * side, 0, -sin * side).multiplyScalar(this.driverPays ? 1 : -1).applyAxisAngle(UP, yaw * RAD * side);
    along.applyAxisAngle(_v.copy(along).cross(UP).normalize(), pitch * RAD);
    const up = UP.clone().addScaledVector(along, -along.y).normalize().applyAxisAngle(along, roll * RAD * side);
    return lay(out, this.meet(_a).add(_v.set(cos * side * x + sin * z, y, cos * z - sin * side * x)), along, up);
  }

  /** How much both arms have to be wrung for notes that lie so; a small part of it keeps them where people expect them. */
  private unease(lie: readonly number[]): number {
    const { at, turn } = this.meeting(pose(), lie);
    const other = turn.clone().multiply(HALF_TURN);
    let sum = lie.reduce((a, v, i) => a + ((v - this.first[i]) / STEP[i]) ** 2 * 3, 0);
    // Over the sill, and before the back of the other seat or outside the driver's own door
    const [x, y, z] = lie;
    sum += this.driverPays ? (Math.max(0, 0.04 - y) + Math.max(0, 0.05 - x)) * 2e4 : (Math.max(0, -y) + Math.max(0, -0.06 - z)) * 2e4;
    // Neither up at the roof nor out in the street
    sum += (Math.max(0, y - 0.09) + Math.max(0, x - this.first[0] - 0.08)) * 2e4;
    for (const [who, hand, lies] of [[this.driver, this.driverHand, this.driverPays ? turn : other], [this.other, this.otherHand, this.driverPays ? other : turn]] as const) {
      const { twist, bend, short } = who.probe(hand, at, lies);
      sum += Math.max(0, Math.abs(twist) / RAD - 35) ** 2 + Math.max(0, bend / RAD - 28) ** 2 * 1.5 + (short * 500) ** 2;
    }
    return sum;
  }

  /**
   * While the notes are still on their way the two find out how they go over with the least trouble: one try to each
   * side in everything that can be changed, a picture, and what is better stays.
   */
  private agree(dt: number): void {
    let least = this.unease(this.best);
    let better = false;
    const { at, turn } = this.meeting(pose());
    if (this.driver.probe(this.driverHand, at, this.driverPays ? turn : turn.multiply(HALF_TURN)).short > 0) this.over = Math.min(1.3, this.over + 1.1 * dt);
    for (let i = 0; i < this.best.length; i++) for (const way of [1, -1]) {
      const next = this.best.slice();
      next[i] += way * STEP[i] * this.stride;
      const d = this.unease(next);
      if (d >= least) continue;
      [least, better] = [d, true];
      this.best = next;
      break;
    }
    this.stride = better ? Math.min(1.5, this.stride * 1.3) : this.stride < 0.1 ? 0.6 : this.stride * 0.6;
    const ease = 1 - Math.exp(-11 * dt);
    this.lie = this.lie.map((v, i) => v + (this.best[i] - v) * ease);
  }

  /** At the hip of somebody who stands, or in the lap of the driver: there notes come from, and there they go. */
  private pocket(who: Actor, hand: Side, out: Pose): Pose {
    const s = hand === 'l' ? 1 : -1;
    const [sin, cos] = [Math.sin(who.yaw), Math.cos(who.yaw)];
    const at = (x: number, y: number, z: number) => new THREE.Vector3(x * cos + z * sin, y, z * cos - x * sin);
    if (who === this.driver) {
      const hips = who.bone('hips')!.getWorldPosition(new THREE.Vector3());
      return lay(out, hips.add(at(s * 0.02, 0.13, 0.27)), at(-s * 0.55, -0.35, 0.75), at(-s * 0.2, 1, 0.3));
    }
    // The arm hangs from the shoulder, wherever a bent back has brought that: from there it swings, the elbow never up
    const shoulder = who.bone(`arm_${hand}`)?.getWorldPosition(new THREE.Vector3());
    const b = who.build;
    const from = shoulder ? shoulder.add(at(s * 0.08, -0.62 * ((b?.thigh ?? 0.4) / 0.4), -0.02)) : who.position.clone().add(at(s * 0.24, 0.86, 0.12));
    return lay(out, from, at(s * 0.05, -1, 0.3), at(-s * 0.35, 0.1, 1));
  }

  /**
   * One picture of it, after both bodies have their places. All four go from 0 to 1, one after the other: the notes
   * are brought up, taken hold of, let go, and put away. `payer` and `taker` move the two and are called in that order.
   */
  act({ show, take, free, stow }: { show: number; take: number; free: number; stow: number }, dt: number, payer: () => void, taker: () => void): void {
    const [from, to] = this.driverPays ? [this.driver, this.other] : [this.other, this.driver];
    const [fromHand, toHand] = this.driverPays ? [this.driverHand, this.otherHand] : [this.otherHand, this.driverHand];
    const { paper, goal } = this;
    if (this.fine && show > 0 && take < 0.5) this.agree(dt);
    const meeting = this.meeting(pose());
    // Out of the pocket, up, and out to the other one
    this.pocket(from, fromHand, goal);
    const up = smoothstep(show, 0.15, 1);
    // Out of the seat of a car over its sill; from the pocket of somebody who stands straight to the window
    if (this.driverPays) overSill(goal.at, meeting.at, smoothstep(show, 0.05, 0.6), smoothstep(show, 0.56, 1)).y += Math.sin(up * Math.PI) * 0.03;
    else overSill(goal.at, meeting.at, smoothstep(show, 0.08, 0.72), smoothstep(show, 0.36, 1));
    goal.turn.slerp(meeting.turn, up);
    // Once let go, the hand draws back along the paper before it sinks
    const back = smoothstep(free, 0.3, 0.7);
    if (back > 0) goal.at.addScaledVector(_v.set(1, 0, 0).applyQuaternion(goal.turn), -0.09 * back);
    // Whoever stands outside takes the hand out of the window first, or the arm would sink through the door
    const out = smoothstep(free, 0.5, 1);
    if (out > 0 && !this.driverPays) {
      const low = this.pocket(from, fromHand, pose());
      overSill(goal.at, low.at, smoothstep(free, 0.68, 1), out);
      goal.turn.slerp(low.turn, out);
    }
    const opens = smoothstep(free, 0, 0.3) * (1 - smoothstep(free, 0.65, 1));
    from.reach(fromHand, null).palm(fromHand, 0).hold(fromHand, goal.at, goal.turn, smoothstep(show, 0, 0.3) * (1 - smoothstep(free, this.driverPays ? 0.6 : 0.8, 1)));
    from.grasp(fromHand, opens, free > 0 ? 1 - smoothstep(free, 0, 0.3) : show > 0 ? 1 : 0);
    payer();
    if (free === 0) from.held(fromHand, paper.at, paper.turn);

    // The open hand comes to the free end, over it, and closes
    const shut = smoothstep(take, 0.7, 0.86);
    if (stow === 0) {
      goal.at.copy(paper.at);
      goal.turn.copy(paper.turn).multiply(HALF_TURN);
      const off = 0.1 * (1 - smoothstep(take, 0.4, 0.68));
      goal.at.addScaledVector(_v.set(1, 0, 0).applyQuaternion(goal.turn), -off);
    } else {
      const low = this.pocket(to, toHand, pose());
      const k = smoothstep(stow, 0, 0.8);
      if (this.driverPays) overSill(goal.at.copy(meeting.at), low.at, smoothstep(stow, 0.3, 0.8), smoothstep(stow, 0, 0.5));
      else {
        // In and down in one line, a little round the front of the body
        const h = this.car.heading, round = 0.1 * Math.sin(k * Math.PI);
        overSill(goal.at.copy(meeting.at), low.at, smoothstep(stow, 0, 0.7), k).add(_v.set(Math.sin(h) * round, 0, Math.cos(h) * round));
      }
      goal.turn.copy(meeting.turn).multiply(HALF_TURN).slerp(low.turn, k);
    }
    to.reach(toHand, null).palm(toHand, 0).hold(toHand, goal.at, goal.turn, smoothstep(take, 0, 0.45) * (1 - smoothstep(stow, 0.8, 1)));
    to.grasp(toHand, smoothstep(take, 0.1, 0.5) * (1 - smoothstep(stow, 0.85, 1)), shut * (1 - smoothstep(stow, 0.85, 1)));
    taker();
    if (free > 0) {
      to.held(toHand, paper.at, paper.turn);
      paper.turn.multiply(HALF_TURN);
    }
    // Drawn straight before the other hand comes to it
    this.notes.hang(smoothstep(free, 0, 0.35), 1 - smoothstep(take, 0.2, 0.5));
    this.note.visible = this.fine && show > 0.04 && stow < 0.85;
    this.note.position.copy(paper.at);
    this.note.quaternion.copy(paper.turn);
  }

  /** From over the bonnet: both faces and the hands between them, and never a post or a wall before it. */
  get picture(): Close {
    const { car, side } = this;
    const { cabin } = car;
    const seat = { z: car.besideDriver };
    const own = side === car.driverSide;
    // Whoever stands beside a rickshaw is taller than its roof: seen from before it both faces are free
    if (car.spec.vehicleClass === 'tuk_tuk') return {
      eye: car.model.root.localToWorld(new THREE.Vector3(-side * 0.35, 1.52, cabin.cowl + 0.95)),
      aim: car.model.root.localToWorld(new THREE.Vector3(side * 0.46, 1.22, seat.z + 0.05)),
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
      aim: car.model.root.localToWorld(new THREE.Vector3(side * (own ? 0.84 : 0.5), cabin.base + (own ? 0.24 : 0.2), seat.z + (own ? 0.25 : 0.32))),
      fov: own ? 44 : 49,
    };
  }

  dispose(): void {
    for (const [who, hand] of [[this.driver, this.driverHand], [this.other, this.otherHand]] as const) who.hold(hand, null, null).grasp(hand, 0, 0);
    this.notes.dispose();
  }
}

/** A small wave beside the shoulder, the elbow bent, to somebody one looks at. `t` in seconds. */
export function smallWave(actor: Actor, side: Side, t: number): void {
  const s = side === 'l' ? 1 : -1;
  const [sin, cos] = [Math.sin(actor.yaw), Math.cos(actor.yaw)];
  // It comes up beside the body, not through whatever stands before it
  const [across, ahead] = [s * (0.42 + 0.055 * Math.sin(t * 13)), 0.2 * Math.min(1, t * 2.6) - 0.17];
  const shoulder = actor.bone(`arm_${side}`)?.getWorldPosition(_a).y ?? actor.position.y + 1.35;
  actor.reach(side, _v.set(actor.position.x + cos * across + sin * ahead, shoulder + 0.2, actor.position.z - sin * across + cos * ahead), 12);
}
