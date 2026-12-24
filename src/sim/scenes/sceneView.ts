export interface Spot {
  x: number;
  y: number;
  z: number;
}

export interface Surroundings {
  /** From the scene's own axes to the world. */
  toWorld(x: number, z: number): { x: number; z: number };
  inBuilding(x: number, z: number): boolean;
  /** Trees, lamps and signs. */
  /** Leaves of a tree at this height. */
  inLeaves?(x: number, y: number, z: number): boolean;
  posts: readonly { x: number; z: number }[];
  /** The car in the middle of the scene, half its width and length, and its height. */
  car: { halfW: number; halfL: number; height: number } | null;
}

const WALL = 1000;
const CAR = 300;

/**
 * How much of the scene is hidden from a place: walls count most, then the car itself,
 * then every post in the line of sight. 0 is a free view.
 */
export function hiddenFrom(spot: Spot, targets: readonly Spot[], around: Surroundings): number {
  const eye = around.toWorld(spot.x, spot.z);
  let score = 0;
  for (const [dx, dz] of [[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]]) if (around.inBuilding(eye.x + dx, eye.z + dz)) score += WALL;
  if (around.inLeaves?.(eye.x, spot.y, eye.z)) score += WALL;
  for (const t of targets) {
    const far = Math.hypot(t.x - spot.x, t.z - spot.z);
    const steps = Math.ceil(far / 0.25);
    let wall = false;
    let car = false;
    for (let i = 1; i < steps; i++) {
      const k = i / steps;
      const [x, y, z] = [spot.x + (t.x - spot.x) * k, spot.y + (t.y - spot.y) * k, spot.z + (t.z - spot.z) * k];
      const p = around.toWorld(x, z);
      wall ||= around.inBuilding(p.x, p.z);
      car ||= Boolean(around.car && Math.abs(x) < around.car.halfW - 0.1 && Math.abs(z) < around.car.halfL - 0.1 && y < around.car.height - 0.15);
    }
    if (wall) score += WALL;
    if (car) score += CAR;
    const end = around.toWorld(t.x, t.z);
    const [lx, lz] = [end.x - eye.x, end.z - eye.z];
    const l2 = lx * lx + lz * lz || 1;
    for (const post of around.posts) {
      const k = ((post.x - eye.x) * lx + (post.z - eye.z) * lz) / l2;
      if (k < -0.05 || k > 0.95) continue;
      const off = Math.hypot(eye.x + lx * k - post.x, eye.z + lz * k - post.z);
      // A post close to the camera covers far more of the picture
      if (off < 0.32 + (1 - Math.max(0, k)) * 0.45) score += k < 0.35 ? 3 : 1;
    }
  }
  // One that hides nobody still spoils the picture when it stands in the middle of it
  const n = targets.length || 1;
  const mid = around.toWorld(targets.reduce((s, t) => s + t.x / n, 0), targets.reduce((s, t) => s + t.z / n, 0));
  const look = Math.atan2(mid.x - eye.x, mid.z - eye.z);
  const reach = Math.hypot(mid.x - eye.x, mid.z - eye.z);
  for (const post of around.posts) {
    const d = Math.hypot(post.x - eye.x, post.z - eye.z);
    if (d < reach && Math.cos(Math.atan2(post.x - eye.x, post.z - eye.z) - look) > 0.88) score += 0.5;
  }
  return score;
}

/** The first of the best places; they are listed from the finest picture to the last resort. */
export function pickSpot(spots: readonly Spot[], targets: readonly Spot[], around: Surroundings): { spot: Spot; hidden: number } {
  let best = { spot: spots[0], hidden: Infinity };
  for (const spot of spots) {
    const hidden = hiddenFrom(spot, targets, around);
    if (hidden < best.hidden) best = { spot, hidden };
    if (hidden === 0) break;
  }
  return best;
}

/** Places on one side of the car only: `side` 1 is its left. `z` is the middle of the action. */
export function sideSpots(side: 1 | -1, halfW: number, z: number): Spot[] {
  const spots: Spot[] = [];
  for (const [out, along, y] of [
    // From behind first: the open door hides whoever gets in from a camera in front
    [2.7, -2.7, 1.6], [3.3, -1.7, 1.6], [2.0, -3.4, 1.65], [1.5, -3.8, 1.75], [3.6, -0.6, 1.7], [1.1, -4.2, 1.9], [2.4, -1.4, 2.4], [1.7, -2.4, 2.5], [1.2, -2.9, 2.7], [0.8, -4.6, 2.3], [0.5, -3.4, 2.9],
    [3.2, 1.6, 1.6], [2.6, 2.7, 1.6], [1.9, 3.5, 1.7], [1.2, 4.2, 1.9], [2.4, 1.6, 2.4], [1.7, 2.4, 2.5], [1.2, 2.9, 2.7], [0.8, 4.6, 2.3], [0.5, 3.4, 2.9],
  ]) spots.push({ x: side * (halfW + out), y, z: z + along });
  return spots;
}

/** Boarding, getting out and paying: the rear door, somebody standing at it, and the front window. */
export function kerbStage(kerb: 1 | -1, halfW: number, rearZ: number, frontZ: number): { targets: Spot[]; spots: Spot[] } {
  return {
    targets: [{ x: kerb * (halfW + 0.05), y: 0.95, z: rearZ + 0.25 }, { x: kerb * (halfW + 0.4), y: 1.35, z: rearZ }, { x: kerb * (halfW + 0.4), y: 1.25, z: frontZ + 0.3 }],
    spots: sideSpots(kerb, halfW, (rearZ + frontZ) / 2),
  };
}
