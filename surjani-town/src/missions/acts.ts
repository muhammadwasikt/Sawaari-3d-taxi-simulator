import type { Chase, Escort, Fare, Hold, Job, Person, Rounds, Seek } from './jobs.ts';
import type { Door } from './places.ts';
import type { Router, Spot } from './route.ts';

/** The player as a job sees him */
export interface Me { x: number; y: number; z: number; speed: number; /** at the wheel of */ car: { kind: string; x: number; z: number; speed: number; turn: number } | null }
export interface Standing { who: Person; at: Spot & { heading: number }; /** above the ground */ up?: number; /** metres walked: he goes along */ walks?: number; busy?: boolean }
export interface Rider { x: number; z: number; yaw: number; speed: number; look: number; spin: number }
/** Where a job takes place, and the time for it */
export interface Plan { job: Job; giver: Door; spots: Door[]; time: number; length: number }
export interface End { ok: boolean; /** of the tip */ share: number }
/** What a job tells the outside while it runs */
export interface Voice { says(who: Person, text: string): void; sound(what: 'given' | 'lose' | 'beat' | 'beat2' | 'horn' | 'bleat', at?: Spot): void; /** the nearest vehicle of a kind that stands about */ vehicle(kind: string, near: Spot): Spot | null }
export interface Thing { part: 'goat' | 'kite' | 'ladder'; x: number; y: number; z: number; heading: number; /** metres walked, or seconds in the wind */ t: number; lean: number }
export type Use = 'give' | 'take' | 'fetch' | 'pull';

/** One job under way. Every kind has its own way of playing; all of them speak this language. */
export interface Act {
  readonly text: string;
  readonly target: Spot | null;
  /** seconds, or -1 */ readonly left: number;
  readonly meter: { word: string; v: number; note: string; /** -1 to 1: something that has to stay in the middle */ lean?: number } | null;
  readonly people: Standing[];
  readonly guest: Person | null;
  readonly carry: string | null;
  readonly things: Thing[];
  readonly riders: Rider[];
  /** Both hands are needed here: walking keys go to `hand`, and the player stands at this place */ readonly held: (Spot & { heading: number }) | null;
  hand(x: number): void;
  /** false while the street has no current */ readonly power: boolean;
  offer(me: Me): Use | null;
  use(me: Me): End | null;
  step(dt: number, me: Me): End | null;
  /** A few numbers from which the job goes on after a reload */ keep(): number[];
}

const REACH = 2.3;
const away = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const share = (v: number, none: number, full: number) => Math.max(0, Math.min(1, (v - none) / (full - none)));

/** The point after so many metres of a way */
function along(p: number[], metres: number): Spot {
  for (let i = 0; i + 3 < p.length; i += 2) {
    const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    if (metres <= l) return { x: p[i] + ((p[i + 2] - p[i]) * metres) / (l || 1), z: p[i + 1] + ((p[i + 3] - p[i + 1]) * metres) / (l || 1) };
    metres -= l;
  }
  return { x: p[p.length - 2], z: p[p.length - 1] };
}

class Base {
  get meter(): Act['meter'] { return null; }
  get guest(): Person | null { return null; }
  get carry(): string | null { return null; }
  get things(): Thing[] { return []; }
  readonly riders: Rider[] = [];
  get held(): (Spot & { heading: number }) | null { return null; }
  get power(): boolean { return true; }
  hand(_: number): void {}
  left = -1;
  offer(_: Me): Use | null { return null; }
  use(_: Me): End | null { return null; }
}

export class RoundsAct extends Base implements Act {
  override get carry(): string | null { return this.stop >= (this.job.from ?? 0) ? this.job.carry : null; }
  private stop = 0;
  constructor(private plan: Plan, private job: Rounds, private voice: Voice, kept?: number[]) {
    super();
    this.left = plan.time;
    if (kept) { this.stop = Math.max(0, Math.min(job.stops.length, Math.floor(kept[0]))); this.left = Math.max(5, Math.min(plan.time, kept[1])); }
  }
  keep(): number[] { return [this.stop, this.left]; }
  get target(): Spot { return this.plan.spots[this.stop] ?? this.plan.giver; }
  get text(): string { return this.job.stops[this.stop]?.goal ?? this.job.back; }
  get people(): Standing[] { return this.job.stops.map((s, i) => ({ who: s.who, at: this.plan.spots[i] })); }
  override offer(me: Me): Use | null { return !me.car && away(me, this.target) < REACH ? (this.stop < (this.job.from ?? 0) || (this.job.from && this.stop < this.job.stops.length) ? 'fetch' : 'give') : null; }
  override use(me: Me): End | null {
    if (!this.offer(me)) return null;
    const s = this.job.stops[this.stop];
    if (!s) return { ok: true, share: share(this.left / this.plan.time, 0.04, 0.3) };
    this.stop++;
    this.voice.sound('given'); this.voice.says(s.who, s.says);
    return null;
  }
  step(dt: number): End | null { return (this.left -= dt) <= 0 ? { ok: false, share: 0 } : null; }
}

