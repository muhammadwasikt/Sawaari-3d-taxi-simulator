import type { DayBook, PlayerSaveData, VehicleOwnedState } from '../types';
import { calculateLevelFromXp } from './economy';

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const atLeast0 = (v: number): number => Math.max(0, Math.round(v));

/** Entries that this tab has written since `seen`, before those that are stored. */
export function added<T>(seen: T[], mine: T[], stored: T[], most: number): T[] {
  const known = new Set([...seen, ...stored].map((e) => JSON.stringify(e)));
  return [...mine.filter((e) => !known.has(JSON.stringify(e))), ...stored].slice(0, most);
}

export function vehicle(seen: VehicleOwnedState | undefined, mine: VehicleOwnedState | undefined, stored: VehicleOwnedState | undefined): VehicleOwnedState {
  if (!mine || !stored) return (stored ?? mine)!;
  const best = (k: keyof VehicleOwnedState['upgrades']): number => Math.max(mine.upgrades[k], stored.upgrades[k]);
  return {
    ...stored,
    paintHex: seen && same(seen.paintHex, mine.paintHex) ? stored.paintHex : mine.paintHex,
    // They are only ever bought, never given back
    upgrades: { engine: best('engine'), handling: best('handling'), armor: best('armor') },
    damage: seen && same(seen.damage, mine.damage) ? stored.damage : mine.damage,
  };
}

/** The sums of one day. Another day begins with nothing; the later day is the one that counts. */
function dayBook(seen: DayBook | undefined, mine: DayBook | undefined, stored: DayBook | undefined): DayBook | undefined {
  if (!mine || !stored) return mine ?? stored;
  if (mine.date !== stored.date) return mine.date > stored.date ? mine : stored;
  const from = seen?.date === mine.date ? seen : null;
  const sum = (k: Exclude<keyof DayBook, 'date'>): number => atLeast0(stored[k] + mine[k] - (from?.[k] ?? 0));
  return {
    date: mine.date, rides: sum('rides'), fares: sum('fares'), tips: sum('tips'), bonuses: sum('bonuses'), damage: sum('damage'),
    platform: sum('platform'), fuel: sum('fuel'), repairs: sum('repairs'), fines: sum('fines'),
  };
}

/**
 * The game may be open in several tabs, and each holds a save of its own. `seen` is the save as this tab last had it in
 * common with the store, `mine` what it holds now, `stored` what lies in the store now. The result is the stored save with
 * what this tab has earned, spent and bought since then. Which city and which vehicle are chosen each tab decides for itself.
 */
export function mergeSaves(seen: PlayerSaveData, mine: PlayerSaveData, stored: PlayerSaveData): PlayerSaveData {
  if (same(seen, stored)) return mine;
  const plus = (k: 'wallet' | 'xp' | 'totalRidesCompleted' | 'totalDistanceM'): number => atLeast0(stored[k] + mine[k] - seen[k]);
  const xp = plus('xp');
  const ids = new Set([...Object.keys(stored.ownedVehicles), ...Object.keys(mine.ownedVehicles)]);
  const today = mine.dailyDateKey === stored.dailyDateKey;
  const day = dayBook(seen.day, mine.day, stored.day);
  const { day: _day, ...rest } = stored;
  return {
    ...rest,
    playerName: mine.playerName === seen.playerName ? stored.playerName : mine.playerName,
    wallet: plus('wallet'),
    xp,
    level: Math.max(stored.level, mine.level, calculateLevelFromXp(xp)),
    driverPriority: Math.max(0, Math.min(100, Math.round(stored.driverPriority + mine.driverPriority - seen.driverPriority))),
    dailyDateKey: mine.dailyDateKey > stored.dailyDateKey ? mine.dailyDateKey : stored.dailyDateKey,
    dailyEarnings: today
      ? atLeast0(stored.dailyEarnings + mine.dailyEarnings - (seen.dailyDateKey === mine.dailyDateKey ? seen.dailyEarnings : 0))
      : mine.dailyDateKey > stored.dailyDateKey ? mine.dailyEarnings : stored.dailyEarnings,
    dailyTarget: mine.dailyTarget === seen.dailyTarget ? stored.dailyTarget : mine.dailyTarget,
    totalRidesCompleted: plus('totalRidesCompleted'),
    totalDistanceM: plus('totalDistanceM'),
    averageSatisfaction: mine.averageSatisfaction === seen.averageSatisfaction ? stored.averageSatisfaction : mine.averageSatisfaction,
    selectedCityId: mine.selectedCityId,
    selectedVehicleId: mine.selectedVehicleId,
    ...(mine.lastCarId ?? stored.lastCarId ? { lastCarId: mine.lastCarId ?? stored.lastCarId } : {}),
    ownedVehicles: Object.fromEntries([...ids].map((id) => [id, vehicle(seen.ownedVehicles[id], mine.ownedVehicles[id], stored.ownedVehicles[id])])),
    unlockedAchievements: [...new Set([...stored.unlockedAchievements, ...mine.unlockedAchievements])],
    rideHistory: added(seen.rideHistory, mine.rideHistory, stored.rideHistory, 30),
    transactions: added(seen.transactions, mine.transactions, stored.transactions, 50),
    ...(day ? { day } : {}),
    lastSavedAt: Math.max(mine.lastSavedAt, stored.lastSavedAt),
  };
}
