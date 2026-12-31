import { RoadPath } from '../game/roadPath';
import { atOnce, footpathSteps, type Box, type Ground } from './scenes/ground';

type Spot = { x: number; z: number };

/** Room that somebody who walks needs to each side of the middle of the body. */
export const BODY_M = 0.28;
const STEP_M = 0.5;
/** Side steps that are looked at, away from the road (+) and towards it. */
const ASIDE = [0, -0.25, 0.25, -0.5, 0.5, -0.75, 0.75, -1, 1, -1.25, 1.25, 1.5, 1.75, 2, 2.25, 2.5];

/** A pavement line, bent round everything that stands on it. */
export interface Walkway {
  path: RoadPath;
  /** Metres from both ends of the pavement that cannot be walked, because something fills it. */
  opens: number;
  closes: number;
}

/**
 * Bends a line along the pavement round trees, posts, benches and corners of houses, and keeps it off
 * the road. Where nothing gets past, it falls into pieces.
 */
export function layWalkways(line: RoadPath, outward: 1 | -1, ground: Ground): Walkway[] {
  const work = layInSteps(line, outward, ground);
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}

/** The same with a stop every few metres, so that a long street can be spread over several pictures. */
export function* layInSteps(line: RoadPath, outward: 1 | -1, ground: Ground): Generator<void, Walkway[]> {
  const n = Math.floor(line.length / STEP_M);
  if (n < 4) return [];
  const poses = Array.from({ length: n + 1 }, (_, i) => line.poseAt((i * line.length) / n));
  const at = (i: number, aside: number): Spot => {
    const p = poses[i];
    return { x: p.x - p.dirZ * aside * outward, z: p.z + p.dirX * aside * outward };
  };
  const known = new Map<number, boolean>();
  const free = (i: number, a: number) => {
    const key = i * 100 + a;
    let ok = known.get(key);
    if (ok === undefined) {
      const p = at(i, ASIDE[a]);
      ok = !ground.isRoad(p.x, p.z) && ground.clear(p.x, p.z, BODY_M + 0.04);
      known.set(key, ok);
    }
    return ok;
  };
  const out: Walkway[] = [];
  let cost = new Map<number, { cost: number; from: number }>();
  let trail: Map<number, { cost: number; from: number }>[] = [];
  let begin = 0;
  const close = (end: number) => {
    if (trail.length >= 10) {
      let a = [...trail[trail.length - 1]].reduce((best, next) => (next[1].cost < best[1].cost ? next : best))[0];
      const points: number[] = [];
      for (let i = trail.length - 1; i >= 0; i--) {
        const p = at(begin + i, ASIDE[a]);
        points.unshift(p.x, p.z);
        a = trail[i].get(a)!.from;
      }
      out.push({ path: new RoadPath(points), opens: begin * STEP_M, closes: (n - end) * STEP_M });
    }
    trail = [];
  };
  for (let i = 0; i <= n; i++) {
    if (i % 8 === 7) yield;
    const next = new Map<number, { cost: number; from: number }>();
    // As long as the middle is free and nobody has stepped aside there is nothing to choose
    const onlyMiddle = trail.length > 0 && cost.size === 1 && cost.has(0) && free(i, 0) && (i + 4 > n || [1, 2, 3, 4].every((k) => free(i + k, 0)));
    for (let a = 0; a < (onlyMiddle ? 1 : ASIDE.length); a++) {
      if (!free(i, a)) continue;
      if (trail.length === 0) {
        next.set(a, { cost: Math.abs(ASIDE[a]) * 0.2, from: -1 });
        continue;
      }
      let best: { cost: number; from: number } | null = null;
      for (const [b, c] of cost) {
        const turn = Math.abs(ASIDE[a] - ASIDE[b]);
        if (turn > 0.51) continue;
        const total = c.cost + turn * 1.2 + Math.abs(ASIDE[a]) * 0.12;
        if (!best || total < best.cost) best = { cost: total, from: b };
      }
      if (best) next.set(a, best);
    }
    if (next.size === 0) {
      if (trail.length) close(i - 1);
      begin = i + 1;
    } else trail.push(next);
    cost = next;
  }
  if (trail.length) close(n);
  return out;
}

export interface Crossover {
  points: Spot[];
  /** It leads over a road. */
  road: boolean;
}

/** From the end of one pavement to the beginning of another: round the corner, or across. */
export const linkWays = (...args: Parameters<typeof linkSteps>): Crossover | null => atOnce(linkSteps(...args));

export function* linkSteps(ground: Ground, from: Spot, to: Spot, others: readonly Box[], mayCross: boolean): Generator<void, Crossover | null> {
  const far = Math.hypot(to.x - from.x, to.z - from.z);
  if (far < 0.4) return { points: [to], road: false };
  if (far > 34) return null;
  const longest = far * 1.7 + 6;
  const round = yield* footpathSteps(ground, from, to, others, BODY_M, longest, (x, z) => !ground.isRoad(x, z));
  if (round) return { points: round.slice(1), road: false };
  if (!mayCross) return null;
  const over = yield* footpathSteps(ground, from, to, others, BODY_M, far * 1.4 + 4);
  return over && { points: over.slice(1), road: true };
}