export class FareAct extends Base implements Act {
  private aboard = false;
  whole: number;
  private last = 0;
  private hush = 0;
  private smooth = 0;
  private told = 0;
  private spot: Spot | null = null;
  private look = 0;
  private was = '';
  constructor(private plan: Plan, private job: Fare, private voice: Voice, kept?: number[]) {
    super();
    this.whole = job.pieces;
    if (kept?.[0]) this.whole = Math.max(1, Math.min(job.pieces, kept[0])); // a rickshaw is not kept: he waits again, with what is left
  }
  keep(): number[] { return [this.whole]; }
  private mine(me: Me): boolean { return me.car?.kind === this.job.vehicle; }
  get target(): Spot | null { return this.aboard ? (this.was ? this.spot : this.plan.spots[0]) : this.spot; }
  get text(): string { return this.was || (this.aboard ? this.job.ride : this.job.fetch); }
  override get meter(): Act['meter'] { return { word: this.job.word, v: this.whole / this.job.pieces, note: `${Math.round(this.whole)}` }; }
  get people(): Standing[] { return this.aboard ? [] : [{ who: this.job.giver, at: this.plan.giver }]; }
  override get guest(): Person | null { return this.aboard ? this.job.giver : null; }

  step(dt: number, me: Me): End | null {
    const v = me.car?.speed ?? 0, mine = this.mine(me);
    if (!this.aboard) {
      if (mine) {
        this.spot = this.plan.giver; this.was = this.job.bring;
        if (away(me.car!, this.plan.giver) < 5.5 && Math.abs(v) < 0.6) { this.aboard = true; this.was = ''; this.last = v; this.voice.sound('given'); this.voice.says(this.job.giver, this.job.aboard); }
      } else { this.was = ''; if ((this.look -= dt) <= 0) { this.look = 1; this.spot = this.voice.vehicle(this.job.vehicle, me); } }
      return null;
    }
    if (!mine) { this.was = this.job.wait; if ((this.look -= dt) <= 0) { this.look = 0.5; this.spot = this.voice.vehicle(this.job.vehicle, me); } this.last = 0; return null; }
    this.was = '';
    // What an egg feels: a sharp change of speed, a sharp corner, and above all a wall
    const jolt = Math.abs(v - this.last) / dt, side = Math.abs(v * me.car!.turn), knock = Math.abs(v - this.last) > 1.2;
    this.last = v;
    const lost = (this.job.pieces / 360) * (knock ? 7 * Math.min(6.5, jolt * dt) ** 2 : (Math.max(0, jolt - 5) * 5 + Math.max(0, side - 4) * 9) * dt);
    this.whole = Math.max(0, this.whole - lost);
    this.hush -= dt; this.told += lost;
    this.smooth = lost > 0 ? 0 : this.smooth + (Math.abs(v) > 3 ? dt : 0);
    if (this.told > this.job.pieces / 40 && this.hush <= 0) { this.told = 0; this.hush = 7; this.voice.sound('lose'); this.voice.says(this.job.giver, this.job.hurt[Math.floor(this.whole) % this.job.hurt.length]); }
    if (this.smooth > 22 && this.hush <= 0) { this.smooth = -1e9; this.hush = 6; this.voice.says(this.job.giver, this.job.calm); }
    if (this.whole < this.job.pieces * this.job.least) return { ok: false, share: 0 };
    if (away(me.car!, this.plan.spots[0]) < 6 && Math.abs(v) < 0.6) return { ok: true, share: share(this.whole / this.job.pieces, 0.5, 0.95) };
    return null;
  }
}

