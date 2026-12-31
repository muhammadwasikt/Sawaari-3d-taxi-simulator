import RAPIER from '@dimforge/rapier3d-compat';
import type { Physics } from '../core/physics.ts';
import type { CarKind, CarPose } from './fleet.ts';

export interface Nature { top: number; push: number; brake: number; turn: number; base: number; lean: number; mass: number }
export const NATURE: Record<string, Nature> = {
  motorcycle: { top: 18, push: 4.2, brake: 8, turn: 0.62, base: 1.19, lean: 1, mass: 110 },
  rickshaw: { top: 12.5, push: 2.4, brake: 6.5, turn: 0.7, base: 2.1, lean: -0.05, mass: 350 },
  hatchback: { top: 23, push: 3.6, brake: 8.5, turn: 0.58, base: 2.15, lean: -0.035, mass: 650 },
  van: { top: 19, push: 2.9, brake: 7.5, turn: 0.6, base: 1.88, lean: -0.05, mass: 800 },
};

/** Something with wheels that can be driven: the town is flat, so the body slides on its plane and only turns about the upright axis. */
export class Car implements CarPose {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  y = 0; pitch = 0; roll = 0; steer = 0; spin = 0;
  /** ahead, m/s */
  speed = 0;
  private turnRate = 0;
  readonly nature: Nature;
  before = { x: 0, z: 0, yaw: 0 };

  constructor(private physics: Physics, readonly kind: string, readonly shape: CarKind, public x: number, public z: number, public yaw: number, public dye: readonly [number, number, number], moving: boolean) {
    this.nature = NATURE[kind];
    const [hx, hy, hz] = shape.size;
    this.body = physics.world.createRigidBody((moving ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.kinematicPositionBased())
      .enabledTranslations(true, false, true).enabledRotations(false, true, false).setTranslation(x, hy + 0.2, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setCcdEnabled(true).setCanSleep(false));
    this.collider = physics.world.createCollider(RAPIER.ColliderDesc.roundCuboid(hx - 0.1, hy - 0.1, hz - 0.1, 0.1).setMass(this.nature.mass).setFriction(0.05).setRestitution(0.05), this.body);
    this.keep();
    this.settle(1);
  }

  private keep(): void { this.before.x = this.x; this.before.z = this.z; this.before.yaw = this.yaw; }

  /** Player or nobody at the wheel. gas -1 to 1 (below nought brakes, then backs), wheel -1 to 1 */
  step(dt: number, gas: number, wheel: number, handbrake: boolean): void {
    this.keep();
    const { nature: n, body } = this, v = body.linvel(), s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    let ahead = v.x * s + v.z * c, side = v.x * c - v.z * s;
    const most = n.turn / (1 + Math.abs(ahead) * 0.105);
    this.steer += (wheel * most - this.steer) * (1 - Math.exp(-dt * 7));
    if (handbrake) ahead -= Math.sign(ahead) * Math.min(Math.abs(ahead), n.brake * 1.15 * dt);
    else if (gas > 0) ahead += ahead < -0.3 ? n.brake * gas * dt : n.push * gas * Math.max(0, 1 - (ahead / n.top) ** 2) * dt;
    else if (gas < 0) ahead += ahead > 0.3 ? Math.max(-ahead, n.brake * gas * dt) : ahead > -n.top * 0.2 ? n.push * 0.7 * gas * dt : 0;
    ahead -= Math.sign(ahead) * Math.min(Math.abs(ahead), (0.35 + 0.02 * Math.abs(ahead)) * dt * (gas ? 0.4 : 2));
    side *= Math.exp(-dt * (handbrake ? 3 : 9));
    this.speed = ahead;
    this.turnRate = (ahead * Math.tan(this.steer)) / n.base;
    body.setLinvel({ x: s * ahead + c * side, y: 0, z: c * ahead - s * side }, true);
    body.setAngvel({ x: 0, y: this.turnRate, z: 0 }, true);
  }

  /** After the physics: where it really came to, and how it stands on the ground */
  read(dt: number): void {
    const p = this.body.translation(), q = this.body.rotation();
    this.x = p.x; this.z = p.z; this.yaw = 2 * Math.atan2(q.y, q.w);
    this.settle(dt);
  }

  /** For those that follow a path: put, not pushed */
  put(x: number, z: number, yaw: number, speed: number, steer: number, dt: number): void {
    this.keep();
    this.x = x; this.z = z; this.yaw = yaw; this.speed = speed; this.steer = steer;
    this.turnRate = (speed * Math.tan(steer)) / this.nature.base;
    this.body.setNextKinematicTranslation({ x, y: this.shape.size[1] + 0.2, z });
    this.body.setNextKinematicRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    this.settle(dt);
  }

  private settle(dt: number): void {
    const { heights } = this.physics, s = Math.sin(this.yaw), c = Math.cos(this.yaw), l = this.nature.base / 2, w = this.shape.size[0] * 0.8;
    const f = heights.at(this.x + s * l, this.z + c * l), b = heights.at(this.x - s * l, this.z - c * l);
    const r = heights.at(this.x + c * w, this.z - s * w), g = heights.at(this.x - c * w, this.z + s * w);
    const k = dt >= 1 ? 1 : 1 - Math.exp(-dt * 12);
    this.y += ((f + b) / 2 - this.y) * k;
    this.pitch += (Math.atan2(b - f, l * 2) - this.pitch) * k;
    const lean = this.nature.lean > 0 ? -Math.atan((this.speed * this.turnRate) / 9.81) * 0.9 : -(this.speed * this.turnRate) * this.nature.lean * 0.1;
    this.roll += (lean + (this.nature.lean > 0 ? 0 : Math.atan2(r - g, w * 2)) - this.roll) * (dt >= 1 ? 1 : 1 - Math.exp(-dt * 6));
    this.spin = (this.spin + (this.speed * dt) / this.shape.r) % (Math.PI * 2);
    if (dt >= 1) this.spin = 0;
  }

  /** Between two steps */
  pose(t: number): CarPose {
    const b = this.before, d = Math.atan2(Math.sin(this.yaw - b.yaw), Math.cos(this.yaw - b.yaw));
    return { kind: this.kind, x: b.x + (this.x - b.x) * t, y: this.y, z: b.z + (this.z - b.z) * t, yaw: b.yaw + d * t, pitch: this.pitch, roll: this.roll, steer: this.steer, spin: this.spin, dye: this.dye };
  }

  setMoving(on: boolean): void {
    this.body.setBodyType(on ? RAPIER.RigidBodyType.Dynamic : RAPIER.RigidBodyType.KinematicPositionBased, true);
    if (on) { this.body.setLinvel({ x: 0, y: 0, z: 0 }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true); }
    this.speed = 0; this.steer = 0;
    this.keep();
  }

  free(): void { this.physics.world.removeRigidBody(this.body); }
}
