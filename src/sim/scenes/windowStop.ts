import * as THREE from 'three';
import type { Actor } from '../../3d/actor';
import { SeatMove, type CarFrame } from './carFrame';
import { HandOver, type Close } from './handOver';
import type { Floor } from './rideScenes';
import { Timeline } from './timeline';
import type { Watched } from './shot';

type Step = 'come' | 'out' | 'walk' | 'say' | 'fine' | 'take' | 'nod';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

/** The officer stands at the open window, says one sentence and names the fine; the driver pays from the seat. */
export class WindowStop {
  readonly timeline: Timeline<Step>;
  readonly props = new THREE.Group();
  private deal: HandOver;
  private pane = 0;
  private move: SeatMove | null = null;
  private sayS = 0;
  /** Lets the owner of the driver keep the hands on the wheel. */
  holdWheel?: (driver: Actor) => void;

  constructor(private car: CarFrame, private driver: Actor, private officer: Actor, private floor: Floor, onPaid: () => void, private about: 'person' | 'rules', private patrol: CarFrame | null = null) {
    const side = car.driverSide;
    this.deal = new HandOver(car, driver, officer, side, side > 0 ? 'l' : 'r');
    this.props.add(this.deal.note);
    this.timeline = new Timeline<Step>([
      { name: 'come', seconds: patrol ? 1.6 : 0 }, { name: 'out', seconds: patrol ? 1.2 : 0 }, { name: 'walk', seconds: patrol ? 0.9 : 0 },
      { name: 'say', seconds: 1.7 }, { name: 'fine', seconds: 1.5 }, { name: 'take', seconds: 0.8 }, { name: 'nod', seconds: 0.8 },
    ], (name) => {
      if (name === 'fine') onPaid();
    });
    const [x, z] = this.spot;
    car.model.root.updateMatrixWorld(true);
    const p = car.model.root.localToWorld(_v.set(x, 0, z));
    officer.place(p.x, floor(p.x, p.z), p.z, this.facing);
    this.move = patrol && new SeatMove(patrol, officer, patrol.driverDoor, patrol.driverSeat, patrol.driverSide);
    officer.play({ idle: 1 }, true).bend(0.2).reach('l', null).reach('r', null);
    officer.rig.root.visible = true;
  }

  private get spot(): [number, number] {
    // Steps back when it is done
    const back = this.timeline?.is('nod') ? this.timeline.ease * 0.3 : 0;
    // The last steps come from the rear, where the other car stands
    const far = this.patrol ? 1 - THREE.MathUtils.smoothstep(this.sayS, 0, 0.75) : 0;
    return [this.car.driverSide * (this.car.halfW + 0.5 + back + far * 0.35), this.car.driverSeat.z + 0.62 - far * 1.5];
  }
  private get facing(): number {
    // In front of the window, turned back to the driver: his face is towards the street behind
    return this.car.heading - this.car.driverSide * (Math.PI - 0.75);
  }

  get line(): string {
    if (this.outside) return 'policeHere';
    return this.timeline.is('say') ? (this.about === 'rules' ? 'sayRules' : 'sayHit') : 'fineIs';
  }

  /** How much of the way in the police car has behind it. */
  get arrival(): number {
    const { timeline: t } = this;
    return t.is('come') || t.step === null ? Math.min(1, t.k / 0.9) : 1;
  }

  /** Still at the police car, before the talk at the window. */
  get outside(): boolean {
    const { timeline: t } = this;
    return this.patrol !== null && (t.step === null || t.is('come', 'out', 'walk'));
  }

  /** The two cars and the door through which the officer gets out. */
  arriving(standsAt: { x: number; z: number }): { people: Watched[]; from: number } {
    const { car, patrol, move } = this;
    const h = patrol!.heading;
    const [x, z] = move!.step;
    const door = { x: standsAt.x + Math.cos(h) * x + Math.sin(h) * z, z: standsAt.z - Math.sin(h) * x + Math.cos(h) * z, head: 1.65, body: 0.9 };
    const own = car.model.root.position;
    const window = car.model.root.localToWorld(_v.set(car.driverSide * (car.halfW + 0.3), 0, -car.halfL * 0.4));
    return { people: [door, { x: standsAt.x, z: standsAt.z, head: 1.3, body: 0.7 }, { x: window.x, z: window.z, head: 1.3, body: 0.8, weight: 0.8 }], from: Math.atan2(door.x - own.x, door.z - own.z) - car.driverSide * 1.25 };
  }

