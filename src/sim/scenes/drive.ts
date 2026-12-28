import type { DirectedEdge, RoadGraph } from '../../game/navigation';
import { laneOffset, lanePath, RoadPath, turnPath } from '../../game/roadPath';
import { atOnce, gapBetween, keeps, type Box, type Ground } from './ground';

/** A way along the streets for a vehicle of a scene, from pose to pose. */
export interface Drive {
  poses: { x: number; z: number; headingRad: number; /** Metres from the start. */ s: number }[];
  length: number;
}

export interface Size {
  halfW: number;
  halfL: number;
}

const STATION = 1.2;
const SIDE = 0.5;
/** So far a vehicle may leave its lane to get round something. */
const LANES = 12;

export const headingOf = (dirX: number, dirZ: number): number => Math.atan2(dirX, dirZ);

export function laneOf(graph: RoadGraph, edge: DirectedEdge): RoadPath {
  return lanePath(edge.path, edge.segment, graph.nodesById.get(edge.fromNodeId)!, graph.nodesById.get(edge.toNodeId)!, graph.drivingSide);
}

/** The lanes of several roads and the turns between them as one line. `starts` says where each road begins on it. */
export function chain(graph: RoadGraph, edges: readonly DirectedEdge[]): { path: RoadPath; starts: number[] } {
  const points: number[] = [];
  const starts: number[] = [];
  let length = 0;
  const add = (p: RoadPath) => {
    points.push(...(points.length ? p.points.slice(2) : p.points));
    length += p.length;
  };
  edges.forEach((e, i) => {
    const lane = laneOf(graph, e);
    if (i > 0) add(turnPath(graph.nodesById.get(e.fromNodeId)!, laneOf(graph, edges[i - 1]), lane, graph.drivingSide));
    starts.push(length);
    add(lane);
  });
  return { path: new RoadPath(points), starts };
}

/**
 * Follows `path` from `from` to `to` and swings out where something stands in the way. The offsets
 * are measured to the right of the lane. Null when there is no way through.
 */
export const follow = (...args: Parameters<typeof followSteps>): Drive | null => atOnce(followSteps(...args));

