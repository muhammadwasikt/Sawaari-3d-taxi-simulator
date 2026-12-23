/** From this damage on the windscreen is cracked; before, it only counts. */
export const CRACK_FROM = 50;

/** Opacity of the crack, the same from inside and outside. */
export const crackShows = (damage: number): number => (damage < CRACK_FROM ? 0 : 0.6 + 0.35 * Math.min(1, (damage - CRACK_FROM) / 50));
