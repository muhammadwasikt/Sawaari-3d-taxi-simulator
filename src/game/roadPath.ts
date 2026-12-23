import type { DrivingSide, RoadNode, RoadSegment } from '../types';

export interface PathPose {
  x: number;
  z: number;
  /** Unit direction of travel. */
  dirX: number;
  dirZ: number;
}

export interface PathProjection {
  /** Straight-line distance from the point to the path. */
  distance: number;
  /** Metres travelled along the path at the closest point. */
  along: number;
}

/** A polyline measured in metres. Lateral offsets are positive to the right of travel. */
export class RoadPath {
  readonly length: number;
  private readonly cumulative: number[];
  private readonly minX: number;
  private readonly maxX: number;
  private readonly minZ: number;
  private readonly maxZ: number;

  constructor(readonly points: readonly number[]) {
    const cumulative = [0];
    let minX = points[0];
    let maxX = points[0];
    let minZ = points[1];
    let maxZ = points[1];
    for (let i = 2; i < points.length; i += 2) {
      const x = points[i];
      const z = points[i + 1];
      cumulative.push(cumulative[cumulative.length - 1] + Math.hypot(x - points[i - 2], z - points[i - 1]));
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    this.cumulative = cumulative;
    this.length = cumulative[cumulative.length - 1];
    this.minX = minX;
    this.maxX = maxX;
    this.minZ = minZ;
    this.maxZ = maxZ;
  }

  reversed(): RoadPath {
    const out: number[] = [];
    for (let i = this.points.length - 2; i >= 0; i -= 2) out.push(this.points[i], this.points[i + 1]);
    return new RoadPath(out);
  }

  poseAt(distance: number): PathPose {
    const { points, cumulative } = this;
    const d = Math.max(0, Math.min(this.length, distance));
    let i = 1;
    while (i < cumulative.length - 1 && cumulative[i] < d) i++;
    const ax = points[i * 2 - 2];
    const az = points[i * 2 - 1];
    const bx = points[i * 2];
    const bz = points[i * 2 + 1];
    const len = cumulative[i] - cumulative[i - 1] || 1;
    const t = (d - cumulative[i - 1]) / len;
    return {
      x: ax + (bx - ax) * t,
      z: az + (bz - az) * t,
      dirX: (bx - ax) / len,
      dirZ: (bz - az) / len,
    };
  }

  /** Closest point on the path, or null when it cannot be within `maxDistance`. */
  project(x: number, z: number, maxDistance = Infinity): PathProjection | null {
    if (
      x < this.minX - maxDistance ||
      x > this.maxX + maxDistance ||
      z < this.minZ - maxDistance ||
      z > this.maxZ + maxDistance
    ) {
      return null;
    }
    const { points, cumulative } = this;
    let best = Infinity;
    let along = 0;
    for (let i = 1; i < cumulative.length; i++) {
      const ax = points[i * 2 - 2];
      const az = points[i * 2 - 1];
      const vx = points[i * 2] - ax;
      const vz = points[i * 2 + 1] - az;
      const lenSq = vx * vx + vz * vz;
      const t = lenSq < 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / lenSq));
      const d = Math.hypot(x - ax - vx * t, z - az - vz * t);
      if (d < best) {
        best = d;
        along = cumulative[i - 1] + t * Math.sqrt(lenSq);
      }
    }
    return best <= maxDistance ? { distance: best, along } : null;
  }

  /** Parallel path `lateral` metres to the right of travel. */
  offset(lateral: number): RoadPath {
    if (lateral === 0) return this;
    const { points } = this;
    const n = points.length / 2;
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const prev = Math.max(0, i - 1);
      const next = Math.min(n - 1, i + 1);
      const [inX, inZ] = i > 0 ? unit(points, prev, i) : unit(points, i, next);
      const [outX, outZ] = i < n - 1 ? unit(points, i, next) : unit(points, prev, i);
      let nx = -(inZ + outZ);
      let nz = inX + outX;
      const len = Math.hypot(nx, nz) || 1;
      nx /= len;
      nz /= len;
      // Mitre so the offset stays parallel, limited so sharp bends do not spike
      const cosHalf = Math.max(0.5, nx * -inZ + nz * inX);
      out.push(points[i * 2] + (nx * lateral) / cosHalf, points[i * 2 + 1] + (nz * lateral) / cosHalf);
    }
    return new RoadPath(out);
  }

  slice(from: number, to: number): RoadPath {
    const a = this.poseAt(from);
    const b = this.poseAt(to);
    const out = [a.x, a.z];
    for (let i = 0; i < this.cumulative.length; i++) {
      if (this.cumulative[i] > from + 0.01 && this.cumulative[i] < to - 0.01) {
        out.push(this.points[i * 2], this.points[i * 2 + 1]);
      }
    }
    out.push(b.x, b.z);
    return new RoadPath(out);
  }

  static forSegment(segment: RoadSegment, from: RoadNode, to: RoadNode): RoadPath {
    return new RoadPath(segment.points ?? [from.x, from.z, to.x, to.z]);
  }

  /** Smooth curve that leaves `a` and enters `b` along their directions. */
  static curve(a: PathPose, b: PathPose): RoadPath {
    let best = RoadPath.curveWith(a, b, 1);
    let bend = best.sharpest(a, b);
    // Between lanes that lie close together a wide swing would end in a loop
    for (const scale of [0.75, 0.55, 0.4, 0.25, 1.4]) {
      if (bend < 0.45) break;
      const other = RoadPath.curveWith(a, b, scale);
      const its = other.sharpest(a, b);
      if (its < bend - 0.05) [best, bend] = [other, its];
    }
    return best;
  }

  /** Largest change of direction between two neighbouring pieces, ends included, in radians. */
  private sharpest(a: PathPose, b: PathPose): number {
    let worst = 0;
    let [x, z] = [a.dirX, a.dirZ];
    const turn = (nx: number, nz: number) => {
      worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, nx * x + nz * z))));
      [x, z] = [nx, nz];
    };
    for (let i = 1; i < this.points.length / 2; i++) turn(...unit(this.points, i - 1, i));
    turn(b.dirX, b.dirZ);
    return worst;
  }

  private static curveWith(a: PathPose, b: PathPose, scale: number): RoadPath {
    const gap = Math.hypot(b.x - a.x, b.z - a.z);
    const uTurn = a.dirX * b.dirX + a.dirZ * b.dirZ < -0.7;
    const handle = (uTurn ? Math.max(4, gap * 0.9) : gap * 0.4) * scale;
    const c1x = a.x + a.dirX * handle;
    const c1z = a.z + a.dirZ * handle;
    const c2x = b.x - b.dirX * handle;
    const c2z = b.z - b.dirZ * handle;
    const steps = Math.max(2, Math.min(16, Math.ceil(gap / 1.2)));
    const out: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const s = 1 - t;
      const k0 = s * s * s;
      const k1 = 3 * s * s * t;
      const k2 = 3 * s * t * t;
      const k3 = t * t * t;
      out.push(k0 * a.x + k1 * c1x + k2 * c2x + k3 * b.x, k0 * a.z + k1 * c1z + k2 * c2z + k3 * b.z);
    }
    return new RoadPath(out);
  }
}

