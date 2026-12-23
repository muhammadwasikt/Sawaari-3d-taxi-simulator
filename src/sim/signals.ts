export type SignalColour = 'green' | 'amber' | 'red';

const GREEN_S = 9;
const AMBER_S = 3.4;
/** Red for everybody, so that the junction can empty. */
const CLEAR_S = 1.8;
export const HALF_CYCLE_S = GREEN_S + AMBER_S + CLEAR_S;

/** One clock for all signals of a city: the streets along a junction's axis and those across it take turns. */
export class SignalClock {
  private time = 0;

  update(dt: number): void {
    this.time = (this.time + dt) % (HALF_CYCLE_S * 2);
  }

  /** A new city or shift begins at the start of a green. */
  reset(time = 0): void {
    this.time = time;
  }

  colour(along: boolean): SignalColour {
    const t = (this.time + (along ? 0 : HALF_CYCLE_S)) % (HALF_CYCLE_S * 2);
    return t < GREEN_S ? 'green' : t < GREEN_S + AMBER_S ? 'amber' : 'red';
  }

  /** Seconds until an amber signal turns red. */
  amberLeft(along: boolean): number {
    const t = (this.time + (along ? 0 : HALF_CYCLE_S)) % (HALF_CYCLE_S * 2);
    return t < GREEN_S ? GREEN_S + AMBER_S - t : Math.max(0, GREEN_S + AMBER_S - t);
  }

  /** Seconds that this signal has been red already, 0 when it is not. */
  redFor(along: boolean): number {
    const t = (this.time + (along ? 0 : HALF_CYCLE_S)) % (HALF_CYCLE_S * 2);
    return Math.max(0, t - GREEN_S - AMBER_S);
  }
}

/** Whether a street that arrives in this direction shares the first phase of the junction. */
export function runsAlong(axisRad: number | undefined, dirX: number, dirZ: number): boolean {
  const axis = axisRad ?? 0;
  return Math.abs(dirX * Math.sin(axis) + dirZ * Math.cos(axis)) >= Math.SQRT1_2;
}