export class SeekAct extends Base implements Act {
  /** 0 she hides, 1 she runs, 2 she follows */
  private state = 0;
  private hide = 0;
  readonly goat: Thing;
  private way: number[] = [];
  private k = 0;
  private crumbs: number[] = [];
  private bell = 0;
  override get things(): Thing[] { return [this.goat]; }
  constructor(private plan: Plan, private job: Seek, private voice: Voice, private router: Router, private ring: (x: number, z: number) => void, kept?: number[]) {
    super();
    this.left = plan.time;
    if (kept) { this.hide = Math.max(0, Math.min(plan.spots.length - 1, Math.floor(kept[0]))); this.left = Math.max(30, Math.min(plan.time, kept[1])); }
    const at = plan.spots[this.hide];
    this.goat = { part: 'goat', x: at.x, y: 0, z: at.z, heading: at.heading, t: 0, lean: 0 };
  }
  keep(): number[] { return [this.hide, this.left]; }
  private near = 99;
  get target(): Spot | null { return this.state === 2 ? this.plan.giver : null; }
  get text(): string { return this.state === 2 ? this.job.lead : this.near < 14 && this.state === 0 ? this.job.near : this.job.listen; }
  /** For those who cannot hear it: how loud the bell is */
  override get meter(): Act['meter'] { return this.state === 2 ? null : { word: 'Bell', v: this.loud, note: this.loud > 0.75 ? 'close' : this.loud > 0.4 ? 'near' : this.loud > 0.12 ? 'far' : 'faint' }; }
  get loud(): number { return Math.max(0.04, 1 - this.near / 190) ** 1.5; }
  readonly people: Standing[] = [];
  override offer(me: Me): Use | null { return this.state === 0 && !me.car && away(me, this.goat) < 1.9 ? 'take' : null; }
  override use(me: Me): End | null {
    if (!this.offer(me)) return null;
    this.state = 2; this.crumbs = [me.x, me.z];
    this.voice.sound('given'); this.voice.sound('bleat', this.goat);
    return null;
  }

  private run(dt: number, x: number, z: number, speed: number): number {
    const g = this.goat, dx = x - g.x, dz = z - g.z, d = Math.hypot(dx, dz), m = Math.min(d, speed * dt);
    if (d > 0.02) {
      g.x += (dx / d) * m; g.z += (dz / d) * m; g.t += m;
      const want = Math.atan2(dx, dz); g.heading += Math.atan2(Math.sin(want - g.heading), Math.cos(want - g.heading)) * (1 - Math.exp(-dt * 9));
    }
    return d - m;
  }

  step(dt: number, me: Me): End | null {
    const g = this.goat, { spots } = this.plan;
    this.near = away(me, g);
    if ((this.left -= dt) <= 0) return { ok: false, share: 0 };
    if ((this.bell -= dt) <= 0) { this.ring(g.x, g.z); this.bell = this.state === 1 ? 0.28 : 1.1 + ((g.t * 7 + this.left * 3) % 1) * 0.9; }
    if (this.state === 0) {
      if (this.near < 8 && me.speed > 3) {
        // Away from the feet, not past them
        const ways = spots.flatMap((s, i) => { const r = i === this.hide ? null : this.router.find(g, s); return r ? [{ i, p: r.p, clear: Math.min(...[4, 8, 12].map((d) => away(me, along(r.p, d)))) }] : []; }).sort((a, b) => b.clear - a.clear);
        if (!ways.length) return null;
        this.state = 1; this.hide = ways[0].i; this.k = 2; this.way = ways[0].p;
        this.voice.sound('bleat', g); this.voice.says(this.job.giver, this.job.fled);
      }
    } else if (this.state === 1) {
      if (this.run(dt, this.way[this.k], this.way[this.k + 1], 7) < 0.4 && (this.k += 2) >= this.way.length) { this.state = 0; g.heading = spots[this.hide].heading; }
    } else {
      // In my footsteps, a little behind; left alone, she stops and looks for something to eat
      const c = this.crumbs, n = c.length;
      if (Math.hypot(me.x - c[n - 2], me.z - c[n - 1]) > 0.5) c.push(me.x, me.z);
      if (this.near > 1.7 && this.near < 16 && c.length >= 4) { if (this.run(dt, c[0], c[1], 3.9) < 0.3) c.splice(0, 2); }
      if (away(g, this.plan.giver) < 4.5 && away(me, this.plan.giver) < 4 && !me.car) return { ok: true, share: share(this.left / this.plan.time, 0.1, 0.55) };
    }
    return null;
  }
}

