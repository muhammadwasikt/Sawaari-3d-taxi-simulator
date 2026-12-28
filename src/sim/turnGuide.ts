import type { RoadGraph, DirectedEdge } from '../game/navigation';
import { RoadPath, junctionRadius, lanePath, type PathPose } from '../game/roadPath';

/**
 * Turning off with the gas held. Whoever steers to a side before a junction means the street on that side: the car
 * takes the speed off by itself, goes round into the lane of that street and is quick again as soon as the steering
 * is let go. Works for buttons, keys, wheel, tilt and stick alike; without a street on that side nothing of it happens.
 */

export interface TurnInput {
  dt: number;
  /** What the hand asks for, -1 (right) to 1 (left). */
  wanted: number;
  x: number;
  z: number;
  headingRad: number;
  speedMs: number;
  /** Nodes of the route to the passenger, to choose between two streets on the same side. */
  route: readonly string[];
}

export interface TurnOutput {
  /** Radius to be driven just now as its inverse, left positive; null: the hand steers alone. */
  bend: number | null;
  /** Speed above which the car slows down by itself, whatever the gas says. */
  mostMs: number | null;
}

/** So much steering means a turn and not a correction. */
const MEANT = 0.42;
/** Sideways push in a turn, m/s². A little more than a real driver would dare. */
const GRIP = 5.6;
/** How hard speed is taken off before the bend, m/s². */
const SLOWING = 8.5;
const LEAST_MS = 4.4;
const MOST_MS = 7.2;
const FREE: TurnOutput = { bend: null, mostMs: null };

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const headingOf = (p: PathPose) => Math.atan2(p.dirX, p.dirZ);

export class TurnGuide {
  private way: { path: RoadPath; bends: number[]; round: number; side: number; exit: number; done: boolean } | null = null;
  private along = 0;
  private heldS = 0;
  private side = 0;
  /** After a turn, until the steering has been let go once: what is still held is the end of that turn. */
  private restS = 0;
  private lanes = new Map<DirectedEdge, RoadPath>();
  private of: RoadGraph | null = null;

  reset(): void {
    this.way = null;
    this.heldS = this.restS = 0;
  }

  get active(): boolean {
    return this.way !== null;
  }

  step(i: TurnInput, graph: RoadGraph): TurnOutput {
    if (this.of !== graph) {
      this.of = graph;
      this.lanes.clear();
      this.reset();
    }
    const side = Math.abs(i.wanted) >= MEANT ? Math.sign(i.wanted) : 0;
    this.heldS = side !== 0 && side === this.side ? this.heldS + i.dt : 0;
    this.side = side;
    this.restS = side === 0 && !this.way ? 0 : Math.max(0, this.restS - i.dt);
    if (this.way && side === -this.way.side) this.way = null;
    if (!this.way && side !== 0 && this.restS <= 0 && this.heldS >= 0.05 && i.speedMs > 1.5) this.begin(i, side, graph);
    const { way } = this;
    if (!way) return FREE;

    const hit = way.path.project(i.x, i.z, 5);
    // Off the way by a knock or a push: the hand has the car again
    if (!hit) {
      this.way = null;
      return FREE;
    }
    this.along = Math.max(this.along, hit.along);
    const left = Math.abs(wrap(way.exit - i.headingRad));
    // Let go early the turn is given up, but not when the new street is nearly reached
    if (side === 0 && !way.done && left > 0.75) {
      this.way = null;
      return FREE;
    }
    if (!way.done && ((this.along >= way.round + 1 && left < 0.09) || this.along >= way.path.length - 0.5)) {
      way.done = true;
      this.restS = 0.9;
    }
    // Round: for a moment it runs on in its new lane while the hand is on its way back, and then listens to it again
    if (way.done && (this.restS <= 0 || this.along >= way.path.length - 0.5)) {
      this.way = null;
      return FREE;
    }
    // Looks ahead along the way, further the faster it goes
    const reach = Math.max(2.3, 1.2 + i.speedMs * 0.3 + i.speedMs * Math.min(0.13, i.dt) * 0.5);
    const aim = way.path.poseAt(Math.min(way.path.length, this.along + reach));
    const [dx, dz] = [aim.x - i.x, aim.z - i.z];
    const off = wrap(Math.atan2(dx, dz) - i.headingRad);
    const bend = (2 * Math.sin(off)) / Math.max(1.5, Math.hypot(dx, dz));
    let mostMs = Infinity;
    for (let k = 0; k < way.bends.length; k++) {
      const ahead = k - this.along;
      if (ahead < -1.5) continue;
      const here = Math.max(LEAST_MS, Math.min(MOST_MS, Math.sqrt(GRIP / Math.max(0.02, way.bends[k]))));
      // A picture may last long: brakes as if the bend began where the car is at its end
      const free = Math.max(0, ahead - i.speedMs * Math.min(0.15, i.dt) * 0.6);
      if (way.bends[k] > 0.035) mostMs = Math.min(mostMs, Math.sqrt(here * here + 2 * SLOWING * free));
    }
    return { bend, mostMs: Number.isFinite(mostMs) && !way.done ? mostMs : null };
  }