  get picture(): Close {
    return this.deal.picture;
  }

  /** From behind and beside the car: his face, the window and the driver are in the picture. */
  get frame(): { people: Watched[]; from: number } {
    const { car } = this;
    const at = (x: number, z: number) => car.model.root.localToWorld(_v.set(car.driverSide * x, 0, z));
    const p = at(car.halfW + 0.5, car.driverSeat.z + 0.62);
    const officer = { x: p.x, z: p.z, head: 1.65, body: 1.1 };
    const q = at(car.halfW + 0.05, car.driverSeat.z + 0.25);
    return { people: [officer, { x: q.x, z: q.z, head: 1.25, body: 0.95, weight: 0.8 }], from: car.heading + car.driverSide * (Math.PI - 0.75) };
  }

  update(dt: number): boolean {
    const { car, driver, officer, timeline: t, deal } = this;
    t.update(dt);
    const side = car.driverSide;
    if (this.outside) return this.getOut(dt);
    this.sayS += dt;
    this.pane = Math.min(1, this.pane + dt / 0.5);
    car.window('driver', this.pane);
    const [wasX, wasZ] = [officer.position.x, officer.position.z];
    const comes = this.patrol && this.sayS < 0.62;
    car.stand(officer, this.spot[0], this.spot[1], comes ? car.heading : this.facing, dt, this.floor);
    if (this.sayS <= dt + 1e-6 && this.patrol) officer.yaw = car.heading;
    const pace = this.sayS <= dt + 1e-6 ? 0 : Math.hypot(officer.position.x - wasX, officer.position.z - wasZ) / Math.max(dt, 1e-3);
    const w = Math.min(1, pace / 0.8);
    // The hand next to the car takes the money, the other one speaks along
    const near = side > 0 ? 'l' : 'r';
    const other = side > 0 ? 'r' : 'l';
    const [sin, cos] = [Math.sin(officer.yaw), Math.cos(officer.yaw)];
    const by = (hand: 'l' | 'r', out: number, y: number, ahead: number) => {
      const s = hand === 'l' ? 1 : -1;
      return _w.set(officer.position.x + cos * s * out + sin * ahead, officer.position.y + y, officer.position.z - sin * s * out + cos * ahead);
    };
    const nod = t.is('nod') ? Math.sin(Math.min(1, t.k * 2.2) * Math.PI) * 0.16 : 0;
    officer.rise(null).seatLegs(0).play({ walk: w, idle: 1 - w }).speak(t.is('say') && this.sayS > 0.6).lookAt(driver.bone('head')?.getWorldPosition(_v) ?? null);
    officer.palm(other, 0.8).reach(other, t.is('say') ? by(other, 0.3, 1.12 + Math.sin(t.k * 12) * 0.05, 0.3) : by(other, 0.22, 1.0, 0.08));
    const deals = (t.is('fine') && t.k > 0.55) || t.is('take');
    officer.bend(deals ? 0.55 : 0.14 + nod);
    if (deals) deal.otherReaches();
    else officer.reach(near, by(near, 0.24, t.is('nod') ? 1.12 : 1.0, t.is('nod') ? 0.24 : 0.1));
    officer.rig.shadowDisc.visible = true;
    officer.update(dt, pace);
    // The driver takes the notes out and holds them out of the window; the other hand stays on the wheel
    this.holdWheel?.(driver);
    const out = t.is('fine') ? THREE.MathUtils.smoothstep(t.k, 0.42, 0.78) : t.is('take') ? 1 : 0;
    deal.driverReaches(out, out > 0);
    // First out of the breast pocket, up where everybody sees them
    if (t.is('fine') && t.k < 0.42) driver.reach(deal.driverHand, car.world(car.driverSeat.x + side * 0.1, car.driverSeat.y + 0.5 + 0.12 * Math.min(1, t.k * 3), car.driverSeat.z + 0.16 + 0.22 * Math.min(1, t.k * 3), _w), 12);
    driver.lookAt(officer.bone('head')?.getWorldPosition(_v) ?? null);
    driver.update(dt);
    if (t.is('fine') && t.k > 0.14) deal.carry('driver');
    else if (t.is('take')) deal.carry(t.k < 0.25 ? 'driver' : t.k < 0.7 ? 'both' : 'other');
    else if (t.is('nod') && t.k < 0.6) deal.carry('other');
    else deal.note.visible = false;
    return t.done;
  }

