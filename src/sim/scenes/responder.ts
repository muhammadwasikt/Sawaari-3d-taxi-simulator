import type { DirectedEdge, RoadGraph } from '../../game/navigation';
import type { RoadPath } from '../../game/roadPath';
import { chain, follow, followSteps, headingOf, paceOn, placesNearSteps, poseOn, wayFrom, wayOn, waysTo, type Drive, type Place, type Size } from './drive';
import { atOnce, gapBetween, type Box, type Ground } from './ground';

export interface Streets {
  graph: RoadGraph;
  ground: Ground;
}

/** Metres it starts away from where it is needed. */
const FROM_AFAR = [48, 60, 36, 75, 90, 26, 17, 105, 125];

/** A police car or ambulance that comes along the streets, stops where there is room and drives off again. */
export class Responder {
  x = 0;
  z = 0;
  headingRad = 0;
  speedMs = 0;
  /** Where it is meant to stand. */
  place: Place | null = null;
  reversing = false;
  private drive: Drive | null = null;
  private s = 0;
  private stops = true;
  private edges: DirectedEdge[] = [];
  private path: RoadPath | null = null;
  private starts: number[] = [];
  private blockedS = 0;
  /** How long it has hardly come on although it wants to. */
  waitedS = 0;
  /** What stands in its way. */
  blocker: Box | null = null;
  private sincePlanS = 0;
  /** Where it has just been, for backing out. */
  private trail: { x: number; z: number; headingRad: number }[] = [];
  /** Backs up a little before it leaves. */
  private backsUp = false;
  private nudgeX = 0;
  private nudgeZ = 0;

  constructor(readonly size: Size) {}

  get box(): Box {
    return { x: this.x, z: this.z, headingRad: this.headingRad, ...this.size, height: 2.4 };
  }

  /** The box it stands in or is on its way to. */
  get claim(): Box {
    return this.place ? { ...this.place.box, height: 2.4 } : this.box;
  }

  /** The room it leaves when it has to wait behind something. */
  keepM = 1.4;

  get arrived(): boolean {
    return this.drive === null || this.s >= this.drive.length - 0.06;
  }

  /** Whether it is about to drive onto this ground, on which it does not stand yet. */
  enters(ground: readonly Box[]): boolean {
    if (!this.drive || !ground.length || ground.some((g) => gapBetween(g, this.box) < 0.05)) return false;
    for (let d = 1; d < 8 + (this.speedMs * this.speedMs) / 12; d += 1.5) {
      const box: Box = { ...poseOn(this.drive, this.s + d), ...this.size };
      if (ground.some((g) => gapBetween(g, box) < 0.05)) return true;
    }
    return false;
  }

  /** The ground it still has to pass over. */
  get lane(): Box[] {
    const out: Box[] = [];
    if (this.drive && !this.arrived) for (let d = 0; d < this.drive.length - this.s; d += 2.5) out.push({ ...poseOn(this.drive, this.s + d), halfW: this.size.halfW + 0.3, halfL: 1.5, soft: true });
    return out;
  }

  get left(): number {
    return this.drive ? this.drive.length - this.s : 0;
  }

  /** Appears out of sight and takes the way to `place`. */
  comeFromAfar(...args: Parameters<Responder['comeInSteps']>): boolean {
    return atOnce(this.comeInSteps(...args));
  }