export function* followSteps(ground: Ground, path: RoadPath, from: number, to: number, size: Size, others: readonly Box[], opts: { start?: number; end?: number | null; gap?: number; /** Where the vehicle is now, to begin exactly there. */ from?: { x: number; z: number; headingRad: number } } = {}): Generator<void, Drive | null> {
  const n = Math.max(2, Math.round((to - from) / STATION));
  const step = (to - from) / n;
  const width = LANES * 2 + 1;
  const gap = opts.gap ?? 0.5;
  const at = (i: number, o: number, slope: number): Box => {
    const p = path.poseAt(from + i * step);
    const lateral = (o - LANES) * SIDE;
    return { x: p.x - p.dirZ * lateral, z: p.z + p.dirX * lateral, headingRad: headingOf(p.dirX, p.dirZ) - Math.atan(slope), ...size };
  };
  // Whoever starts close to something may leave it, but not come closer
  const first = path.poseAt(from);
  const start: Box = { x: first.x - first.dirZ * (opts.start ?? 0), z: first.z + first.dirX * (opts.start ?? 0), headingRad: headingOf(first.dirX, first.dirZ), ...size };
  const gaps = others.map((b) => Math.max(0.02, Math.min(gap, gapBetween(start, b) - 0.05)));
  /** Those that can be in the way at all on each row. */
  const rows: number[][] = [];
  const nearRow = (i: number): number[] => {
    const p = path.poseAt(from + i * step);
    return (rows[i] ??= others.flatMap((b, k) => (Math.hypot(b.x - p.x, b.z - p.z) < LANES * SIDE + size.halfL + size.halfW + b.halfL + b.halfW + gap ? [k] : [])));
  };
  const memo = new Map<number, number>();
  /** What it costs to be here; Infinity when there is no room. */
  const price = (i: number, o: number, move: number): number => {
    const key = (i * width + o) * 3 + move + 1;
    const known = memo.get(key);
    if (known !== undefined) return known;
    const box = at(i, o, (move * SIDE) / step);
    let c = Infinity;
    if (nearRow(i).every((k) => keeps(box, others[k], gaps[k])) && ground.fits(box, 0.12)) c = ground.offRoad(box) * 6 + Math.abs(o - LANES) * 0.05;
    memo.set(key, c);
    return c;
  };
  const cell = (offset: number) => Math.max(0, Math.min(width - 1, Math.round(offset / SIDE) + LANES));
  let costs = new Float64Array(width).fill(Infinity);
  const startCell = cell(opts.start ?? 0);
  costs[startCell] = 0;
  // Where it came from, for each place and each way it was moving
  const back: Int8Array[] = [];
  for (let i = 1; i <= n; i++) {
    yield;
    const next = new Float64Array(width).fill(Infinity);
    const came = new Int8Array(width).fill(9);
    // Ways that already cost far more than the best are not worth looking at
    const worth = costs.reduce((m, c) => Math.min(m, c), Infinity) + 5;
    for (let o = 0; o < width; o++) {
      for (const move of [0, -1, 1]) {
        const p = o - move;
        if (p < 0 || p >= width || costs[p] > worth || !Number.isFinite(costs[p])) continue;
        const c = costs[p] + price(i, o, move) + (move ? 0.22 : 0);
        if (c < next[o]) {
          next[o] = c;
          came[o] = move;
        }
      }
    }
    back.push(came);
    costs = next;
  }
  let o = -1;
  if (opts.end === null || opts.end === undefined) {
    for (let i = 0; i < width; i++) if (Number.isFinite(costs[i]) && (o < 0 || costs[i] < costs[o])) o = i;
  } else if (Number.isFinite(costs[cell(opts.end)])) o = cell(opts.end);
  if (o < 0) return null;
  const offsets = [o];
  for (let i = n - 1; i >= 0; i--) offsets.unshift((o -= back[i][o]));

  const line = offsets.map((k, i) => {
    const b = at(i, k, 0);
    return [b.x, b.z] as [number, number];
  });
  if (opts.start !== undefined) {
    // Exactly from where the vehicle is, not from the nearest line of the grid
    const p = path.poseAt(from);
    line[0] = opts.from ? [opts.from.x, opts.from.z] : [p.x - p.dirZ * opts.start, p.z + p.dirX * opts.start];
  }
  const facing = opts.from ? { dirX: Math.sin(opts.from.headingRad), dirZ: Math.cos(opts.from.headingRad) } : path.poseAt(from);
  if (opts.end !== null && opts.end !== undefined) {
    const p = path.poseAt(to);
    line[line.length - 1] = [p.x - p.dirZ * opts.end, p.z + p.dirX * opts.end];
  }
  // Only who stands in a tight place already may begin in one
  const tight = opts.from !== undefined && !ground.fits({ ...opts.from, ...size }, 0.03);
  for (const rounds of [3, 1, 0]) {
    yield;
    const drive = smooth(line, rounds, facing, path.poseAt(to));
    const ok = drive.poses.every((p) => {
      const box = { ...p, ...size };
      return (p.s < 0.5 && tight) || (ground.fits(box, 0.03) && others.every((b, k) => keeps(box, b, gaps[k] * 0.8)));
    });
    // Where it turns sharply a corner of the car may touch a wall between two poses
    const swings = drive.poses.some((p, i) => {
      const q = drive.poses[i + 1];
      if (!q || Math.cos(q.headingRad - p.headingRad) > 0.99) return false;
      return [0.25, 0.5, 0.75].some((t) => {
        const box = { ...poseOn(drive, p.s + (q.s - p.s) * t), ...size };
        return !(p.s < 0.5 && tight) && !ground.fits(box, 0);
      });
    });
    if (ok && !swings) return drive;
  }
  return null;
}

