import type { RoadGraph } from '../game/navigation';
import { junctionRadius } from '../game/roadPath';
import type { LanePlace } from './steering';
import { runsAlong, type SignalClock, type SignalColour } from './signals';

export type Offence = 'red' | 'speed' | 'side' | 'oneway' | 'pavement' | 'people';
export type RuleEvent = { kind: 'warn' | 'fine' | 'police'; offence: Offence };

/** Where the car is, in terms of the rules. */
export interface RoadPlace {
  limitKmh: number;
  segmentId: string;
  /** Against the direction of a one-way street. */
  wrongWay: boolean;
  /** On the half of the street for oncoming traffic. */
  wrongSide: boolean;
  /** Metres to the stop line of the next signal, negative once past; null without a signal. */
  toLine: number | null;
  signal: SignalColour | null;
  redFor: number;
  /** For the help with steering; `turn` is taken `ahead` metres further on. */
  lane?: LanePlace;
}

export interface RuleInput {
  dt: number;
  speedKmh: number;
  place: RoadPlace | null;
  onPavement: boolean;
  /** Somebody on foot is on the road close in front of the car. */
  personAhead: boolean;
  /** Nobody can be blamed: a scene, a siren behind, a place chosen by the game. */
  excused: boolean;
  /** A knock just now, or something stands in the lane. That explains a wrong lane, never a red light. */
  hindered?: boolean;
}

export const TOLERANCE_KMH = 10;
/** Seconds of an offence until the warning, and from there to the fine. */
const PATIENCE: Record<Offence, [number, number]> = {
  red: [0, 0], speed: [2.5, 6], side: [2.5, 4], oneway: [2.5, 4], pavement: [2.5, 4], people: [0, 0],
};
/** After a word or a fine the same offence stays quiet for a while. */
const QUIET_S = 14;
/** So many fines in one ride bring the police, and so does racing through the city. */
const POLICE_AFTER = 3;
const RACING_KMH = 60;

/** Watches the player's driving: a clear word first, then a small fine, the police only for the worst. */
export class TrafficRules {
  warnings = 0;
  fines = 0;
  private lasted: Partial<Record<Offence, number>> = {};
  private quiet: Partial<Record<Offence, number>> = {};
  private warned = new Set<Offence>();
  private lastLine: { id: string; toLine: number } | null = null;
  private graceS = 4;
  private knockS = 0;
  private racingS = 0;

  /** A new ride begins with a clean sheet. */
  newRide(): void {
    this.warnings = this.fines = 0;
    this.warned.clear();
  }

  /** After a start, a jump back onto the road or a change of place. */
  forgive(seconds = 5): void {
    this.graceS = Math.max(this.graceS, seconds);
    this.lasted = {};
    this.lastLine = null;
    this.racingS = 0;
  }

  /** After a bump the car may stand anyhow; the lights still count. */
  knocked(seconds: number): void {
    this.knockS = Math.max(this.knockS, seconds);
  }

  get clean(): boolean {
    return this.warnings === 0 && this.fines === 0;
  }

  update(i: RuleInput): RuleEvent | null {
    for (const k of Object.keys(this.quiet) as Offence[]) this.quiet[k] = Math.max(0, this.quiet[k]! - i.dt);
    this.graceS = Math.max(0, this.graceS - i.dt);
    this.knockS = Math.max(0, this.knockS - i.dt);
    const p = i.place;
    const line = p && p.toLine !== null ? { id: p.segmentId, toLine: p.toLine } : null;
    const crossed = Boolean(line && this.lastLine && this.lastLine.id === line.id && this.lastLine.toLine > 0 && line.toLine <= 0);
    this.lastLine = line;
    if (this.graceS > 0 || i.excused) {
      this.lasted = {};
      this.racingS = 0;
      return null;
    }
    const moving = i.speedKmh > 12;
    // Half a second of red is the amber that came too late to brake for
    if (crossed && p!.signal === 'red' && p!.redFor > 0.5 && i.speedKmh > 3) return this.commit('red');
    if (this.knockS > 0 || i.hindered) {
      this.lasted = {};
      this.racingS = 0;
      return null;
    }
    if (i.personAhead && i.speedKmh > 22) return this.commit('people');
    const over = p ? i.speedKmh - p.limitKmh : 0;
    this.racingS = over > RACING_KMH ? this.racingS + i.dt : 0;
    if (this.racingS > 3) {
      this.racingS = 0;
      this.fines++;
      return { kind: 'police', offence: 'speed' };
    }
    const now: [Offence, boolean][] = [
      ['speed', over > TOLERANCE_KMH],
      ['oneway', moving && Boolean(p?.wrongWay)],
      ['side', moving && Boolean(p?.wrongSide && !p.wrongWay)],
      ['pavement', moving && i.onPavement],
    ];
    for (const [offence, is] of now) {
      if (!is) {
        this.lasted[offence] = 0;
        continue;
      }
      const t = (this.lasted[offence] = (this.lasted[offence] ?? 0) + i.dt);
      const [first, then] = PATIENCE[offence];
      if (!this.warned.has(offence) ? t > first : t > first + then) {
        this.lasted[offence] = 0;
        const event = this.commit(offence);
        if (event) return event;
      }
    }
    return null;
  }

