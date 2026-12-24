import * as THREE from 'three';
import type { Actor } from '../../3d/actor';
import { CarFrame, CarWalk, SeatMove } from './carFrame';
import { banknotes, type Floor } from './rideScenes';
import { Timeline } from './timeline';

export type StopStep =
  | 'halt' | 'exitOpen' | 'exitLegs' | 'exitRise' | 'come' | 'look' | 'greet' | 'ask' | 'open' | 'swing' | 'stand' | 'face' | 'meet' | 'accuse' | 'hear' | 'sorry' | 'write' | 'tell' | 'wallet' | 'pay' | 'receipt'
  | 'nod' | 'return' | 'sit' | 'legs' | 'shut' | 'go' | 'backRise' | 'backLegs' | 'backShut';

const LINES: Partial<Record<StopStep, string>> = {
  halt: 'sayPolice', exitOpen: 'sayPolice', exitLegs: 'sayPolice', exitRise: 'sayPolice', come: 'sayPolice', look: 'sayGreet', greet: 'sayGreet', ask: 'sayStepOut', open: 'sayStepOut', accuse: 'sayHit', hear: 'saySorry', sorry: 'saySorry', write: 'sayFine', tell: 'sayFine',
  wallet: 'sayHere', pay: 'sayHere', receipt: 'sayReceipt', nod: 'sayCareful', return: 'sayCareful', sit: 'sayCareful',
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
  private ownSeat: SeatMove | null = null;

  constructor(
    private car: CarFrame,
    private driver: Actor,
    private officer: Actor,
    /** Where the officer gets out and back in, in the taxi's axes. */
    private officerCar: [number, number],
    /** The police car, with a door that opens; without it the officer only appears beside it. */
    private patrol: CarFrame | null,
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
    // The note is as long as the slip, along the fingers
    this.note.geometry.rotateY(Math.PI / 2);
    if (patrol?.driverDoor) {
      this.ownSeat = new SeatMove(patrol, officer, patrol.driverDoor, patrol.driverSeat, patrol.driverSide);
      const [sx, sz] = this.ownSeat.step;
      const p = car.local(patrol.model.root.localToWorld(_v.set(sx, 0, sz)), _w);
      this.officerCar = officerCar = [p.x, p.z];
    } else {
      const start = car.model.root.localToWorld(_v.set(officerCar[0], 0, officerCar[1]));
      officer.place(start.x, floor(start.x, start.z), start.z, car.heading);
    }
    const own = this.ownSeat ? 1 : 0;
    const steps: { name: StopStep; seconds: number; until?: () => boolean }[] = [
      // A breath between two things, as people take it
      { name: 'halt', seconds: 0.5 * own },
      { name: 'exitOpen', seconds: 0.6 * own },
      { name: 'exitLegs', seconds: 0.55 * own },
      { name: 'exitRise', seconds: 0.75 * own },
      { name: 'come', seconds: 9, until: () => this.officerWalk?.arrived ?? false },
      { name: 'look', seconds: 0.5 },
      { name: 'greet', seconds: 1.8 },
      { name: 'ask', seconds: 1.4 },
      { name: 'open', seconds: 0.6 },
      { name: 'swing', seconds: 0.55 },
      { name: 'stand', seconds: 0.7 },
      { name: 'face', seconds: 2.4, until: () => this.driverWalk?.arrived ?? false },
      { name: 'meet', seconds: 0.45 },
      { name: 'accuse', seconds: 1.9 },
      { name: 'hear', seconds: 0.35 },
      { name: 'sorry', seconds: 1.6 },
      { name: 'write', seconds: 2 },
      { name: 'tell', seconds: 0.6 },
      { name: 'wallet', seconds: 1 },
      { name: 'pay', seconds: 1.5 },
      { name: 'receipt', seconds: 1.8 },
      { name: 'nod', seconds: 0.7 },
      { name: 'return', seconds: 2.4, until: () => this.driverWalk?.arrived ?? false },
      { name: 'sit', seconds: 0.7 },
      { name: 'legs', seconds: 0.55 },
      { name: 'shut', seconds: 0.45 },
      { name: 'go', seconds: 9, until: () => this.officerWalk?.arrived ?? false },
      { name: 'backRise', seconds: 0.75 * own },
      { name: 'backLegs', seconds: 0.55 * own },
      { name: 'backShut', seconds: 0.5 * own },
    ];
    this.timeline = new Timeline(steps, (name) => {
      if (name === 'come') this.officerWalk = new CarWalk(car, officer.position, this.window, 1.5);
      if (name === 'open') this.officerWalk = new CarWalk(car, officer.position, this.officerSpot, 1.2);
      if (name === 'face') this.driverWalk = new CarWalk(car, driver.position, this.driverSpot, 1.2);
      if (name === 'receipt') onPaid();
      if (name === 'return') {
        this.driverWalk = new CarWalk(car, driver.position, this.seat.step, 1.3);
        this.officerWalk = new CarWalk(car, officer.position, this.officerCar, 1.5);
      }
    });
  }

  /** Whether the officer is about at his own car rather than with the driver. */
  get apart(): boolean {
    const { timeline: t, officer } = this;
    if (!this.ownSeat) return false;
    if (t.is('halt', 'exitOpen', 'exitLegs', 'exitRise', 'backRise', 'backLegs', 'backShut')) return true;
    if (!t.is('come', 'go')) return false;
    const p = this.car.world(this.window[0], 0, this.window[1], _v);
    return Math.hypot(p.x - officer.position.x, p.z - officer.position.z) > 5;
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

    const { patrol, ownSeat } = this;
    const ownDoor = patrol?.driverDoor ?? null;
    const outer = patrol && patrol.driverSide > 0 ? 'l' : 'r';
    /** On the spot people turn with small steps, not on a turntable. */
    const turning = (a: Actor, yaw: number) => {
      const d = Math.abs(Math.atan2(Math.sin(yaw - a.yaw), Math.cos(yaw - a.yaw)));
      a.play(d > 0.25 ? { walk: 0.6, idle: 0.4 } : { idle: 1 });
      return d > 0.25 ? 0.8 : 0;
    };
    officer.speak(t.is('greet', 'ask', 'accuse', 'tell') || (t.is('write') && t.k > 0.7) || (t.is('receipt') && t.k > 0.5));
    driver.speak(t.is('sorry') || (t.is('wallet') && t.k > 0.3) || t.is('nod'));

    // ---- Officer
    officer.bend(0).reach('l', null).reach('r', null).palm('l', 0).palm('r', 0);
    if (patrol && ownSeat && t.is('halt', 'exitOpen')) {
      ownSeat.legs(0);
      officer.lookAt(t.is('halt') ? eyes(driver, _v) : null);
      patrol.swing(ownDoor, t.is('exitOpen') ? t.ease : 0);
      if (t.is('exitOpen') && ownDoor) officer.reach(outer, patrol.handleAt(ownDoor, _w));
      else this.holdOwnWheel(officer, patrol);
    } else if (patrol && ownSeat && t.is('exitLegs')) {
      patrol.swing(ownDoor, 1);
      ownSeat.legs(t.ease);
    } else if (patrol && ownSeat && t.is('exitRise')) {
      patrol.swing(ownDoor, 1);
      ownSeat.rise(t.ease, dt, floor);
      if (ownDoor && t.k < 0.7) officer.reach(outer, patrol.world(patrol.driverSide * (patrol.halfW - 0.05), patrol.cabin.base + 0.05, ownDoor.front - 0.06, _w));
    } else if (patrol && ownSeat && t.is('backRise', 'backLegs', 'backShut')) {
      officer.lookAt(null);
      patrol.swing(ownDoor, t.is('backShut') ? 1 - t.ease : 1);
      if (t.is('backRise')) ownSeat.rise(1 - t.ease, dt, floor);
      else ownSeat.legs(t.is('backLegs') ? 1 - t.ease : 0);
      if (t.is('backShut') && ownDoor) officer.reach(outer, patrol.handleAt(ownDoor, _w));
    } else if (t.is('come')) {
      officer.play({ walk: 1 }).lookAt(null);
      officerStride = this.officerWalk!.update(dt, car, officer, floor);
      this.wentS += dt;
      patrol?.swing(ownDoor, 1 - Math.min(1, this.wentS / 0.7));
      if (ownDoor && this.wentS < 0.45) officer.reach(outer, patrol!.handleAt(ownDoor, _w));
      if (this.officerWalk!.arrived) officer.play({ idle: 1 });
    } else if (t.is('look', 'greet', 'ask')) {
      const [x, z] = this.window;
      const facing = car.heading - side * (Math.PI / 2 + 0.3);
      car.stand(officer, x, z, facing, dt, floor);
      officerStride = turning(officer, facing);
      officer.lookAt(eyes(driver, _v)).bend(t.is('ask') ? 0.12 : 0.3);
      // A hand on the sill of the window, then a gesture to come out
      if (t.is('greet')) officer.reach(near, car.world(side * (car.halfW - 0.03), car.cabin.base + 0.05, car.driverSeat.z + 0.62, _w));
      else if (t.is('ask')) officer.palm(side > 0 ? 'r' : 'l', 0.8).reach(side > 0 ? 'r' : 'l', car.world(side * (car.halfW + 0.42), 1.12 + Math.sin(t.k * 9) * 0.05, car.driverSeat.z + 0.05, _w));
    } else if (t.is('return', 'sit', 'legs', 'shut', 'go') || t.done) {
      officer.lookAt(null).play({ walk: 1 });
      officerStride = this.officerWalk?.update(dt, car, officer, floor) ?? 0;
      if (this.officerWalk?.arrived) officer.play({ idle: 1 });
      // He opens his door as he comes to it
      if (patrol && ownDoor && t.is('go')) {
        const p = car.model.root.localToWorld(_w.set(this.officerCar[0], 0, this.officerCar[1]));
        const left = Math.hypot(p.x - officer.position.x, p.z - officer.position.z);
        patrol.swing(ownDoor, Math.max(0, Math.min(1, 1.4 - left)));
        if (left < 1.1) officer.reach(outer, patrol.handleAt(ownDoor, _w));
      }
    } else {
      if (this.officerWalk && !this.officerWalk.arrived) {
        officerStride = this.officerWalk.update(dt, car, officer, floor);
        officer.play({ walk: 1 });
      } else {
        const [x, z] = this.officerSpot;
        car.stand(officer, x, z, car.heading, dt, floor);
        officerStride = turning(officer, car.heading);
      }
      officer.lookAt(eyes(driver, _v));
      if (t.is('accuse')) officer.palm('r', 0.9).reach('r', car.world(side * (car.halfW + 0.95) - 0.26, 1.08 + Math.sin(t.k * 9) * 0.04, this.officerSpot[1] + 0.36, _w));
    }

    // ---- Driver
    driver.reach('l', null).reach('r', null).palm('l', 0).palm('r', 0);
    if (t.is('halt', 'exitOpen', 'exitLegs', 'exitRise', 'come', 'look', 'greet', 'ask', 'open')) {
      seat.legs(0);
      driver.lookAt(t.is('halt', 'exitOpen', 'exitLegs', 'exitRise') || (t.is('come') && t.k < 0.2) ? null : eyes(officer, _v));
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
    } else if (t.is('meet', 'accuse', 'hear', 'sorry', 'write', 'tell', 'wallet', 'pay', 'receipt', 'nod')) {
      const [x, z] = this.driverSpot;
      car.stand(driver, x, z, car.heading + Math.PI, dt, floor);
      driverStride = turning(driver, car.heading + Math.PI);
      driver.lookAt(eyes(officer, _v));
      if (t.is('sorry')) for (const s of ['l', 'r'] as const) driver.palm(s, 1).reach(s, car.world(side * (car.halfW + 0.95) + (s === 'l' ? -0.25 : 0.25), 1.02 + Math.sin(t.k * 8) * 0.04, z - 0.33, _w));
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

    // ---- Hands that meet, half way between the two: fingertips, never palms, so none goes through the other
    const [ox, oz] = this.officerSpot;
    const middle = (oz + this.driverSpot[1]) / 2;
    const half = (who: 'officer' | 'driver', apart: number, y = 1.08) => car.world(ox, y, middle + (who === 'officer' ? -apart : apart), _w);
    // Out of the way while the other hand takes and gives
    const busy = t.is('pay', 'receipt');
    const padAt = car.world(ox + (busy ? 0.27 : 0.13), busy ? 1 : 1.1, oz + (busy ? 0.2 : 0.3), new THREE.Vector3());
    this.pad.visible = t.is('write', 'tell', 'wallet', 'pay', 'receipt');
    if (this.pad.visible) {
      officer.palm('l', 1).reach('l', padAt);
      if (t.is('write')) officer.palm('r', -0.25).reach('r', _w.set(-0.085 + Math.sin(t.k * 40) * 0.012, 0.07, -0.05 + Math.cos(t.k * 31) * 0.012).applyAxisAngle(_v.set(0, 1, 0), car.heading).add(padAt)).lookAt(padAt);
    }
    if (t.is('wallet')) {
      // Out of the pocket, then held out
      if (t.k < 0.45) driver.reach('r', car.world(ox - 0.2, 0.9, this.driverSpot[1] + 0.05, _w));
      else driver.palm('r', 0.3).reach('r', half('driver', 0.17));
    }
    if (t.is('pay')) {
      if (t.k < 0.72) driver.palm('r', 0.3).reach('r', half('driver', 0.17));
      if (t.k > 0.22) officer.palm('r', 0.35).reach('r', t.k < 0.72 ? half('officer', 0.15) : car.world(ox - 0.16, 1, oz + 0.24, _w));
    }
    if (t.is('receipt')) {
      if (t.k > 0.08 && t.k < 0.68) officer.palm('r', 0.35).reach('r', half('officer', 0.17));
      if (t.k > 0.26 && t.k < 0.9) driver.palm('r', 0.3).reach('r', t.k < 0.68 ? half('driver', 0.15) : car.world(ox - 0.16, 1, this.driverSpot[1] - 0.24, _w));
    }
    officer.rig.shadowDisc.visible = !t.is('halt', 'exitOpen', 'exitLegs', 'backLegs', 'backShut') || !patrol;
    driver.rig.shadowDisc.visible = t.is('stand', 'face', 'meet', 'accuse', 'hear', 'sorry', 'write', 'tell', 'wallet', 'pay', 'receipt', 'nod', 'return', 'sit');
    officer.update(dt, officerStride);
    driver.update(dt, driverStride);

    this.note.visible = (t.is('wallet') && t.k > 0.45) || (t.is('pay') && t.k < 0.93);
    if (this.note.visible) (t.is('wallet') || t.k < 0.6 ? driver : officer).grip('r', this.note);
    this.slip.visible = t.is('receipt') && t.k > 0.08 && t.k < 0.88;
    if (this.slip.visible) (t.k < 0.58 ? officer : driver).grip('r', this.slip);
    if (this.pad.visible) officer.grip('l', this.pad, -0.03);
    return t.done;
  }

  /** Lets the owner of the driver keep the hands on the wheel while he sits. */
  holdWheel?: (driver: Actor) => void;

  /** Both hands on the wheel of the police car. */
  private holdOwnWheel(officer: Actor, patrol: CarFrame): void {
    const pivot = patrol.model.steeringWheelPivot;
    if (!pivot) return;
    pivot.updateWorldMatrix(true, false);
    for (const s of ['l', 'r'] as const) officer.reach(s, pivot.localToWorld(_w.set(s === 'l' ? 0.17 : -0.17, 0.03, -0.02)));
  }

  /** Seconds since he set out for the taxi. */
  private wentS = 0;

  skip(): void {
    this.timeline.skip();
    this.patrol?.swing(this.patrol.driverDoor, 0);
    this.officer.speak(false);
    this.driver.speak(false).palm('l', 0).palm('r', 0);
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
