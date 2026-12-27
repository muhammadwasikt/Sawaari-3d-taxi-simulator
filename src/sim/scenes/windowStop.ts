import * as THREE from 'three';
import type { Actor } from '../../3d/actor';
import type { CarFrame } from './carFrame';
import { HandOver, type Close } from './handOver';
import type { Floor } from './rideScenes';
import { Timeline } from './timeline';
import type { Watched } from './shot';

type Step = 'say' | 'fine' | 'take' | 'nod';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

/** The officer stands at the open window, says one sentence and names the fine; the driver pays from the seat. */
export class WindowStop {
  readonly timeline: Timeline<Step>;
  readonly props = new THREE.Group();
  private deal: HandOver;
  private pane = 0;
  /** Lets the owner of the driver keep the hands on the wheel. */
  holdWheel?: (driver: Actor) => void;

  constructor(private car: CarFrame, private driver: Actor, private officer: Actor, private floor: Floor, onPaid: () => void, private about: 'person' | 'rules') {
    const side = car.driverSide;
    this.deal = new HandOver(car, driver, officer, side, side > 0 ? 'l' : 'r');
    this.props.add(this.deal.note);
    this.timeline = new Timeline<Step>([{ name: 'say', seconds: 2.2 }, { name: 'fine', seconds: 1.9 }, { name: 'take', seconds: 0.9 }, { name: 'nod', seconds: 1.1 }], (name) => {
      if (name === 'fine') onPaid();
    });
    const [x, z] = this.spot;
    car.model.root.updateMatrixWorld(true);
    const p = car.model.root.localToWorld(_v.set(x, 0, z));
    officer.place(p.x, floor(p.x, p.z), p.z, this.facing);
    officer.play({ idle: 1 }, true).bend(0.2).reach('l', null).reach('r', null);
    officer.rig.root.visible = true;
  }

  private get spot(): [number, number] {
    // Steps back when it is done
    const back = this.timeline?.is('nod') ? this.timeline.ease * 0.22 : 0;
    return [this.car.driverSide * (this.car.halfW + 0.5 + back), this.car.driverSeat.z + 0.62];
  }
  private get facing(): number {
    // In front of the window, turned back to the driver: his face is towards the street behind
    return this.car.heading - this.car.driverSide * (Math.PI - 0.75);
  }

  get line(): string {
    return this.timeline.is('say') ? (this.about === 'rules' ? 'sayRules' : 'sayHit') : 'fineIs';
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
    this.pane = Math.min(1, this.pane + dt / 0.5);
    car.window('driver', this.pane);
    car.stand(officer, this.spot[0], this.spot[1], this.facing, dt, this.floor);
    // The hand next to the car takes the money, the other one speaks along
    const near = side > 0 ? 'l' : 'r';
    const other = side > 0 ? 'r' : 'l';
    const [sin, cos] = [Math.sin(officer.yaw), Math.cos(officer.yaw)];
    const by = (hand: 'l' | 'r', out: number, y: number, ahead: number) => {
      const s = hand === 'l' ? 1 : -1;
      return _w.set(officer.position.x + cos * s * out + sin * ahead, officer.position.y + y, officer.position.z - sin * s * out + cos * ahead);
    };
    const nod = t.is('nod') ? Math.sin(Math.min(1, t.k * 2.2) * Math.PI) * 0.16 : 0;
    officer.play({ idle: 1 }).speak(t.is('say')).lookAt(driver.bone('head')?.getWorldPosition(_v) ?? null);
    officer.palm(other, 0.8).reach(other, t.is('say') ? by(other, 0.3, 1.12 + Math.sin(t.k * 12) * 0.05, 0.3) : by(other, 0.22, 1.0, 0.08));
    const deals = (t.is('fine') && t.k > 0.55) || t.is('take');
    officer.bend(deals ? 0.55 : 0.14 + nod);
    if (deals) deal.otherReaches();
    else officer.reach(near, by(near, 0.24, t.is('nod') ? 1.12 : 1.0, t.is('nod') ? 0.24 : 0.1));
    officer.rig.shadowDisc.visible = true;
    officer.update(dt, 0);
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

  dispose(): void {
    this.car.window('driver', 0);
    this.officer.speak(false).lookAt(null).bend(0).palm('l', 0).palm('r', 0).reach('l', null).reach('r', null);
    this.officer.rig.root.visible = false;
    this.driver.lookAt(null).lean(0).palm('l', 0).palm('r', 0);
    this.props.removeFromParent();
    this.deal.dispose();
  }
}
