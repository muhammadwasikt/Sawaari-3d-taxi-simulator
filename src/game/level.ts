import { calculateLevelFromXp, xpRequiredForLevel } from './economy';

export interface LevelProgress {
  level: number;
  /** XP collected since this level began. */
  into: number;
  /** XP from the start of this level to the next. */
  need: number;
}

/** Splits total XP into the level reached and the way to the next one. */
export function levelProgress(xp: number): LevelProgress {
  const level = calculateLevelFromXp(xp);
  let into = Math.max(0, xp);
  for (let l = 1; l < level; l++) into -= xpRequiredForLevel(l);
  return { level, into, need: xpRequiredForLevel(level) };
}
