/**
 * Steering by turning the phone like a steering wheel.
 *
 * The browser reports the pose of the phone as angles that jump as it passes upright, so
 * nothing here works with them directly. They are turned into the direction of gravity
 * first, and the steering angle is read from that.
 */
const RAD = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface Up {
  /** Straight up, as seen on the screen: to its right, to its top, and out of the glass. */
  right: number;
  top: number;
  out: number;
}

/** `screenAngle` is how far the picture is turned on the phone: 0, 90, 180 or 270. */
export function upOnScreen(beta: number, gamma: number, screenAngle: number): Up {
  const [b, g, s] = [beta * RAD, gamma * RAD, screenAngle * RAD];
  const x = -Math.cos(b) * Math.sin(g);
  const y = Math.sin(b);
  return { right: x * Math.cos(s) - y * Math.sin(s), top: x * Math.sin(s) + y * Math.cos(s), out: Math.cos(b) * Math.cos(g) };
}

/**
 * How far the phone is turned to the right, in degrees. `flat` is 0 for a phone held up,
 * which is turned like a wheel, and 1 for one lying in the hand, which is tipped sideways.
 */
export function turnOf(up: Up, flat: number): number {
  const lying = 0.03 + 0.97 * flat;
  return Math.atan2(-up.right, Math.sqrt(Math.max(0, up.top) ** 2 + lying * up.out ** 2)) / RAD;
}

/** 0 when the screen stands 30 degrees or more, 1 when it lies almost level. */
export function flatness(up: Up): number {
  const standing = Math.sqrt(Math.max(0, 1 - up.out ** 2));
  const k = clamp((0.5 - standing) / 0.35, 0, 1);
  return k * k * (3 - 2 * k);
}

const DEAD_ZONE_DEG = 2;
/** Turn for full lock at normal sensitivity. */
const LOCK_DEG = 34;
/** The value follows the hand with this delay, however often the phone reports. */
const FOLLOW_S = 0.055;
/** While centring, the pose is averaged over this time. */
const SETTLE_S = 0.3;

export class TiltSteering {
  sensitivity = 1;
  /** -1 is full left, 1 full right. */
  value = 0;
  private up: Up | null = null;
  private centreDeg = 0;
  private flat = 0;
  private settling = SETTLE_S;
  private fresh = true;

  /** The phone lies almost level, where turning it like a wheel does little. */
  get lying(): boolean {
    return this.settling <= 0 && this.flat > 0.6;
  }

  get hasData(): boolean {
    return this.up !== null;
  }

  /** Takes the present pose as straight ahead. */
  centre(): void {
    this.settling = SETTLE_S;
    this.fresh = true;
    this.value = 0;
  }

  sample(beta: number | null, gamma: number | null, screenAngle: number): void {
    if (beta === null || gamma === null || !Number.isFinite(beta) || !Number.isFinite(gamma)) return;
    this.up = upOnScreen(beta, gamma, screenAngle);
  }

  tick(dt: number): number {
    const { up } = this;
    if (!up) return 0;
    if (this.settling > 0) {
      const flat = flatness(up);
      const k = this.fresh ? 1 : 0.2;
      this.flat += (flat - this.flat) * k;
      this.centreDeg += (turnOf(up, this.flat) - this.centreDeg) * k;
      this.fresh = false;
      this.settling -= dt;
      this.value = 0;
      return 0;
    }
    const away = turnOf(up, this.flat) - this.centreDeg;
    // Somebody who leans back or sits up while driving: only noticed when going straight
    if (Math.abs(away) < 6) this.flat += (flatness(up) - this.flat) * (1 - Math.exp(-dt / 2));
    const lock = clamp(LOCK_DEG / this.sensitivity, 16, 68);
    const part = clamp((Math.abs(away) - DEAD_ZONE_DEG) / (lock - DEAD_ZONE_DEG), 0, 1);
    const wanted = Math.sign(away) * part ** 1.35;
    this.value += (wanted - this.value) * (1 - Math.exp(-dt / FOLLOW_S));
    if (wanted === 0 && Math.abs(this.value) < 0.004) this.value = 0;
    return this.value;
  }
}
