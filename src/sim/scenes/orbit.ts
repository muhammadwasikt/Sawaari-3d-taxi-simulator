import { follow } from './chase';
import { toBox, type Box, type Post } from './ground';

/**
 * The driving camera. It sits on a ball round the taxi whose size never changes: braking, starting and bumps
 * cannot move it nearer or farther. Only the angle follows softly, and where something is in the way the camera
 * goes round the taxi or higher and looks down, instead of coming close.
 */
export interface OrbitWish {
  car: { x: number; y: number; z: number };
  headingRad: number;
  /** Metres from the middle of the taxi to the lens. */
  reach: number;
  /** How far up it stands on an open street, in radians. */
  rise: number;
  speedMs: number;
  /** How quickly it follows a turn; 1 is the usual. */
  rate: number;
  dt: number;
  /** Behind a cut it is there at once. */
  cut: boolean;
  /** Top of the taxi. */
  roof: number;
  isWall(x: number, z: number): boolean;
  /** Vehicles and stands, with their heights. */
  boxes: readonly Box[];
  posts: readonly Post[];
  crowns: readonly { x: number; z: number; radius: number; from: number }[];
}

type Point = { x: number; y: number; z: number };

const MIDDLE_M = 1.2;
/** How far a lens keeps from everything, so that nothing is cut open by the picture. */
const LENS_M = 0.38;
const SIDES = [0, 0.16, -0.16, 0.32, -0.32, 0.5, -0.5, 0.75, -0.75, 1.05, -1.05, 1.4, -1.4, 1.8, -1.8];
const RISES = [0, 0.18, 0.4, 0.65, 0.9, 1.15];
const HIGHEST = 1.42;
/** So long a better place has to stay free before it goes back there. */
const STAYS_S = 1.5;
const FOLLOW_S = 0.35;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export const nearWall = (isWall: OrbitWish['isWall'], x: number, z: number, r: number): boolean => isWall(x, z) || isWall(x + r, z) || isWall(x - r, z) || isWall(x, z + r) || isWall(x, z - r);

/** Starts softly and stops softly, the same way whether the pictures come evenly or not. */
class Glide {
  at = 0;
  private speed = 0;

  set(at: number): void {
    this.at = at;
    this.speed = 0;
  }

  after(goal: number, rate: number, dt: number): { at: number; speed: number } {
    const far = this.at - goal;
    const c = this.speed + rate * far;
    const fade = Math.exp(-rate * dt);
    return { at: goal + (far + c * dt) * fade, speed: (this.speed - rate * c * dt) * fade };
  }

  take(next: { at: number; speed: number }): void {
    this.at = next.at;
    this.speed = next.speed;
  }
}

export class Orbit {
  /** Direction from the taxi to the camera, how far up it is, and the middle it turns round. */
  private bearing = 0;
  private up = 0;
  private round = new Glide();
  private high = new Glide();
  private y = 0;
  private lastHeading = 0;
  /** What it goes for. */
  private side = 0;
  private lift = 0;
  /** How long straight behind has been free. */
  private freeS = 0;
  private heldS = 0;
  private searchedS = 0;
  readonly eye: Point = { x: 0, y: 0, z: 0 };
  readonly aim: Point = { x: 0, y: 0, z: 0 };

  update(w: OrbitWish): void {
    const { dt, rise } = w;
    this.y = w.cut ? w.car.y : follow(this.y, this.y, w.car.y, 15, dt);
    if (w.cut) {
      this.side = this.lift = this.heldS = 0;
      this.freeS = STAYS_S;
      this.choose(w);
      this.bearing = w.headingRad + Math.PI + this.side;
      this.up = rise + this.lift;
      this.round.set(this.side);
      this.high.set(this.up);
      this.lastHeading = w.headingRad;
    } else {
      this.searchedS += dt;
      const off = this.side !== 0 || this.lift !== 0;
      const spoilt = this.spoilt(w, this.side, this.lift);
      if (spoilt >= 1 || (spoilt > 0.5 && this.searchedS > 0.3)) this.choose(w);
      else if (off && this.searchedS > 0.2) {
        // Back to the middle only once that has been free for a while: no to and fro
        this.freeS = this.spoilt(w, 0, 0) === 0 ? this.freeS + this.searchedS : 0;
        this.searchedS = 0;
        if (this.freeS >= STAYS_S) this.side = this.lift = 0;
      }
      // Softly after the turn of the taxi, the same way however unevenly the pictures come
      const from = this.bearing;
      const turned = wrap(w.headingRad - this.lastHeading);
      this.lastHeading = w.headingRad;
      const moved = -this.round.at;
      this.round.take(this.round.after(this.side, 3.4, dt));
      const to = from + wrap(w.headingRad + Math.PI + this.round.at - from);
      this.bearing = follow(from, to - turned - moved - this.round.at, to, w.rate / FOLLOW_S, dt);
      const wanted = rise + this.lift;
      this.heldS = Math.max(0, this.heldS - dt);
      const goal = wanted < this.up && this.heldS > 0 ? this.up : wanted;
      const next = this.high.after(goal, goal > this.up ? 4.5 : 2.2, dt);
      if (next.at >= this.up || this.free(w, this.bearing, next.at, 0)) this.high.take(next);
      else this.high.set(this.up);
      this.up = this.high.at;
    }
    // The last word: nothing between the taxi and the lens. Higher, never nearer
    if (!this.free(w, this.bearing, this.up, 0)) {
      let up = this.up;
      while (up < HIGHEST && !this.free(w, this.bearing, up, 0)) up = Math.min(HIGHEST, up + 0.06);
      if (up >= HIGHEST && !this.free(w, this.bearing, up, 0)) {
        // Shut in on this side even from above: round to the nearest side that is open
        const open = SIDES.flatMap((s) => [0.6, 1.1, HIGHEST].map((u) => ({ b: this.bearing + s * 1.7, u }))).find((o) => this.free(w, o.b, o.u, 0));
        if (open) [this.bearing, up] = [open.b, open.u];
      }
      const at = this.place(w, this.bearing, this.up);
      const inside = w.cut || nearWall(w.isWall, at.x, at.z, 0.2);
      this.up = inside ? up : Math.min(up, this.up + 2.6 * dt);
      this.high.set(this.up);
      this.heldS = STAYS_S;
    }
    Object.assign(this.eye, this.place(w, this.bearing, this.up));
    // The taxi stays at the same spot of the picture, however high the camera stands
    const [h, v] = [w.reach * Math.cos(rise), w.reach * Math.sin(rise)];
    const down = this.up - (rise - Math.atan2(v, h + 6.5));
    const flat = Math.cos(down) * 14;
    this.aim.x = this.eye.x - Math.sin(this.bearing) * flat;
    this.aim.z = this.eye.z - Math.cos(this.bearing) * flat;
    this.aim.y = this.eye.y - Math.sin(down) * 14;
  }