/** No kite of this game flies higher over the street: the cables hang above */
export const KITE_HIGH = 4.35;

export class ChaseAct extends Base implements Act {
  readonly kite: Thing;
  private way: number[];
  private long = 0;
  /** metres flown */ private s = 6;
  private wait = 0.8;
  private down = 0;
  private lost = 0;
  override get things(): Thing[] { return [this.kite]; }
  constructor(plan: Plan, private job: Chase, router: Router) {
    super();
    const r = router.find(plan.giver, plan.spots[0])!;
    this.way = r.p; this.long = r.length;
    this.kite = { part: 'kite', x: plan.giver.x, y: 4.2, z: plan.giver.z, heading: 0, t: 0, lean: 0 };
  }
  keep(): number[] { return []; } // it is long gone after a reload: Danish has another one
  readonly people: Standing[] = [];
  get target(): Spot { return this.kite; }
  get text(): string { return this.end < 2.75 ? this.job.low : this.job.goal; }
  override get meter(): Act['meter'] { return { word: 'Line', v: Math.max(0, Math.min(1, 1 - (this.end - 1.4) / 2.2)), note: this.end > 0.3 ? `${this.end.toFixed(1)} m up` : 'down' }; }
  /** Height of the loose end of the line */
  get end(): number { return this.kite.y - 0.75; }

  step(dt: number, me: Me): End | null {
    const k = this.kite;
    k.t += dt;
    if ((this.wait -= dt) > 0) { k.y = 4.2 + Math.sin(k.t * 3) * 0.1; return null; }
    const far = away(me, k);
    // The wind comes in gusts and rests for a breath. It stays in the open street, a good way below the lowest cable
    const gust = 4.7 + Math.sin(k.t * 0.9) * 1.1 + Math.sin(k.t * 2.3 + 1) * 0.6, hung = Math.sin(k.t * 0.41 + 2) > 0.86;
    if (this.s < this.long) this.s = Math.min(this.long, this.s + (hung ? 0.4 : gust) * dt); else this.down += dt;
    let left = this.s, x = this.way[0], z = this.way[1], dx = 0, dz = 1;
    for (let i = 0; i + 3 < this.way.length; i += 2) {
      const ex = this.way[i + 2] - this.way[i], ez = this.way[i + 3] - this.way[i + 1], l = Math.hypot(ex, ez) || 1e-6;
      x = this.way[i] + (ex * Math.min(left, l)) / l; z = this.way[i + 1] + (ez * Math.min(left, l)) / l; dx = ex / l; dz = ez / l;
      if (left <= l) break;
      left -= l;
    }
    const soft = 1 - Math.exp(-dt * 3), p = this.s / this.long;
    k.x += (x - k.x) * soft; k.z += (z - k.z) * soft;
    k.heading += Math.atan2(Math.sin(Math.atan2(dx, dz) - k.heading), Math.cos(Math.atan2(dx, dz) - k.heading)) * soft;
    k.y = Math.max(0.6, KITE_HIGH - 0.2 - 1.75 * p * p + Math.sin(k.t * 1.7) * 0.2 - Math.min(2.2, this.down * 0.5));
    k.lean = Math.sin(k.t * 2.6) * 0.35;
    this.lost = far > 75 ? this.lost + dt : 0;
    if (this.lost > 4 || this.down > 9) return { ok: false, share: 0 };
    // A hand reaches the line only in a jump, until it hangs quite low
    if (!me.car && far < 1.6 && this.end < me.y + 1.95) return { ok: true, share: share(1 - p, 0, 0.3) };
    return null;
  }
}

