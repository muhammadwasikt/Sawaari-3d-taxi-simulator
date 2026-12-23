import type { GraphicsQuality } from '../types';

export type QualityTier = Exclude<GraphicsQuality, 'auto'>;

export interface QualityStep {
  tier: QualityTier;
  /** Share of the tier's normal resolution. */
  scale: number;
  /** Modelled streets: 0 none, 1 plain panes and few parts, 2 simple rooms, 3 everything. */
  streets: StreetDetail;
}

export type StreetDetail = 0 | 1 | 2 | 3;

/** What a quality that the player has chosen shows. */
export const streetsOf = (tier: QualityTier): StreetDetail => ({ lowest: 0, low: 1, medium: 2, high: 3, ultra: 3 } as const)[tier];

/** From the lightest to the richest picture. The streets lose their costly part
 * first, then resolution gives way, then the tier. */
const LADDER: readonly QualityStep[] = [
  { tier: 'lowest', scale: 0.72, streets: 0 },
  { tier: 'lowest', scale: 0.9, streets: 0 },
  { tier: 'low', scale: 0.8, streets: 0 },
  { tier: 'low', scale: 1, streets: 0 },
  { tier: 'low', scale: 1, streets: 1 },
  { tier: 'medium', scale: 0.8, streets: 1 },
  { tier: 'medium', scale: 1, streets: 1 },
  { tier: 'medium', scale: 1, streets: 2 },
  { tier: 'high', scale: 0.8, streets: 1 },
  { tier: 'high', scale: 1, streets: 1 },
  { tier: 'high', scale: 1, streets: 3 },
];

/** Frames per measurement; the median ignores single hitches such as a texture upload. */
const WINDOW = 45;
/** After a change the new picture needs a moment before it can be judged. */
const SETTLE_MS = 1800;
const CLIMB_AFTER_MS = 12000;
const CLIMB_AFTER_MAX_MS = 240000;

/** Slowest acceptable median frame: rich pictures must earn their place, plain ones only have to hold 30 fps. */
const limitMs = (tier: QualityTier) => (tier === 'high' || tier === 'medium' ? 27 : 37);

/** Chooses the picture quality from measured frame times: down within seconds, up only after a long calm. */
export class AdaptiveQuality {
  private index: number;
  private samples: number[] = [];
  private settleUntil = 0;
  private calmSince = -1;
  private climbAfter = CLIMB_AFTER_MS;
  private climbedAt = -Infinity;

  constructor(
    start: QualityTier,
    private ceiling: QualityTier = 'high'
  ) {
    this.index = this.top(start);
  }

  private top(tier: QualityTier): number {
    return Math.max(0, LADDER.findLastIndex((s) => s.tier === (tier === 'ultra' ? 'high' : tier)));
  }

  get step(): QualityStep {
    return LADDER[this.index];
  }

  /** Forget the running measurement, for example after a pause. */
  pause(nowMs: number): void {
    this.samples.length = 0;
    this.calmSince = -1;
    this.settleUntil = nowMs + SETTLE_MS;
  }

  /** Returns true when `step` changed. `capped` means a frame limit hides how fast the device could be. */
  sample(frameMs: number, nowMs: number, capped = false): boolean {
    if (nowMs < this.settleUntil) return false;
    this.samples.push(frameMs);
    if (this.samples.length < WINDOW) return false;
    this.samples.sort((a, b) => a - b);
    const median = this.samples[WINDOW >> 1];
    this.samples.length = 0;

    if (median > limitMs(this.step.tier) + (capped ? 5 : 0)) {
      if (this.index === 0) return false;
      // Coming straight back down means the last climb was a mistake: wait much longer next time
      if (nowMs - this.climbedAt < 30000) this.climbAfter = Math.min(CLIMB_AFTER_MAX_MS, this.climbAfter * 3);
      this.index = Math.max(0, this.index - (median > limitMs(this.step.tier) * 1.7 ? 2 : 1));
      this.pause(nowMs);
      return true;
    }
    if (capped || median > 19 || this.index >= this.top(this.ceiling)) {
      this.calmSince = -1;
      return false;
    }
    if (this.calmSince < 0) this.calmSince = nowMs;
    if (nowMs - this.calmSince < this.climbAfter) return false;
    this.index++;
    this.climbedAt = nowMs;
    this.pause(nowMs);
    return true;
  }
}
