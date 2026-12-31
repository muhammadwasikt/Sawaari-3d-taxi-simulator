import * as THREE from 'three';
import type { Actor, Side } from '../../3d/actor';
import { BED_HIGH, BED_MID as BED_LOW, type Stretcher } from '../../3d/stretcher';
import { CarFrame, CarWalk, SeatMove } from './carFrame';
import type { Floor } from './rideScenes';
import { Timeline } from './timeline';

export type RescueStep =
  | 'come' | 'cabs' | 'open' | 'out' | 'unload' | 'roll' | 'lower' | 'round' | 'care' | 'grip' | 'lift' | 'carry' | 'lay' | 'strap' | 'raise'
  | 'back' | 'doors' | 'load' | 'climb' | 'shut' | 'cab' | 'enter';

export interface Patient {
  position: THREE.Vector3;
  yaw: number;
  /** From as they fell (0) to stretched out with the hands on the body (1). */
  straight?: number;
  /** Lies in the arms of the two, from 0 to 1, and the side of the arm that hangs down: 1 the left. */
  held?: number;
  /** The line through the body: `v` towards the feet, `y` above `position`. */
  body?: { v: number; y: number }[];
  limp?: 1 | -1;
}

const STEPS: readonly RescueStep[] = ['come', 'cabs', 'open', 'out', 'unload', 'roll', 'lower', 'round', 'care', 'grip', 'lift', 'carry', 'lay', 'strap', 'raise', 'back', 'doors', 'load', 'climb', 'shut', 'cab', 'enter'];

/** The room behind the cab, in the car's axes; as in `ward` of scripts/cars/classes.mjs. */
const WARDS: Record<string, { floor: number; rear: number; half: number; hinge: number }> = {
  ambulance: { floor: 0.7, rear: -2.72, half: 0.9, hinge: 0.85 },
  ambulance_box: { floor: 0.76, rear: -2.74, half: 0.98, hinge: 0.71 },
};
/** How far the rear doors swing, in radians. */
const DOOR_OPEN = 1.9;
/** The bed's distance from the middle of the car, towards the side of the driver. */
const RAILS_X = 0.28;

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
/** How far the two kneel from the middle of the patient, and where along the body: at the shoulders and at the hips. */
const AWAY = 0.52;
const HEAD_V = -0.44;
const HIPS_V = 0.22;
/** The patient in their arms: height, and distance from their own middle. */
const HELD_Y = 1.07;
const HELD_U = 0.35;
/** The middle of the bed beside the patient, and how far from it the two stand. */
const BED_U = 1.15;
const AT_BED = 0.6;

const smooth = (k: number): number => {
  const c = Math.min(1, Math.max(0, k));
  return c * c * (3 - 2 * c);
};
const wrap = (d: number): number => Math.atan2(Math.sin(d), Math.cos(d));

/** Seats and places in the ambulance, and its rear doors. */
export class Ward {
  readonly frame: CarFrame;
  private room: (typeof WARDS)[string];
  /** 1 where the driver sits on the left; the whole car is mirrored otherwise. */
  readonly m: 1 | -1;
  open = 0;

  constructor(frame: CarFrame) {
    this.frame = frame;
    this.m = frame.driverSide;
    this.room = WARDS[frame.spec.model ?? frame.spec.vehicleClass] ?? WARDS.ambulance;
  }

  get rear(): number {
    return -this.frame.halfL;
  }
  get floor(): number {
    return this.room.floor;
  }
  get bedInside(): number {
    return this.room.rear + 1.22;
  }
  get bench(): [number, number] {
    return [-this.m * (this.room.half - 0.24), this.room.rear + 1.55];
  }

  /** Doors from shut (0) to open (1); `other` for the second one. */
  swing(first: number, other = first): void {
    this.open = Math.max(first, other);
    for (const [name, k] of [['rear_door_l', first], ['rear_door_r', other]] as const) {
      const door = this.frame.model.chassisGroup.getObjectByName(name);
      // Outwards: the free edge goes to the rear and round to the side of the car
      if (door) door.rotation.y = -Math.sign(door.position.x) * k * DOOR_OPEN;
    }
  }

  /** The free edge of a door that is `k` open, on the side `s` of the car. */
  edge(s: number, k: number): [number, number] {
    const a = k * DOOR_OPEN;
    return [s * (this.room.hinge - this.room.hinge * Math.cos(a)), this.rear - Math.sin(a) * this.room.hinge];
  }

  /** Puts the stretcher at a place in the car, head first. */
  hold(stretcher: Stretcher, z = this.bedInside): void {
    const { frame } = this;
    const lift = this.floor + 0.27;
    frame.world(this.m * RAILS_X, lift, z, stretcher.group.position);
    stretcher.group.rotation.set(0, frame.heading + Math.PI, 0);
    stretcher.stand(0.2, 0.2);
  }

  /** On the bench beside the bed, turned to the patient. */
  sit(actor: Actor): void {
    const [x, z] = this.bench;
    this.frame.seat(actor, _w.set(x, this.floor + 0.1, z), this.m * (Math.PI / 2), 1, this.floor + 0.01, 0.42);
    actor.play({ sit: 1 }).bend(0.05);
    actor.rig.shadowDisc.visible = false;
  }
}

/**
 * Two paramedics: one rides beside the bed, the other drives. They bring the stretcher, kneel at the
 * patient, lift together, strap them in, roll back, slide the bed in on its rails, and drive off.
 */
export class Rescue {
  readonly timeline: Timeline<RescueStep>;
  private pos = new THREE.Vector3();
  private yaw: number;
  private bed = BED_HIGH;
  private next = 1;
  private start: Patient;
  /** Towards the stretcher from the patient, in the patient's axes. */
  private side: 1 | -1;
  private seat: SeatMove;
  /** The other one gets out on the side of the kerb. */
  private seatA: SeatMove;
  private sideA: THREE.Vector3;
  /** Where the ambulance comes to stand; in the first picture it is still on its way. */
  private standsAt: { x: number; z: number };
  private walkB: CarWalk | null = null;
  private routes = new Map<Actor, [number, number][]>();
  private stepS = 0;
  private cover = 0;
  private guard: 1 | -1 = 1;
  private last = new Map<Actor, THREE.Vector3>();

