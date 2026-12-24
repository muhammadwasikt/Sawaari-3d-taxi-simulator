/** Keeps the streets around the player busy: where somebody may come from without being seen to appear. */

export interface Spot {
  x: number;
  z: number;
  /** Direction of travel there. */
  dirX: number;
  dirZ: number;
}

/** What the player sees, and where he is going. */
export interface View {
  x: number;
  z: number;
  headingRad: number;
  /** Whether a place is in the picture and no house stands in front of it. */
  seen: (x: number, z: number, reach?: number) => boolean;
}

/** Small steady random numbers, the same in every run. */
export class Dice {
  constructor(private seed = 7) {}
  next(): number {
    this.seed = (this.seed * 16807 + 11) % 2147483647;
    return this.seed / 2147483647;
  }
}

/** -1 behind the player to 1 straight ahead. */
export function bearing(view: View, x: number, z: number): number {
  const [dx, dz] = [x - view.x, z - view.z];
  const d = Math.hypot(dx, dz) || 1;
  return (dx * Math.sin(view.headingRad) + dz * Math.cos(view.headingRad)) / d;
}

/**
 * The best of some places between `min` and `max` metres from the player that `fits` lets
 * through. Places ahead are worth more, and those from where the way leads towards the
 * player's street, because whoever starts there is met rather than left behind.
 */
export function chooseSpot<S extends Spot>(
  spots: readonly S[],
  view: View,
  min: number,
  max: number,
  dice: Dice,
  fits: (s: S, distance: number) => boolean,
  /** What makes a place better or worse besides that. */
  worth: (s: S) => number,
  looks = 10
): S | null {
  const inReach = spots.filter((s) => {
    const d = Math.hypot(s.x - view.x, s.z - view.z);
    return d >= min && d <= max;
  });
  let best: S | null = null;
  let bestScore = -Infinity;
  for (let tries = 0, found = 0; tries < looks * 5 && found < looks && inReach.length > 0; tries++) {
    const k = Math.floor(dice.next() * inReach.length);
    const s = inReach[k];
    const d = Math.hypot(s.x - view.x, s.z - view.z);
    inReach[k] = inReach[inReach.length - 1];
    inReach.pop();
    if (!fits(s, d)) continue;
    found++;
    const towards = ((view.x - s.x) * s.dirX + (view.z - s.z) * s.dirZ) / d;
    const ahead = bearing(view, s.x, s.z);
    const score = ahead * 0.9 + (ahead > 0 ? towards * 0.5 : -towards * 0.1) - (d / max) * 0.7 + worth(s) + dice.next() * 0.35;
    if (score > bestScore) [best, bestScore] = [s, score];
  }
  return best;
}
