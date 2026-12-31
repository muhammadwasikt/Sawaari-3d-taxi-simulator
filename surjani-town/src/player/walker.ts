import RAPIER from '@dimforge/rapier3d-compat';
import type { Physics } from '../core/physics.ts';

export const RADIUS = 0.28;
const HALF = 0.58; // of the straight part; whole height 2 * (0.58 + 0.28) = 1.72 m
export const WALK = 2.1;
export const RUN = 5.6;
const JUMP = 4.4;

/** The player's body on foot. Knows nothing of drawing, so that tests can walk it through the town. */
export class Walker {
  readonly collider: RAPIER.Collider;
  private body: RAPIER.RigidBody;
  private control: RAPIER.KinematicCharacterController;
  private up = 0;
  private air = 0;
  private vx = 0;
  private vz = 0;
  grounded = false;
  /** Way made in the last step, m/s */
  speed = 0;
  readonly now = { x: 0, y: 0, z: 0 };
  readonly before = { x: 0, y: 0, z: 0 };
  private wish = { x: 0, y: 0, z: 0 };

  constructor(private physics: Physics, x: number, z: number) {
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.collider = physics.world.createCollider(RAPIER.ColliderDesc.capsule(HALF, RADIUS), this.body);
    this.control = physics.world.createCharacterController(0.02);
    this.control.enableAutostep(0.38, 0.12, false);
    this.control.enableSnapToGround(0.4);
    this.control.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.control.setSlideEnabled(true);
    this.place(x, 0.1, z);
  }

  /** y is the height of the feet */
  place(x: number, y: number, z: number): void {
    this.up = this.vx = this.vz = 0;
    Object.assign(this.now, { x, y, z });
    Object.assign(this.before, this.now);
    this.body.setTranslation({ x, y: y + HALF + RADIUS, z }, true);
    this.physics.focus(x, z);
  }

  enable(on: boolean): void { this.collider.setEnabled(on); }

  jump(): void {
    if (this.air < 0.12) { this.up = JUMP; this.air = 1; }
  }

  /** One step of dt seconds towards (dx, dz), whose length is the wanted speed. */
  step(dt: number, dx: number, dz: number): void {
    const { now, before, wish } = this;
    before.x = now.x; before.y = now.y; before.z = now.z;
    const grip = 1 - Math.exp(-dt * (this.grounded ? 12 : 3));
    this.vx += (dx - this.vx) * grip;
    this.vz += (dz - this.vz) * grip;
    this.up = Math.max(-30, this.up - 11 * dt);
    wish.x = this.vx * dt; wish.y = this.up * dt; wish.z = this.vz * dt;
    if (this.up > 0) this.control.disableSnapToGround(); else this.control.enableSnapToGround(0.4);
    this.control.computeColliderMovement(this.collider, wish, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    const m = this.control.computedMovement();
    this.grounded = this.control.computedGrounded();
    this.air = this.grounded && this.up <= 0 ? 0 : this.air + dt;
    if (this.up > 0 && m.y < wish.y * 0.3) this.up = 0; // head against something
    if (this.grounded && this.up < 0) this.up = -1;
    now.x += m.x; now.y += m.y; now.z += m.z;
    if (now.y < -5) now.y = 0.5; // never fall for good
    this.speed = Math.hypot(m.x, m.z) / dt;
    // What a wall took away is not kept, or one would shoot off at its corner
    this.vx = m.x / dt; this.vz = m.z / dt;
    this.body.setTranslation({ x: now.x, y: now.y + HALF + RADIUS, z: now.z }, true);
    this.physics.focus(now.x, now.z);
  }
}