  *comeInSteps(streets: Streets, place: Place, others: readonly Box[], cars: readonly Box[], seen: (x: number, z: number) => boolean, never: readonly Box[] = []): Generator<void, boolean> {
    const { graph, ground } = streets;
    const starts: { edges: DirectedEdge[]; path: RoadPath; starts: number[]; from: number; to: number; score: number }[] = [];
    for (const { edges } of waysTo(graph, place.edge, place.along, 130)) {
      yield;
      const line = chain(graph, edges);
      const to = line.starts[line.starts.length - 1] + place.along;
      for (const [rank, away] of FROM_AFAR.entries()) {
        const from = to - away;
        if (from < this.size.halfL + 0.5) continue;
        const p = line.path.poseAt(from);
        const box: Box = { x: p.x, z: p.z, headingRad: headingOf(p.dirX, p.dirZ), ...this.size };
        if (!ground.fits(box) || others.some((o) => gapBetween(o, box) < 3) || cars.some((o) => gapBetween(o, box) < 4) || never.some((o) => gapBetween(o, box) < 2)) continue;
        starts.push({ edges, ...line, from, to, score: rank + (seen(p.x, p.z) ? 100 : 0) + edges.filter((e) => e.against).length * 12 });
      }
    }
    starts.sort((a, b) => a.score - b.score);
    // The last metres are the hard ones, and many ways share them: what fails there needs no longer look
    const dead = new Set<string>();
    let fits = 0;
    for (const w of starts) {
      const tail = w.edges.slice(-2).map((e) => `${e.fromNodeId}>${e.toNodeId}`).join();
      if (dead.has(tail)) continue;
      if (fits === 0 && !(yield* followSteps(ground, w.path, Math.max(w.from, w.to - 26), w.to, this.size, others, { start: 0, end: place.offset }))) {
        dead.add(tail);
        continue;
      }
      if (++fits > 14) return false;
      const drive = yield* followSteps(ground, w.path, w.from, w.to, this.size, others, { start: 0, end: place.offset });
      if (!drive) continue;
      this.take(w.edges, w.path, w.starts, drive);
      this.place = place;
      this.stops = true;
      this.pose();
      // At speed only with a free street ahead
      let free = 0;
      while (free < 30 && !cars.some((c) => gapBetween(c, { ...poseOn(drive, free), ...this.size }) < 0.5)) free += 1.5;
      this.speedMs = Math.min(11, Math.sqrt(6 * Math.max(0, free - 5)));
      return true;
    }
    return false;
  }

  /** Whether a way leads from here to a place; nothing changes. */
  *reachesSteps(streets: Streets, place: Place, others: readonly Box[]): Generator<void, boolean> {
    const here = this.locate();
    const edges = here && wayFrom(streets.graph, here.edge, here.along, (e) => (e === place.edge ? place.along : null));
    if (!edges) return false;
    const line = chain(streets.graph, edges);
    const from = line.path.project(this.x, this.z, 9);
    const to = line.starts[line.starts.length - 1] + place.along;
    if (!from || from.along > to - 1) return false;
    return (yield* followSteps(streets.ground, line.path, from.along, to, this.size, others, { start: this.offsetFrom(line.path, from.along), end: place.offset, from: { x: this.x, z: this.z, headingRad: this.headingRad } })) !== null;
  }

  /** From where it is now to a place, if there is a way. */
  goTo(streets: Streets, place: Place, others: readonly Box[]): boolean {
    const here = this.locate();
    if (!here) return false;
    const edges = wayFrom(streets.graph, here.edge, here.along, (e) => (e === place.edge ? place.along : null));
    if (!edges) return false;
    const line = chain(streets.graph, edges);
    const from = line.path.project(this.x, this.z, 9);
    const to = line.starts[line.starts.length - 1] + place.along;
    if (!from || from.along > to - 1) return false;
    const drive = follow(streets.ground, line.path, from.along, to, this.size, others, { start: this.offsetFrom(line.path, from.along), end: place.offset, from: this });
    if (!drive) return false;
    this.take(edges, line.path, line.starts, drive);
    this.place = place;
    this.stops = true;
    return true;
  }

  /** After a car that drives: up to a few metres behind it. False when no way leads there. */
  chase(streets: Streets, target: Box, others: readonly Box[]): boolean {
    const here = this.locate();
    if (!here) return false;
    const reach = (e: DirectedEdge) => e.path.project(target.x, target.z, e.segment.width / 2 + 3.5)?.along ?? null;
    const edges = wayFrom(streets.graph, here.edge, here.along, reach);
    if (!edges) return false;
    const line = chain(streets.graph, edges);
    const from = line.path.project(this.x, this.z, 9);
    const goal = line.path.project(target.x, target.z);
    if (!from || !goal) return false;
    const to = goal.along - target.halfL - this.size.halfL - 5;
    this.place = null;
    if (to < from.along + 1.5) {
      // Near enough: it stays where it is
      this.drive = null;
      return true;
    }
    const drive = follow(streets.ground, line.path, from.along, to, this.size, others, { start: this.offsetFrom(line.path, from.along), end: null, from: this });
    if (!drive) return false;
    this.take(edges, line.path, line.starts, drive);
    this.stops = true;
    return true;
  }