export class HoldAct extends Base implements Act {
  /** 0 the switch goes down, 1 the ladder, 2 the switch goes up */
  private state = 0;
  private done = 0;
  private lean = 0;
  private v = 0;
  private push = 0;
  private slips = 0;
  private t = 0;
  private half = false;
  private box: Spot; private foot: Spot & { heading: number };
  private ladder: Thing;
  private karim: Standing;
  constructor(private plan: Plan, private job: Hold, private voice: Voice) {
    super();
    // spots: 0 the box between the poles. heading: out into the street
    const s = plan.spots[0], c = Math.sin(s.heading), d = Math.cos(s.heading);
    this.box = { x: s.x + c * 1.1, z: s.z + d * 1.1 };
    this.foot = { x: s.x - c * 2.25, z: s.z - d * 2.25, heading: s.heading };
    this.ladder = { part: 'ladder', x: s.x - c * 1.75, y: 0, z: s.z - d * 1.75, heading: s.heading, t: 0, lean: 0 };
    this.karim = { who: job.giver, at: { x: s.x - c * 1.5 + d * 1.2, z: s.z - d * 1.5 - c * 1.2, heading: s.heading } };
  }
  keep(): number[] { return []; }
  override get power(): boolean { return false; }
  override get things(): Thing[] { return [this.ladder]; }
  override get held() { return this.state === 1 ? this.foot : null; }
  override hand(x: number): void { this.push = x; }
  get target(): Spot | null { return this.state === 1 ? null : this.box; }
  get text(): string { return [this.job.off, this.job.hold, this.job.on][this.state]; }
  override get meter(): Act['meter'] { return this.state === 1 ? { word: 'Fuse', v: this.done, note: `${Math.round(this.done * 100)}%`, lean: this.lean } : null; }
  get people(): Standing[] {
    const s = this.plan.spots[0], c = Math.sin(s.heading), d = Math.cos(s.heading), up = 2.35;
    return [this.state === 1 ? { ...this.karim, at: { x: s.x - c * 1.18 + d * this.lean * 0.4, z: s.z - d * 1.18 - c * this.lean * 0.4, heading: s.heading }, up, busy: true } : this.karim];
  }
  override offer(me: Me): Use | null { return this.state !== 1 && !me.car && away(me, this.box) < 1.9 ? 'pull' : null; }
  override use(me: Me): End | null {
    if (!this.offer(me)) return null;
    this.voice.sound('given');
    if (this.state === 2) return { ok: true, share: [1, 0.6, 0.25][this.slips] ?? 0 };
    this.state = 1; this.voice.says(this.job.giver, this.job.offSaid);
    return null;
  }
  step(dt: number): End | null {
    if (this.state !== 1) return null;
    this.t += dt;
    if (this.t < 1.2) return null;
    const hard = 0.75 + this.done * 0.7, gust = Math.sin(this.t * 0.83) * 0.5 + Math.sin(this.t * 1.71 + 2) * 0.45 + Math.sin(this.t * 3.1) * 0.2;
    this.v += (this.lean * 1.5 + gust * hard + this.push * 2.9) * dt;
    this.v *= Math.exp(-dt * 0.9);
    this.lean += this.v * dt;
    this.ladder.lean = this.lean;
    this.done += (dt / 30) * (Math.abs(this.lean) < 0.45 ? 1 : 0.35);
    if (!this.half && this.done > 0.5) { this.half = true; this.voice.says(this.job.giver, this.job.half); }
    if (Math.abs(this.lean) > 1) {
      this.voice.sound('lose'); this.voice.says(this.job.giver, this.job.slip[Math.min(this.slips, this.job.slip.length - 1)]);
      this.lean = Math.sign(this.lean) * 0.2; this.v = 0; this.t = 0.4; this.done = Math.max(0, this.done - 0.12);
      if (++this.slips > 2) return { ok: false, share: 0 };
    }
    if (this.done >= 1) { this.state = 2; this.lean = this.ladder.lean = 0; this.voice.sound('given'); this.voice.says(this.job.giver, this.job.onSaid); }
    return null;
  }
}

const BACK = [0, 1.5, 2.9, 3.3, 4.6, 5.0, 6.3], ASIDE = [0, 0, -0.55, 0.55, -0.5, 0.6, 0.05];
export class EscortAct extends Base implements Act {
  private p: number[]; private long: number;
  /** metres the first one has walked */ s = 7;
  torn = 0;
  private t = 0;
  private next = 5;
  private n = 0;
  private near = 0;
  private beat = 0;
  override readonly riders: (Rider & { at: number; way: 1 | -1; state: 0 | 1 | 2; t: number })[] = [];
  readonly people: Standing[];
  constructor(plan: Plan, private job: Escort, private voice: Voice, router: Router) {
    super();
    const r = router.find(plan.giver, plan.spots[0])!;
    this.p = r.p; this.long = r.length;
    this.people = job.guests.map((who) => ({ who, at: { x: 0, z: 0, heading: 0 }, walks: 0 }));
    this.place();
  }
  keep(): number[] { return []; }
  private at(s: number, aside: number): Spot & { heading: number } {
    const a = along(this.p, Math.max(0, Math.min(this.long, s))), b = along(this.p, Math.max(0, Math.min(this.long, s + 0.8))), c = along(this.p, Math.max(0, Math.min(this.long, s - 0.8))), h = Math.atan2(b.x - c.x, b.z - c.z);
    return { x: a.x + Math.cos(h) * aside, z: a.z - Math.sin(h) * aside, heading: h };
  }
  private place(): void { this.people.forEach((q, i) => { Object.assign(q.at, this.at(this.s - BACK[i], ASIDE[i])); q.walks = this.s; }); }
  get target(): Spot | null { return this.near > 16 ? this.people[2].at : null; }
  get text(): string { return this.near > 16 ? this.job.stay : this.job.goal; }
  override get meter(): Act['meter'] { return { word: 'Way', v: this.s / this.long, note: this.torn ? `ridden through ${this.torn} of 3` : 'all together' }; }