  /** Out of the police car and towards the taxi; the driver waits and looks into the mirror. */
  private getOut(dt: number): boolean {
    const { timeline: t, officer, patrol, move, driver, car } = this;
    if (!patrol || !move) return t.done;
    const door = patrol.driverDoor;
    const side = patrol.driverSide;
    let pace = 0;
    officer.reach('l', null).reach('r', null).lookAt(null).bend(0).palm('l', 0).palm('r', 0).speak(false).rise(null);
    officer.rig.shadowDisc.visible = false;
    if (t.is('come') || t.step === null) {
      patrol.seat(officer, patrol.driverSeat);
      officer.play({ sit: 1 }, t.k < 0.1);
      const pivot = patrol.model.steeringWheelPivot;
      if (pivot) {
        pivot.updateWorldMatrix(true, false);
        for (const s of ['l', 'r'] as const) officer.reach(s, pivot.localToWorld(_w.set(s === 'l' ? 0.17 : -0.17, 0.03, -0.02)), 14);
      }
    } else if (t.is('out')) {
      patrol.swing(door, THREE.MathUtils.smoothstep(t.k, 0, 0.36));
      if (t.k < 0.3) {
        move.legs(0);
        if (door) officer.reach(side > 0 ? 'l' : 'r', patrol.inside(door, _w), 16, true);
      } else if (t.k < 0.62) move.legs(THREE.MathUtils.smoothstep(t.k, 0.3, 0.62));
      else move.rise(THREE.MathUtils.smoothstep(t.k, 0.62, 1), dt, this.floor);
    } else {
      officer.rig.shadowDisc.visible = true;
      // First clear of the door, then along the street to the taxi
      const local = patrol.local(officer.position, _v);
      const past = Math.abs(local.x) > patrol.halfW + 0.85;
      const goal = past ? car.model.root.localToWorld(_w.set(car.driverSide * (car.halfW + 0.9), 0, -car.halfL)) : patrol.model.root.localToWorld(_w.set(side * (patrol.halfW + 1), 0, move.step[1] + 0.1));
      const [dx, dz] = [goal.x - officer.position.x, goal.z - officer.position.z];
      const d = Math.hypot(dx, dz);
      pace = Math.min(1.9, d / dt);
      if (d > 0.02) {
        officer.position.x += (dx / d) * pace * dt;
        officer.position.z += (dz / d) * pace * dt;
        officer.turnTo(Math.atan2(dx, dz), dt, 10);
      }
      officer.position.y = this.floor(officer.position.x, officer.position.z);
      officer.tilt.identity();
      officer.play({ walk: 1 });
      if (door && t.k < 0.25) officer.reach(side > 0 ? 'l' : 'r', patrol.handleAt(door, _w), 14);
    }
    officer.update(dt, pace);
    this.holdWheel?.(driver);
    driver.lookAt(car.world(-car.driverSide * 0.05, car.cabin.roof - 0.14, car.cabin.header + 0.05, _v));
    driver.update(dt);
    this.deal.note.visible = false;
    return t.done;
  }

  dispose(): void {
    if (this.patrol) this.patrol.swing(this.patrol.driverDoor, 0);
    this.car.window('driver', 0);
    this.officer.rise(null).seatLegs(0).speak(false).lookAt(null).bend(0).palm('l', 0).palm('r', 0).reach('l', null).reach('r', null);
    this.officer.rig.root.visible = false;
    this.driver.lookAt(null).lean(0).palm('l', 0).palm('r', 0);
    this.props.removeFromParent();
    this.deal.dispose();
  }
}
