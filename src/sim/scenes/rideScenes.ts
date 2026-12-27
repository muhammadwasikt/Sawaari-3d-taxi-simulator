import * as THREE from 'three';
import type { Actor } from '../../3d/actor';
import { CarFrame, CarWalk } from './carFrame';
import { DoorMove } from './doorMove';
import { toBox } from './ground';
import { Timeline } from './timeline';

export type Floor = (x: number, z: number) => number;
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

type BoardStep = 'walk' | 'reach' | 'open' | 'enter' | 'sit' | 'swing' | 'grasp' | 'close';

/** The passenger walks to the rear door, opens it, sits down, brings the legs in and pulls it shut. */
export class BoardingScene {
  readonly timeline: Timeline<BoardStep>;
  private walk: CarWalk | null = null;
  private move: DoorMove;

  constructor(private car: CarFrame, private actor: Actor, private floor: Floor) {
    this.move = new DoorMove(car, actor, car.rearDoor, car.rearSeat, floor);
    const door = car.rearDoor ? 1 : 0;
    this.timeline = new Timeline<BoardStep>([
      { name: 'walk', seconds: 2.2, until: () => this.walk?.arrived ?? false },
      { name: 'reach', seconds: 0.26 * door },
      { name: 'open', seconds: 0.5 * door },
      { name: 'enter', seconds: 0.42 * door },
      { name: 'sit', seconds: 0.45 },
      { name: 'swing', seconds: 0.4 },
      { name: 'grasp', seconds: 0.2 * door },
      { name: 'close', seconds: door ? 0.45 : 0.2 },
    ]);
    actor.reach('l', null).reach('r', null).lookAt(null);
  }

  /** Whoever waits a little further off hurries. */
  private pace(): number {
    const [x, z] = this.move.outside(0);
    const p = this.car.local(this.actor.position, new THREE.Vector3());
    return THREE.MathUtils.clamp((Math.hypot(p.x - x, p.z - z) * 1.25) / 1.5, 1.8, 4.5);
  }

  update(dt: number): boolean {
    const { car, actor, timeline: t, floor, move } = this;
    t.update(dt);
    let stride = 0;
    if (t.is('walk')) {
      this.walk ??= new CarWalk(car, actor.position, move.outside(0), this.pace());
      stride = this.walk.update(dt, car, actor, floor);
      actor.play({ walk: 1 });
      move.swing(0);
    } else if (t.is('reach', 'open')) {
      const k = t.is('open') ? DoorMove.moved(t.k) : 0;
      actor.play({ idle: 1 });
      move.stand(k, dt);
    } else if (t.is('enter')) {
      actor.play(t.k < 0.85 ? { walk: 1 } : { idle: 1 });
      move.round(t.ease, dt);
      stride = 1.6;
    } else if (t.is('sit')) move.dip(t.k, dt);
    else if (t.is('swing')) move.turn(t.ease);
    else if (t.is('grasp')) move.settle(0, 1);
    else if (t.is('close') && !t.done) move.settle(t.ease, car.rearDoor ? 1 - DoorMove.moved(t.k) : 0);
    else this.finish();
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

type AlightStep = 'offer' | 'pay' | 'grasp' | 'open' | 'swing' | 'stand' | 'aside' | 'close' | 'thanks' | 'leave';

/** The fare is handed to the front, then out of the car, door shut, a wave, and away down the pavement. */
export class AlightingScene {
  readonly timeline: Timeline<AlightStep>;
  readonly note: THREE.Mesh;
  private away: { x: number; z: number }[] = [];
  private barred = 0;
  private move: DoorMove;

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
    this.move = new DoorMove(car, actor, car.rearDoor, car.rearSeat, floor);
    const door = car.rearDoor ? 1 : 0;
    this.note = banknotes();
    this.note.visible = false;
    this.timeline = new Timeline<AlightStep>(
      [
        { name: 'offer', seconds: 0.35 },
        { name: 'pay', seconds: 0.35 },
        { name: 'grasp', seconds: 0.22 * door },
        { name: 'open', seconds: 0.45 * door },
        { name: 'swing', seconds: 0.4 },
        { name: 'stand', seconds: 0.45 },
        { name: 'aside', seconds: 0.5 * door },
        { name: 'close', seconds: 0.7 * door },
        { name: 'thanks', seconds: 1.3 },
        { name: 'leave', seconds: 14, until: () => this.away.length === 0 },
      ],
      (name) => {
        if (name === 'grasp') onPaid();
        if (name === 'leave') this.away = this.leaveBy();
      }
    );
  }

  /** Paid, out, and the door is shut; what follows is only seen, not waited for. */
  get paid(): boolean {
    return this.timeline.past('close');
  }

  update(dt: number): boolean {
    const { car, actor, timeline: t, floor, driver, move } = this;
    const { side, near } = move;
    t.update(dt);
    let stride = 0;
    if (t.is('offer', 'pay')) {
      // Between the front seats, where both can reach
      move.settle(1, 0, false);
      const meet = car.world(-side * 0.04, car.cabin.seatY + 0.42, (car.rearSeat.z + car.driverSeat.z) / 2 + 0.16, _v);
      const hand = side < 0 ? 'l' : 'r';
      actor.bend(0.4).reach(hand, meet, 16).lookAt(meet);
      const back = side < 0 ? 'r' : 'l';
      driver?.reach(back, meet, 14);
      this.note.visible = true;
      (t.is('offer') || !driver ? actor : driver).hand(t.is('offer') || !driver ? hand : back, this.note.position);
      this.note.rotation.set(0.2, car.heading, 0.1);
    } else if (t.is('grasp', 'open', 'swing', 'stand', 'aside', 'close')) {
      this.note.visible = false;
      driver?.reach('l', null).reach('r', null);
      if (t.is('grasp')) move.settle(0.75 - t.ease * 0.25, 0);
      else if (t.is('open')) move.settle(0.5 - 0.5 * t.ease, DoorMove.moved(t.k));
      else if (t.is('swing')) {
        move.swing(1);
        move.turn(1 - t.ease);
      } else if (t.is('stand')) move.dip(1 - t.k, dt);
      else if (t.is('aside')) {
        move.round(1 - t.ease, dt, true);
        actor.play({ walk: 1 });
        stride = 1.6;
        if (t.k > 0.75) actor.bend(0.6).reach(near, move.hold(1, _w), 22);
      } else {
        actor.play({ idle: 1 });
        move.stand(1 - DoorMove.moved(t.k, 0.36), dt);
      }
    } else if (t.is('thanks')) {
      this.note.visible = false;
      car.swing(car.rearDoor, 0);
      actor.reach('l', null).reach('r', null).bend(0);
      const to = driver?.bone('head')?.getWorldPosition(_w);
      if (to) actor.turnTo(Math.atan2(to.x - actor.position.x, to.z - actor.position.z), dt, 5).lookAt(to);
      driver?.lookAt(t.k < 0.7 ? (actor.bone('head')?.getWorldPosition(_w) ?? null) : null);
      actor.play(this.happy ? { hail: 1 } : { idle: 1 });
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
    actor.rig.shadowDisc.visible = t.is('stand', 'aside', 'close', 'thanks', 'leave');
    actor.update(dt, stride);
    return t.done;
  }

  skip(): void {
    // The fare is paid and the passenger stands at the kerb, ready to walk away
    const { car, actor } = this;
    const { side } = this.move;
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