  private place(w: OrbitWish, bearing: number, up: number, ahead = 0): Point {
    const flat = w.reach * Math.cos(up);
    return {
      x: w.car.x + Math.sin(w.headingRad) * ahead + Math.sin(bearing) * flat,
      y: this.y + MIDDLE_M + w.reach * Math.sin(up),
      z: w.car.z + Math.cos(w.headingRad) * ahead + Math.cos(bearing) * flat,
    };
  }

  /** Whether nothing solid stands between the taxi and the lens. */
  private free(w: OrbitWish, bearing: number, up: number, ahead: number): boolean {
    const eye = this.place(w, bearing, up, ahead);
    const from = { x: w.car.x + Math.sin(w.headingRad) * ahead, y: this.y + w.roof, z: w.car.z + Math.cos(w.headingRad) * ahead };
    const [dx, dy, dz] = [eye.x - from.x, eye.y - from.y, eye.z - from.z];
    const n = Math.max(2, Math.ceil(Math.hypot(dx, dz) / 0.3));
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      const [x, y, z] = [from.x + dx * k, from.y + dy * k, from.z + dz * k];
      // Beside a house the first step is as near to it as the taxi itself
      if (nearWall(w.isWall, x, z, Math.min(LENS_M, 0.12 + i * 0.1))) return false;
      for (const b of w.boxes) if (y - this.y < (b.height ?? 1.5) + LENS_M * 0.6 && Math.abs(b.x - x) < 9 && Math.abs(b.z - z) < 9 && toBox(b, x, z) < LENS_M) return false;
    }
    // Shades and signs over the shops
    const high = eye.y - this.y;
    return high < 2.1 || high > 4.3 || !nearWall(w.isWall, eye.x, eye.z, 1.3);
  }

  /** Trunks and leaves in the picture, from 0 to 1. */
  private veiled(w: OrbitWish, bearing: number, up: number, ahead: number): number {
    const eye = this.place(w, bearing, up, ahead);
    const [cx, cz] = [eye.x - Math.sin(bearing) * w.reach * Math.cos(up), eye.z - Math.cos(bearing) * w.reach * Math.cos(up)];
    const [dx, dz] = [eye.x - cx, eye.z - cz];
    const l2 = dx * dx + dz * dz || 1;
    for (const p of w.posts) {
      const k = ((p.x - cx) * dx + (p.z - cz) * dz) / l2;
      if (k > 0.22 && k < 1.08 && Math.hypot(cx + dx * k - p.x, cz + dz * k - p.z) < p.radius + 0.35) return 1;
    }
    const low = MIDDLE_M;
    const rises = eye.y - this.y - low;
    for (const c of w.crowns) {
      for (let k = 0.2; k <= 1.05; k += 0.17) if (low + rises * k > c.from - 0.25 && Math.hypot(cx + dx * k - c.x, cz + dz * k - c.z) < c.radius + 0.3) return 0.8;
    }
    return 0;
  }

  /** 0 is a free view now and in a moment; 1 and more: something solid is in the way or about to be. */
  private spoilt(w: OrbitWish, side: number, lift: number): number {
    const [bearing, up] = [w.headingRad + Math.PI + side, w.rise + lift];
    const soon = w.speedMs * 0.5;
    if (!this.free(w, bearing, up, 0)) return 2;
    if (soon > 1 && !this.free(w, bearing, up, soon)) return 1;
    return (this.veiled(w, bearing, up, 0) + this.veiled(w, bearing, up, soon) + this.veiled(w, bearing, up, soon * 2)) / 3;
  }

  private choose(w: OrbitWish): void {
    this.searchedS = 0;
    this.freeS = 0;
    const lifts = [...RISES, -Math.min(0.13, w.rise - 0.1), -Math.min(0.2, w.rise - 0.1)];
    const ways = SIDES.flatMap((side) => lifts.map((lift) => ({ side, lift, cost: Math.abs(side) * 0.8 + Math.abs(lift) * (lift < 0 ? 1.5 : 1) + (w.cut ? 0 : Math.abs(side - this.side) * 0.5 + Math.abs(lift - this.lift) * 0.3) })));
    ways.sort((a, b) => a.cost - b.cost);
    let best = { side: this.side, lift: HIGHEST - w.rise, cost: 2.4 };
    for (const way of ways) {
      if (way.cost >= best.cost) break;
      const spoilt = this.spoilt(w, way.side, way.lift);
      const cost = way.cost + spoilt * 1.2;
      if (spoilt < 2 && cost < best.cost) best = { ...way, cost };
    }
    this.side = best.side;
    this.lift = best.lift;
  }
}
