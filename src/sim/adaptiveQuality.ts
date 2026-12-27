import type { GraphicsQuality } from '../types';

export type QualityTier = Exclude<GraphicsQuality, 'auto'>;

export interface QualityStep {
  tier: QualityTier;
  /** Share of the tier's normal resolution. */
  scale: number;
  /** Modelled streets: 0 none, 1 plain panes and few parts, 2 simple rooms, 3 everything. */
  streets: StreetDetail;
  /** Share of the usual cars and people. */
  crowd?: number;
}

export type StreetDetail = 0 | 1 | 2 | 3;

/** What a quality that the player has chosen shows. */
export const streetsOf = (tier: QualityTier): StreetDetail => ({ lowest: 0, low: 1, medium: 2, high: 3, ultra: 3 } as const)[tier];

/** From the lightest to the richest picture. Parts of the streets, cars, people and distance give way
 * before resolution: a sharp plain picture looks better than a blurred rich one. */
const LADDER: readonly QualityStep[] = [
  { tier: 'lowest', scale: 0.5, streets: 0, crowd: 0.5 },
  { tier: 'lowest', scale: 0.67, streets: 0, crowd: 0.65 },
  { tier: 'lowest', scale: 0.84, streets: 0, crowd: 0.65 },
  { tier: 'lowest', scale: 1, streets: 0, crowd: 0.65 },
  { tier: 'lowest', scale: 1, streets: 0 },
  { tier: 'low', scale: 0.75, streets: 0, crowd: 0.8 },
  { tier: 'low', scale: 1, streets: 0 },
  { tier: 'low', scale: 1, streets: 1 },
  { tier: 'medium', scale: 1, streets: 1 },
  { tier: 'medium', scale: 1, streets: 2 },
  { tier: 'high', scale: 0.8, streets: 1 },
  { tier: 'high', scale: 1, streets: 1 },
  { tier: 'high', scale: 1, streets: 3 },
];

/** Frames per measurement; the median ignores single hitches such as a texture upload. */
const WINDOW = 36;
/** After a change the new picture needs a moment before it can be judged. */
const SETTLE_MS = 600;
const CLIMB_AFTER_MS = 12000;

const shaded = (s: QualityStep) => s.tier !== 'low' && s.tier !== 'lowest';

/** Slowest acceptable median frame: rich pictures must earn their place, plain ones only have to hold 30 fps. */
const limitMs = (tier: QualityTier) => (tier === 'high' || tier === 'medium' ? 27 : 35);

/** Chooses the picture quality from measured frame times: down within seconds, up only after a long calm. */
export class AdaptiveQuality {
  private index: number;
  private samples: number[] = [];
  private sampledMs = 0;
  private settleUntil = 0;
  private calmSince = -1;
  private climbedAt = -Infinity;
  /** The richest step still worth trying: one that proved too heavy is not tried again. */
  private reach = LADDER.length - 1;
  private falls = new Map<number, number>();
  private waiting = false;

  constructor(
    start: QualityTier,
    private ceiling: QualityTier = 'high',
    /** Begins on the first step of all. */
    light = false,
    /** Where it settled the last time on this device. */
    last = -1
  ) {
    this.index = light ? 0 : LADDER[last]?.tier === start ? last : this.top(start);
  }

  private top(tier: QualityTier): number {
    return Math.max(0, LADDER.findLastIndex((s) => s.tier === (tier === 'ultra' ? 'high' : tier)));
  }

  get step(): QualityStep {
    return LADDER[this.index];
  }

  /** Its number, to begin with the next time. */
  get number(): number {
    return this.index;
  }

  /** The pictures come unevenly between 30 and 50 a second: thirty even ones are easier on the eye. */
  steady = false;

  /** Forget the running measurement, for example after a pause. */
  pause(nowMs: number): void {
    this.samples.length = 0;
    this.sampledMs = 0;
    this.calmSince = -1;
    this.settleUntil = nowMs + SETTLE_MS;
  }

  /** Returns true when `step` changed. `capped` means a frame limit hides how fast the device could be. */
  sample(frameMs: number, nowMs: number, capped = false): boolean {
    if (nowMs < this.settleUntil) return false;
    this.samples.push(frameMs);
    this.sampledMs += frameMs;
    // A picture show needs no long look: a second of it is enough
    if (this.samples.length < WINDOW && (this.sampledMs < 700 || this.samples.length < 7)) return false;
    this.sampledMs = 0;
    this.samples.sort((a, b) => a - b);
    const median = this.samples[this.samples.length >> 1];
    const slow = this.samples[Math.floor(this.samples.length * 0.85)];
    this.samples.length = 0;

    if (median > limitMs(this.step.tier) + (capped ? 5 : 0)) {
      if (this.index === 0) return false;
      // A step that proves too heavy soon after the climb, or twice at any time, is given up for good:
      // a picture that keeps changing is worse than a plain one
      const falls = (this.falls.get(this.index) ?? 0) + (nowMs - this.climbedAt < 90000 ? 2 : 1);
      this.falls.set(this.index, falls);
      if (falls >= 2) this.reach = Math.min(this.reach, this.index - 1);
      this.waiting = false;
      this.steady = false;
      this.index = Math.max(0, this.index - (median > limitMs(this.step.tier) * 2.4 ? 4 : median > limitMs(this.step.tier) * 1.7 ? 2 : 1));
      this.note(nowMs, median);
      this.pause(nowMs);
      return true;
    }
    if (!capped && median > 18.5 && slow > 27) this.steady = true;
    if (capped || median > 19 || this.index >= Math.min(this.reach, this.top(this.ceiling))) {
      this.calmSince = -1;
      return false;
    }
    if (this.calmSince < 0) this.calmSince = nowMs;
    if (nowMs - this.calmSince < CLIMB_AFTER_MS) return false;
    // Shadows do not appear in the middle of the road
    if (!shaded(this.step) && shaded(LADDER[this.index + 1])) {
      this.waiting = true;
      return false;
    }
    return this.climb(nowMs);
  }

  /** The last changes, for a picture sent from a phone. */
  readonly history: string[] = [];

  private note(nowMs: number, frameMs: number): void {
    const { tier, scale, streets } = this.step;
    this.history.push(`${Math.round(nowMs / 1000)}s ${tier} ${scale}/${streets} at ${Math.round(frameMs)}ms`);
    if (this.history.length > 5) this.history.shift();
  }

  /** For a moment in which nobody looks at the street, such as a menu: takes the step that brings shadows. */
  rest(nowMs: number): boolean {
    if (!this.waiting) return false;
    this.waiting = false;
    return this.climb(nowMs);
  }

  private climb(nowMs: number): boolean {
    this.index++;
    this.climbedAt = nowMs;
    this.note(nowMs, 0);
    this.pause(nowMs);
    return true;
  }
}