  constructor(
    /** The one who stays with the patient, and the driver. */
    private medics: [Actor, Actor],
    private ward: Ward,
    private stretcher: Stretcher,
    private patient: Patient,
    private floor: Floor,
    /** False when the injured person can stand up again and does not ride along. */
    private takesPatient: boolean,
    /** From behind the ambulance to the patient's side. */
    private way: readonly { x: number; z: number }[],
    private alongside: boolean,
    private clear: (x: number, z: number) => boolean,
    /** For the screen: they kneel at the patient already, and what comes between is a cut. */
    private short = false
  ) {
    const { frame } = ward;
    this.start = { position: patient.position.clone(), yaw: patient.yaw };
    const beside = way[way.length - 1];
    this.side = (beside.x - patient.position.x) * Math.cos(patient.yaw) - (beside.z - patient.position.z) * Math.sin(patient.yaw) > 0 ? 1 : -1;
    this.yaw = frame.heading + Math.PI;
    this.seat = new SeatMove(frame, medics[1], frame.driverDoor, frame.driverSeat, ward.m);
    this.sideA = frame.driverSeat.clone().setX(-frame.driverSeat.x);
    this.seatA = new SeatMove(frame, medics[0], frame.rearDoor, this.sideA, -ward.m as 1 | -1);
    this.standsAt = { x: frame.model.root.position.x, z: frame.model.root.position.z };
    const far = way.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - way[i].x, p.z - way[i].z), 0);
    const takes = takesPatient ? 1 : 0;
    const [a, b] = medics;
    a.bowsForHands = b.bowsForHands = true;
    // Every step is still entered, most of them for no time at all
    const quick: Partial<Record<RescueStep, number>> = { come: 3, cabs: 2, open: 1.7, unload: 1.2, care: 1.7, grip: 0.7, lift: 1.4, carry: 0.8, lay: 1.2, strap: 1.2, raise: 0.5, load: 1.3, climb: 1.4, shut: 1.7 };
    this.timeline = new Timeline<RescueStep>(short ? STEPS.map((name) => ({ name, seconds: quick[name] ?? 0 })) : [
      { name: 'out', seconds: 9, until: () => this.stepS > 2.7 && (this.walkB?.arrived ?? false) },
      { name: 'unload', seconds: 1.7 },
      { name: 'roll', seconds: far / 1.2 + 9, until: () => this.next >= way.length },
      { name: 'lower', seconds: 0.65 },
      { name: 'round', seconds: 6, until: () => this.there(a) && this.there(b) },
      { name: 'care', seconds: 1.5 },
      { name: 'grip', seconds: 0.55 * takes },
      { name: 'lift', seconds: 1.1 * takes },
      { name: 'carry', seconds: 1 * takes },
      { name: 'lay', seconds: 1 * takes },
      { name: 'strap', seconds: 1.35 * takes },
      { name: 'raise', seconds: 4.5, until: () => this.there(a) && this.there(b) && this.bed > BED_HIGH - 0.02 },
      { name: 'back', seconds: far / 1.1 + 9, until: () => this.next < 0 && this.local(a)[0] * this.ward.m > 0.45 },
      { name: 'doors', seconds: 0 },
      { name: 'load', seconds: 2.2 },
      { name: 'climb', seconds: 2.4 },
      { name: 'shut', seconds: 2.3 },
      { name: 'cab', seconds: 9, until: () => this.walkB?.arrived ?? false },
      { name: 'enter', seconds: 1.9 },
    ], (name) => this.enter(name));
  }

  /** Counts the jumps in time, each of which needs a new picture. */
  cuts = 0;
  private atCab = false;

  /** How far to the left of its place the ambulance comes along. */
  aside = 0;

  /** How much of the way in the ambulance has behind it, from 0 to 1; it stands for a moment before the doors open. */
  get arrival(): number {
    const { timeline: t } = this;
    return t.is('come') || t.step === null ? Math.min(1, t.k / 0.84) : 1;
  }

  /** The part of the scene, each with a place of its own for the camera. */
  get phase(): 'come' | 'cabs' | 'rear' | 'arrive' | 'care' | 'back' | 'open' | 'doors' | 'cab' {
    const { timeline: t } = this;
    if (t.is('come') || t.step === null) return 'come';
    if (t.is('cabs')) return 'cabs';
    if (t.is('open') || (this.short && t.is('unload'))) return 'rear';
    if (t.is('out', 'unload')) return 'arrive';
    if (t.is('roll')) return this.cuts > 0 ? 'care' : 'arrive';
    if (t.is('back')) return this.cuts > 1 ? 'doors' : 'back';
    if (t.is('doors')) return 'open';
    if (t.is('load', 'climb', 'shut')) return 'doors';
    return t.is('cab', 'enter') ? 'cab' : 'care';
  }

  /** Who and what the picture of this part must show, and from which side. */
  frameOf(phase: Rescue['phase']): { people: { x: number; z: number; head: number; body: number; weight?: number }[]; from: number } {
    const { ward, start } = this;
    const heading = ward.frame.heading;
    const at = (p: THREE.Vector3, head: number, body: number, weight = 1) => ({ x: p.x, z: p.z, head, body, weight });
    if (phase === 'come') {
      // Over the hurt person towards the street where the ambulance comes to a stop
      const car = this.standsAt;
      const nose = this.nose(ward.frame.halfL * 0.6);
      return {
        people: [at(start.position, 0.4, 0.2), { x: car.x, z: car.z, head: 2.2, body: 1.1 }, { x: nose.x, z: nose.z, head: 1.7, body: 0.9, weight: 0.7 }],
        // From across the street, on the side where it does not pass: it comes from the distance into the picture
        from: heading - (Math.sign(this.aside) || ward.m) * 1.75,
      };
    }
    if (phase === 'cabs') {
      const z = this.seat.step[1];
      return { people: [at(this.g(ward.m * 1.5, z), 1.65, 0.9), at(this.g(-ward.m * 1.5, z), 1.65, 1.5, 0.45), at(this.g(0, ward.frame.halfL), 1.2, 0.8, 0.3)], from: heading + ward.m * 0.42 };
    }
    if (phase === 'care') {
      // From the side of the stretcher, a little from the feet: faces and hands, not backs
      return {
        people: [at(this.p(0, -0.5), 0.45, 0.2), at(this.p(0, 0.5), 0.4, 0.2, 0.6), at(this.p(-0.55, -0.46), 1.35, 0.8), at(this.p(-0.55, 0.46), 1.35, 0.8), at(this.p(1.15, 0.1), 0.6, 0.35, 0.7), at(this.p(0.3, 0), 1.7, 1.1, 0.5)],
        from: start.yaw + this.side * 0.95,
      };
    }
    if (phase === 'back') {
      const { way } = this;
      const p = way[way.length - 1];
      const q = way[Math.max(1, way.length - 2)];
      return { people: [at(this.p(0.3, 0), 1.6, 0.9), { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, head: 1.6, body: 0.9 }], from: Math.atan2(q.x - p.x, q.z - p.z) + this.side * 0.6 };
    }
    // Behind the open doors and slightly beside them, on the side where the driver works
    const { rear, m } = ward;
    if (phase === 'rear') return { people: [at(this.g(m * 0.8, rear - 0.6), 1.65, 1), at(this.g(-m * 0.8, rear - 0.6), 1.65, 1), at(this.g(0, rear - 1.1), 1.0, 0.6), at(this.g(0, rear + 0.3), 2.1, 0.8, 0.6)], from: heading + Math.PI - m * 0.42 };
    if (phase === 'open') return { people: [at(this.g(m * 0.35, rear - 0.75), 1.65, 1), at(this.g(-m * 0.35, rear - 0.75), 1.65, 1), at(this.g(0, rear + 0.7), 1.8, 1.1, 0.6)], from: heading + Math.PI - m * 0.55 };
    if (phase === 'cab') return { people: [at(this.g(m * 1.5, this.seat.step[1] - 1.6), 1.6, 0.9), at(this.g(m * 1.45, this.seat.step[1]), 1.6, 0.9)], from: heading + m * 2.3 };
    return { people: [at(this.g(-m * 0.45, rear - 0.6), 1.65, 0.9), at(this.g(m * 0.5, rear - 1.2), 1.65, 0.9), at(this.g(m * 0.2, rear - 0.35), 1.15, 0.8)], from: heading + Math.PI - m * 0.5 };
  }

  /** Walks that show nothing new are left out between two pictures. */
  private cut(): void {
    const { timeline: t, way, medics: [a, b] } = this;
    const last = way.length - 1;
    const stand = (m: Actor, p: THREE.Vector3, yaw: number) => {
      m.place(p.x, this.floor(p.x, p.z), p.z, yaw);
      this.last.delete(m);
    };
    if (t.is('roll') && this.cuts === 0 && this.stepS > 1.5) {
      this.cuts++;
      if (this.next < last) {
        // Without a straight stretch along the patient it would swing over them: then it stands there already
        const p = way[this.alongside ? last - 1 : last];
        this.pos.set(p.x, this.floor(p.x, p.z), p.z);
        this.next = last;
        this.yaw = this.start.yaw;
        stand(a, this.s(0, 0, -1.47, _v), this.yaw);
        stand(b, this.s(this.guard * 0.62, 0, 0.35, _v), this.yaw);
      }
    } else if (t.is('back') && this.cuts === 1 && this.stepS > 1.6) {
      this.cuts++;
      if (this.next > 0) {
        const p = way[1];
        this.pos.set(p.x, this.floor(p.x, p.z), p.z);
        this.next = 0;
        this.yaw = this.ward.frame.heading + Math.PI;
        stand(b, this.s(0, 0, 1.47, _v), this.ward.frame.heading);
        stand(a, this.s(this.ward.m * 0.62, 0, -0.35, _v), this.ward.frame.heading);
      }
    } else if (t.is('cab') && !this.atCab) {
      this.atCab = true;
      const { frame, m } = this.ward;
      stand(b, this.g(m * (frame.halfW + 0.62), this.seat.step[1] - 2.4, _v), frame.heading);
      this.walkB = new CarWalk(frame, b.position, this.seat.step, 1.5);
    }
  }

  /** Whether the patient is on the bed. */
  private get laden(): boolean {
    return this.takesPatient && this.timeline.past('lay');
  }

  /** A point `ahead` metres before the middle of the ambulance where it will stand. */
  private nose(ahead: number): { x: number; z: number } {
    const h = this.ward.frame.heading;
    return { x: this.standsAt.x + Math.sin(h) * ahead, z: this.standsAt.z + Math.cos(h) * ahead };
  }

  /** From the ambulance's axes to the ground. */
  private g(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const { x: ax, z: az } = this.ward.frame.model.root.position;
    const h = this.ward.frame.heading;
    out.set(ax + Math.cos(h) * x + Math.sin(h) * z, 0, az - Math.sin(h) * x + Math.cos(h) * z);
    return out.setY(this.floor(out.x, out.z));
  }

  /** From the patient's axes: `u` towards the stretcher, `v` towards the feet. */
  private p(u: number, v: number, out = new THREE.Vector3()): THREE.Vector3 {
    const { position: at, yaw } = this.start;
    const s = u * this.side;
    return out.set(at.x + Math.cos(yaw) * s + Math.sin(yaw) * v, 0, at.z - Math.sin(yaw) * s + Math.cos(yaw) * v);
  }

  /** From the stretcher's axes; `y` is above the bed. */
  private s(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.pos.x + Math.cos(this.yaw) * x + Math.sin(this.yaw) * z, this.pos.y + this.bed + y, this.pos.z - Math.sin(this.yaw) * x + Math.cos(this.yaw) * z);
  }

  private there(m: Actor): boolean {
    return (this.routes.get(m)?.length ?? 0) === 0;
  }

  /** In the patient's axes. */
  private uv(m: Actor): [number, number] {
    const { position: at, yaw } = this.start;
    const [dx, dz] = [m.position.x - at.x, m.position.z - at.z];
    return [(dx * Math.cos(yaw) - dz * Math.sin(yaw)) * this.side, dx * Math.sin(yaw) + dz * Math.cos(yaw)];
  }

  /** Puts everybody where a part of the short telling begins. */
  private stage(name: RescueStep): void {
    const { ward, way, start, stretcher, medics: [a, b] } = this;
    const { frame, m } = ward;
    const stand = (who: Actor, p: THREE.Vector3, yaw: number, clip: 'kneel' | 'idle' | 'sit') => {
      who.place(p.x, this.floor(p.x, p.z), p.z, yaw).play({ [clip]: 1 }, true);
      who.tilt.identity();
      this.last.delete(who);
    };
    if (name === 'open') {
      ward.swing(0);
      for (const door of [frame.driverDoor, frame.rearDoor]) frame.swing(door, 0);
      stand(b, this.g(-m * 0.1, ward.rear - 0.62), frame.heading, 'idle');
      stand(a, this.g(-m * 1.25, ward.rear - 1.25), frame.heading + m * 0.5, 'idle');
    } else if (name === 'care') {
      const p = way[way.length - 1];
      this.pos.set(p.x, this.floor(p.x, p.z), p.z);
      this.yaw = start.yaw;
      this.bed = BED_LOW;
      ward.swing(1);
      for (const door of [frame.driverDoor, frame.rearDoor]) frame.swing(door, 0);
      const across = start.yaw + this.side * (Math.PI / 2);
      stand(a, this.p(-AWAY, HEAD_V), across, 'idle');
      stand(b, this.p(-AWAY, HIPS_V), across, 'idle');
      stretcher.group.position.set(this.pos.x, this.pos.y + BED_LOW, this.pos.z);
    } else if (name === 'load') {
      ward.swing(1);
      this.pos.copy(this.g(0, ward.rear - 1.36));
      this.yaw = frame.heading + Math.PI;
      this.bed = BED_HIGH;
      stand(a, this.g(-m * 0.95, ward.rear - 1.5), frame.heading, 'idle');
      stand(b, this.g(m * 0.2, ward.rear - 2.8), frame.heading, 'idle');
    }
  }

  private enter(name: RescueStep): void {
    this.stepS = 0;
    if (this.short) return this.stage(name);
    const { ward, way, medics: [a, b] } = this;
    const { frame } = ward;
    if (name === 'unload') this.next = 1;
    if (name === 'roll') {
      const p = way[0];
      this.pos.set(p.x, this.floor(p.x, p.z), p.z);
      this.yaw = frame.heading + Math.PI;
      this.next = 1;
    }
    if (name === 'round') {
      // Round the patient's head and feet to the free side
      for (const [who, end] of [[a, -1], [b, 1]] as const) {
        const [u, v] = this.uv(who);
        const first: [number, number][] = Math.abs(v) < 1.45 ? [[Math.abs(u - 1.15) < 0.5 ? (u < 1.15 ? 0.57 : 1.75) : u, end * 1.5]] : [];
        this.routes.set(who, [...first, [0, end * 1.5], [-0.62, end * 1.15], [-0.47, end * 0.46]]);
      }
    }
    if (name === 'raise') {
      // The one at the head stays beside the bed, the other goes to its foot
      const nowA = this.uv(a)[0];
      this.routes.set(a, nowA < 0.2 ? [[0.52, -0.6]] : []);
      this.routes.set(b, [[Math.max(0.1, this.uv(b)[0]), 1.35], [1.15, 1.47]]);
    }
    if (name === 'back') this.next = way.length - 2;
    if (name === 'cab') this.walkB = new CarWalk(frame, b.position, this.seat.step, 1.5);
  }

  /** Moves the stretcher to a point; the yaw follows at the pace at which two people turn it. */
  private drive(to: { x: number; z: number }, speed: number, yaw: number, dt: number): boolean {
    const off = wrap(yaw - this.yaw);
    this.yaw += Math.sign(off) * Math.min(Math.abs(off), 1.6 * dt);
    const [dx, dz] = [to.x - this.pos.x, to.z - this.pos.z];
    const d = Math.hypot(dx, dz);
    const step = Math.min(d, speed * dt * Math.max(0, 1 - Math.abs(off) * 1.6));
    if (d > 1e-4) {
      this.pos.x += (dx / d) * step;
      this.pos.z += (dz / d) * step;
    }
    this.pos.y += (this.floor(this.pos.x, this.pos.z) - this.pos.y) * Math.min(1, dt * 9);
    return d - step < 0.03 && Math.abs(off) < 0.06;
  }

  /** Walks somebody to a point at most at a walking pace. Returns the distance left. */
  private walk(m: Actor, to: THREE.Vector3, dt: number, face: number | null, most = 1.9): number {
    const [dx, dz] = [to.x - m.position.x, to.z - m.position.z];
    const d = Math.hypot(dx, dz);
    const step = Math.min(d, most * dt);
    if (d > 1e-4) {
      m.position.x += (dx / d) * step;
      m.position.z += (dz / d) * step;
    }
    m.position.y += (this.floor(m.position.x, m.position.z) - m.position.y) * Math.min(1, dt * 12);
    if (face !== null) m.turnTo(face, dt, 7);
    else if (d > 0.08) m.turnTo(Math.atan2(dx, dz), dt, 9);
    m.tilt.identity();
    return d - step;
  }

  private follow(m: Actor, dt: number, face: number, pace = 2): boolean {
    const route = this.routes.get(m);
    if (!route?.length) return true;
    const last = route.length === 1;
    const left = this.walk(m, this.p(...route[0], _v), dt, last && this.near(m, route[0], 0.35) ? face : null, pace);
    if (left < (last ? 0.03 : 0.12)) route.shift();
    return route.length === 0;
  }

  private near(m: Actor, [u, v]: [number, number], r: number): boolean {
    const [a, b] = this.uv(m);
    return Math.hypot(a - u, b - v) < r;
  }

  /** `filming`: the player watches, so that walks may be cut short. */
  update(dt: number, filming = false): boolean {
    if (filming) this.cut();
    const { timeline: t, medics: [a, b], ward, patient, start, stretcher } = this;
    const { frame, m: hand } = ward;
    t.update(dt);
    this.stepS += dt;
    if (t.done) return true;
    const heading = frame.heading;
    for (const m of [a, b]) {
      m.reach('l', null).reach('r', null).lookAt(null).bend(0).palm('l', 0).palm('r', 0).speak(false).rise(null).seatLegs(0);
      m.rig.root.visible = true;
      m.rig.shadowDisc.visible = true;
    }
    const clips = new Map<Actor, 'kneel' | 'sit' | 'stand' | null>();
    /** Across the bed, away from the side where the patient lay. */
    const across = this.start.yaw + this.side * (Math.PI / 2);
    const inside = t.is('come', 'cabs', 'open', 'out') || this.timeline.past('back');

    // ---- The stretcher
    if (t.is('come', 'cabs', 'open', 'out')) ward.hold(stretcher);
    else if (t.is('unload', 'load') || this.timeline.past('load')) {
      const k = t.is('unload') ? t.ease : t.is('load') ? 1 - t.ease : 0;
      const z = THREE.MathUtils.lerp(ward.bedInside, ward.rear - 1.36, k);
      const y = THREE.MathUtils.lerp(ward.floor + 0.27, BED_HIGH, Math.max(0, k * 2 - 1));
      const x = hand * RAILS_X * (1 - Math.max(0, k * 4 - 3));
      if (k === 0) ward.hold(stretcher, z);
      else {
        const p = this.g(x, z, stretcher.group.position);
        const ground = p.y;
        p.y = Math.max(ground + BED_HIGH, frame.world(x, y, z, _w).y);
        stretcher.group.rotation.set(0, heading + Math.PI, 0);
        // Each pair of legs folds as it comes to the bumper
        const leg = (end: number) => {
          const at = z - end * 0.62;
          const out = smooth((ward.rear - 0.1 - at) / 0.4);
          return THREE.MathUtils.lerp(0.2, p.y - ground, out);
        };
        stretcher.stand(leg(-1), leg(1));
        this.pos.set(p.x, ground, p.z);
        this.yaw = heading + Math.PI;
        this.bed = p.y - ground;
      }
    } else {
      if (t.is('roll') && this.next < this.way.length) this.rollOut(dt);
      else if (t.is('back') && this.next >= 0) this.rollBack(dt);
      if (t.is('lower')) this.bed = THREE.MathUtils.lerp(BED_HIGH, BED_LOW, t.ease);
      if (t.is('raise') && this.there(a) && this.there(b)) this.bed = Math.min(BED_HIGH, this.bed + dt * 0.95);
      stretcher.group.position.set(this.pos.x, this.pos.y + this.bed, this.pos.z);
      stretcher.group.rotation.set(0, this.yaw, 0);
      stretcher.stand(this.bed, this.bed);
    }
    if (t.is('strap')) this.cover = t.k;
    stretcher.cover(this.takesPatient ? this.cover : 0);

    // ---- The two
    if (t.is('come')) this.rideIn(clips);
    else if (t.is('cabs')) this.leaveCabs(dt, clips);
    else if (t.is('open')) {
      this.openUp(dt);
      this.walk(a, this.g(-hand * 1.45, ward.rear - 1.35, _v), dt, heading + hand * 0.7);
      a.lookAt(this.g(0, ward.rear, _v).setY(1.2));
    } else if (t.is('out')) this.getOut(dt, clips);
    else if (t.is('unload', 'load')) {
      const feet = stretcher.group.position.clone();
      const z = -(Math.cos(heading) * (feet.z - frame.model.root.position.z) + Math.sin(heading) * (feet.x - frame.model.root.position.x));
      // At the foot of the bed, outside the bumper however far it is in
      this.walk(b, this.g(t.is('load') ? hand * RAILS_X * 0.8 : hand * 0.2, Math.min(-z - 1.42, ward.rear - 0.42), _v), dt, heading, 3.5);
      this.walk(a, this.g(-hand * 0.48, Math.min(-z + (t.is('load') ? 0.1 : -0.55), ward.rear - 0.5), _v), dt, heading + hand * 0.25);
      this.holdEnd(b, 1);
      b.bend(z < -ward.rear + 0.6 ? 0.42 : 0.12);
      this.holdSide(a, THREE.MathUtils.clamp(0.4, -0.8, 0.9));
    } else if (t.is('doors')) {
      this.openUp(dt);
      this.holdSide(a, -0.35);
      a.lookAt(_v.copy(patient.position).setY(patient.position.y + 0.2));
    } else if (t.is('roll', 'lower')) this.escort(a, -1, b, dt);
    else if (t.is('back')) this.escort(b, 1, a, dt);
    else if (t.is('round')) {
      for (const m of [a, b]) {
        this.follow(m, dt, across);
        if (this.there(m)) clips.set(m, 'kneel');
      }
    } else if (t.is('care', 'grip', 'lift', 'carry', 'lay', 'strap')) this.tend(dt, across, clips);
    else if (t.is('raise')) {
      this.follow(a, dt, this.yaw + Math.PI, 1.5);
      this.follow(b, dt, this.yaw + Math.PI, 2.1);
      if (this.there(a)) this.holdSide(a, -0.42);
      if (this.there(b)) this.holdSide(b, this.short ? HIPS_V : 0.9);
      for (const m of [a, b]) if (this.there(m)) m.bend(0.55 * (1 - (this.bed - BED_LOW) / (BED_HIGH - BED_LOW)));
    } else {
      this.climbIn(dt, clips);
      this.closeUp(dt, clips);
    }

    // ---- The patient
    if (this.takesPatient) {
      patient.straight = t.is('lay') ? smooth((t.k - 0.3) / 0.6) : this.laden ? 1 : 0;
      patient.limp = this.side;
      // An arm under the knees lifts them first
      patient.held = t.is('grip') ? 0.4 * smooth((t.k - 0.35) / 0.65) : t.is('lift') ? 0.4 + 0.6 * smooth(t.k / 0.5) : t.is('carry') ? 1 : t.is('lay') ? 1 - smooth((t.k - 0.25) / 0.5) : 0;
      const lies = (out: THREE.Vector3) => this.s(0, -0.07, 0.03, out);
      if (this.laden) {
        if (inside) {
          stretcher.group.updateWorldMatrix(true, false);
          stretcher.group.localToWorld(patient.position.set(0, -0.07, 0.03));
        } else lies(patient.position);
        patient.yaw = stretcher.group.rotation.y;
      } else if (t.is('lift', 'carry', 'lay')) {
        const over = lies(_w).clone();
        const at = this.liftAt;
        const p = this.p(at.u, 0, _v);
        // Over the bed before it goes down, and then onto its very middle
        const k = t.is('lay') ? smooth(t.k / 0.55) : 0;
        patient.position.x = THREE.MathUtils.lerp(p.x, over.x, k);
        patient.position.z = THREE.MathUtils.lerp(p.z, over.z, k);
        patient.position.y = t.is('lay') ? THREE.MathUtils.lerp(start.position.y + (this.heldY || HELD_Y), over.y, smooth((t.k - 0.18) / 0.6)) : start.position.y + at.y;
        patient.yaw = start.yaw + wrap(this.yaw - start.yaw) * k;
      }
    }

    // ---- The bag: in the hand on foot, on the ground while they work, at the patient's feet on the way back
    const { bag } = stretcher;
    if (bag.parent !== stretcher.group.parent && stretcher.group.parent) stretcher.group.parent.add(bag);
    if (t.is('care', 'grip', 'lift', 'carry', 'lay', 'strap')) {
      const p = this.p(-0.75, 1.05, _v);
      bag.position.set(p.x, this.floor(p.x, p.z), p.z);
      bag.rotation.set(0, across, 0);
    } else if (!t.is('round')) {
      stretcher.group.updateWorldMatrix(true, false);
      stretcher.group.localToWorld(bag.position.set(0, this.laden ? 0.02 : 0.0, this.laden ? 0.86 : 0.5));
      bag.rotation.set(0, stretcher.group.rotation.y, 0);
    }

    for (const m of [a, b]) {
      const was = this.last.get(m) ?? m.position.clone();
      const moved = Math.hypot(m.position.x - was.x, m.position.z - was.z) / Math.max(1e-3, dt);
      this.last.set(m, was.copy(m.position));
      const clip = clips.get(m);
      if (clip !== null) {
        const w = clip ? 0 : Math.min(1, moved / 0.7);
        m.play(clip === 'stand' ? { idle: 1 } : clip ? { [clip]: 1 } : { walk: w, idle: 1 - w }, clip === 'stand' && this.stepS < 0.001);
      }
      m.update(dt, Math.min(2.6, moved));
    }
    if (t.is('round')) {
      b.hand('r', bag.position);
      bag.position.y -= 0.26;
      bag.rotation.set(0, b.yaw + Math.PI / 2, 0);
    }
    return t.done;
  }

  private rollOut(dt: number): void {
    const { way } = this;
    const last = way.length - 1;
    const to = way[this.next];
    const from = way[this.next - 1];
    const dir = Math.atan2(to.x - from.x, to.z - from.z);
    const final = this.next === last && this.alongside;
    const yaw = this.next === 1 ? this.ward.frame.heading + Math.PI : final ? this.start.yaw : dir;
    const near = Math.hypot(to.x - this.pos.x, to.z - this.pos.z);
    const pass = this.next !== 1 && this.next < last - 1 && near < 0.3;
    // Turned before it goes alongside, and before it leaves the place behind the doors
    if (this.drive(to, near < 0.8 && this.next === last ? 1 : 2, !this.alongside && this.next === last && near < 1.5 ? this.start.yaw : yaw, dt) || pass) this.next++;
  }

  private rollBack(dt: number): void {
    const { way } = this;
    const to = way[this.next];
    const from = way[this.next + 1];
    const { heading } = this.ward.frame;
    // Head first, as the patient goes into the ambulance
    const dir = Math.atan2(from.x - to.x, from.z - to.z);
    const fixed = this.next === 0 ? heading + Math.PI : this.next === way.length - 2 && this.alongside ? this.start.yaw : null;
    const near = Math.hypot(to.x - this.pos.x, to.z - this.pos.z);
    const pass = this.next > 1 && near < 0.3 && !(this.next === way.length - 2 && this.alongside);
    // Nobody changes sides any more once the bed is at the doors
    if (this.next === 0 && near > 0.9 && this.local(this.medics[0])[0] * this.ward.m < 0.4) {
      this.drive(this.pos, 0, fixed ?? dir, dt);
      return;
    }
    if (this.drive(to, this.next === 0 ? 1 : 1.75, fixed ?? dir, dt) || pass) this.next--;
  }

  /** One pushes at the end `end`, the other walks beside the bed with a hand on the rail. */
  private escort(push: Actor, end: 1 | -1, side: Actor, dt: number): void {
    const ahead = this.yaw + (end > 0 ? Math.PI : 0);
    // To the end of the bed round its corner, not across it
    const [px, pz] = this.local(push);
    const round = pz * end < 1.35 && Math.abs(px) > 0.05;
    this.walk(push, round ? this.s(Math.sign(px) * 0.64, 0, end * 1.5, _v) : this.s(0, 0, end * 1.47, _v), dt, ahead, 2.6);
    if (!round) this.holdEnd(push, end);
    const z = -end * 0.35;
    const room = (g: number) => {
      const p = this.s(g * 0.62, 0, z, _w);
      return this.clear(p.x, p.z);
    };
    // At the doors on the side where the bench is
    const doors = this.way[1];
    const docking = this.next <= 1 && (this.next <= 0 || Math.hypot(doors.x - this.pos.x, doors.z - this.pos.z) < 1.25);
    if (docking) this.guard = this.ward.m;
    // On the way back the side that will be needed at the doors is taken as soon as there is room
    else if (this.timeline.is('back') && room(this.ward.m)) this.guard = this.ward.m;
    else if (!room(this.guard) && room(-this.guard)) this.guard = -this.guard as 1 | -1;
    // Changing sides goes round the front end, never through the bed
    const local = this.local(side);
    const wrong = Math.sign(local[0]) !== this.guard && Math.abs(local[0]) > 0.05;
    // No room on either side: ahead of the bed
    const narrow = !docking && !room(this.guard) && !room(-this.guard) && !this.timeline.is('lower');
    const at = narrow ? (Math.abs(local[1]) < 1.35 && Math.abs(local[0]) > 0.3 ? this.s(Math.sign(local[0]) * 0.55, 0, -end * 1.5, _v) : this.s(0, 0, -end * 1.5, _v)) : wrong && Math.abs(local[1]) < 1.35 ? this.s(Math.sign(local[0]) * 0.64, 0, -end * 1.5, _v) : this.guard * local[0] < 0.5 && Math.abs(local[1]) >= 1.3 ? this.s(this.guard * 0.66, 0, Math.sign(local[1]) * 1.5, _v) : this.s(this.guard * 0.62, 0, z, _v);
    this.walk(side, at, dt, ahead, 2.6);
    if (!wrong && !narrow) this.holdSide(side, z - end * 0.12);
    // Two people need the room of two
    const [ox, oz] = [side.position.x - push.position.x, side.position.z - push.position.z];
    const apart = Math.hypot(ox, oz);
    if (apart < 0.62 && apart > 1e-3) {
      side.position.x += (ox / apart) * (0.62 - apart);
      side.position.z += (oz / apart) * (0.62 - apart);
    }
    for (const m of [push, side]) {
      this.keepOff(m);
      const [bx, bz] = this.local(m);
      if (Math.abs(bx) < 0.52 && Math.abs(bz) < 1.2) {
        const p = this.s((Math.sign(bx) || 1) * 0.52, 0, bz, _v);
        m.position.x = p.x;
        m.position.z = p.z;
      }
    }
    if (this.timeline.is('lower')) for (const m of [push, side]) m.bend(0.5 * this.timeline.ease);
    if (this.laden) side.lookAt(this.s(0, 0.2, -0.7, _v));
  }

  /** Nobody brushes through a corner of the ambulance on the way. */
  private keepOff(m: Actor): void {
    const { frame } = this.ward;
    const at = frame.model.root.position;
    const h = frame.heading;
    const [dx, dz] = [m.position.x - at.x, m.position.z - at.z];
    const [x, z] = [dx * Math.cos(h) - dz * Math.sin(h), dx * Math.sin(h) + dz * Math.cos(h)];
    const [w, l] = [frame.halfW + 0.47 - Math.abs(x), frame.halfL + 0.3 - Math.abs(z)];
    if (w <= 0 || l <= 0) return;
    const p = w < l ? this.g((Math.sign(x) || 1) * (frame.halfW + 0.47), z, _v) : this.g(x, (Math.sign(z) || 1) * (frame.halfL + 0.3), _v);
    m.position.x = p.x;
    m.position.z = p.z;
  }

  private local(m: Actor): [number, number] {
    const [dx, dz] = [m.position.x - this.pos.x, m.position.z - this.pos.z];
    return [dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw), dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)];
  }

  private holdEnd(m: Actor, end: number): void {
    const g = this.stretcher.group;
    g.updateWorldMatrix(true, false);
    // Once it has rolled in out of reach the hands let go
    if (Math.hypot(g.localToWorld(_w.set(0, 0, end * 1.09)).x - m.position.x, _w.z - m.position.z) > 0.62) return;
    // Facing the bed from its foot, the left hand is on the other side than from its head
    for (const s of ['l', 'r'] as const) m.reach(s, g.localToWorld(_w.set((s === 'l' ? 1 : -1) * -end * 0.2, -0.07, end * 1.09)), 12, true);
  }

  private holdSide(m: Actor, z: number): void {
    const g = this.stretcher.group;
    g.updateWorldMatrix(true, false);
    const at = g.worldToLocal(_w.copy(m.position));
    const side = Math.sign(at.x) || 1;
    const p = g.localToWorld(_w.set(side * 0.31, -0.05, z));
    const [dx, dz] = [p.x - m.position.x, p.z - m.position.z];
    // The hand that is nearer
    const left = dx * Math.cos(m.yaw) - dz * Math.sin(m.yaw) > 0;
    m.reach(left ? 'l' : 'r', p, 12, true);
  }

  private heldY = 0;
  /** Mean height of the four shoulders over the ground on which the patient lay. */
  private get shoulders(): number {
    let sum = 0;
    for (const m of this.medics) for (const s of ['arm_l', 'arm_r']) sum += m.bone(s)?.getWorldPosition(_v).y ?? 1.4;
    return sum / 4 - this.start.position.y;
  }

  /** How high the patient is in their arms, how far they have got up, and where across the ground both are. */
  private get liftAt(): { y: number; rise: number; u: number; m: number } {
    const { timeline: t } = this;
    if (t.is('care', 'grip')) return { y: 0, rise: 0, u: 0, m: -AWAY };
    if (t.is('lift')) {
      // The back straightens first and brings the patient to their chests, then the legs push up
      const plan = 0.3 * smooth(t.k / 0.5) + (HELD_Y - 0.3) * smooth((t.k - 0.26) / 0.74);
      // They hold no higher and no lower than arms are long: a forearm lies level at the height of the elbow
      const arms = this.shoulders - 0.33;
      const y = Math.max(this.heldY > 0 && t.k > 0.5 ? this.heldY : 0, THREE.MathUtils.lerp(plan, Math.max(0, arms), smooth((t.k - 0.1) / 0.45)));
      this.heldY = y;
      return { y, rise: smooth((t.k - 0.24) / 0.76), u: 0, m: THREE.MathUtils.lerp(-AWAY, -HELD_U, smooth(t.k)) };
    }
    const stand = BED_U - AT_BED;
    const go = t.is('carry') ? smooth(t.k) : 1;
    const m = THREE.MathUtils.lerp(-HELD_U, stand, go);
    return { y: this.heldY || HELD_Y, rise: 1, u: m + HELD_U, m };
  }

  /** Height over `patient.position` at which an arm lies right under the body, `v` metres towards the feet. */
  private under(v: number): number {
    const line = this.patient.body;
    if (!line || line.length < 2) return 0;
    let i = 0;
    while (i < line.length - 2 && line[i + 1].v < v) i++;
    const [a, b] = [line[i], line[i + 1]];
    const k = THREE.MathUtils.clamp((v - a.v) / Math.max(0.01, b.v - a.v), 0, 1);
    // Half the thickness of a chest, and of a thigh, and of the arm itself
    return a.y + (b.y - a.y) * k - THREE.MathUtils.lerp(0.105, 0.065, smooth((v - 0.02) / 0.2)) - 0.025;
  }

  /** First care, arms under the patient, up together, a few steps, down on the bed, and the straps. */
  private tend(dt: number, across: number, clips: Map<Actor, 'kneel' | 'sit' | 'stand' | null>): void {
    const { timeline: t, medics: [a, b], patient, liftAt: at } = this;
    const left = -this.side;
    // Knees and back give way as the patient goes down on the bed, and straighten again
    const low = t.is('lay') ? smooth((t.k - 0.1) / 0.55) * (1 - smooth((t.k - 0.82) / 0.18) * 0.5) : t.is('strap') ? 0.5 - 0.2 * t.ease : 0;
    for (const [m, end] of [[a, -1], [b, 1]] as const) {
      // Along the blanket while he draws it up
      const v0 = end < 0 ? HEAD_V : t.is('strap') ? HIPS_V + 0.3 * (1 - smooth(t.k * 1.2)) * smooth(t.k * 6) : HIPS_V;
      this.walk(m, this.p(at.m, v0, _v), dt, across, 2.4);
      const walks = t.is('carry') && t.k > 0.08 && t.k < 0.92;
      if (!walks) {
        m.rise(at.rise, low * 0.8);
        clips.set(m, 'stand');
      }
      const touch = (s: Side, u: number, v: number, y: number, rate = 14) => m.reach(s, this.p(u, v, _w).setY(y), rate, true);
      const near: Side = left > 0 ? 'r' : 'l';
      const far: Side = near === 'l' ? 'r' : 'l';
      const y = patient.position.y;
      const head = this.p(at.u, -0.74, _v).setY(y + 0.2).clone();
      if (t.is('care')) {
        m.lookAt(head).bend(0.95);
        if (end < 0) {
          // A hand on the shoulder, and a word
          touch(near, -0.17, -0.5, y + 0.2);
          m.reach(far, this.p(-0.36, -0.2, _w).setY(y + 0.42 + Math.sin(t.k * 11) * 0.03), 9).palm(far, 0.7);
          m.speak(t.k > 0.15 && t.k < 0.85);
        } else {
          touch(near, -0.13, 0.0, y + 0.27 + Math.sin(t.k * 9) * 0.008);
          touch(far, -0.2, 0.2, y + 0.3);
        }
        continue;
      }
      if (t.is('strap')) {
        // One draws the blanket up, the other closes the straps
        const go = end > 0 ? THREE.MathUtils.lerp(0.66, 0.12, smooth(t.k * 1.3)) : THREE.MathUtils.lerp(-0.3, -0.18, t.ease);
        touch(near, BED_U - 0.2, go - 0.1, y + 0.23);
        touch(far, BED_U - 0.2, go + 0.12, y + 0.23);
        m.bend(0.5).lookAt(this.p(BED_U, go, _v).setY(y + 0.2));
        continue;
      }
      // Under shoulders and back, under hips and knees: from the side, and out again the same way
      const under = t.is('grip') ? smooth(t.k * 1.15) : t.is('lay') ? 1 - smooth((t.k - 0.6) / 0.25) : 1;
      // From the ground only the hands get under; the higher they are, the further the arms lie under the body
      const deep = t.is('grip') ? -0.13 : t.is('lift') ? THREE.MathUtils.lerp(-0.13, 0.03, smooth((t.k - 0.35) / 0.55)) : t.is('lay') ? THREE.MathUtils.lerp(0.03, -0.15, smooth((t.k - 0.15) / 0.4)) : 0.03;
      const u = THREE.MathUtils.lerp(-0.3, deep, under) + (t.is('lay') ? THREE.MathUtils.lerp(at.u, BED_U, smooth(t.k / 0.55)) : at.u);
      const held = patient.held ?? 0;
      const [p0, p1] = end < 0 ? [[-0.44, this.under(-0.44)], [-0.22, this.under(-0.22)]] : [[0.02, this.under(0.02)], [0.24, this.under(0.24)]];
      const ground = t.is('grip') ? 0.05 : t.is('lift') ? 0.05 * (1 - smooth(t.k * 3)) : t.is('lay') ? 0.05 * smooth((t.k - 0.4) / 0.35) : 0;
      touch(near, u, p0[0], y + p0[1] + ground);
      // Under the knees only once they are up
      touch(far, end > 0 && held < 1 && !t.is('carry') ? u - 0.12 * (1 - held) : u, p1[0], y + p1[1] + ground);
      m.palm('l', 1).palm('r', 1);
      const nod = t.is('grip') ? Math.sin(smooth((t.k - 0.45) / 0.5) * Math.PI) * 0.12 : 0;
      m.bend((t.is('lift') ? THREE.MathUtils.lerp(0.95, -0.06, smooth(t.k / 0.7)) : t.is('grip') ? THREE.MathUtils.lerp(0.75, 0.95, t.ease) : -0.06 + low * 1.15) + nod);
      if (t.is('grip')) m.lookAt((end < 0 ? b : a).bone('head')?.getWorldPosition(_v) ?? null);
      else m.lookAt(head);
      if (end < 0 && t.is('grip')) m.speak(true);
    }
  }

  /** On the way: one drives, the other sits beside; both look at the road and then at who lies there. */
  private rideIn(clips: Map<Actor, 'kneel' | 'sit' | 'stand' | null>): void {
    const { ward: { frame }, medics: [a, b] } = this;
    for (const [who, at] of [[a, this.sideA], [b, frame.driverSeat]] as const) {
      frame.seat(who, at);
      who.play({ sit: 1 }, this.stepS < 0.1).lookAt(this.timeline.k > 0.6 ? _v.copy(this.start.position).setY(0.4) : null);
      who.rig.shadowDisc.visible = false;
      clips.set(who, null);
    }
    const pivot = frame.model.steeringWheelPivot;
    if (!pivot) return;
    pivot.updateWorldMatrix(true, false);
    for (const s of ['l', 'r'] as const) b.reach(s, pivot.localToWorld(_w.set(s === 'l' ? 0.17 : -0.17, 0.03, -0.02)), 14);
  }

  /** Both front doors open, and both are out and on their way to the rear. */
  private leaveCabs(dt: number, clips: Map<Actor, 'kneel' | 'sit' | 'stand' | null>): void {
    const { ward, medics: [a, b], floor } = this;
    const { frame, m } = ward;
    for (const [who, seat, door, s, late] of [[b, this.seat, frame.driverDoor, m, 0], [a, this.seatA, frame.rearDoor, -m, 0.12]] as const) {
      const at = this.stepS - late;
      frame.swing(door, smooth(at / 0.5));
      if (at < 1.35) clips.set(who, null);
      if (at < 0.4) {
        seat.legs(0);
        // A push, and the door swings on by itself: held all the way it would pull the arm out of reach
        const hand = s > 0 ? 'l' : 'r';
        if (door && at < 0.2) who.reach(hand, frame.inside(door, _w), 16, true);
        else who.reach(hand, null);
      } else if (at < 0.85) seat.legs(smooth((at - 0.4) / 0.45));
      else if (at < 1.35) seat.rise(smooth((at - 0.85) / 0.5), dt, floor);
      else {
        // Round the open door, not through it
        const out = frame.halfW + 0.95;
        const z = this.local2(who);
        this.walk(who, this.g(s * out, z > seat.step[1] - 0.5 && Math.abs(z - seat.step[1]) < 0.2 ? z - 0.3 : ward.rear, _v), dt, null, 2.6);
      }
    }
  }

  /** Along the ambulance: how far before its middle somebody stands. */
  private local2(who: Actor): number {
    const p = this.ward.frame.model.root.position;
    const h = this.ward.frame.heading;
    return (who.position.x - p.x) * Math.sin(h) + (who.position.z - p.z) * Math.cos(h);
  }

  /** At first: she opens the rear doors from inside and steps down, he comes round from the cab. */
  private getOut(dt: number, clips: Map<Actor, 'kneel' | 'sit' | 'stand' | null>): void {
    const { medics: [a, b], ward, seat, stepS: s } = this;
    const { frame, m } = ward;
    const door = frame.driverDoor;
    // The driver
    clips.set(b, null);
    if (s < 0.45) {
      seat.legs(0);
      frame.swing(door, smooth(s / 0.45));
      if (door) b.reach(m > 0 ? 'l' : 'r', frame.handleAt(door, _w));
    } else if (s < 0.95) {
      frame.swing(door, 1);
      seat.legs(smooth((s - 0.45) / 0.5));
    } else if (s < 1.55) seat.rise(smooth((s - 0.95) / 0.6), dt, this.floor);
    else {
      this.walkB ??= new CarWalk(frame, b.position, [m * 0.4, ward.rear - 1.5], 1.9);
      this.walkB.update(dt, frame, b, this.floor);
      frame.swing(door, 1 - Math.min(1, (s - 1.55) / 0.6));
      clips.delete(b);
    }
    // The other one
    const [bx, bz] = ward.bench;
    const aisle = -m * 0.42;
    const sill = ward.rear + 0.42;
    ward.swing(smooth((s - 0.75) / 0.8));
    if (s < 0.3) {
      ward.sit(a);
      clips.set(a, null);
      return;
    }
    if (s < 1.75) {
      const k = smooth((s - 0.3) / 0.55);
      const z = THREE.MathUtils.lerp(bz, sill, smooth((s - 0.55) / 0.75));
      this.inside(a, THREE.MathUtils.lerp(bx, aisle, k), z, Math.PI);
      a.bend(0.55);
      // Out of the seat: the legs are not yet under her
      a.position.y += 0.14 * (1 - smooth((s - 0.3) / 0.5));
      const [ex, ez] = ward.edge(-m, Math.min(1, ward.open));
      if (s > 0.8 && ward.open < 0.6) a.reach(m > 0 ? 'r' : 'l', frame.world(ex, 1.35, ez, _w));
      return;
    }
    this.sill(a, 1 - smooth((s - 1.75) / 0.85), aisle, sill, Math.PI);
  }

  /** On the floor of the ambulance. */
  private inside(who: Actor, x: number, z: number, turn: number): void {
    const p = this.ward.frame.world(x, this.ward.floor, z, _w);
    who.position.copy(p);
    who.yaw = this.ward.frame.heading + turn;
    who.tilt.identity();
    who.rig.shadowDisc.visible = false;
  }

  /** Over the step at the rear: 0 on the ground, 1 on the floor inside. */
  private sill(who: Actor, k: number, x: number, z: number, turn: number): void {
    const { ward } = this;
    const out = ward.rear - 0.55;
    const at = THREE.MathUtils.lerp(out, z, k);
    const low = this.g(x, at, _v).y;
    const high = ward.frame.world(x, ward.floor, at, _w).y;
    // Up while still outside, so that no leg passes through the bumper
    const y = THREE.MathUtils.lerp(low, high, smooth(k / 0.32));
    const p = this.g(x, at, _v);
    who.position.set(p.x, y, p.z);
    who.yaw = ward.frame.heading + turn;
    who.tilt.identity();
    // One leg after the other gives way and pushes: nobody floats up
    who.bend(0.75 * smooth(k * 1.6));
    who.reach(x > 0 ? 'l' : 'r', null);
  }

  /** She climbs in after the bed and sits down beside it. */
  private climbIn(dt: number, clips: Map<Actor, 'kneel' | 'sit' | 'stand' | null>): void {
    const { timeline: t, medics: [a], ward } = this;
    const { m } = ward;
    if (!t.is('climb')) {
      ward.sit(a);
      clips.set(a, null);
      if (this.takesPatient) a.lookAt(_v.copy(this.patient.position).setY(this.patient.position.y + 0.15));
      return;
    }
    const aisle = -m * 0.42;
    const [bx, bz] = ward.bench;
    const inZ = ward.rear + 0.5;
    if (t.k < 0.18) {
      this.walk(a, this.g(aisle, ward.rear - 0.55, _v), dt, ward.frame.heading);
      return;
    }
    if (t.k < 0.55) {
      this.sill(a, smooth((t.k - 0.18) / 0.37), aisle, inZ, 0);
      return;
    }
    if (t.k < 0.85) {
      this.inside(a, aisle, THREE.MathUtils.lerp(inZ, bz, smooth((t.k - 0.55) / 0.3)), 0);
      a.bend(0.85);
      return;
    }
    const k = smooth((t.k - 0.85) / 0.15);
    ward.sit(a);
    const p = ward.frame.world(THREE.MathUtils.lerp(aisle, bx, k), ward.floor + 0.1 * k, bz, _w);
    a.position.copy(p);
    a.yaw = ward.frame.heading + m * (Math.PI / 2) * k;
    a.play({ sit: k, idle: 1 - k }).bend(0.5 * (1 - k));
    clips.set(a, null);
  }

  /** He opens one rear door after the other: a hand on its edge, stepping back as it comes. */
  private openUp(dt: number): void {
    const { timeline: t, medics: [, b], ward } = this;
    const { m } = ward;
    const k1 = smooth((t.k - 0.12) / 0.34);
    const k2 = smooth((t.k - 0.6) / 0.36);
    // First the leaf away from the driver's side, then the one on it
    ward.swing(m > 0 ? k2 : k1, m > 0 ? k1 : k2);
    this.atEdge(b, t.k < 0.5 ? -m : m, t.k < 0.5 ? k1 : k2, dt);
  }

  /** Beside the free edge of a rear door that is `k` open, with a hand on it. */
  private atEdge(who: Actor, s: number, k: number, dt: number): void {
    const { ward } = this;
    const { frame } = ward;
    const [ex, ez] = ward.edge(s, k);
    const at = this.g(ex - s * 0.12, Math.min(ez - 0.42, ward.rear - 0.5), _v);
    this.walk(who, at, dt, frame.heading + s * 0.35 * k, 4.5);
    const hand = frame.world(ex, 1.25, ez - 0.035, _w);
    if (Math.hypot(hand.x - who.position.x, hand.z - who.position.z) < 0.72) who.reach(s > 0 ? 'l' : 'r', hand, 18, true).lookAt(hand);
  }

  /** He shuts one rear door after the other by its edge, walks round to the cab and gets in. */
  private closeUp(dt: number, clips: Map<Actor, 'kneel' | 'sit' | 'stand' | null>): void {
    const { timeline: t, medics: [, b], ward, seat } = this;
    const { frame, m } = ward;
    const h = frame.heading;
    if (t.is('climb')) {
      this.walk(b, this.g(m * 1.42, ward.rear - 1.05, _v), dt, h - m * 0.7);
      return;
    }
    if (t.is('shut')) {
      // First the door on his side, then the other
      const k1 = 1 - smooth((t.k - 0.06) / 0.36);
      const k2 = 1 - smooth((t.k - 0.58) / 0.36);
      ward.swing(m > 0 ? k1 : k2, m > 0 ? k2 : k1);
      const first = t.k < 0.46;
      const s = first ? m : -m;
      this.atEdge(b, s, first ? k1 : k2, dt);
      return;
    }
    ward.swing(0);
    const door = frame.driverDoor;
    if (t.is('cab')) {
      this.walkB?.update(dt, frame, b, this.floor);
      const p = this.g(...seat.step as [number, number], _v);
      const left = Math.hypot(p.x - b.position.x, p.z - b.position.z);
      frame.swing(door, Math.max(0, Math.min(1, 1.5 - left)));
      if (left < 1.1 && door) b.reach(m > 0 ? 'l' : 'r', frame.handleAt(door, _w));
      return;
    }
    clips.set(b, null);
    if (t.k < 0.4) {
      frame.swing(door, 1);
      seat.rise(1 - smooth(t.k / 0.4), dt, this.floor);
    } else if (t.k < 0.7) seat.legs(1 - smooth((t.k - 0.4) / 0.3));
    else {
      seat.legs(0);
      frame.swing(door, 1 - smooth((t.k - 0.7) / 0.28));
      if (door && t.k < 0.95) b.reach(m > 0 ? 'l' : 'r', frame.handleAt(door, _w));
    }
  }
}
