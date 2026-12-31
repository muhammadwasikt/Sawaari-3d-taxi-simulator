import { random } from '../core/random.ts';
import type { Plot } from './pack.ts';

export const STOREY = 3.15;

/** Everything that is decided about a house by its seed. Drawing and collision both read this. */
export interface House { plot: Plot; floors: number; plinth: number; height: number }

export function planHouse(plot: Plot): House {
  const r = random(plot.seed);
  const small = plot.w * plot.d < 40;
  const t = r();
  const floors = plot.big ? 4 + Math.floor(r() * 2) : small ? (t < 0.7 ? 1 : 2) : t < 0.16 ? 1 : t < 0.72 ? 2 : 3;
  const plinth = plot.big ? 0.45 : 0.3 + Math.round(r() * 3) * 0.15;
  return { plot, floors, plinth, height: plinth + floors * STOREY };
}
