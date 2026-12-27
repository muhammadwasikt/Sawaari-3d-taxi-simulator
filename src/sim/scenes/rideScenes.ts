import * as THREE from 'three';
import type { Actor } from '../../3d/actor';
import { CarFrame, CarWalk } from './carFrame';
import { DoorMove } from './doorMove';
import { HandOver, smallWave, type Close } from './handOver';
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
      { name: 'reach', seconds: 0.12 * door },
      { name: 'open', seconds: 1.3 * door, until: () => this.move.amount >= 1 },
      { name: 'enter', seconds: 0.42 * door },
      { name: 'sit', seconds: 0.45 },
      { name: 'swing', seconds: 0.4 },
      { name: 'grasp', seconds: 0.08 * door },
      { name: 'close', seconds: door ? 1.3 : 0.2, until: () => door === 1 && this.move.amount <= 0 },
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
      actor.play({ idle: 1 });
      move.pull(1, dt);
      move.stand(move.amount, dt);
    } else if (t.is('enter')) {
      actor.play(t.k < 0.85 ? { walk: 1 } : { idle: 1 });
      move.round(t.ease, dt);
      stride = 1.6;
    } else if (t.is('sit')) move.dip(t.k, dt);
    else if (t.is('swing')) move.turn(t.ease);
    else if (t.is('grasp')) move.settle(0, 1);
    else if (t.is('close') && !t.done) {
      move.pull(0, dt, 0.36);
      move.settle(1 - move.amount, move.amount);
    }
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

type AlightStep = 'grasp' | 'open' | 'swing' | 'stand' | 'aside' | 'close' | 'window' | 'offer' | 'pay' | 'away' | 'thanks' | 'leave';

