import * as THREE from 'three';
import type { Actor } from '../../3d/actor';
import { CarFrame, CarWalk } from './carFrame';
import { toBox } from './ground';
import { Timeline } from './timeline';

export type Floor = (x: number, z: number) => number;
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const mix = THREE.MathUtils.lerp;

type BoardStep = 'walk' | 'reach' | 'open' | 'enter' | 'sit' | 'swing' | 'close';

/** The passenger walks to the rear door, opens it, sits down, brings the legs in and shuts it. */
export class BoardingScene {
  readonly timeline: Timeline<BoardStep>;
  private walk: CarWalk | null = null;
  private side: 1 | -1;
  private near: 'l' | 'r';

  constructor(private car: CarFrame, private actor: Actor, private floor: Floor) {
    this.side = car.kerb;
    // The hand on the side of the hinge reaches for the handle
    this.near = this.side < 0 ? 'r' : 'l';
    const slow = car.rearDoor ? 1 : 0.4;
    this.timeline = new Timeline<BoardStep>([
      { name: 'walk', seconds: 2.2, until: () => this.walk?.arrived ?? false },
      { name: 'reach', seconds: 0.2 * slow },
      { name: 'open', seconds: 0.35 * slow },
      { name: 'enter', seconds: 0.35 },
      { name: 'sit', seconds: 0.4 },
      { name: 'swing', seconds: 0.3 },
      { name: 'close', seconds: car.rearDoor ? 0.3 : 0.01 },
    ]);
    actor.reach('l', null).reach('r', null).lookAt(null);
  }

  /** Whoever waits a little further off hurries. */
  private pace(): number {
    const [x, z] = this.waitAt;
    const p = this.car.local(this.actor.position, new THREE.Vector3());
    return THREE.MathUtils.clamp((Math.hypot(p.x - x, p.z - z) * 1.25) / 1.5, 1.8, 4.5);
  }

  /** Beside the rear edge of the door, clear of its swing. */
  private get waitAt(): [number, number] {
    const { car, side } = this;
    return [side * (car.halfW + 0.43), (car.rearDoor?.rear ?? car.rearSeat.z) - 0.02];
  }

  /** Where the sill is crossed. */
  private get stepAt(): [number, number] {
    const { car, side } = this;
    return [side * (car.halfW + 0.3), car.rearDoor ? mix(car.rearDoor.rear, car.rearDoor.front, 0.45) : car.rearSeat.z + 0.32];
  }

