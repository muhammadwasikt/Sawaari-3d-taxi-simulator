import * as THREE from 'three';
import type { Actor } from '../../3d/actor';
import { CarFrame, CarWalk, SeatMove } from './carFrame';
import { banknotes, type Floor } from './rideScenes';
import { Timeline } from './timeline';

export type StopStep =
  | 'come' | 'greet' | 'ask' | 'open' | 'swing' | 'stand' | 'face' | 'accuse' | 'sorry' | 'write' | 'wallet' | 'pay' | 'receipt'
  | 'return' | 'sit' | 'legs' | 'shut' | 'go';

const LINES: Partial<Record<StopStep, string>> = {
  come: 'sayPolice', greet: 'sayGreet', ask: 'sayStepOut', open: 'sayStepOut', accuse: 'sayHit', sorry: 'saySorry', write: 'sayFine',
  wallet: 'sayHere', pay: 'sayHere', receipt: 'sayReceipt', return: 'sayCareful', sit: 'sayCareful',
};
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

/** The officer comes to the window, the driver gets out, the fine is written, paid by hand, and both leave. */
export class PoliceStop {
  readonly timeline: Timeline<StopStep>;
  readonly props = new THREE.Group();
  private note = banknotes();
  private slip: THREE.Mesh;
  private pad: THREE.Mesh;
  private officerWalk: CarWalk | null = null;
  private driverWalk: CarWalk | null = null;
  private seat: SeatMove;
  private side: 1 | -1;

