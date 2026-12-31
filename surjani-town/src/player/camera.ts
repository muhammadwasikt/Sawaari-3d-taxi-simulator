import RAPIER from '@dimforge/rapier3d-compat';
import type { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import type { Physics } from '../core/physics.ts';

const BALL = 0.22;

/** Follows behind the shoulder; a ball is sent from the head backwards, so that no wall comes between. */
export class Follow {
  yaw = 0;      // looks towards (sin yaw, cos yaw)
  pitch = 0.16; // downwards positive
  private reach = 3.4;
  private lift = 0;
  private ball = new RAPIER.Ball(BALL);
  private still = 0;

  constructor(private camera: TargetCamera, private physics: Physics) {}

  look(x: number, y: number, dt: number): void {
    this.yaw += x;
    this.pitch = Math.max(-0.75, Math.min(1.25, this.pitch + y));
    this.still = x || y ? 0 : this.still + dt;
  }

  /** Swings behind something that drives, when nobody has touched the view for a while */
  settle(yaw: number, strength: number, dt: number): void {
    if (this.still < 0.8) return;
    const d = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.yaw += d * (1 - Math.exp(-dt * strength));
    this.pitch += (0.2 - this.pitch) * (1 - Math.exp(-dt * strength * 0.5));
  }

  /** Behind a vehicle one has just got into: no waiting until the hand lets go of the view */
  swing(yaw: number): void { this.yaw = yaw; this.pitch = 0.2; this.still = 9; }

  /** `least`: nearer than this the eye would sit inside the vehicle; then it rises over the roof and looks down on the road */
  place(x: number, y: number, z: number, far: number, side: number, dt: number, skip?: RAPIER.RigidBody, least = 0): void {
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // First out to the shoulder, then back; both only as far as there is room
    const right = this.cast(x, y, z, cy, 0, -sy, side, skip);
    const px = x + cy * right, pz = z - sy * right;
    const free = this.cast(px, y, pz, -sy * cp, sp, -cy * cp, far, skip);
    // Quickly in, slowly out
    this.reach = free < this.reach ? free : this.reach + (free - this.reach) * (1 - Math.exp(-dt * 5));
    const short = least ? Math.max(0, Math.min(1, (least - this.reach) / (least * 0.6))) : 0;
    this.lift += (short - this.lift) * (1 - Math.exp(-dt * 7));
    const up = this.lift > 0.01 ? this.cast(px, y, pz, 0, 1, 0, 2.3, skip) * this.lift : 0;
    this.camera.position.set(px - sy * cp * this.reach, Math.max(0.25, y + sp * this.reach + up), pz - cy * cp * this.reach);
    this.camera.rotation.set(this.pitch + this.lift * 0.42, this.yaw, 0);
  }

  /** Metres of room from a point along a level way, up to `far` */
  room(x: number, y: number, z: number, dx: number, dz: number, far: number, skip?: RAPIER.RigidBody): number { return this.cast(x, y, z, dx, 0, dz, far, skip); }
  free(x: number, y: number, z: number, tx: number, ty: number, tz: number): boolean {
    const d = Math.hypot(tx - x, ty - y, tz - z);
    return this.cast(x, y, z, (tx - x) / d, (ty - y) / d, (tz - z) / d, d) >= d - 0.05;
  }

  private cast(x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number, skip?: RAPIER.RigidBody): number {
    if (far <= 0) return 0;
    const hit = this.physics.world.castShape({ x, y, z }, { x: 0, y: 0, z: 0, w: 1 }, { x: dx, y: dy, z: dz }, this.ball, 0, far, true,
      RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, skip);
    return hit ? Math.max(0, hit.time_of_impact - 0.03) : far;
  }
}