  update(dt: number): boolean {
    const { car, actor, side, timeline: t, near, floor } = this;
    t.update(dt);
    const door = car.rearDoor;
    const inward = car.heading - side * (Math.PI / 2);
    let stride = 0;
    if (t.is('walk')) {
      this.walk ??= new CarWalk(car, actor.position, this.waitAt, this.pace());
      stride = this.walk.update(dt, car, actor, floor);
      actor.play({ walk: 1 });
      car.swing(door, 0);
    } else if (t.is('reach', 'open')) {
      const [x, z] = this.waitAt;
      // Steps back a little to let the door swing past
      const back = t.is('open') ? t.ease * 0.16 : 0;
      car.stand(actor, x + side * back, z - back * 0.6, inward + side * 0.25, dt, floor);
      actor.play({ idle: 1 });
      const open = t.is('open') ? t.ease : 0;
      car.swing(door, open);
      if (door && (t.is('reach') || t.k < 0.8)) actor.reach(near, car.handleAt(door, _v)).lookAt(_v);
      else actor.reach(near, null).lookAt(null);
    } else if (t.is('enter')) {
      car.swing(door, 1);
      actor.reach(near, null).lookAt(null);
      const [ax, az] = this.waitAt;
      const [bx, bz] = this.stepAt;
      const k = t.ease;
      // Turns the back to the seat on the way
      const yaw = k < 0.35 ? Math.atan2(bx - ax, bz - az) + car.heading : car.heading + side * (Math.PI / 2) - side * 0.35;
      car.stand(actor, mix(ax + side * 0.16, bx, k), mix(az - 0.1, bz, k), yaw, dt, floor);
      actor.play(k < 0.85 ? { walk: 1 } : { idle: 1 });
      stride = 1.3;
    } else if (t.is('sit')) {
      // Lowers onto the edge of the seat, facing the pavement
      const [bx, bz] = this.stepAt;
      const k = t.ease;
      const seat = car.rearSeat;
      const edge = side * Math.max(Math.abs(seat.x) + 0.1, car.halfW - 0.42);
      const y0 = floor(actor.position.x, actor.position.z);
      const p = car.world(mix(bx, edge, k), seat.y, mix(bz, seat.z + 0.1, k), _v);
      actor.position.set(p.x, mix(y0, p.y, k), p.z);
      actor.turnTo(car.heading + side * (Math.PI / 2 - 0.35), dt);
      actor.tilt.identity();
      actor.play({ sit: k > 0.12 ? 1 : 0, idle: k > 0.12 ? 0 : 1 }).bend(0.45 * Math.sin(k * Math.PI));
      // One hand steadies on the door frame
      if (door) actor.reach(near, car.world(side * (car.halfW - 0.05), car.cabin.base + 0.05, door.front - 0.06, _w));
    } else if (!t.done) {
      const k = t.is('swing') ? t.ease : 1;
      const seat = car.rearSeat;
      const edge = side * Math.max(Math.abs(seat.x) + 0.1, car.halfW - 0.42);
      car.seat(actor, _w.set(mix(edge, seat.x, k), seat.y, mix(seat.z + 0.1, seat.z, k)).clone(), side * (Math.PI / 2 - 0.35) * (1 - k));
      actor.play({ sit: 1 }).bend(0.2 * Math.sin(k * Math.PI));
      if (t.is('close')) {
        car.swing(door, 1 - t.ease);
        if (door && t.k < 0.85) actor.reach(near, car.handleAt(door, _v)).lookAt(_v);
        else actor.reach(near, null).lookAt(null);
      } else actor.reach(near, null);
    } else this.finish();
    actor.rig.shadowDisc.visible = t.is('walk', 'reach', 'open', 'enter');
    actor.update(dt, stride);
    return t.done;
  }

  skip(): void {
    this.timeline.skip();
    this.finish();
  }

  private finish(): void {
    const { car, actor } = this;
    car.swing(car.rearDoor, 0);
    actor.play({ sit: 1 }, true).reach('l', null).reach('r', null).lookAt(null).bend(0);
    actor.rig.shadowDisc.visible = false;
    car.seat(actor, car.rearSeat);
  }
}

type AlightStep = 'open' | 'swing' | 'stand' | 'aside' | 'close' | 'window' | 'offer' | 'pay' | 'thanks' | 'leave';

/** Out of the car, door shut, fare through the front window, a wave, and away down the pavement. */
export class AlightingScene {
  readonly timeline: Timeline<AlightStep>;
  readonly note: THREE.Mesh;
  private walk: CarWalk | null = null;
  private away: { x: number; z: number }[] = [];
  private barred = 0;
  private near: 'l' | 'r';
  private side: 1 | -1;

  constructor(
    private car: CarFrame,
    private actor: Actor,
    private driver: Actor | null,
    private floor: Floor,
    private happy: boolean,
    /** Points along the pavement, in the world. */
    private leaveBy: () => { x: number; z: number }[],
    onPaid: () => void
  ) {
    this.side = car.kerb;
    this.near = this.side < 0 ? 'r' : 'l';
    const slow = car.rearDoor ? 1 : 0.3;
    this.note = banknotes();
    this.note.visible = false;
    this.timeline = new Timeline<AlightStep>(
      [
        { name: 'open', seconds: 0.3 * slow },
        { name: 'swing', seconds: 0.3 },
        { name: 'stand', seconds: 0.4 },
        { name: 'aside', seconds: 0.3 },
        { name: 'close', seconds: 0.3 * slow },
        { name: 'window', seconds: 1.2, until: () => this.walk?.arrived ?? false },
        { name: 'offer', seconds: 0.4 },
        { name: 'pay', seconds: 0.45 },
        { name: 'thanks', seconds: 1.7 },
        { name: 'leave', seconds: 14, until: () => this.away.length === 0 },
      ],
      (name) => {
        if (name === 'thanks') onPaid();
        if (name === 'window') this.walk = new CarWalk(car, actor.position, this.windowAt, 2.4);
        if (name === 'leave') this.away = this.leaveBy();
      }
    );
  }