function unit(points: readonly number[], i: number, j: number): [number, number] {
  const dx = points[j * 2] - points[i * 2];
  const dz = points[j * 2 + 1] - points[i * 2 + 1];
  const len = Math.hypot(dx, dz) || 1;
  return [dx / len, dz / len];
}

export const ROUNDABOUT_RADIUS = 13.5;
export const ROUNDABOUT_LANE_RADIUS = 8.9;

export function junctionRadius(node: RoadNode): number {
  return node.isRoundabout ? ROUNDABOUT_RADIUS : (node.radius ?? 8.6);
}

/** Signed distance from the centreline to the lane a car should use. */
export function laneOffset(segment: RoadSegment, side: DrivingSide): number {
  if (segment.oneWay) return 0;
  return segment.width * 0.24 * (side === 'right' ? 1 : -1);
}

/** The drivable lane of a road between its two junctions, in the direction of `path`. */
export function lanePath(
  path: RoadPath,
  segment: RoadSegment,
  from: RoadNode,
  to: RoadNode,
  side: DrivingSide
): RoadPath {
  const limit = path.length * 0.42;
  return path
    .slice(Math.min(limit, junctionRadius(from)), path.length - Math.min(limit, junctionRadius(to)))
    .offset(laneOffset(segment, side));
}

/** Path through a junction from the end of one lane to the start of the next. */
export function turnPath(node: RoadNode, laneIn: RoadPath, laneOut: RoadPath, side: DrivingSide): RoadPath {
  const a = laneIn.poseAt(laneIn.length);
  const b = laneOut.poseAt(0);
  if (!node.isRoundabout) return RoadPath.curve(a, b);

  // Around the island: anticlockwise seen from above where traffic keeps right, clockwise where it keeps left
  const sign = side === 'right' ? 1 : -1;
  const start = Math.atan2(a.x - node.x, a.z - node.z) + sign * 0.42;
  const end = Math.atan2(b.x - node.x, b.z - node.z) - sign * 0.42;
  let sweep = end - start;
  while (sweep * sign <= 0) sweep += sign * Math.PI * 2;
  if (Math.abs(sweep) > Math.PI * 1.9) return RoadPath.curve(a, b);
  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / 0.22));
  const ring: PathPose[] = [];
  for (let i = 0; i <= steps; i++) {
    const theta = start + (sweep * i) / steps;
    ring.push({
      x: node.x + Math.sin(theta) * ROUNDABOUT_LANE_RADIUS,
      z: node.z + Math.cos(theta) * ROUNDABOUT_LANE_RADIUS,
      dirX: sign * Math.cos(theta),
      dirZ: -sign * Math.sin(theta),
    });
  }
  const entry = RoadPath.curve(a, ring[0]).points;
  const exit = RoadPath.curve(ring[ring.length - 1], b).points;
  return new RoadPath([...entry, ...ring.slice(1).flatMap((p) => [p.x, p.z]), ...exit.slice(2)]);
}
