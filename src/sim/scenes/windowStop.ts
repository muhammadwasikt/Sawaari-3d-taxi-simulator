import * as THREE from 'three';
import type { Actor } from '../../3d/actor';
import type { CarFrame } from './carFrame';
import type { Floor } from './rideScenes';
import { Timeline } from './timeline';
import type { Watched } from './shot';

type Step = 'say' | 'fine' | 'done';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

/** The officer stands at the window, says one sentence and names the fine. The driver stays in the seat. */
export class WindowStop {
  readonly timeline: Timeline<Step>;
  private pad: THREE.Mesh;
  readonly props = new THREE.Group();
  /** Lets the owner of the driver keep the hands on the wheel. */
  holdWheel?: (driver: Actor) => void;

  constructor(private car: CarFrame, private driver: Actor, private officer: Actor, private floor: Floor, onPaid: () => void, private about: 'person' | 'rules') {
    this.pad = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.012, 0.17), new THREE.MeshStandardMaterial({ color: 0xe9e4d2, roughness: 0.85 }));
    this.props.add(this.pad);
    this.timeline = new Timeline<Step>([{ name: 'say', seconds: 2.4 }, { name: 'fine', seconds: 3 }, { name: 'done', seconds: 0.4 }], (name) => {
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
    return [this.car.driverSide * (this.car.halfW + 0.52), this.car.driverSeat.z + 0.62];
  }
  private get facing(): number {
    // In front of the window, turned back to the driver: his face is towards the street behind
    return this.car.heading - this.car.driverSide * (Math.PI - 0.55);
  }

  get line(): string {
    return this.timeline.is('say') ? (this.about === 'rules' ? 'sayRules' : 'sayHit') : 'fineIs';
  }

  /** From behind and beside the car: his face, the window and the driver are in the picture. */
  get frame(): { people: Watched[]; from: number } {
    const p = this.car.model.root.localToWorld(_v.set(this.spot[0], 0, this.spot[1]));
    return { people: [{ x: p.x, z: p.z, head: 1.6, body: 1.05 }], from: this.car.heading + this.car.driverSide * (Math.PI - 0.6) };
  }

  update(dt: number): boolean {
    const { car, driver, officer, timeline: t } = this;
    t.update(dt);
    const side = car.driverSide;
    car.stand(officer, this.spot[0], this.spot[1], this.facing, dt, this.floor);
    // Turned round, the hand next to the car is the other one than when he looks ahead
    const near = side > 0 ? 'l' : 'r';
    const other = side > 0 ? 'r' : 'l';
    officer.play({ idle: 1 }).bend(0.22).speak(t.is('say') || (t.is('fine') && t.k < 0.5)).lookAt(driver.bone('head')?.getWorldPosition(_v) ?? null);
    // The hand next to the car rests on the belt: on the door it would go through the glass
    const [sin, cos] = [Math.sin(this.facing), Math.cos(this.facing)];
    const s = near === 'l' ? 1 : -1;
    officer.reach(near, _w.set(officer.position.x + cos * s * 0.24 + sin * 0.1, officer.position.y + 1.0, officer.position.z - sin * s * 0.24 + cos * 0.1));
    this.pad.visible = t.is('fine');
    if (this.pad.visible) officer.palm(other, 1).reach(other, car.world(side * (car.halfW + 0.55), 1.12, car.driverSeat.z + 0.28, _w));
    else officer.palm(other, 0.8).reach(other, car.world(side * (car.halfW + 0.7), 1.12 + Math.sin(t.k * 12) * 0.05, car.driverSeat.z + 0.24, _w));
    officer.rig.shadowDisc.visible = true;
    officer.update(dt, 0);
    if (this.pad.visible) officer.grip(other, this.pad, -0.03);
    car.seat(driver, car.driverSeat);
    driver.play({ sit: 1 }).bend(0).lookAt(officer.bone('head')?.getWorldPosition(_v) ?? null);
    this.holdWheel?.(driver);
    driver.update(dt);
    return t.done;
  }

  dispose(): void {
    this.officer.speak(false).lookAt(null).bend(0).palm('l', 0).palm('r', 0).reach('l', null).reach('r', null);
    this.officer.rig.root.visible = false;
    this.driver.lookAt(null);
    this.props.removeFromParent();
    this.pad.geometry.dispose();
    (this.pad.material as THREE.Material).dispose();
  }
}
