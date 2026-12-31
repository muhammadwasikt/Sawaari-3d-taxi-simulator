import { ChaseAct, FareAct, RoundsAct, SeekAct, type Act, type End, type Me, type Plan, type Standing, type Use, type Voice } from './acts.ts';
import { JOBS, type Job, type Person } from './jobs.ts';
import { Places, type Door, type Wish } from './places.ts';
import { Router, type Route, type Spot } from './route.ts';
import type { House } from '../world/house.ts';
import type { SectorPack } from '../world/pack.ts';
import type { Streets } from '../world/streets.ts';

export type { Me, Plan, Standing } from './acts.ts';
export interface Result { job: Job; ok: boolean; pay: number; tip: number; seconds: number; best: boolean }
/** What happened, for sound, camera and the interface */
export type News = { is: 'says'; who: Person; says: string } | { is: 'sound'; what: 'given' | 'lose' } | { is: 'bell'; x: number; z: number } | { is: 'end'; result: Result };
/** A job under way, as it is saved */
export interface Kept { id: string; used: number; v: number[] }

const REACH = 2.3;

/** The jobs of a sector and the one under way. Knows nothing of drawing or menus. */
export class Missions {
  readonly router: Router;
  readonly plans: Plan[] = [];
  now: { plan: Plan; act: Act; used: number } | null = null;
  route: Route | null = null;
  private clock = 0;
  private voice: Voice;

  constructor(pack: SectorPack, houses: House[], private streets: Streets, private news: (n: News) => void, private best: (id: string) => number | undefined, vehicle?: Voice['vehicle']) {
    this.router = new Router(pack);
    this.voice = { says: (who, says) => news({ is: 'says', who, says }), sound: (what) => news({ is: 'sound', what }), vehicle: vehicle ?? ((kind, near) => this.standing(kind, near)) };
    const places = new Places(houses, streets, this.router), start = { x: pack.start[0], z: pack.start[1] }, givers: Spot[] = [];
    for (const job of JOBS) {
      const giver = places.find(start, job.where, givers);
      if (!giver) continue;
      const wishes: Wish[] = job.kind === 'rounds' ? job.stops.map((s) => s.where) : job.kind === 'seek' ? job.hides : [job.to], spots: Door[] = [];
      for (const w of wishes) { const f = places.find(giver.door, w, spots); if (f) spots.push(f.door); }
      if (spots.length < wishes.length) continue;
      let at: Spot = giver.door, length = 0;
      for (const s of job.kind === 'rounds' ? [...spots, giver.door] : [spots[0]]) { length += this.router.find(at, s)?.length ?? 0; at = s; }
      givers.push(giver.door);
      this.plans.push({ job, giver: giver.door, spots, length, time: job.kind === 'rounds' ? Math.round((length / job.pace + job.spare) / 5) * 5 : job.kind === 'seek' ? job.time : -1 });
    }
  }

  private standing(kind: string, near: Spot): Spot | null {
    let best: Spot | null = null, d = Infinity;
    for (const p of this.streets.parked) if (p.kind === kind && Math.hypot(p.x - near.x, p.z - near.z) < d) { d = Math.hypot(p.x - near.x, p.z - near.z); best = p; }
    return best;
  }

  /** Who stands about because of the jobs: givers always, others while it is their job */
  get people(): Standing[] {
    const guest = this.now?.act.guest;
    return [...this.plans.filter((p) => p.job.giver !== guest).map((p) => ({ who: p.job.giver, at: p.giver })), ...(this.now?.act.people ?? []).filter((s) => !this.plans.some((p) => p.job.giver === s.who))];
  }

  private near = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z) < REACH;

  /** What the use button would do for a job at this place */
  offer(me: Me): 'talk' | Use | null { return this.now ? this.now.act.offer(me) : this.asks(me) ? 'talk' : null; }
  /** The job somebody here has to give */
  asks(at: Spot): Plan | null { return this.now ? null : this.plans.find((p) => this.near(at, p.giver)) ?? null; }

  begin(plan: Plan, kept?: Kept): void {
    const { job } = plan, v = kept?.v;
    const act = job.kind === 'rounds' ? new RoundsAct(plan, job, this.voice, v) : job.kind === 'fare' ? new FareAct(plan, job, this.voice, v)
      : job.kind === 'seek' ? new SeekAct(plan, job, this.voice, this.router, (x, z) => this.news({ is: 'bell', x, z }), v) : new ChaseAct(plan, job, this.router);
    this.now = { plan, act, used: kept?.used ?? 0 };
    this.route = null; this.clock = 0;
  }
  drop(): void { this.now = null; this.route = null; }

  /** For the save; null when nothing is under way that could go on */
  keep(): Kept | null {
    const n = this.now;
    if (!n || n.plan.job.kind === 'chase') return null;
    return { id: n.plan.job.id, used: Math.round(n.used), v: n.act.keep().map((q) => Math.round(q * 10) / 10) };
  }
  resume(k: Kept): boolean {
    const plan = this.plans.find((p) => p.job.id === k.id);
    if (!plan || plan.job.kind === 'chase') return false;
    this.begin(plan, k);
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
