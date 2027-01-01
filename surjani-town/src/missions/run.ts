import { KITE_HIGH, ChaseAct, EscortAct, FareAct, HoldAct, RoundsAct, SeekAct, type Act, type End, type Me, type Plan, type Standing, type Use, type Voice } from './acts.ts';
import { worded, JOBS, type Job, type Person } from './jobs.ts';
import { Places, type Door, type Wish } from './places.ts';
import { Router, type Route, type Spot } from './route.ts';
import type { House } from '../world/house.ts';
import type { SectorPack } from '../world/pack.ts';
import type { Streets } from '../world/streets.ts';

export type { Me, Plan, Standing } from './acts.ts';
export interface Result { job: Job; ok: boolean; pay: number; tip: number; seconds: number; best: boolean }
/** What happened, for sound, camera and the interface */
export type News = { is: 'says'; who: Person; says: string } | { is: 'sound'; what: Parameters<Voice['sound']>[0]; at?: Spot } | { is: 'bell'; x: number; z: number } | { is: 'end'; result: Result };
/** A job under way, as it is saved */
export interface Kept { id: string; used: number; v: number[] }

const REACH = 2.3;
/** Kinds that can be taken up again after a reload; the others are over in two or three minutes */
const GOES_ON = ['rounds', 'fare', 'seek'];

/** The jobs of a sector and the one under way. Knows nothing of drawing or menus. */
export class Missions {
  readonly router: Router;
  readonly plans: Plan[] = [];
  now: { plan: Plan; act: Act; used: number } | null = null;
  route: Route | null = null;
  private clock = 0;
  private voice: Voice;
  private places: Places;

  constructor(pack: SectorPack, private houses: House[], private streets: Streets, private news: (n: News) => void, private best: (id: string) => number | undefined, vehicle?: Voice['vehicle']) {
    this.router = new Router(pack);
    this.voice = { says: (who, says) => news({ is: 'says', who, says }), sound: (what, at) => news({ is: 'sound', what, at }), vehicle: vehicle ?? ((kind, near) => this.standing(kind, near)) };
    const places = (this.places = new Places(houses, streets, this.router)), start = { x: pack.start[0], z: pack.start[1] }, givers: Spot[] = [];
    for (const job of JOBS) {
      const giver = job.kind === 'hold' ? this.pole(start, job.where, givers) : places.find(start, job.where, givers);
      if (!giver) continue;
      const plan = this.plan(job, giver.door, 0);
      if (plan) { givers.push(giver.door); this.plans.push(plan); }
    }
  }

  /** The lineman waits beside the nearest transformer that has room about it */
  private pole(near: Spot, w: Wish, taken: Spot[]): { door: Door } | null {
    const list = this.streets.items.filter((i) => i.part === 'transformer' && Math.hypot(i.x - near.x, i.z - near.z) < w.to).sort((a, b) => Math.hypot(a.x - near.x, a.z - near.z) - Math.hypot(b.x - near.x, b.z - near.z));
    for (const i of list) {
      if (taken.some((t) => Math.hypot(t.x - i.x, t.z - i.z) < 18)) continue;
      const heading = Math.atan2(Math.cos(i.face), Math.sin(i.face)), c = Math.sin(heading), d = Math.cos(heading), spot = (out: number, side: number) => ({ x: i.x + c * out + d * side, z: i.z + d * out - c * side });
      const clear = [spot(1.1, 0), spot(1.9, 0), spot(-2.25, 0), spot(-2.9, 0), spot(1.6, 2.1)].every((s) => this.places.open(s, i));
      if (clear && this.router.foot(i).away < 14) return { door: { ...spot(1.6, 2.1), heading, house: this.houses[0] } };
    }
    return null;
  }