  step(dt: number, me: Me): End | null {
    this.t += dt;
    this.near = away(me, this.people[2].at);
    if (this.near < 22) this.s = Math.min(this.long, this.s + 1.12 * dt);
    this.place();
    if ((this.beat -= dt) <= 0) { const k = this.n++ % 8; this.voice.sound([0, 3, 6].includes(k) ? 'beat' : 'beat2', this.people[0].at); this.beat = k === 5 ? 0.36 : 0.18; }
    // Somebody in a hurry, now from before, now from behind; towards the end they come closer together
    if ((this.next -= dt) <= 0 && this.s < this.long - 6) {
      const ahead = this.long - this.s > 34, behind = this.s > 34, k = Math.sin(this.riders.length * 12.9 + this.t) > 0, way: 1 | -1 = (ahead && (k || !behind)) || !behind ? -1 : 1;
      const from = way === -1 ? Math.min(this.long, this.s + 44) : Math.max(0, this.s - 50);
      this.riders.push({ x: 0, z: 0, yaw: 0, speed: 5.2, look: Math.floor(this.t * 977), spin: 0, at: from, way, state: 0, t: 0 });
      this.voice.sound('horn', this.at(from, 0));
      this.next = 10.5 - 3 * (this.s / this.long);
    }
    const tail = this.s - BACK[BACK.length - 1];
    for (let i = this.riders.length - 1; i >= 0; i--) {
      const r = this.riders[i];
      r.t += dt;
      if (r.state === 0) {
        r.at += r.way * r.speed * dt;
        const gap = r.way === -1 ? r.at - this.s : tail - r.at, d = away(me, r);
        if (d < 3 && gap > 0.4 && r.t > 0.3) { r.state = 1; r.t = 0; this.voice.sound('horn', r); if (this.held1++ % 3 === 0) this.voice.says(this.job.giver, this.job.held); }
        else if (gap < 0.7) { r.state = 2; r.t = 0; this.torn++; this.voice.sound('lose'); if (this.torn > 2) return { ok: false, share: 0 }; this.voice.says(this.job.giver, this.job.torn[this.torn - 1]); }
      } else if (r.state === 1) { // waits a moment, turns, goes back
        r.speed = r.t < 1.2 ? 0 : 3.6;
        if (r.t > 1.2) r.at -= r.way * r.speed * dt;
        if (r.t > 6) { this.riders.splice(i, 1); continue; }
      } else { r.at += r.way * r.speed * dt; if (r.t > 6) { this.riders.splice(i, 1); continue; } }
      const turned = r.state === 1 && r.t > 1.2, q = this.at(r.at, r.state === 2 ? 0.95 : 0.2), h = q.heading + ((r.way === -1) !== turned ? Math.PI : 0);
      r.x = q.x; r.z = q.z; r.spin += (r.speed * dt) / 0.29;
      r.yaw = r.t < dt * 1.5 && r.state === 0 ? h : r.yaw + Math.atan2(Math.sin(h - r.yaw), Math.cos(h - r.yaw)) * (1 - Math.exp(-dt * 5));
      if ((r.state === 0 && (r.at <= 0 || r.at >= this.long) && r.t > 1)) this.riders.splice(i, 1);
    }
    if (this.s >= this.long - 0.2 && this.near < 16) return { ok: true, share: 1 - this.torn / 2.5 };
    return null;
  }
  private held1 = 0;
}
