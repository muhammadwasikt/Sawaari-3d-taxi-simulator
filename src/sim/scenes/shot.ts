import { toBox, type Box, type Ground } from './ground';

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** Somebody a picture should show. */
export interface Watched {
  x: number;
  z: number;
  /** Heights of the head and of the body. */
  head: number;
  body: number;
  /** Less than 1 for places where somebody is only for a moment. */
  weight?: number;
}

export interface ShotWorld {
  ground: Ground;
  /** Vehicles, with their heights. */
  boxes: readonly Box[];
}

export interface Shot {
  eye: Point3;
  aim: Point3;
  /** Upright field of view in degrees. */
  fov: number;
  /** Share of what should be seen that is, from 0 to 1. */
  seen: number;
}

/** Whether nothing stands between two points. */
export function sees(from: Point3, to: Point3, { ground, boxes }: ShotWorld): boolean {
  const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z];
  const flat = Math.hypot(dx, dz);
  const n = Math.max(2, Math.ceil(flat / 0.65));
  const l2 = flat * flat || 1;
  const off = (x: number, z: number) => {
    const k = Math.max(0, Math.min(1, ((x - from.x) * dx + (z - from.z) * dz) / l2));
    return { k, d: Math.hypot(from.x + dx * k - x, from.z + dz * k - z) };
  };
  // Only what the line comes near to is looked at closely
  const touches = (b: Box) => !b.soft && off(b.x, b.z).d < b.halfL + b.halfW + 0.05;
  const near = [...boxes.filter(touches), ...ground.thingsNear((from.x + to.x) / 2, (from.z + to.z) / 2, flat / 2 + 1).filter((b) => (b.height ?? 0) > 1.1 && touches(b))];
  for (let i = 1; i < n; i++) {
    const k = i / n;
    const [x, y, z] = [from.x + dx * k, from.y + dy * k, from.z + dz * k];
    if (ground.isSolid(x, z)) return false;
    // Awnings and signs over the shops
    if (y > 2.2 && y < 3.7 && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => ground.isSolid(x + a * 1.1, z + b * 1.1))) return false;
    for (const b of near) if (y < (b.height ?? 1.5) - 0.05 && toBox(b, x, z) < 0.02) return false;
  }
  for (const p of ground.postsNear((from.x + to.x) / 2, (from.z + to.z) / 2, flat / 2 + 1)) {
    const { k, d } = off(p.x, p.z);
    if (k < 0.97 && d < p.radius + 0.06) return false;
  }
  for (const c of ground.crownsNear(from.x, from.z, flat + 4)) {
    const { k, d } = off(c.x, c.z);
    if (d < c.radius && from.y + dy * k > c.from) return false;
  }
  return true;
}

/** The angles between the middle of the picture and a point, sideways and upwards, in radians. */
function anglesTo(eye: Point3, aim: Point3, p: Point3): [number, number] {
  const yaw = Math.atan2(aim.x - eye.x, aim.z - eye.z);
  const flat = Math.hypot(p.x - eye.x, p.z - eye.z) || 0.01;
  let side = Math.atan2(p.x - eye.x, p.z - eye.z) - yaw;
  while (side > Math.PI) side -= Math.PI * 2;
  while (side < -Math.PI) side += Math.PI * 2;
  return [side, Math.atan2(p.y - eye.y, flat) - Math.atan2(aim.y - eye.y, Math.hypot(aim.x - eye.x, aim.z - eye.z) || 0.01)];
}

const NARROW = 34;
const WIDE = 60;

/** How much of the people a picture shows: 1 is everybody from head to body. */
export function shareSeen(shot: { eye: Point3; aim: Point3; fov: number }, people: readonly Watched[], aspect: number, world: ShotWorld, /** Below this it does not matter how much. */ least = 0): number {
  const up = ((shot.fov / 2) * Math.PI) / 180;
  const side = Math.atan(Math.tan(up) * aspect);
  let sum = 0;
  const all = people.reduce((s, p) => s + (p.weight ?? 1), 0);
  let left = all;
  for (const p of people) {
    const w = p.weight ?? 1;
    if (sum + left <= least * all) return 0;
    left -= w;
    for (const [y, part] of [[p.head, 0.55], [p.body, 0.45]] as const) {
      const at = { x: p.x, y, z: p.z };
      const [a, b] = anglesTo(shot.eye, shot.aim, at);
      if (Math.abs(a) < side * 0.92 && Math.abs(b) < up * 0.92 && sees(shot.eye, at, world)) sum += w * part;
    }
  }
  return all ? sum / all : 1;
}

/** A trunk before the lens spoils a picture even when it hides nobody. */
function inTheWay(shot: { eye: Point3; aim: Point3; fov: number }, r: number, aspect: number, ground: Ground): number {
  const { eye, aim } = shot;
  const half = Math.atan(Math.tan(((shot.fov / 2) * Math.PI) / 180) * aspect);
  let out = 0;
  for (const p of ground.postsNear((eye.x + aim.x) / 2, (eye.z + aim.z) / 2, r / 2 + 1)) {
    const d = Math.hypot(p.x - eye.x, p.z - eye.z);
    if (d < r && Math.abs(anglesTo(eye, aim, { x: p.x, y: aim.y, z: p.z })[0]) < half) out += Math.min(0.55, (p.radius / Math.max(0.3, d)) * 5);
  }
  // Neither does a bin or a box right in front of it
  for (const b of ground.thingsNear((eye.x + aim.x) / 2, (eye.z + aim.z) / 2, r / 2 + 1)) {
    const d = Math.hypot(b.x - eye.x, b.z - eye.z);
    if ((b.height ?? 0) > 0.45 && d < r * 0.75 && eye.y < 3 && Math.abs(anglesTo(eye, aim, { x: b.x, y: aim.y, z: b.z })[0]) < half + 0.2) out += Math.min(0.3, 0.7 / Math.max(0.5, d));
  }
  return Math.min(0.75, out);
}

