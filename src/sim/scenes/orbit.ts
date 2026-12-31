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
const SIDES = [0, 0.16, -0.16, 0.32, -0.32, 0.5, -0.5, 0.75, -0.75, 1.05, -1.05, 1.4, -1.4, 1.8, -1.8, 2.2, -2.2];
/** Steeper than this it looks down on the roof: only where no other place at all is left. */
const STEEP = 0.61;
const HIGHEST = 1.42;
/** It climbs and sinks at a metre and a half a second. */
const CLIMB_MS = 1.5;
/** Where neither side nor height helps it may come as near as this, slowly, and slower back. */
const NEAREST_M = 5.2;
/** So long a better place has to stay free before it goes back there. */
const STAYS_S = 1.5;
const FOLLOW_S = 0.35;
/** Radians a second at which it goes round to another side, at most. */
const ROUND_S = 1.2;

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
  private near = 0;
  /** Metres to the lens now. */
  private reach = 0;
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
      this.side = this.lift = this.near = this.heldS = 0;
      this.freeS = STAYS_S;
      this.reach = w.reach;
      this.choose(w);
      this.reach = w.reach - this.near;
      this.bearing = w.headingRad + Math.PI + this.side;
      this.up = rise + this.lift;
      this.round.set(this.side);
      this.high.set(this.up);
      this.lastHeading = w.headingRad;
    } else {
      this.searchedS += dt;
      const off = this.side !== 0 || this.lift !== 0 || this.near !== 0;
      const spoilt = this.spoilt(w, this.side, this.lift);
      if (spoilt >= 1 || (spoilt > 0.5 && this.searchedS > 0.3)) this.choose(w);
      else if (off && this.searchedS > 0.2) {
        // Back to the middle only once that has been free for a while: no to and fro
        this.freeS = this.spoilt(w, 0, 0) === 0 && this.leads(w, 0, 0) ? this.freeS + this.searchedS : 0;
        this.searchedS = 0;
        if (this.freeS >= STAYS_S) this.side = this.lift = this.near = 0;
      }
      // Softly after the turn of the taxi, the same way however unevenly the pictures come
      const from = this.bearing;
      const turned = wrap(w.headingRad - this.lastHeading);
      this.lastHeading = w.headingRad;
      const moved = -this.round.at;
      const next = this.round.after(this.side, 3.4, dt);
      const swing = ROUND_S * dt;
      if (Math.abs(next.at - this.round.at) > swing) Object.assign(next, { at: this.round.at + Math.sign(next.at - this.round.at) * swing, speed: Math.sign(next.at - this.round.at) * ROUND_S });
      this.round.take(next);
      const to = from + wrap(w.headingRad + Math.PI + this.round.at - from);
      this.bearing = follow(from, to - turned - moved - this.round.at, to, w.rate / FOLLOW_S, dt);
      // Beside a standing taxi it never glides from a free place into a wall: it stays, and that is its place now
      if (w.speedMs < 2 && this.free(w, from, this.up, 0) && !this.free(w, this.bearing, this.up, 0)) {
        this.bearing = from;
        this.side = wrap(from - w.headingRad - Math.PI);
        this.round.set(this.side);
        [this.lift, this.freeS, this.searchedS] = [Math.max(0, this.up - rise), 0, 0];
      }
      const wanted = rise + this.lift;
      this.heldS = Math.max(0, this.heldS - dt);
      const goal = wanted < this.up && this.heldS > 0 ? this.up : wanted;
      const height = this.high.after(goal, goal > this.up ? 4.5 : 2.2, dt);
      const most = (CLIMB_MS / this.reach) * dt;
      if (Math.abs(height.at - this.up) > most) Object.assign(height, { at: this.up + Math.sign(height.at - this.up) * most, speed: (Math.sign(height.at - this.up) * most) / dt });
      const back = w.reach - this.near - this.reach;
      this.reach += Math.max(-1.5 * dt, Math.min(0.8 * dt, back));
      if (height.at >= this.up || this.free(w, this.bearing, height.at, 0)) this.high.take(height);
      else this.high.set(this.up);
      this.up = this.high.at;
    }
    // The last word: nothing between the taxi and the lens. Round it by the shortest way, never nearer
    if (!this.free(w, this.bearing, this.up, 0)) {
      const at = this.place(w, this.bearing, this.up);
      const inside = w.cut || nearWall(w.isWall, at.x, at.z, 0.2) || w.boxes.some((b) => at.y - this.y < (b.height ?? 1.5) + 0.2 && toBox(b, at.x, at.z) < 0.2);
      let best: { b: number; u: number; cost: number } | null = null;
      for (let u = this.up; u <= Math.max(STEEP, this.up); u += 0.09) for (let d = 0; d <= 2.2; d += 0.06) {
        const cost = d + (u - this.up) * 2.5;
        if (best && cost >= best.cost) break;
        for (const s of d ? [1, -1] : [1]) if (this.free(w, this.bearing + s * d, u, 0)) {
          best = { b: this.bearing + s * d, u, cost };
          break;
        }
      }
      if (!best) {
        // Shut in on all sides: from above
        let u = this.up;
        while (u < HIGHEST && !this.free(w, this.bearing, u, 0)) u = Math.min(HIGHEST, u + 0.06);
        best = { b: this.bearing, u, cost: 9 };
      }
      const [round, climb] = inside ? [9, 9] : [ROUND_S * dt, (CLIMB_MS / this.reach) * dt];
      const by = Math.max(-round, Math.min(round, best.b - this.bearing));
      this.bearing += by;
      this.round.set(this.round.at + by);
      this.up += Math.min(climb, best.u - this.up);
      this.high.set(this.up);
      this.heldS = STAYS_S;
      // The way to where it wanted to go leads past a wall: it goes for the free place beside it and stays there, or
      // it would be pulled to the wall and pushed back again and again
      if (best.cost < 9) [this.side, this.lift, this.freeS, this.searchedS] = [this.round.at + (inside ? 0 : best.b - this.bearing), (inside ? this.up : best.u) - rise, 0, 0];
    }
    Object.assign(this.eye, this.place(w, this.bearing, this.up));
    // Whatever happens, never inside a house, and be it for one picture
    for (let k = 0.95; k > 0.3 && nearWall(w.isWall, this.eye.x, this.eye.z, 0.1); k -= 0.05) {
      const at = this.place(w, this.bearing, this.up);
      for (const d of ['x', 'y', 'z'] as const) this.eye[d] = (d === 'y' ? this.y + MIDDLE_M : w.car[d]) * (1 - k) + at[d] * k;
    }
    // The taxi stays at the same spot of the picture, however high the camera stands
    const [h, v] = [w.reach * Math.cos(rise), w.reach * Math.sin(rise)];
    const down = this.up - (rise - Math.atan2(v, h + 6.5));
    const flat = Math.cos(down) * 14;
    this.aim.x = this.eye.x - Math.sin(this.bearing) * flat;
    this.aim.z = this.eye.z - Math.cos(this.bearing) * flat;
    this.aim.y = this.eye.y - Math.sin(down) * 14;
  }

  private place(w: OrbitWish, bearing: number, up: number, ahead = 0): Point {
    const flat = this.reach * Math.cos(up);
    return {
      x: w.car.x + Math.sin(w.headingRad) * ahead + Math.sin(bearing) * flat,
      y: this.y + MIDDLE_M + this.reach * Math.sin(up),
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
    const [cx, cz] = [eye.x - Math.sin(bearing) * this.reach * Math.cos(up), eye.z - Math.cos(bearing) * this.reach * Math.cos(up)];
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

  /** Whether nothing solid stands on the way round to a side. */
  private leads(w: OrbitWish, side: number, lift: number): boolean {
    const [from, far] = [this.round.at, side - this.round.at];
    const n = Math.ceil(Math.abs(far) / 0.18);
    for (let i = 1; i < n; i++) if (!this.free(w, w.headingRad + Math.PI + from + (far * i) / n, w.rise + lift, 0)) return false;
    return true;
  }

  private choose(w: OrbitWish): void {
    this.searchedS = 0;
    this.freeS = 0;
    const lifts = [0, 0.18, STEEP - w.rise, -Math.min(0.13, w.rise - 0.1), -Math.min(0.2, w.rise - 0.1)];
    const ways = SIDES.flatMap((side) => lifts.map((lift) => ({ side, lift, near: 0, cost: Math.abs(side) * 0.6 + Math.abs(lift) * 1.5 + (w.cut ? 0 : Math.abs(side - this.side) * 0.5 + Math.abs(lift - this.lift) * 0.3) })));
    ways.sort((a, b) => a.cost - b.cost);
    let best = { side: this.side, lift: STEEP - w.rise, near: 0, cost: 9 };
    const now = this.reach;
    // Nearer only where that finds a free place and the whole distance does not
    for (const near of [0, Math.max(0, w.reach - NEAREST_M)]) {
      this.reach = w.reach - near;
      for (const way of ways) {
        if (way.cost >= best.cost) break;
        const spoilt = this.spoilt(w, way.side, way.lift);
        let cost = way.cost + spoilt * 1.2;
        // A place on the far side of a wall is not reached by gliding round
        if (!w.cut && spoilt < 1.5 && cost < best.cost && !this.leads(w, way.side, way.lift)) cost += 1.6;
        if (spoilt < 1.5 && cost < best.cost) best = { ...way, near, cost };
      }
      if (best.cost < 9) break;
    }
    this.reach = now;
    this.near = best.near;
    this.side = best.side;
    this.lift = best.lift;
  }
}