  /** Drives off along the street, or back the way it came where the street ends. */
  leave(streets: Streets, others: readonly Box[], found: Parameters<Responder['take']> | null = atOnce(this.leaveSteps(streets, others))): void {
    this.place = null;
    this.backsUp = false;
    if (found) {
      this.take(...found);
      this.stops = false;
      return;
    }
    // Hemmed in, or at the end of a street: back the way it came, as far as it takes
    this.backsUp = this.reverse(this.locate() && !this.reversing ? 8 : 60);
  }

  /** The way off along the street, for `leave`; nothing changes yet. */
  *leaveSteps(streets: Streets, others: readonly Box[]): Generator<void, Parameters<Responder['take']> | null> {
    const here = this.locate();
    if (here) {
      const edges = wayOn(streets.graph, here.edge, here.along, 130);
      const line = chain(streets.graph, edges);
      const from = line.path.project(this.x, this.z, 9);
      for (const ahead of from ? [120, 70, 40] : []) {
        const to = Math.min(line.path.length - this.size.halfL, from!.along + ahead);
        if (to < from!.along + 18) continue;
        const drive = yield* followSteps(streets.ground, line.path, from!.along, to, this.size, others, { start: this.offsetFrom(line.path, from!.along), end: null, from: { x: this.x, z: this.z, headingRad: this.headingRad } });
        if (drive) return [edges, line.path, line.starts, drive];
      }
    }
    return null;
  }

  /** Stands at a place at once, when no way leads there. */
  putAt(streets: Streets, place: Place): void {
    const { path, starts } = chain(streets.graph, [place.edge]);
    Object.assign(this, { edges: [place.edge], path, starts, drive: null, s: 0, speedMs: 0, reversing: false, place, trail: [], x: place.box.x, z: place.box.z, headingRad: place.box.headingRad, nudgeX: 0, nudgeZ: 0 });
  }

  /** Shifts position slightly after a solid collision so vehicles do not overlap. */
  nudge(dx: number, dz: number): void {
    this.nudgeX = Math.max(-1.6, Math.min(1.6, this.nudgeX + dx));
    this.nudgeZ = Math.max(-1.6, Math.min(1.6, this.nudgeZ + dz));
    this.x += dx;
    this.z += dz;
  }

  /** Stays where it is, and calls that its place. */
  halt(): void {
    const here = this.locate();
    if (here) this.place = { ...here, offset: 0, box: this.box };
    this.drive = null;
    this.speedMs = 0;
  }

  /** Back the way it came, to have more room for the next try or to let somebody through. */
  backUp(far: number): boolean {
    this.place = null;
    return this.reverse(far);
  }

  private reverse(far: number): boolean {
    const poses: Drive['poses'] = [];
    let s = 0;
    for (let i = this.trail.length - 1; i >= 0 && s < far; i--) {
      const p = this.trail[i];
      const last = poses[poses.length - 1];
      if (last) s += Math.hypot(p.x - last.x, p.z - last.z);
      poses.push({ ...p, s });
    }
    if (s < 1.5) {
      this.drive = null;
      return false;
    }
    Object.assign(this, { drive: { poses, length: s }, s: 0, reversing: true, stops: true, blockedS: 0, sincePlanS: 0 });
    return true;
  }

