import { toBox, type Box } from './ground';

export interface ChaseWish {
  car: { x: number; z: number };
  /** Where the car points. */
  headingRad: number;
  back: number;
  height: number;
  /** How far round the car the camera stood last. */
  lastSide: number;
  isWall(x: number, z: number): boolean;
  /** Lorries and buses the camera could end up in. */
  tall?: readonly Box[];
}

export interface ChasePlace {
  x: number;
  y: number;
  z: number;
  /** Turned from straight behind the car, in radians. */
  side: number;
}

/** Nearer than this the roof fills the picture. */
export const NEAREST_M = 4.2;
const SIDES = [0, 0.16, -0.16, 0.32, -0.32, 0.5, -0.5, 0.7, -0.7, 0.95, -0.95, 1.25, -1.25, 1.6, -1.6];

const wallNear = (isWall: ChaseWish['isWall'], x: number, z: number, r: number): boolean =>
  isWall(x, z) || isWall(x + r, z) || isWall(x - r, z) || isWall(x, z + r) || isWall(x, z - r);

const inTall = (w: ChaseWish, x: number, z: number): boolean => (w.tall ?? []).some((b) => toBox(b, x, z) < 0.3);

/** Free way from the car in a direction, up to `most`. */
function room(w: ChaseWish, dx: number, dz: number, most: number): number {
  for (let d = 0.4; d <= most; d += 0.4) if (wallNear(w.isWall, w.car.x + dx * d, w.car.z + dz * d, d < 1.6 ? 0.25 : 0.75) || inTall(w, w.car.x + dx * d, w.car.z + dz * d)) return Math.max(0, d - 0.4);
  return most;
}

/** How many of the car's corners a wall hides from a place. */
function cornersHidden(w: ChaseWish, x: number, z: number): number {
  const [sin, cos] = [Math.sin(w.headingRad), Math.cos(w.headingRad)];
  let n = 0;
  for (const [a, b] of [[0.9, -2.1], [-0.9, -2.1], [0.9, 2.1], [-0.9, 2.1]]) {
    const [cx, cz] = [w.car.x + cos * a + sin * b, w.car.z - sin * a + cos * b];
    for (let k = 0.08; k < 1; k += 0.08) if (w.isWall(cx + (x - cx) * k, cz + (z - cz) * k)) {
      n++;
      break;
    }
  }
  return n;
}

/** Behind the car, or slid round it along a wall, or above it where nothing else is left. */
export function chasePlace(w: ChaseWish): ChasePlace {
  let best = { side: 0, d: 0, score: -Infinity };
  for (const side of SIDES) {
    const a = w.headingRad + Math.PI + side;
    const d = room(w, Math.sin(a), Math.cos(a), w.back);
    // A place that keeps its distance beats a straight one that does not; no jumping to and fro
    const score = Math.min(1, d / w.back) + (d >= NEAREST_M ? 0.6 : 0) - Math.abs(side) * 0.45 - Math.min(0.12, Math.abs(side - w.lastSide) * 0.12);
    if (side === 0 && d >= w.back && Math.abs(w.lastSide) < 0.05) {
      best = { side, d, score };
      break;
    }
    if (score <= best.score) continue;
    const seen = score - 0.3 * cornersHidden(w, w.car.x + Math.sin(a) * d, w.car.z + Math.cos(a) * d);
    if (seen > best.score) best = { side, d, score: seen };
  }
  const a = w.headingRad + Math.PI + best.side;
  // The sharp corner of a house can lie between two steps
  while (best.d > 0.5 && w.isWall(w.car.x + Math.sin(a) * best.d, w.car.z + Math.cos(a) * best.d)) best.d -= 0.3;
  const place = { x: w.car.x + Math.sin(a) * best.d, y: w.height + (1 - best.d / w.back) * 1.4, z: w.car.z + Math.cos(a) * best.d, side: best.side };
  return keepClear(place, w);
}

/** Lifts the camera when it would come too close to the car. */
export function keepOff(at: { x: number; y: number; z: number }, car: { x: number; y: number; z: number }): void {
  const flat = Math.hypot(at.x - car.x, at.z - car.z);
  if (flat < NEAREST_M) at.y = Math.max(at.y, car.y + Math.sqrt(NEAREST_M ** 2 - flat ** 2));
}

/** Never closer to the car than allowed, not under an awning, and not in a bus. `y` counts from the car's ground. */
export function keepClear<T extends { x: number; y: number; z: number }>(at: T, w: Pick<ChaseWish, 'car' | 'isWall' | 'tall'>): T {
  const flat = Math.hypot(at.x - w.car.x, at.z - w.car.z);
  const least = flat < NEAREST_M ? Math.sqrt(NEAREST_M ** 2 - flat ** 2) + 0.7 : 0;
  // Shades and balconies hang between a person's head and the first floor
  if (wallNear(w.isWall, at.x, at.z, 1.7)) at.y = least > 2.05 ? Math.max(4.3, least) : Math.min(at.y, 2.05);
  else at.y = Math.max(at.y, least);
  for (const b of w.tall ?? []) if ((b.height ?? 0) > at.y - 0.4 && toBox(b, at.x, at.z) < 0.4) at.y = (b.height ?? 0) + 0.6;
  return at;
}