  /** Does every cable keep its distance (1.8 m) from what flies along this way? */
  private clear(p: number[]): boolean {
    const dots: number[][] = [];
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i] - 2); x1 = Math.max(x1, p[i] + 2); z0 = Math.min(z0, p[i + 1] - 2); z1 = Math.max(z1, p[i + 1] + 2); }
    for (let i = 0; i + 3 < p.length; i += 2) { const n = Math.ceil(Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) / 1.5); for (let k = 0; k <= n; k++) dots.push([p[i] + ((p[i + 2] - p[i]) * k) / (n || 1), p[i + 1] + ((p[i + 3] - p[i + 1]) * k) / (n || 1)]); }
    for (const { a, b, sag } of this.streets.wires) {
      if (Math.max(a[0], b[0]) < x0 || Math.min(a[0], b[0]) > x1 || Math.max(a[2], b[2]) < z0 || Math.min(a[2], b[2]) > z1) continue;
      if (!dots.some(([x, z]) => Math.hypot(x - (a[0] + b[0]) / 2, z - (a[2] + b[2]) / 2) < Math.hypot(a[0] - b[0], a[2] - b[2]) / 2 + 3)) continue;
      for (let k = 0; k <= 10; k++) {
        const t = k / 10, x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t, y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t);
        if (dots.some(([u, v]) => Math.hypot(u - x, v - z, Math.max(0, y - KITE_HIGH)) < 1.8)) return false;
      }
    }
    return true;
  }

  /** Where a job takes place; side jobs look for other doors every time */
  private plan(job: Job, giver: Door, turn: number): Plan | null {
    const { places } = this;
    if (job.kind === 'hold') {
      const i = this.streets.items.filter((q) => q.part === 'transformer').sort((a, b) => Math.hypot(a.x - giver.x, a.z - giver.z) - Math.hypot(b.x - giver.x, b.z - giver.z))[0];
      return { job, giver, spots: [{ x: i.x, z: i.z, heading: giver.heading, house: giver.house }], length: 0, time: -1 };
    }
    const wishes: Wish[] = job.kind === 'rounds' ? job.stops.map((s) => s.where) : job.kind === 'seek' ? job.hides : [job.to], spots: Door[] = [];
    if (job.kind === 'chase') { // a way on which no cable comes near the paper
      for (let t = 0; t < 40; t++) {
        const f = places.find(giver, job.to, [], t);
        if (f?.way && this.clear(f.way.p)) return { job, giver, spots: [f.door], length: f.way.length, time: -1 };
      }
      return null;
    }
    for (const w of wishes) { const f = places.find(giver, w, spots, turn); if (f) spots.push(f.door); }
    if (spots.length < wishes.length) return null;
    let at: Spot = giver, length = 0;
    for (const s of job.kind === 'rounds' ? [...spots, giver] : [spots[0]]) { length += this.router.find(at, s)?.length ?? 0; at = s; }
    return { job, giver, spots, length, time: job.kind === 'rounds' ? Math.round((length / job.pace + job.spare) / 5) * 5 : job.kind === 'seek' ? job.time : -1 };
  }

  private standing(kind: string, near: Spot): Spot | null {
    let best: Spot | null = null, d = Infinity;
    for (const p of this.streets.parked) if (p.kind === kind && Math.hypot(p.x - near.x, p.z - near.z) < d) { d = Math.hypot(p.x - near.x, p.z - near.z); best = p; }
    return best;
  }

  /** Who stands about because of the jobs: givers always, others while it is their job */
  get people(): Standing[] {
    const guest = this.now?.act.guest;
    return [...this.plans.filter((p) => p.job.giver !== guest && !(this.now?.plan === p && p.job.kind === 'hold')).map((p) => ({ who: p.job.giver, at: p.giver })), ...(this.now?.act.people ?? []).filter((s) => this.now!.plan.job.kind === 'hold' || !this.plans.some((p) => p.job.giver === s.who))];
  }

  private near = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z) < REACH;

  /** What the use button would do for a job at this place */
  offer(me: Me): 'talk' | Use | null { return this.now ? this.now.act.offer(me) : this.asks(me) ? 'talk' : null; }
  /** The job somebody here has to give */
  asks(at: Spot): Plan | null { return this.now ? null : this.plans.find((p) => this.near(at, p.giver)) ?? null; }

  /** `turn`: how often a side job was done before */
  begin(known: Plan, kept?: Kept, turn = 0): void {
    const plan = known.job.side ? this.plan(worded(known.job, turn), known.giver, turn) ?? known : known, { job } = plan, v = kept?.v;
    const act = job.kind === 'rounds' ? new RoundsAct(plan, job, this.voice, v) : job.kind === 'fare' ? new FareAct(plan, job, this.voice, v)
      : job.kind === 'seek' ? new SeekAct(plan, job, this.voice, this.router, (x, z) => this.news({ is: 'bell', x, z }), v) : job.kind === 'hold' ? new HoldAct(plan, job, this.voice) : job.kind === 'escort' ? new EscortAct(plan, job, this.voice, this.router) : new ChaseAct(plan, job, this.router);
    this.now = { plan, act, used: kept?.used ?? 0 };
    this.route = null; this.clock = 0;
  }
  drop(): void { this.now = null; this.route = null; }

  /** For the save; null when nothing is under way that could go on */
  keep(): Kept | null {
    const n = this.now;
    if (!n || !GOES_ON.includes(n.plan.job.kind)) return null;
    return { id: n.plan.job.id, used: Math.round(n.used), v: n.act.keep().map((q) => Math.round(q * 10) / 10) };
  }
  resume(k: Kept, turn = 0): boolean {
    const plan = this.plans.find((p) => p.job.id === k.id);
    if (!plan || !GOES_ON.includes(plan.job.kind)) return false;
    this.begin(plan, k, turn);
    return true;
  }

  use(me: Me): void {
    const e = this.now?.act.use(me);
    this.clock = 0;
    if (e) this.end(e);
  }

  private end(e: End): void {
    const n = this.now!, { job } = n.plan, old = this.best(job.id), seconds = Math.round(n.used);
    this.drop();
    this.news({ is: 'end', result: e.ok ? { job, ok: true, pay: job.pay, tip: Math.round((job.tip * e.share) / 10) * 10, seconds, best: old === undefined || seconds < old } : { job, ok: false, pay: 0, tip: 0, seconds, best: false } });
  }

  step(dt: number, me: Me): void {
    const n = this.now;
    if (!n) return;
    n.used += dt;
    const e = n.act.step(dt, me);
    if (e) { this.end(e); return; }
    if ((this.clock -= dt) <= 0) { this.clock = 1; const t = n.act.target; this.route = t ? this.router.find(me, t) : null; }
  }
}
