import { JOBS, type Job, type Person } from './jobs.ts';
import { Places, type Door } from './places.ts';
import { Router, type Route, type Spot } from './route.ts';
import type { House } from '../world/house.ts';
import type { SectorPack } from '../world/pack.ts';
import type { Streets } from '../world/streets.ts';

export interface Standing { who: Person; at: Door; /** 0 the giver, then the stops */ no: number }
export interface Result { job: Job; ok: boolean; pay: number; tip: number; seconds: number; best: boolean }
/** What happened, for sound, camera and the interface */
export type News = { is: 'given'; who: Person; says: string } | { is: 'end'; result: Result };

const REACH = 2.3;

/** Plans where a job takes place in this sector; null if the town has no such places */
export interface Plan { job: Job; giver: Door; stops: Door[]; /** seconds to do it in */ time: number; length: number }

/** The jobs of a sector and the one under way. Knows nothing of drawing or menus. */
export class Missions {
  readonly router: Router;
  readonly plans: Plan[] = [];
  now: { plan: Plan; stop: number; left: number; used: number } | null = null;
  route: Route | null = null;
  private clock = 0;

  constructor(pack: SectorPack, houses: House[], streets: Streets, private news: (n: News) => void, private best: (id: string) => number | undefined) {
    this.router = new Router(pack);
    const places = new Places(houses, streets, this.router), start = { x: pack.start[0], z: pack.start[1] };
    for (const job of JOBS) {
      const giver = places.find(start, job.where);
      if (!giver) continue;
      const stops: Door[] = [];
      let at: Spot = giver.door, length = 0;
      for (const s of job.stops) {
        const f = places.find(giver.door, s.where, stops);
        if (!f) break;
        length += this.router.find(at, f.door)?.length ?? 0;
        stops.push(f.door); at = f.door;
      }
      if (stops.length < job.stops.length) continue;
      length += this.router.find(at, giver.door)?.length ?? 0;
      this.plans.push({ job, giver: giver.door, stops, length, time: Math.round((length / job.pace + job.spare) / 5) * 5 });
    }
  }

  /** Who stands about because of the jobs: givers always, customers while it is their job */
  get people(): Standing[] {
    const out: Standing[] = this.plans.map((p) => ({ who: p.job.giver, at: p.giver, no: 0 }));
    if (this.now) this.now.plan.stops.forEach((at, i) => out.push({ who: this.now!.plan.job.stops[i].who, at, no: i + 1 }));
    return out;
  }

  /** Where one has to go now, or null */
  get target(): (Door & { goal: string }) | null {
    const n = this.now;
    if (!n) return null;
    const { job, stops, giver } = n.plan;
    return n.stop < stops.length ? { ...stops[n.stop], goal: job.stops[n.stop].goal } : { ...giver, goal: job.back.goal };
  }

  private near = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z) < REACH;

  /** What the use button would do for a job at this place */
  offer(at: Spot): 'talk' | 'give' | null {
    const t = this.target;
    if (t) return this.near(at, t) ? 'give' : null;
    return this.asks(at) ? 'talk' : null;
  }
  /** The job somebody here has to give */
  asks(at: Spot): Plan | null { return this.now ? null : this.plans.find((p) => this.near(at, p.giver)) ?? null; }

  begin(plan: Plan): void {
    this.now = { plan, stop: 0, left: plan.time, used: 0 };
    this.route = null; this.clock = 0;
  }
  drop(): void { this.now = null; this.route = null; }

  /** The use button at the target */
  give(at: Spot): void {
    const n = this.now, t = this.target;
    if (!n || !t || !this.near(at, t)) return;
    const { job, stops } = n.plan;
    if (n.stop < stops.length) {
      this.news({ is: 'given', who: job.stops[n.stop].who, says: job.stops[n.stop].says });
      n.stop++; this.route = null; this.clock = 0;
      return;
    }
    const old = this.best(job.id), seconds = Math.round(n.used);
    // The whole tip for half of the time, none in the last tenth
    const tip = Math.round((job.tip * Math.max(0, Math.min(1, (n.left / n.plan.time - 0.1) / 0.4))) / 10) * 10;
    this.drop();
    this.news({ is: 'end', result: { job, ok: true, pay: job.pay, tip, seconds, best: old === undefined || seconds < old } });
  }

  step(dt: number, at: Spot): void {
    const n = this.now;
    if (!n) return;
    n.left -= dt; n.used += dt;
    if (n.left <= 0) {
      const { job } = n.plan;
      this.drop();
      this.news({ is: 'end', result: { job, ok: false, pay: 0, tip: 0, seconds: Math.round(n.used), best: false } });
      return;
    }
    if ((this.clock -= dt) <= 0) { this.clock = 1; const t = this.target; if (t) this.route = this.router.find(at, t); }
  }
}