/** Out of the car, door shut, the fare from hand to hand through the open front window, a small wave, and away. */
export class AlightingScene {
  readonly timeline: Timeline<AlightStep>;
  readonly deal: HandOver;
  private walk: CarWalk | null = null;
  private waveS = 0;
  /** How far the front window is down. */
  private pane = 0;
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
    this.deal = new HandOver(car, driver ?? actor, actor, car.kerb, car.kerb < 0 ? 'l' : 'r');
    this.timeline = new Timeline<AlightStep>(
      [
        { name: 'grasp', seconds: 0.08 * door },
        { name: 'open', seconds: 1.3 * door, until: () => this.move.amount >= 1 },
        { name: 'swing', seconds: 0.4 },
        { name: 'stand', seconds: 0.45 },
        { name: 'aside', seconds: 0.5 * door },
        { name: 'close', seconds: 1.5 * door, until: () => this.move.amount <= 0 },
        { name: 'window', seconds: 1.1, until: () => (this.walk?.arrived ?? false) && this.pane >= 1 },
        { name: 'offer', seconds: 0.45 },
        { name: 'pay', seconds: 0.45 },
        { name: 'away', seconds: 0.35 },
        { name: 'thanks', seconds: 1.1 },
        { name: 'leave', seconds: 14, until: () => this.away.length === 0 },
      ],
      (name) => {
        if (name === 'away') onPaid();
        if (name === 'window') this.walk = new CarWalk(car, actor.position, this.windowAt, 2.3);
        if (name === 'leave') this.away = this.leaveBy();
      }
    );
  }

  private get windowAt(): [number, number] {
    return [this.move.side * (this.car.halfW + 0.31), this.car.driverSeat.z + 0.26];
  }

  /** The fare has been handed over; what follows is only seen, not waited for. */
  get paid(): boolean {
    return this.timeline.past('thanks');
  }

  /** The driver takes part, and is moved from here. */
  get actsDriver(): boolean {
    return this.driver !== null && this.timeline.is('window', 'offer', 'pay', 'away', 'thanks');
  }

  /** While they are at the window. */
  get picture(): Close | null {
    return this.timeline.is('window', 'offer', 'pay', 'away', 'thanks') ? this.deal.picture : null;
  }

  update(dt: number): boolean {
    const { car, actor, timeline: t, floor, driver, move } = this;
    const { side, near } = move;
    t.update(dt);
    let stride = 0;
    if (t.is('grasp', 'open', 'swing', 'stand', 'aside', 'close')) {
      if (t.is('grasp')) move.settle(0.75 - t.ease * 0.25, 0);
      else if (t.is('open')) {
        move.pull(1, dt, 0.36);
        move.settle(0.5 - 0.5 * move.amount, move.amount);
      }
      else if (t.is('swing')) {
        move.swing(1);
        move.turn(1 - t.ease);
      } else if (t.is('stand')) move.dip(1 - t.k, dt);
      else if (t.is('aside')) {
        move.round(1 - t.ease, dt, true);
        actor.play({ walk: 1 });
        stride = 1.6;
        if (t.k > 0.75) actor.bend(0.6).reach(near, move.hold(1, _w), 22, true);
      } else {
        actor.play({ idle: 1 });
        move.pull(0, dt, 0.42);
        move.stand(move.amount, dt);
      }
    } else if (t.is('window', 'offer', 'pay', 'away', 'thanks')) {
      const { deal } = this;
      if (this.pane < 1 && t.is('window')) this.pane = Math.min(1, this.pane + dt / 0.5);
      car.swing(car.rearDoor, 0);
      car.window('kerb', this.pane);
      const head = driver?.bone('head')?.getWorldPosition(new THREE.Vector3()) ?? null;
      if (t.is('window')) {
        actor.reach('l', null).reach('r', null).bend(0).play({ walk: 1 });
        stride = this.walk?.update(dt, car, actor, floor) ?? 0;
        if (stride === 0) actor.play({ idle: 1 }).turnTo(car.heading - side * (Math.PI / 2), dt, 14);
      } else {
        const [x, z] = this.windowAt;
        const at = car.model.root.localToWorld(new THREE.Vector3(x, 0, z));
        car.stand(actor, x, z, head && t.is('thanks') ? Math.atan2(head.x - at.x, head.z - at.z) : car.heading - side * (Math.PI / 2), dt, floor);
        actor.play({ idle: 1 });
        const free = near;
        if (t.is('offer', 'pay')) {
          // Down to the window: less so beside a high car, or the arm would lie in the sill
          actor.bend(THREE.MathUtils.clamp(Math.acos(THREE.MathUtils.clamp((car.cabin.base + 0.265 - 0.89) / 0.43, 0.3, 0.99)), 0.6, 0.95));
          deal.otherReaches();
        } else {
          // The empty hand comes back open; then a small wave to whoever looks
          actor.bend(t.is('away') ? 0.4 : 0).reach(deal.driverHand === 'l' ? 'l' : 'r', null).reach(free === 'l' ? 'r' : 'l', null);
          if (t.is('thanks')) {
            this.waveS += dt;
            if (this.happy && t.k < 0.8) smallWave(actor, free, this.waveS, 1.2);
            else actor.reach(free, null);
          }
        }
      }
      actor.lookAt(head);
      if (driver) {
        const reaches = t.is('window') ? 0 : t.is('offer') ? t.ease : t.is('pay') ? 1 : t.is('away') ? 1 - t.ease : 0;
        deal.driverReaches(reaches);
        if (t.is('away')) driver.reach(deal.driverHand, car.world(car.driverSeat.x, car.driverSeat.y + 0.42, car.driverSeat.z + 0.24, _w), 9).palm(deal.driverHand, 0);
        else if (t.is('thanks')) {
          if (t.k < 0.7) smallWave(driver, deal.driverHand, this.waveS, 0.6);
          else driver.reach(deal.driverHand, null);
        } else if (reaches === 0) driver.reach(deal.driverHand, null);
        driver.lookAt(actor.bone('head')?.getWorldPosition(new THREE.Vector3()) ?? null);
        driver.update(dt);
      }
    } else if (t.is('leave')) {
      if (this.pane > 0) car.window('kerb', (this.pane = Math.max(0, this.pane - dt / 0.5)));
      driver?.lean(0).lookAt(null);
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
    actor.rig.shadowDisc.visible = t.is('stand', 'aside', 'close', 'window', 'offer', 'pay', 'away', 'thanks', 'leave');
    actor.update(dt, stride);
    // After both have moved: the notes lie where the hands are now
    if (t.is('offer')) this.deal.carry('other');
    else if (t.is('pay')) this.deal.carry(t.k < 0.2 ? 'other' : t.k < 0.8 ? 'both' : 'driver');
    else if (t.is('away')) this.deal.carry('driver');
    else this.deal.note.visible = false;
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
    this.car.window('kerb', (this.pane = 0));
    this.deal.note.visible = false;
    this.driver?.lean(0).reach('l', null).reach('r', null).lookAt(null);
  }

  dispose(): void {
    if (this.pane > 0) this.car.window('kerb', 0);
    this.driver?.lean(0);
    this.deal.dispose();
  }
}