  private get windowAt(): [number, number] {
    return [this.side * (this.car.halfW + 0.4), this.car.driverSeat.z + 0.32];
  }

  /** The fare has been handed over; what follows is only seen, not waited for. */
  get paid(): boolean {
    return this.timeline.past('pay');
  }

  update(dt: number): boolean {
    const { car, actor, side, timeline: t, near, floor, driver } = this;
    t.update(dt);
    const door = car.rearDoor;
    const seat = car.rearSeat;
    const edge = side * Math.max(Math.abs(seat.x) + 0.1, car.halfW - 0.42);
    const outward = car.heading + side * (Math.PI / 2 - 0.35);
    const step: [number, number] = [side * (car.halfW + 0.32), door ? mix(door.rear, door.front, 0.45) : seat.z + 0.32];
    const wait: [number, number] = [side * (car.halfW + 0.5), (door?.rear ?? seat.z) - 0.1];
    let stride = 0;
    if (t.is('open', 'swing')) {
      const k = t.is('swing') ? t.ease : 0;
      car.swing(door, t.is('open') ? t.ease : 1);
      car.seat(actor, new THREE.Vector3(mix(seat.x, edge, k), seat.y, mix(seat.z, seat.z + 0.1, k)), side * (Math.PI / 2 - 0.35) * k);
      actor.play({ sit: 1 }).bend(0.2 * Math.sin(k * Math.PI));
      if (door && t.is('open')) actor.reach(near, car.handleAt(door, _v)).lookAt(_v);
      else actor.reach(near, null).lookAt(null);
    } else if (t.is('stand')) {
      const k = t.ease;
      const p = car.world(mix(edge, step[0], k), seat.y, mix(seat.z + 0.1, step[1], k), _v);
      actor.position.set(p.x, mix(p.y, floor(p.x, p.z), k), p.z);
      actor.tilt.identity();
      actor.turnTo(outward, dt);
      actor.play({ idle: k > 0.1 ? 1 : 0, sit: k > 0.1 ? 0 : 1 }).bend(0.5 * Math.sin(k * Math.PI));
      if (door && t.k < 0.7) actor.reach(near, car.world(side * (car.halfW - 0.05), car.cabin.base + 0.05, door.front - 0.06, _w));
      else actor.reach(near, null);
    } else if (t.is('aside', 'close')) {
      const k = t.is('aside') ? t.ease : 1;
      car.stand(actor, mix(step[0], wait[0], k), mix(step[1], wait[1], k), car.heading - side * (Math.PI / 2 - 0.5), dt, floor);
      actor.play({ walk: t.is('aside') ? 1 : 0, idle: t.is('aside') ? 0 : 1 });
      stride = 1;
      car.swing(door, t.is('close') ? 1 - t.ease : 1);
      if (door && (t.is('close') || t.k > 0.5)) actor.reach(near, car.handleAt(door, _v)).lookAt(_v);
    } else if (t.is('window')) {
      car.swing(door, 0);
      actor.reach(near, null).lookAt(null).play({ walk: 1 });
      stride = this.walk?.update(dt, car, actor, floor) ?? 0;
    } else if (t.is('offer', 'pay', 'thanks')) {
      const [x, z] = this.windowAt;
      car.stand(actor, x, z, car.heading - side * (Math.PI / 2), dt, floor);
      // The notes change hands over the empty front seat, inside the open window
      const meet = car.world(side * (car.halfW - 0.2), car.cabin.base + 0.12, car.driverSeat.z + 0.34, _v);
      const giving = t.is('offer', 'pay');
      const hand = side < 0 ? 'l' : 'r';
      actor.play({ idle: 1 }).bend(giving ? 0.55 : 0).reach(hand, giving ? meet : null);
      driver?.reach(side < 0 ? 'r' : 'l', giving && (t.is('pay') || t.k > 0.35) ? meet : null);
      if (driver) actor.lookAt(driver.bone('head')?.getWorldPosition(_w) ?? null);
      driver?.lookAt(giving || t.k < 0.7 ? (actor.bone('head')?.getWorldPosition(_w) ?? null) : null);
      this.note.visible = t.is('offer') ? t.k > 0.15 : t.is('pay') || t.k < 0.35;
      const holder = t.is('offer') || (t.is('pay') && t.k < 0.55) ? actor : (driver ?? actor);
      holder.hand(holder === actor ? hand : side < 0 ? 'r' : 'l', this.note.position);
      this.note.rotation.set(0.2, car.heading, 0.1);
      if (t.is('thanks') && this.happy) actor.play({ hail: 1 });
    } else if (t.is('leave')) {
      this.note.visible = false;
      actor.lookAt(null).reach('l', null).reach('r', null).bend(0).play({ walk: 1 });
      stride = 1.3;
      const to = this.away[0];
      if (to) {
        const [dx, dz] = [to.x - actor.position.x, to.z - actor.position.z];
        const d = Math.hypot(dx, dz);
        let s = Math.min(d, stride * dt);
        // Waits for a car that rolls into the way, the taxi above all
        const next = { x: actor.position.x + (dx / (d || 1)) * 0.35, z: actor.position.z + (dz / (d || 1)) * 0.35 };
        const own = { x: car.model.root.position.x, z: car.model.root.position.z, headingRad: car.heading, halfW: car.halfW, halfL: car.halfL };
        if ([own, ...(car.around?.others() ?? [])].some((b) => toBox(b, next.x, next.z) < 0.25)) {
          s = stride = 0;
          if ((this.barred += dt) > 0.8) {
            this.barred = 0;
            this.away = this.leaveBy();
          }
        }
        if (d > 0.01) {
          actor.position.x += (dx / d) * s;
          actor.position.z += (dz / d) * s;
          actor.turnTo(Math.atan2(dx, dz), dt, 5);
        }
        actor.position.y = floor(actor.position.x, actor.position.z);
        if (d < 0.3) this.away.shift();
      }
    }
    actor.rig.shadowDisc.visible = !t.is('open', 'swing');
    actor.update(dt, stride);
    return t.done;
  }

  skip(): void {
    // The fare is paid and the passenger stands at the kerb, ready to walk away
    const { car, actor, side } = this;
    if (!this.paid) {
      const at = car.world(side * (car.halfW + 0.7), 0, car.rearSeat.z, _v);
      actor.place(at.x, this.floor(at.x, at.z), at.z, car.heading + side * (Math.PI / 2)).play({ idle: 1 }, true);
      actor.tilt.identity();
    }
    this.timeline.skipTo('leave');
    this.car.swing(this.car.rearDoor, 0);
    this.note.visible = false;
    this.driver?.reach('l', null).reach('r', null).lookAt(null);
  }

  dispose(): void {
    this.note.removeFromParent();
    this.note.geometry.dispose();
    (this.note.material as THREE.Material).dispose();
  }
}

/** A few folded notes of no country's currency. */
export function banknotes(): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.008, 0.085), new THREE.MeshStandardMaterial({ color: 0xa9d6a4, roughness: 0.8, emissive: 0x2c4a2a }));
  mesh.castShadow = true;
  return mesh;
}
