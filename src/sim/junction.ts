import type { DirectedEdge } from '../game/navigation';
import type { RoadPath } from '../game/roadPath';

/** What a driver has to know about another vehicle to keep clear of it. */
export interface OnRoute {
  edge: DirectedEdge;
  nextEdge: DirectedEdge;
  lane: RoadPath;
  turn: RoadPath;
  inTurn: boolean;
  along: number;
  index: number;
}

/** Metres left until the vehicle is on its next road. */
const toNext = (a: OnRoute): number => (a.inTurn ? a.turn.length - a.along : a.lane.length - a.along + a.turn.length);

/**
 * How far `b` is ahead of `a` along the way that `a` is going to take, or null when it is
 * not on it. Two vehicles that turn into the same road count too: the one that will be
 * there first leads.
 */
export function aheadOnRoute(a: OnRoute, b: OnRoute): number | null {
  const same = a.edge === b.edge;
  if (!b.inTurn) {
    if (same && !a.inTurn) return behind(b.along - a.along, a, b);
    if (b.edge === a.nextEdge) return toNext(a) + b.along;
    return null;
  }
  if (b.nextEdge !== a.nextEdge) return null;
  // On the curve, or about to be; from another road it matters only close to the junction
  if (!a.inTurn && !same && a.lane.length - a.along > 14) return null;
  return behind(toNext(a) - toNext(b), a, b);
}

function behind(distance: number, a: OnRoute, b: OnRoute): number | null {
  if (distance > 0) return distance;
  return distance === 0 && a.index > b.index ? 0.01 : null;
}

/** Whether two ways through a junction come closer than `clear` metres. */
export function waysCross(a: RoadPath, b: RoadPath, clear: number): boolean {
  const points = (p: RoadPath) => {
    const n = Math.max(2, Math.ceil(p.length / 1.2));
    return Array.from({ length: n + 1 }, (_, i) => p.poseAt((p.length * i) / n));
  };
  const other = points(b);
  return points(a).some((p) => other.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < clear));
}