  constructor(
    private car: CarFrame,
    private driver: Actor,
    private officer: Actor,
    /** Where the officer gets out and back in, in the taxi's axes. */
    private officerCar: [number, number],
    private floor: Floor,
    onPaid: () => void,
    /** What it is about: somebody was hit, or only a rule was broken. */
    private about: 'person' | 'rules' = 'person'
  ) {
    this.side = car.driverSide;
    this.seat = new SeatMove(car, driver, car.driverDoor, car.driverSeat, this.side);
    const paper = new THREE.MeshStandardMaterial({ color: 0xf3efe2, roughness: 0.9 });
    this.slip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.004, 0.18), paper);
    this.pad = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.16), new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.6 }));
    const sheet = this.slip.clone();
    sheet.position.y = 0.008;
    this.pad.add(sheet);
    this.props.add(this.note, this.slip, this.pad);
    const start = car.model.root.localToWorld(_v.set(officerCar[0], 0, officerCar[1]));
    officer.place(start.x, floor(start.x, start.z), start.z, car.heading);
    const steps: { name: StopStep; seconds: number; until?: () => boolean }[] = [
      { name: 'come', seconds: 5, until: () => this.officerWalk?.arrived ?? false },
      { name: 'greet', seconds: 1.8 },
      { name: 'ask', seconds: 1.4 },
      { name: 'open', seconds: 0.6 },
      { name: 'swing', seconds: 0.55 },
      { name: 'stand', seconds: 0.7 },
      { name: 'face', seconds: 2.4, until: () => this.driverWalk?.arrived ?? false },
      { name: 'accuse', seconds: 1.9 },
      { name: 'sorry', seconds: 1.6 },
      { name: 'write', seconds: 2 },
      { name: 'wallet', seconds: 1 },
      { name: 'pay', seconds: 1.3 },
      { name: 'receipt', seconds: 1.5 },
      { name: 'return', seconds: 2.4, until: () => this.driverWalk?.arrived ?? false },
      { name: 'sit', seconds: 0.7 },
      { name: 'legs', seconds: 0.55 },
      { name: 'shut', seconds: 0.45 },
      { name: 'go', seconds: 4, until: () => this.officerWalk?.arrived ?? false },
    ];
    this.timeline = new Timeline(steps, (name) => {
      if (name === 'come') this.officerWalk = new CarWalk(car, officer.position, this.window, 1.7);
      if (name === 'open') this.officerWalk = new CarWalk(car, officer.position, this.officerSpot, 1.2);
      if (name === 'face') this.driverWalk = new CarWalk(car, driver.position, this.driverSpot, 1.2);
      if (name === 'receipt') onPaid();
      if (name === 'return') {
        this.driverWalk = new CarWalk(car, driver.position, this.seat.step, 1.3);
        this.officerWalk = new CarWalk(car, officer.position, officerCar, 1.7);
      }
    });
  }

  get line(): string | undefined {
    const step = this.timeline.step;
    if (!step || this.timeline.done) return undefined;
    if (this.about === 'rules' && step === 'accuse') return 'sayRules';
    if (this.about === 'rules' && step === 'sorry') return 'sayRulesSorry';
    return LINES[step];
  }

  private get window(): [number, number] {
    return [this.side * (this.car.halfW + 0.5), this.car.driverSeat.z + 0.42];
  }
  private get officerSpot(): [number, number] {
    return [this.side * (this.car.halfW + 0.95), this.car.driverSeat.z - 1.28];
  }
  private get driverSpot(): [number, number] {
    return [this.side * (this.car.halfW + 0.95), this.car.driverSeat.z - 0.26];
  }

  update(dt: number): boolean {
    const { car, driver, officer, timeline: t, side, floor, seat } = this;
    t.update(dt);
    const door = car.driverDoor;
    const near = side > 0 ? 'l' : 'r';
    let officerStride = 0;
    let driverStride = 0;
    const eyes = (a: Actor, out: THREE.Vector3) => a.bone('head')!.getWorldPosition(out);

    // ---- Officer
    officer.bend(0).reach('l', null).reach('r', null);
    if (t.is('come')) {
      officer.play({ walk: 1 }).lookAt(null);
      officerStride = this.officerWalk!.update(dt, car, officer, floor);
    } else if (t.is('greet', 'ask')) {
      const [x, z] = this.window;
      car.stand(officer, x, z, car.heading - side * (Math.PI / 2), dt, floor);
      officer.play({ idle: 1 }).lookAt(eyes(driver, _v)).bend(t.is('greet') ? 0.28 : 0.1);
      // A hand on the roof, then a gesture to come out
      if (t.is('greet')) officer.reach(near, car.world(side * car.cabin.roofHalf * 1.02, car.cabin.roof - 0.03, car.driverSeat.z + 0.3, _w));
      else officer.reach(side > 0 ? 'r' : 'l', car.world(side * (car.halfW + 0.95), 1.08 + Math.sin(t.k * 9) * 0.06, car.driverSeat.z + 0.75, _w));
    } else if (t.is('return', 'sit', 'legs', 'shut', 'go') || t.done) {
      officer.lookAt(null).play({ walk: 1 });
      officerStride = this.officerWalk?.update(dt, car, officer, floor) ?? 0;
      if (this.officerWalk?.arrived) officer.play({ idle: 1 });
    } else {
      if (this.officerWalk && !this.officerWalk.arrived) {
        officerStride = this.officerWalk.update(dt, car, officer, floor);
        officer.play({ walk: 1 });
      } else {
        const [x, z] = this.officerSpot;
        car.stand(officer, x, z, car.heading, dt, floor);
        officer.play({ idle: 1 });
      }
      officer.lookAt(eyes(driver, _v));
      if (t.is('accuse')) officer.reach('r', car.world(side * (car.halfW + 1.15), 1.12 + Math.sin(t.k * 14) * 0.07, this.officerSpot[1] + 0.42, _w));
    }

    // ---- Driver
    driver.reach('l', null).reach('r', null);
    if (t.is('come', 'greet', 'ask', 'open')) {
      seat.legs(0);
      driver.lookAt(t.is('come') ? null : eyes(officer, _v));
      car.swing(door, t.is('open') ? t.ease : 0);
      if (t.is('open') && door) driver.reach(near, car.handleAt(door, _w));
      else this.holdWheel?.(driver);
    } else if (t.is('swing')) {
      seat.legs(t.ease);
      driver.lookAt(null);
    } else if (t.is('stand')) {
      seat.rise(t.ease, dt, floor);
      if (door && t.k < 0.7) driver.reach(near, car.world(side * (car.halfW - 0.05), car.cabin.base + 0.05, door.front - 0.06, _w));
    } else if (t.is('face')) {
      driver.bend(0).play({ walk: 1 });
      driverStride = this.driverWalk!.update(dt, car, driver, floor);
      car.swing(door, 1 - 0.75 * t.ease);
    } else if (t.is('accuse', 'sorry', 'write', 'wallet', 'pay', 'receipt')) {
      const [x, z] = this.driverSpot;
      car.stand(driver, x, z, car.heading + Math.PI, dt, floor);
      driver.play({ idle: 1 }).lookAt(eyes(officer, _v));
      if (t.is('sorry')) for (const s of ['l', 'r'] as const) driver.reach(s, car.world(side * (car.halfW + 0.95) + (s === 'l' ? -0.24 : 0.24), 1.05 + Math.sin(t.k * 10) * 0.05, z - 0.36, _w));
      if (t.is('write')) driver.lookAt(this.pad.position);
    } else if (t.is('return')) {
      driver.lookAt(null).play({ walk: 1 });
      driverStride = this.driverWalk!.update(dt, car, driver, floor);
      car.swing(door, 0.25 + 0.75 * t.ease);
    } else if (t.is('sit')) {
      car.swing(door, 1);
      seat.rise(1 - t.ease, dt, floor);
    } else if (t.is('legs')) seat.legs(1 - t.ease);
    else {
      seat.legs(0);
      car.swing(door, t.is('shut') ? 1 - t.ease : 0);
      if (t.is('shut') && door) driver.reach(near, car.handleAt(door, _w));
    }

    // ---- Hands that meet, half way between the two
    const [ox, oz] = this.officerSpot;
    const meet = car.world(ox, 1.06, (oz + this.driverSpot[1]) / 2, new THREE.Vector3());
    const padAt = car.world(ox + 0.1, 1.08, oz + 0.3, new THREE.Vector3());
    this.pad.visible = t.is('write', 'wallet', 'pay', 'receipt');
    if (this.pad.visible) {
      officer.reach('l', padAt);
      if (t.is('write')) officer.reach('r', _w.copy(padAt).add(_v.set(Math.sin(t.k * 40) * 0.02, 0.05, Math.cos(t.k * 31) * 0.02))).lookAt(padAt);
    }
    if (t.is('wallet')) driver.reach('r', t.k < 0.5 ? car.world(ox - 0.17, 0.9, this.driverSpot[1] + 0.06, _w) : meet);
    if (t.is('pay')) {
      driver.reach('r', meet);
      officer.reach('r', meet);
    }
    if (t.is('receipt')) {
      driver.reach('r', t.k > 0.3 ? meet : null);
      officer.reach('r', t.k > 0.1 && t.k < 0.75 ? meet : null);
    }
    officer.rig.shadowDisc.visible = true;
    driver.rig.shadowDisc.visible = t.is('stand', 'face', 'accuse', 'sorry', 'write', 'wallet', 'pay', 'receipt', 'return', 'sit');
    officer.update(dt, officerStride);
    driver.update(dt, driverStride);

    this.note.visible = (t.is('wallet') && t.k > 0.5) || t.is('pay') || (t.is('receipt') && t.k < 0.12);
    if (this.note.visible) (t.is('wallet') || (t.is('pay') && t.k < 0.6) ? driver : officer).hand('r', this.note.position);
    this.slip.visible = t.is('receipt');
    if (this.slip.visible) (t.k < 0.55 ? officer : driver).hand('r', this.slip.position);
    officer.hand('l', this.pad.position);
    this.pad.position.y += 0.03;
    for (const m of [this.note, this.slip, this.pad]) m.rotation.set(0.25, car.heading, 0);
    return t.done;
  }

  /** Lets the owner of the driver keep the hands on the wheel while he sits. */
  holdWheel?: (driver: Actor) => void;

  skip(): void {
    this.timeline.skip();
    this.car.swing(this.car.driverDoor, 0);
    this.driver.reach('l', null).reach('r', null).lookAt(null).bend(0).play({ sit: 1 }, true);
    this.car.seat(this.driver, this.car.driverSeat);
  }

  dispose(): void {
    this.props.removeFromParent();
    this.props.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    });
  }
}