  private commit(offence: Offence): RuleEvent | null {
    if (this.quiet[offence]) return null;
    if (!this.warned.has(offence)) {
      this.warned.add(offence);
      this.quiet[offence] = 1;
      this.warnings++;
      return { kind: 'warn', offence };
    }
    // Every red light is one by itself
    this.quiet[offence] = offence === 'red' ? 2 : QUIET_S;
    this.fines++;
    return { kind: this.fines >= POLICE_AFTER ? 'police' : 'fine', offence };
  }
}

/** Finds the street under the car and what its signs and signals say to somebody who goes this way. */
export function roadPlace(graph: RoadGraph, signals: SignalClock, x: number, z: number, headingRad: number, ahead = 0): RoadPlace | null {
  const [hx, hz] = [Math.sin(headingRad), Math.cos(headingRad)];
  let best: RoadPlace | null = null;
  let bestScore = Infinity;
  for (const segment of graph.segments) {
    const path = graph.paths.get(segment.id);
    const hit = path?.project(x, z, segment.width / 2 + 2);
    if (!path || !hit || hit.distance > segment.width / 2 + 1.5) continue;
    const pose = path.poseAt(hit.along);
    const along = pose.dirX * hx + pose.dirZ * hz;
    // Across a street is a turn or a U-turn, not a way along it
    if (Math.abs(along) < 0.72) continue;
    const score = hit.distance + (1 - Math.abs(along)) * 8;
    if (score >= bestScore) continue;
    bestScore = score;
    const forward = along > 0;
    const [dx, dz] = forward ? [pose.dirX, pose.dirZ] : [-pose.dirX, -pose.dirZ];
    // Metres to the right of the middle, as the driver sees it
    const right = -(x - pose.x) * dz + (z - pose.z) * dx;
    const wanted = graph.drivingSide === 'right' ? right : -right;
    const node = graph.nodesById.get(forward ? segment.to : segment.from)!;
    const from = graph.nodesById.get(forward ? segment.from : segment.to)!;
    const left = forward ? path.length - hit.along : hit.along;
    const gone = path.length - left;
    // Near a junction streets overlap and everybody cuts across them
    const open = left > junctionRadius(node) + 5 && gone > junctionRadius(from) + 5;
    const wrongWay = Boolean(segment.oneWay) && !forward;
    const end = path.poseAt(forward ? path.length : 0);
    const first = runsAlong(node.signalAxisRad, end.dirX, end.dirZ);
    const lit = Boolean(node.hasTrafficLight) && !wrongWay;
    const on = path.poseAt(Math.max(0, Math.min(path.length, hit.along + (forward ? ahead : -ahead))));
    const bend = Math.atan2(forward ? on.dirX : -on.dirX, forward ? on.dirZ : -on.dirZ) - headingRad;
    const middle = segment.oneWay ? 0 : segment.width / 4;
    best = {
      lane: { turn: Math.atan2(Math.sin(bend), Math.cos(bend)), off: open && !wrongWay ? right - (graph.drivingSide === 'right' ? middle : -middle) : null },
      limitKmh: segment.speedLimitKmh,
      segmentId: `${segment.id}${forward ? '+' : '-'}`,
      wrongWay: wrongWay && open,
      wrongSide: !segment.oneWay && open && segment.width >= 5.5 && wanted < -1.1,
      toLine: lit ? left - Math.min(path.length * 0.42, junctionRadius(node) - 0.4) : null,
      signal: lit ? signals.colour(first) : null,
      redFor: lit ? signals.redFor(first) : 0,
    };
  }
  return best;
}