  private laneOf(edge: DirectedEdge, graph: RoadGraph): RoadPath {
    let lane = this.lanes.get(edge);
    if (!lane) this.lanes.set(edge, (lane = lanePath(edge.path, edge.segment, graph.nodesById.get(edge.fromNodeId)!, graph.nodesById.get(edge.toNodeId)!, graph.drivingSide)));
    return lane;
  }

  /** The nearest junction ahead with a street on that side, and the way round into it. */
  private begin(i: TurnInput, side: number, graph: RoadGraph): void {
    const [fx, fz] = [Math.sin(i.headingRad), Math.cos(i.headingRad)];
    const within = 14 + i.speedMs * 0.55;
    const near: { id: string; left: number; from: PathPose; before: number[]; back: string | null }[] = [];
    for (const node of graph.nodesById.values()) {
      const [dx, dz] = [node.x - i.x, node.z - i.z];
      if (Math.abs(dx) > 60 || Math.abs(dz) > 60 || node.isRoundabout) continue;
      const radius = junctionRadius(node);
      // Along the street that leads there, which may bend on the way
      let lane: { path: RoadPath; along: number; off: number; from: string } | null = null;
      for (const out of graph.adjacency.get(node.id) ?? []) {
        for (const edge of graph.adjacency.get(out.toNodeId) ?? []) {
          if (edge.segment !== out.segment || edge.toNodeId !== node.id) continue;
          const path = this.laneOf(edge, graph);
          const hit = path.project(i.x, i.z, 5);
          if (!hit || path.length - hit.along > within) continue;
          const at = path.poseAt(hit.along);
          if (at.dirX * fx + at.dirZ * fz < 0.8) continue;
          const off = (i.x - at.x) * at.dirZ - (i.z - at.z) * at.dirX;
          if (!lane || Math.abs(off) < Math.abs(lane.off)) lane = { path, along: hit.along, off, from: out.toNodeId };
        }
      }
      if (lane && lane.path.length - lane.along > 0.6) {
        const { path, along, off } = lane;
        const left = path.length - along;
        const before: number[] = [];
        // From where the car is gently over to its lane
        const over = Math.max(10, i.speedMs * 1.1);
        const beside = (d: number): PathPose => {
          const p = path.poseAt(along + d);
          const o = off * Math.max(0, 1 - d / over);
          return { ...p, x: p.x + p.dirZ * o, z: p.z - p.dirX * o };
        };
        for (let d = 0; d < left - 0.5; d += 1.5) {
          const p = beside(d);
          before.push(p.x, p.z);
        }
        near.push({ id: node.id, left, from: beside(left), before, back: lane.from });
        continue;
      }
      // Beside every lane, or in the junction already
      const ahead = dx * fx + dz * fz;
      if (ahead < -radius * 0.35 || ahead > radius + within - 1 || Math.abs(dx * fz - dz * fx) > radius + 4) continue;
      const mouth = Math.max(0, ahead - radius);
      near.push({ id: node.id, left: mouth, from: { x: i.x + fx * mouth, z: i.z + fz * mouth, dirX: fx, dirZ: fz }, before: mouth > 0.4 ? [i.x, i.z] : [], back: null });
    }
    near.sort((a, b) => a.left - b.left);
    for (const { id, from, before, back } of near) {
      const heading = headingOf(from);
      let best: { lane: RoadPath; score: number } | null = null;
      for (const edge of graph.adjacency.get(id) ?? []) {
        if (edge.against || edge.toNodeId === back) continue;
        const lane = this.laneOf(edge, graph);
        if (lane.length < 4) continue;
        const turn = wrap(headingOf(lane.poseAt(0)) - heading) * side;
        if (turn < 0.42 || turn > (back ? 2.7 : 2.2)) continue;
        const score = Math.abs(turn - 1.5) - (i.route.includes(edge.toNodeId) && i.route.includes(id) ? 1.2 : 0);
        if (!best || score < best.score) best = { lane, score };
      }
      if (!best) continue;
      const { lane } = best;
      const goal = lane.poseAt(0);
      // Too late for the usual bend: a wider one, further into the new street
      const room = (goal.x - from.x) * from.dirX + (goal.z - from.z) * from.dirZ;
      const into = !back && room < 4.5 ? Math.min(lane.length * 0.5, (4.5 - room) * 1.6) : 0;
      const round = RoadPath.curve(from, lane.poseAt(into)).points;
      const path = new RoadPath([...before, ...round, ...lane.slice(into + 0.6, Math.min(lane.length, into + 26)).points]);
      const bends: number[] = [];
      for (let s = 0; s <= path.length; s++) {
        const [a, b] = [path.poseAt(Math.max(0, s - 1.6)), path.poseAt(Math.min(path.length, s + 1.6))];
        bends.push(Math.abs(wrap(headingOf(b) - headingOf(a))) / 3.2);
      }
      this.way = { path, bends, round: new RoadPath([...before, ...round]).length, side, exit: headingOf(lane.poseAt(Math.min(lane.length, into + 3))), done: false };
      this.along = 0;
      return;
    }
  }
}