/** Rounds the corners of a line and reads the headings from it. */
function smooth(line: [number, number][], rounds: number, first: { dirX: number; dirZ: number }, last: { dirX: number; dirZ: number }): Drive {
  let pts = line;
  for (let r = 0; r < rounds; r++) {
    pts = pts.map((p, i) => (i < 1 || i > pts.length - 2 ? p : [(pts[i - 1][0] + 2 * p[0] + pts[i + 1][0]) / 4, (pts[i - 1][1] + 2 * p[1] + pts[i + 1][1]) / 4]));
  }
  const path = new RoadPath(pts.flat());
  const poses: Drive['poses'] = [];
  const n = Math.max(2, Math.ceil(path.length / 0.4));
  for (let i = 0; i <= n; i++) {
    const s = (path.length * i) / n;
    const p = path.poseAt(s);
    const [a, b] = [path.poseAt(s - 1.3), path.poseAt(s + 1.3)];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    // It begins the way it stands now, and at its end it stands along the street
    const end = Math.max(0, 1 - (path.length - s) / 1.3);
    const start = Math.max(0, 1 - s / 1.3);
    const len = Math.hypot(dx, dz) || 1;
    poses.push({ x: p.x, z: p.z, s, headingRad: headingOf((dx / len) * (1 - end) * (1 - start) + last.dirX * end + first.dirX * start, (dz / len) * (1 - end) * (1 - start) + last.dirZ * end + first.dirZ * start) });
  }
  return { poses, length: path.length };
}

export function poseOn(drive: Drive, s: number): { x: number; z: number; headingRad: number } {
  const { poses } = drive;
  const d = Math.max(0, Math.min(drive.length, s));
  let i = Math.max(0, Math.min(poses.length - 2, Math.floor((d / (drive.length || 1)) * (poses.length - 1))));
  while (i > 0 && poses[i].s > d) i--;
  while (i < poses.length - 2 && poses[i + 1].s < d) i++;
  const [a, b] = [poses[i], poses[i + 1]];
  const t = Math.max(0, Math.min(1, (d - a.s) / (b.s - a.s || 1)));
  let turn = b.headingRad - a.headingRad;
  while (turn > Math.PI) turn -= Math.PI * 2;
  while (turn < -Math.PI) turn += Math.PI * 2;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, headingRad: a.headingRad + turn * t };
}

/** The fastest it may go at `s`, so that corners are taken at a sane pace and it stops at the end. */
export function paceOn(drive: Drive, s: number, top: number, stops: boolean): number {
  let v = top;
  for (let d = 0; d < 34; d += 2) {
    const [a, b] = [poseOn(drive, s + d - 1.5), poseOn(drive, s + d + 1.5)];
    let bend = Math.abs(b.headingRad - a.headingRad) % (Math.PI * 2);
    if (bend > Math.PI) bend = Math.PI * 2 - bend;
    const corner = Math.max(3.2, Math.sqrt(4.5 / Math.max(0.001, bend / 3)));
    v = Math.min(v, Math.sqrt(corner * corner + 2 * 4.5 * d));
  }
  return stops ? Math.min(v, Math.sqrt(2 * 3.2 * Math.max(0, drive.length - s)) + 0.25) : v;
}

/** The same streets for vehicles with a siren, which may also use a one-way street the other way. */
export function sirenGraph(graph: RoadGraph): RoadGraph {
  const adjacency = new Map<string, DirectedEdge[]>();
  for (const [id, edges] of graph.adjacency) adjacency.set(id, [...edges]);
  for (const edges of graph.adjacency.values()) {
    for (const e of edges) {
      if (!e.segment.oneWay) continue;
      const back: DirectedEdge = { ...e, fromNodeId: e.toNodeId, toNodeId: e.fromNodeId, path: e.path.reversed(), against: true };
      const list = adjacency.get(back.fromNodeId);
      if (list) list.push(back);
      else adjacency.set(back.fromNodeId, [back]);
    }
  }
  return { ...graph, adjacency };
}

export interface Place {
  edge: DirectedEdge;
  along: number;
  offset: number;
  box: Box;
}

/** Places on the streets round a point where a vehicle of this size has room, `gap` metres from any other. */
export const placesNear = (...args: Parameters<typeof placesNearSteps>): Place[] => atOnce(placesNearSteps(...args));

