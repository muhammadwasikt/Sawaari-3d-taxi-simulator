import { toBox, type Box } from './ground';
import { nearWall } from './orbit';

/**
 * Follows a point that moves, `rate` a second, and gives the same way whether the pictures come evenly or
 * not. Easing towards the end point alone would trail further behind in a short picture than in a long one,
 * and the car would tremble before the camera.
 */
export function follow(at: number, from: number, to: number, rate: number, dt: number): number {
  if (dt <= 0) return at;
  const trail = (to - from) / dt / rate;
  return to - trail + (at - from + trail) * Math.exp(-rate * dt);
}

/** How far a lens keeps from everything, so that nothing is cut open by the picture. */
const LENS_M = 0.38;

/**
 * How much of the way from above the taxi to the camera is free, from 0 to 1. Looks along the whole
 * way: a place that is free itself may lie behind a bus or a wall.
 */
export function freeWay(
  from: { x: number; y: number; z: number },
  eye: { x: number; y: number; z: number },
  world: { isWall(x: number, z: number): boolean; boxes: readonly Box[]; people: readonly { x: number; z: number }[]; ground: number }
): number {
  const [dx, dy, dz] = [eye.x - from.x, eye.y - from.y, eye.z - from.z];
  const far = Math.hypot(dx, dy, dz);
  const n = Math.max(1, Math.ceil(far / 0.2));
  const near = world.boxes.filter((b) => Math.hypot(b.x - from.x, b.z - from.z) < far + b.halfL + 1);
  for (let i = 1; i <= n; i++) {
    const k = i / n;
    const [x, y, z] = [from.x + dx * k, from.y + dy * k, from.z + dz * k];
    const high = y - world.ground;
    if (nearWall(world.isWall, x, z, LENS_M) || near.some((b) => high < (b.height ?? 1.5) + LENS_M * 0.6 && toBox(b, x, z) < LENS_M) || (high < 1.95 && world.people.some((p) => Math.hypot(p.x - x, p.z - z) < LENS_M + 0.2))) return Math.max(0, (i - 1) / n);
  }
  return 1;
}
