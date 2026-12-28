/** Steering with keys or arrow buttons, which know only on and off. Tilt and the wheel do not pass through here. */

export interface LanePlace {
  /** From the car's heading to that of the road a little ahead, in radians; left is positive. */
  turn: number;
  /** Metres to the right of the middle of the lane; null where the lane is not clear. */
  off: number | null;
}

export interface HandInput {
  dt: number;
  /** -1 (right) to 1 (left). */
  wanted: number;
  /** Forwards, m/s. */
  speedMs: number;
  /** 0.55 slow to 1.75 quick; 1 is usual. */
  sensitivity: number;
  maxAngleRad: number;
  wheelbase: number;
  lane: LanePlace | null;
}

/** Sideways push at which passengers begin to complain, m/s². */
const EASY = 5;

/** The part of the lock that makes sense at a speed. Slow, all of it. */
export function lockAt(speedMs: number, maxAngleRad: number, wheelbase: number): number {
  const v = Math.max(2.5, Math.abs(speedMs));
  return Math.min(1, Math.max(0.07, Math.atan((EASY * wheelbase * 0.78) / (1.12 * v * v)) / maxAngleRad));
}

/** The steering, -1 to 1, that drives a bend of this inverse radius; the counterpart of what the physics makes of it. */
export function steerFor(bend: number, speedMs: number, maxAngleRad: number, wheelbase: number): number {
  const fast = 1 - Math.min(0.46, Math.max(0, (Math.abs(speedMs) - 11) / 46));
  return Math.max(-1, Math.min(1, Math.atan((bend * wheelbase * 0.78) / 1.12) / (maxAngleRad * fast)));
}

export class HandSteering {
  steer = 0;
  private idleS = 0;
  private heldS = 0;
  private lastWanted = 0;
  private pastS = 0;

  reset(): void {
    this.steer = this.idleS = 0;
  }

  step(i: HandInput): number {
    const lock = lockAt(i.speedMs, i.maxAngleRad, i.wheelbase);
    const quick = Math.min(1.75, Math.max(0.55, i.sensitivity));
    this.idleS = Math.abs(i.wanted) > 0.02 ? 0 : this.idleS + i.dt;
    this.heldS = this.idleS > 0 || i.wanted * this.lastWanted < 0 ? 0 : this.heldS + i.dt;
    this.lastWanted = i.wanted;
    // A tap is a small correction; held, it builds up, the slower the faster the car is
    const full = (0.42 + Math.min(0.6, Math.abs(i.speedMs) * 0.05)) / quick;
    let goal = i.wanted * lock * Math.min(1, 0.2 + 0.8 * (this.heldS / full) ** 1.4);
    // Between junctions a key takes the car across its lane, about nine degrees off the road; only held on it turns further
    const away = i.lane?.off != null && i.speedMs > 4 && i.wanted * i.lane.turn < 0 ? Math.abs(i.lane.turn) : 0;
    this.pastS = away > 0.1 ? this.pastS + i.dt : 0;
    if (away > 0) goal *= Math.min(1, Math.max(0, (0.13 + Math.max(0, this.pastS - 0.7) * 0.9 - away) / 0.1));
    if (this.idleS > 0.12 && i.lane) goal = this.help(i, lock) * Math.min(1, (this.idleS - 0.12) / 0.35);
    // Back to the middle within a moment
    const most = (lock * i.dt * quick) / 0.14;
    this.steer += Math.min(most, Math.max(-most, goal - this.steer));
    return this.steer;
  }

  /** Hands off: along the road and gently to the middle of the lane, as a car runs in its tracks. */
  private help({ lane, speedMs, wheelbase, maxAngleRad }: HandInput, lock: number): number {
    if (!lane || speedMs < 3 || Math.abs(lane.turn) > 0.42) return 0;
    const near = lane.off !== null && speedMs > 5 && Math.abs(lane.off) < 2.4;
    const aim = lane.turn + (near ? Math.max(-0.1, Math.min(0.1, lane.off! / (10 + speedMs * 1.3))) : 0);
    const angle = Math.atan((2 * 0.78 * wheelbase * Math.sin(aim)) / (5 + speedMs * 0.55));
    return Math.max(-0.6 * lock, Math.min(0.6 * lock, (angle * 1.5) / maxAngleRad));
  }
}