export function* placesNearSteps(graph: RoadGraph, ground: Ground, at: { x: number; z: number }, reach: number, size: Size, others: readonly Box[], gap = 1.7): Generator<void, Place[]> {
  const out: Place[] = [];
  for (const edges of graph.adjacency.values()) {
    for (const edge of edges) {
      if (!edge.path.project(at.x, at.z, reach + 4)) continue;
      const lane = laneOf(graph, edge);
      const kerbward = graph.drivingSide === 'right' ? 1 : -1;
      const room = edge.segment.width / 2 - Math.abs(laneOffset(edge.segment, graph.drivingSide)) - size.halfW - 0.2;
      for (let along = size.halfL + 0.3; along < lane.length - size.halfL * 0.6; along += 1) {
        const p = lane.poseAt(along);
        if (Math.hypot(p.x - at.x, p.z - at.z) > reach) continue;
        yield;
        const most = Math.ceil(Math.max(0, room) / 0.5);
        // A one-way street has a kerb on both sides that may be stood at
        for (let k = edge.segment.oneWay ? -most : -3; k <= most; k++) {
          const offset = Math.max(-Math.max(1.5, room), Math.min(k * 0.5, Math.max(0, room))) * kerbward;
          const box: Box = { x: p.x - p.dirZ * offset, z: p.z + p.dirX * offset, headingRad: headingOf(p.dirX, p.dirZ), ...size };
          if (!others.every((o) => keeps(box, o, gap))) continue;
          if (ground.offRoad(box) > 0.14 || !ground.fits(box)) continue;
          out.push({ edge, along, offset, box });
        }
      }
    }
  }
  return out;
}

/** Ways that lead onto `edge`, as chains of roads that end with it, longest first within `reach` metres. */
export function waysTo(graph: RoadGraph, edge: DirectedEdge, along: number, reach: number): { edges: DirectedEdge[]; length: number }[] {
  const incoming = new Map<string, DirectedEdge[]>();
  for (const list of graph.adjacency.values()) for (const e of list) incoming.set(e.toNodeId, [...(incoming.get(e.toNodeId) ?? []), e]);
  const out: { edges: DirectedEdge[]; length: number }[] = [];
  const grow = (edges: DirectedEdge[], length: number) => {
    if (out.length > 160) return;
    const before = (incoming.get(edges[0].fromNodeId) ?? []).filter((e) => e.fromNodeId !== edges[0].toNodeId && !edges.includes(e));
    if (length >= reach || before.length === 0 || edges.length > 9) {
      out.push({ edges, length });
      return;
    }
    for (const e of before) grow([e, ...edges], length + e.distance);
  };
  grow([edge], along);
  return out;
}

/**
 * The shortest way from a place on a road to a road that `goal` accepts, with the metres along it where
 * the goal lies. Turning back costs extra.
 */
export function wayFrom(graph: RoadGraph, from: DirectedEdge, along: number, goal: (e: DirectedEdge) => number | null, longest = 260): DirectedEdge[] | null {
  const here = goal(from);
  if (here !== null && here > along + 1) return [from];
  const best = new Map<DirectedEdge, number>([[from, 0]]);
  const back = new Map<DirectedEdge, DirectedEdge>();
  const open = new Set([from]);
  while (open.size) {
    let e: DirectedEdge | null = null;
    for (const o of open) if (!e || best.get(o)! < best.get(e)!) e = o;
    open.delete(e!);
    if (e !== from && goal(e!) !== null) {
      const way = [e!];
      while (way[0] !== from) way.unshift(back.get(way[0])!);
      return way;
    }
    if (best.get(e!)! > longest) return null;
    for (const next of graph.adjacency.get(e!.toNodeId) ?? []) {
      if (next === from) continue;
      const c = best.get(e!)! + next.distance + (next.toNodeId === e!.fromNodeId ? 60 : 0) + (next.against ? 45 : 0);
      if (c >= (best.get(next) ?? Infinity)) continue;
      best.set(next, c);
      back.set(next, e!);
      open.add(next);
    }
  }
  return null;
}

/** A way onward from a road, straight on where possible, at least `length` metres. */
export function wayOn(graph: RoadGraph, edge: DirectedEdge, along: number, length: number): DirectedEdge[] {
  const out = [edge];
  let left = length - (laneOf(graph, edge).length - along);
  while (left > 0 && out.length < 9) {
    const last = out[out.length - 1];
    const end = last.path.poseAt(last.path.length);
    const onward = (graph.adjacency.get(last.toNodeId) ?? []).filter((e) => e.toNodeId !== last.fromNodeId && !out.includes(e));
    if (!onward.length) break;
    const turn = (e: DirectedEdge) => {
      const p = e.path.poseAt(0);
      return p.dirX * end.dirX + p.dirZ * end.dirZ - (e.against ? 3 : 0);
    };
    const next = onward.reduce((a, b) => (turn(b) > turn(a) ? b : a));
    out.push(next);
    left -= next.distance;
  }
  return out;
}
