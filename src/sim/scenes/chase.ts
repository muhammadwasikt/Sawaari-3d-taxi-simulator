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

export interface GiveWay {
  eye: { x: number; z: number };
  car: { x: number; z: number };
  /** Metres a second. */
  velocity: { x: number; z: number };
  /** How far aside the camera stands now. */
  last: number;
  /** Trunks, posts and whatever else is as high as the camera. */
  posts: readonly { x: number; z: number; radius: number }[];
  isWall(x: number, z: number): boolean;
}

/** As far as the camera goes aside for a trunk. */
export const ASIDE_M = 1.5;
const AHEAD_S = [0, 0.25, 0.5, 0.75, 1];

/** How far a post is inside the strip between camera and car, from 0 (free) to 1 (in the middle of it). */
function covers(p: { x: number; z: number; radius: number }, ex: number, ez: number, cx: number, cz: number): number {
  const [dx, dz] = [cx - ex, cz - ez];
  const l2 = dx * dx + dz * dz || 1;
  const t = ((p.x - ex) * dx + (p.z - ez) * dz) / l2;
  if (t < -0.08 || t > 0.8) return 0;
  // The strip is as wide as the car at the far end and narrow at the lens
  const k = Math.max(0, Math.min(1, t));
  const wide = p.radius + 0.35 + 0.5 * k;
  return Math.max(0, 1 - Math.max(0, Math.hypot(ex + dx * k - p.x, ez + dz * k - p.z) - p.radius) / wide);
}

/**
 * How far the camera moves aside (to the right of the line to the car is positive) so that no trunk or
 * post comes between it and the car, now or within the next second.
 */
export function giveWay(w: GiveWay): number {
  if (!w.posts.length) return 0;
  const [dx, dz] = [w.car.x - w.eye.x, w.car.z - w.eye.z];
  const l = Math.hypot(dx, dz) || 1;
  const [rx, rz] = [-dz / l, dx / l];
  let best = 0;
  let least = Infinity;
  for (let o = -ASIDE_M; o <= ASIDE_M + 0.01; o += 0.3) {
    const [ex, ez] = [w.eye.x + rx * o, w.eye.z + rz * o];
    if (Math.abs(o) > 0.01 && wallNear(w.isWall, ex, ez, 0.4)) continue;
    let cost = Math.abs(o) * 0.1 + Math.abs(o - w.last) * 0.12;
    for (const s of AHEAD_S) for (const p of w.posts) cost += covers(p, ex + w.velocity.x * s, ez + w.velocity.z * s, w.car.x + w.velocity.x * s, w.car.z + w.velocity.z * s) * (1.3 - s);
    if (cost < least) [least, best] = [cost, o];
  }
  return Math.abs(best) < 0.01 ? 0 : best;
}

/** Lower than this the camera does not go for leaves. */
const LOWEST_M = 1.9;

/** The height, at most `eye.y`, from which no crown hangs between the camera and the car. Heights count from the car's ground. */
export function belowCrowns(eye: { x: number; y: number; z: number }, car: { x: number; z: number }, crowns: readonly { x: number; z: number; radius: number; from: number }[], margin = 0.6): number {
  const [dx, dz] = [car.x - eye.x, car.z - eye.z];
  const l = Math.hypot(dx, dz) || 1;
  let y = eye.y;
  for (const c of crowns) {
    const along = ((c.x - eye.x) * dx + (c.z - eye.z) * dz) / l;
    const off = Math.abs((c.x - eye.x) * dz - (c.z - eye.z) * dx) / l;
    const r = c.radius + margin;
    if (off >= r) continue;
    // The line is highest where it enters the crown, seen from the camera
    const half = Math.sqrt(r * r - off * off);
    const k = Math.max(0, along - half) / l;
    if (along + half < 0 || k > 0.85) continue;
    y = Math.min(y, (c.from - 0.3 - 1.2 * k) / (1 - k));
  }
  return Math.max(Math.min(LOWEST_M, eye.y), y);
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
    if (wallNear(world.isWall, x, z, LENS_M) || near.some((b) => high < (b.height ?? 1.5) + LENS_M * 0.6 && toBox(b, x, z) < LENS_M) || (high < 1.95 && world.people.some((p) => Math.hypot(p.x - x, p.z - z) < LENS_M + 0.2))) return Math.max(0, (i - 1) / n);
  }
  return 1;
}