export interface ShotWish {
  /** The side to look from, as the direction from the people to the camera. */
  from?: number;
  /** The nearest and the farthest distance in metres. */
  near?: number;
  far?: number;
  /** The picture before this one: a cut to nearly the same place looks like a jolt. */
  last?: { eye: Point3; aim: Point3 } | null;
}

/** Looks from many places round the people and takes the one that shows most of them. */
export function pickShot(people: readonly Watched[], aspect: number, world: ShotWorld, wish: ShotWish = {}): Shot {
  const { ground, boxes } = world;
  const all = people.reduce((s, p) => s + (p.weight ?? 1), 0) || 1;
  const mean = (f: (p: Watched) => number) => people.reduce((s, p) => s + f(p) * (p.weight ?? 1), 0) / all;
  const aim: Point3 = { x: mean((p) => p.x), y: Math.max(0.6, Math.min(1.15, mean((p) => (p.head + p.body) / 2))), z: mean((p) => p.z) };
  const spread = Math.max(...people.map((p) => Math.hypot(p.x - aim.x, p.z - aim.z)));
  // Two who face each other are seen from the side, so that neither back hides their hands
  const [one, two] = wish.from === undefined && people.length <= 4 ? people.slice(-2) : [];
  const pair = one && two ? Math.hypot(two.x - one.x, two.z - one.z) : 0;
  // What a place could reach at best is known without looking from there. The most promising come first, and
  // the search ends when no other can be better
  const places: { a: number; r: number; y: number; most: number }[] = [];
  for (const [y, high] of [[1.65, 0], [2.5, 0.03], [3.9, 0.07], [5.4, 0.12]] as const) {
    // A little nearer where a pavement is narrow
    for (const far of wish.near || y > 2 ? [0, 1.8, 4] : [0, -1.1, 1.8, 4]) {
      const r = Math.min(wish.far ?? Infinity, Math.max(wish.near ?? 4.4, spread * 1.25 + 2.6) + far * (wish.far ? 0.4 : 1));
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        const along = one && two && pair > 0.4 && pair < 2 ? Math.abs(((two.x - one.x) * Math.sin(a) + (two.z - one.z) * Math.cos(a)) / pair) : 0;
        const turned = wish.from === undefined ? 0 : (1 - Math.cos(a - wish.from)) / 2;
        const eye = { x: aim.x + Math.sin(a) * r, y, z: aim.z + Math.cos(a) * r };
        const same = wish.last && Math.hypot(eye.x - wish.last.eye.x, eye.y - wish.last.eye.y, eye.z - wish.last.eye.z) < 4.2 && Math.abs(anglesTo(eye, aim, { x: eye.x + wish.last.aim.x - wish.last.eye.x, y: eye.y, z: eye.z + wish.last.aim.z - wish.last.eye.z })[0]) < 0.6 ? 0.7 : 0;
        places.push({ a, r, y, most: 1 - same - turned * 0.9 - along * 0.3 - high - (far < 0 ? 0.05 : far * 0.012) });
      }
    }
  }
  places.sort((p, q) => q.most - p.most);
  let best: (Shot & { score: number }) | null = null;
  let looked = 0;
  for (const { a, r, y, most } of places) {
    // Nor is it worth going on for a picture that would be better by a hair
    if (best && (most <= best.score + 0.06 || (looked > 12 && best.score > 0.66) || (looked > 26 && best.score > 0.45) || looked > 60)) break;
    const eye: Point3 = { x: aim.x + Math.sin(a) * r, y, z: aim.z + Math.cos(a) * r };
    if (!ground.clear(eye.x, eye.z, 0.7) || boxes.some((b) => toBox(b, eye.x, eye.z) < 0.6 && y < (b.height ?? 1.5) + 0.5)) continue;
    // Under an awning or in the leaves of a tree nobody can film
    if (y > 1.9 && y < 4 && !ground.clear(eye.x, eye.z, 1.7)) continue;
    if (ground.crownsNear(eye.x, eye.z, 5).some((c) => y > c.from - 0.5 && Math.hypot(c.x - eye.x, c.z - eye.z) < c.radius + 0.5)) continue;
    let need = NARROW;
    for (const p of people) {
      for (const h of [p.head + 0.15, p.body]) {
        const [side, up] = anglesTo(eye, aim, { x: p.x, y: h, z: p.z });
        const wide = Math.min(1.4, Math.abs(side) * 1.16 + 0.03);
        need = Math.max(need, (2 * Math.max(Math.atan(Math.tan(wide) / aspect), Math.abs(up) * 1.2 + 0.03) * 180) / Math.PI);
      }
    }
    const shot = { eye, aim, fov: Math.min(WIDE, need) };
    const rest = most - inTheWay(shot, r, aspect, ground) - (ground.isRoad(eye.x, eye.z) ? 0 : 0.02);
    if (best && rest <= best.score) continue;
    looked++;
    const seen = shareSeen(shot, people, aspect, world, best ? best.score + 1 - rest : 0);
    const score = rest - 1 + seen;
    if (!best || score > best.score) best = { ...shot, seen, score };
  }
  // Between walls on all sides only the view from above is left
  return best ?? { eye: { x: aim.x + 0.8, y: 8, z: aim.z + 0.8 }, aim, fov: WIDE, seen: 0 };
}
