/**
 * Small extra movement of the body on its springs, on top of what the physics
 * does to the whole car. It is only for show: wheels, collisions and handling
 * are not affected.
 */
export class BodyMotion {
  pitch = 0;
  roll = 0;
  heave = 0;
  private pitchSpeed = 0;
  private rollSpeed = 0;
  private heaveSpeed = 0;
  private lastSpeed: number | null = null;
  private lastHeading = 0;
  private accel = 0;
  private turn = 0;

  reset(): void {
    this.pitch = this.roll = this.heave = 0;
    this.pitchSpeed = this.rollSpeed = this.heaveSpeed = 0;
    this.accel = this.turn = 0;
    this.lastSpeed = null;
  }

  /** A blow: the body dives and leans much further than from braking, and swings out. */
  kick(ahead: number, side: number, strength: number): void {
    const k = Math.min(1, strength / 16);
    this.pitchSpeed += ahead * k * 1.5;
    this.rollSpeed += side * k * 1.6;
    this.heaveSpeed -= k * 0.5;
    this.loose = Math.max(this.loose, k);
  }
  /** How far beyond the usual the springs may go just now. */
  private loose = 0;

  /** `speed` is m/s forwards, `heading` radians, `rough` 0..1 for a bumpy surface. */
  update(dt: number, speed: number, heading: number, rough = 0): void {
    if (dt <= 0) return;
    if (this.lastSpeed === null) {
      this.lastSpeed = speed;
      this.lastHeading = heading;
    }
    let turned = heading - this.lastHeading;
    turned = Math.atan2(Math.sin(turned), Math.cos(turned));
    const clamp = (v: number, m: number) => Math.min(m, Math.max(-m, v));
    // A crash or a reset to the road must not throw the body about
    const blend = 1 - Math.exp(-dt * 9);
    this.accel += (clamp((speed - this.lastSpeed) / dt, 9) - this.accel) * blend;
    this.turn += (clamp((speed * turned) / dt, 8) - this.turn) * blend;
    this.lastSpeed = speed;
    this.lastHeading = heading;

    const bump = rough * Math.min(1, Math.abs(speed) / 8) * (Math.random() - 0.5) * 9;
    const steps = Math.max(1, Math.ceil(dt / 0.012));
    const h = dt / steps;
    this.loose *= Math.exp(-dt * 1.3);
    const more = 1 + this.loose * 3.2;
    for (let i = 0; i < steps; i++) {
      // About 1.4 swings a second, settling after one
      this.pitchSpeed += ((-this.accel * 0.0026 - this.pitch) * 80 - this.pitchSpeed * 8) * h;
      this.rollSpeed += ((this.turn * 0.0036 - this.roll) * 80 - this.rollSpeed * 8) * h;
      this.heaveSpeed += (-this.heave * 110 - this.heaveSpeed * 9 + bump) * h;
      this.pitch = clamp(this.pitch + this.pitchSpeed * h, 0.026 * more);
      this.roll = clamp(this.roll + this.rollSpeed * h, 0.032 * more);
      this.heave = clamp(this.heave + this.heaveSpeed * h, 0.03 * more);
    }
  }
}
