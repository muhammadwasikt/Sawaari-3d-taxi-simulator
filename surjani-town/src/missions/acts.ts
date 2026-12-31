import type { Chase, Fare, Job, Person, Rounds, Seek } from './jobs.ts';
import type { Door } from './places.ts';
import type { Router, Spot } from './route.ts';

/** The player as a job sees him */
export interface Me { x: number; y: number; z: number; speed: number; /** at the wheel of */ car: { kind: string; x: number; z: number; speed: number; turn: number } | null }
export interface Standing { who: Person; at: Door }
/** Where a job takes place, and the time for it */
export interface Plan { job: Job; giver: Door; spots: Door[]; time: number; length: number }
export interface End { ok: boolean; /** of the tip */ share: number }
/** What a job tells the outside while it runs */
export interface Voice { says(who: Person, text: string): void; sound(what: 'given' | 'lose'): void; /** the nearest vehicle of a kind that stands about */ vehicle(kind: string, near: Spot): Spot | null }
export interface Thing { part: 'goat' | 'kite'; x: number; y: number; z: number; heading: number; /** metres walked, or seconds in the wind */ t: number; lean: number }
export type Use = 'give' | 'take';

/** One job under way. Every kind has its own way of playing; all of them speak this language. */
export interface Act {
  readonly text: string;
  readonly target: Spot | null;
  /** seconds, or -1 */ readonly left: number;
  readonly meter: { word: string; v: number; note: string } | null;
  readonly people: Standing[];
  readonly guest: Person | null;
  readonly carry: string | null;
  readonly things: Thing[];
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
  readonly carry: string | null = null;
  readonly things: Thing[] = [];
  left = -1;
  offer(_: Me): Use | null { return null; }
  use(_: Me): End | null { return null; }
}

export class RoundsAct extends Base implements Act {
  override readonly carry: string;
  private stop = 0;
  constructor(private plan: Plan, private job: Rounds, private voice: Voice, kept?: number[]) {
    super();
    this.carry = job.carry; this.left = plan.time;
    if (kept) { this.stop = Math.max(0, Math.min(job.stops.length, Math.floor(kept[0]))); this.left = Math.max(5, Math.min(plan.time, kept[1])); }
  }
  keep(): number[] { return [this.stop, this.left]; }
  get target(): Spot { return this.plan.spots[this.stop] ?? this.plan.giver; }
  get text(): string { return this.job.stops[this.stop]?.goal ?? this.job.back; }
  get people(): Standing[] { return this.job.stops.map((s, i) => ({ who: s.who, at: this.plan.spots[i] })); }
  override offer(me: Me): Use | null { return !me.car && away(me, this.target) < REACH ? 'give' : null; }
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
        if (away(me.car!, this.plan.giver) < 5.5 && Math.abs(v) < 0.6) { this.aboard = true; this.was = ''; this.last = v; this.voice.sound('given'); this.voice.says(this.job.giver, 'Good. I hold the trays, you hold the road.'); }
      } else { this.was = ''; if ((this.look -= dt) <= 0) { this.look = 1; this.spot = this.voice.vehicle(this.job.vehicle, me); } }
      return null;
    }
    if (!mine) { this.was = 'Uncle Nisar is waiting in the rickshaw'; if ((this.look -= dt) <= 0) { this.look = 0.5; this.spot = this.voice.vehicle(this.job.vehicle, me); } this.last = 0; return null; }
    this.was = '';
    // What an egg feels: a sharp change of speed, a sharp corner, and above all a wall
    const jolt = Math.abs(v - this.last) / dt, side = Math.abs(v * me.car!.turn), knock = Math.abs(v - this.last) > 1.2;
    this.last = v;
    const lost = knock ? 7 * Math.min(6.5, jolt * dt) ** 2 : (Math.max(0, jolt - 5) * 5 + Math.max(0, side - 4) * 9) * dt;
    this.whole = Math.max(0, this.whole - lost);
    this.hush -= dt; this.told += lost;
    this.smooth = lost > 0 ? 0 : this.smooth + (Math.abs(v) > 3 ? dt : 0);
    if (this.told > 9 && this.hush <= 0) { this.told = 0; this.hush = 7; this.voice.sound('lose'); this.voice.says(this.job.giver, this.job.hurt[Math.floor(this.whole) % this.job.hurt.length]); }
    if (this.smooth > 22 && this.hush <= 0) { this.smooth = -1e9; this.hush = 6; this.voice.says(this.job.giver, this.job.calm); }
    if (this.whole < this.job.pieces * 0.4) return { ok: false, share: 0 };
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
  override readonly things: Thing[];
  constructor(private plan: Plan, private job: Seek, private voice: Voice, private router: Router, private ring: (x: number, z: number) => void, kept?: number[]) {
    super();
    this.left = plan.time;
    if (kept) { this.hide = Math.max(0, Math.min(plan.spots.length - 1, Math.floor(kept[0]))); this.left = Math.max(30, Math.min(plan.time, kept[1])); }
    const at = plan.spots[this.hide];
    this.goat = { part: 'goat', x: at.x, y: 0, z: at.z, heading: at.heading, t: 0, lean: 0 };
    this.things = [this.goat];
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
    this.voice.sound('given');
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
        this.voice.says(this.job.giver, this.job.fled);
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

export class ChaseAct extends Base implements Act {
  readonly kite: Thing;
  private way: number[];
  private long = 0;
  /** metres flown */ private s = 0;
  private wait = 0.8;
  private down = 0;
  private lost = 0;
  override readonly things: Thing[];
  constructor(plan: Plan, private job: Chase, router: Router) {
    super();
    const r = router.find(plan.giver, plan.spots[0])!;
    this.way = r.p; this.long = r.length;
    this.kite = { part: 'kite', x: plan.giver.x, y: 9, z: plan.giver.z, heading: 0, t: 0, lean: 0 };
    this.things = [this.kite];
  }
  keep(): number[] { return []; } // it is long gone after a reload: Danish has another one
  readonly people: Standing[] = [];
  get target(): Spot { return this.kite; }
  get text(): string { return this.end < 2.9 ? this.job.low : this.job.goal; }
  override get meter(): Act['meter'] { return { word: 'Line', v: Math.max(0, Math.min(1, 1 - (this.end - 1.2) / 6)), note: this.end > 0.3 ? `${this.end.toFixed(0)} m up` : 'down' }; }
  /** Height of the loose end of the line */
  get end(): number { return this.kite.y - 2.9; }

  step(dt: number, me: Me): End | null {
    const k = this.kite;
    k.t += dt;
    if ((this.wait -= dt) > 0) { k.y = 9 + Math.sin(k.t * 3) * 0.3; return null; }
    const far = away(me, k);
    // The wind comes in gusts, and wires hold it for a breath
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
    k.y = 9.2 - 6.6 * p + Math.sin(k.t * 1.7) * 0.7 * (1 - p * 0.6) - Math.min(1.6, this.down * 0.5);
    k.lean = Math.sin(k.t * 2.6) * 0.35;
    this.lost = far > 75 ? this.lost + dt : 0;
    if (this.lost > 4 || this.down > 9) return { ok: false, share: 0 };
    // A hand reaches 2.2 m; a jump does the rest
    if (!me.car && far < 1.7 && this.end < me.y + 2.2) return { ok: true, share: share(1 - p, 0, 0.3) };
    return null;
  }
}