  /** `cars` are all that may stand in the way now. Returns false while something blocks the way for long. */
  advance(dt: number, top: number, cars: readonly Box[]): boolean {
    const { drive } = this;
    this.sincePlanS += dt;
    if (!drive || this.arrived) {
      this.speedMs = Math.max(0, this.speedMs - 9 * dt);
      if (this.arrived) this.speedMs = this.waitedS = 0;
      return true;
    }
    let limit = this.reversing ? Math.min(4, paceOn(drive, this.s, 4, true)) : paceOn(drive, this.s, top, this.stops);
    const look = (this.speedMs * this.speedMs) / 9 + 4;
    let blocked = false;
    for (let d = 0.4; d < Math.min(look, drive.length - this.s + 0.4) && !blocked; d += 0.8) {
      const box: Box = { ...poseOn(drive, this.s + d), ...this.size };
      for (const c of cars) {
        if (c.soft) continue;
        if (Math.hypot(c.x - box.x, c.z - box.z) > c.halfL + this.size.halfL + 1 || gapBetween(c, box) >= 0.3) continue;
        limit = Math.min(limit, Math.sqrt(2 * 4.2 * Math.max(0, d - this.keepM)));
        blocked = true;
        this.blocker = c;
        break;
      }
    }
    const change = limit - this.speedMs;
    this.speedMs = Math.max(0, this.speedMs + Math.max(-9 * dt, Math.min(4.2 * dt, change)));
    // Whatever the brakes say: never into another car
    let step = Math.min(this.speedMs * dt, drive.length - this.s);
    if (blocked && step > 0) {
      const box: Box = { ...poseOn(drive, this.s + step), ...this.size };
      if (cars.some((c) => Math.hypot(c.x - box.x, c.z - box.z) < c.halfL + this.size.halfL + 1 && !c.soft && gapBetween(c, box) < 0.2 && gapBetween(c, box) <= gapBetween(c, this.box))) {
        step = 0;
        this.speedMs = 0;
      }
    }
    this.s += step;
    if (step > 0.001) {
      const decay = Math.exp(-3.2 * dt);
      this.nudgeX *= decay;
      this.nudgeZ *= decay;
    }
    this.pose();
    if (!blocked) this.blocker = null;
    this.waitedS = this.speedMs < 0.8 ? this.waitedS + dt : Math.max(0, this.waitedS - dt * 2);
    this.blockedS = blocked && this.speedMs < 0.6 ? this.blockedS + dt : 0;
    return this.blockedS < 0.9;
  }

  /** It has backed up and can look for the way out again. */
  get ready(): boolean {
    return this.backsUp && this.arrived;
  }

  /** The same goal by another way, round what stands there now. */
  goRound(streets: Streets, others: readonly Box[]): boolean {
    if (this.sincePlanS < 0.8) return false;
    this.sincePlanS = 0;
    this.blockedS = 0;
    if (this.place) return this.goTo(streets, this.place, others);
    if (!this.stops) this.leave(streets, others);
    return true;
  }

  private take(edges: DirectedEdge[], path: RoadPath, starts: number[], drive: Drive): void {
    Object.assign(this, { edges, path, starts, drive, s: 0, reversing: false, blockedS: 0, sincePlanS: 0 });
  }

  private pose(): void {
    if (!this.drive) return;
    const p = poseOn(this.drive, this.s);
    this.x = p.x + this.nudgeX;
    this.z = p.z + this.nudgeZ;
    this.headingRad = p.headingRad;
    const last = this.trail[this.trail.length - 1];
    if (this.reversing) {
      while (this.trail.length > 1 && this.ahead(this.trail[this.trail.length - 1]) > 0) this.trail.pop();
    } else if (!last || Math.hypot(this.x - last.x, this.z - last.z) > 0.4) {
      this.trail.push({ x: this.x, z: this.z, headingRad: this.headingRad });
      if (this.trail.length > 220) this.trail.shift();
    }
  }

  private ahead(p: { x: number; z: number }): number {
    return (p.x - this.x) * Math.sin(this.headingRad) + (p.z - this.z) * Math.cos(this.headingRad);
  }

  /** The road it is on and how far along its lane. */
  private locate(): { edge: DirectedEdge; along: number } | null {
    const at = this.path?.project(this.x, this.z, 9);
    if (!at) return null;
    let i = this.starts.length - 1;
    while (i > 0 && this.starts[i] > at.along) i--;
    return { edge: this.edges[i], along: at.along - this.starts[i] };
  }

  private offsetFrom(path: RoadPath, along: number): number {
    const p = path.poseAt(along);
    return (this.x - p.x) * -p.dirZ + (this.z - p.z) * p.dirX;
  }
}

/** The place on a street beside or behind a point that suits `score` best; lower is better, null is no. */
export const choosePlaces = (...args: Parameters<typeof chooseSteps>): Place[] => atOnce(chooseSteps(...args));

export function* chooseSteps(streets: Streets, at: { x: number; z: number }, reach: number, size: Size, others: readonly Box[], score: (p: Place) => number | null): Generator<void, Place[]> {
  const rated: { place: Place; score: number }[] = [];
  let n = 0;
  for (const place of yield* placesNearSteps(streets.graph, streets.ground, at, reach, size, others)) {
    if (++n % 8 === 0) yield;
    const s = score(place);
    if (s !== null) rated.push({ place, score: s + (place.edge.against ? 2.5 : 0) });
  }
  return rated.sort((a, b) => a.score - b.score).map((r) => r.place);
}
