/** A steering wheel under a finger: it turns exactly as far as the finger goes round it. */
const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const turnBetween = (a: number, b: number) => ((((b - a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

export interface Point {
  x: number;
  y: number;
}

export class WheelTurn {
  /** Clockwise, in radians. */
  angle = 0;
  /** From straight ahead to the stop. */
  lock = Math.PI;
  private fingers = new Map<number, { at: number | null }>();
  private leader: number | null = null;

  get held(): boolean {
    return this.leader !== null;
  }

  /** `at` is measured from the middle of the wheel, in radii of its rim; y points down. */
  grab(finger: number, at: Point): void {
    this.fingers.set(finger, { at: this.bearing(at) });
    this.leader ??= finger;
  }

  move(finger: number, at: Point): void {
    const f = this.fingers.get(finger);
    if (!f) return;
    const bearing = this.bearing(at);
    // Right over the middle a direction means nothing; it is picked up again further out
    if (finger === this.leader && bearing !== null && f.at !== null) {
      // At the stop the rim slips, so turning back takes hold at once
      this.angle = clamp(this.angle + turnBetween(f.at, bearing), -this.lock, this.lock);
    }
    f.at = bearing;
  }

  /** A second thumb on the rim takes over when the first lets go. */
  release(finger: number): void {
    this.fingers.delete(finger);
    if (this.leader === finger) this.leader = this.fingers.keys().next().value ?? null;
  }

  releaseAll(): void {
    this.fingers.clear();
    this.leader = null;
    this.angle = 0;
  }

  /** Let go, the wheel comes back by itself, faster the faster the car goes. */
  tick(dt: number, speedKmh: number): void {
    if (this.held || this.angle === 0) return;
    const rate = 3 + Math.min(80, Math.abs(speedKmh)) * 0.09;
    const left = Math.abs(this.angle) * Math.exp(-rate * dt) - 0.35 * dt * (this.lock / Math.PI);
    this.angle = left <= 0.002 ? 0 : Math.sign(this.angle) * left;
  }

  /** -1 is full left, 1 full right; fine near the middle and full at the stop. */
  get value(): number {
    const part = Math.min(1, Math.abs(this.angle) / this.lock);
    return part < 0.006 ? 0 : Math.sign(this.angle) * part ** 1.25;
  }

  private bearing({ x, y }: Point): number | null {
    return Math.hypot(x, y) < 0.22 ? null : Math.atan2(y, x);
  }
}

/** Range of the wheel on the screen for a sensitivity between 0.5 and 1.75. */
export const wheelLock = (sensitivity: number): number => clamp(Math.PI / sensitivity, Math.PI * 0.6, Math.PI * 1.7);