/** Cap, badges and belt of no real force. */
export function dressOfficer(officer: Actor): () => void {
  const bin: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => {
    bin.push(x);
    return x;
  };
  const cloth = keep(new THREE.MeshStandardMaterial({ color: 0x141a2a, roughness: 0.75 }));
  const gloss = keep(new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: 0.18 }));
  const silver = keep(new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.9, roughness: 0.25 }));
  const add = (bone: string, geometry: THREE.BufferGeometry, material: THREE.Material, at: [number, number, number], turn: [number, number, number] = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(keep(geometry), material);
    mesh.position.set(...at);
    mesh.rotation.set(...turn);
    mesh.castShadow = true;
    officer.bone(bone)?.add(mesh);
    return mesh;
  };
  // Positions are measured from the joint each part follows
  const parts = [
    add('head', new THREE.CylinderGeometry(0.103, 0.1, 0.05, 28), cloth, [0, 0.145, 0.012], [0.06, 0, 0]),
    add('head', new THREE.SphereGeometry(0.132, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.36, 1), cloth, [0, 0.168, 0.014], [0.12, 0, 0]),
    add('head', new THREE.CylinderGeometry(0.132, 0.106, 0.024, 28), cloth, [0, 0.158, 0.014], [0.12, 0, 0]),
    add('head', new THREE.CylinderGeometry(0.106, 0.112, 0.008, 24, 1, false, -1.15, 2.3).scale(1, 1, 1.35), gloss, [0, 0.118, 0.026], [0.34, 0, 0]),
    add('head', new THREE.CylinderGeometry(0.019, 0.019, 0.006, 8).rotateX(Math.PI / 2), silver, [0, 0.158, 0.13]),
    add('chest', new THREE.CylinderGeometry(0.026, 0.02, 0.007, 7).rotateX(Math.PI / 2), silver, [0.085, 0.13, 0.135], [-0.12, 0.25, 0]),
  ];
  return () => {
    parts.forEach((m) => m.removeFromParent());
    bin.forEach((d) => d.dispose());
  };
}
