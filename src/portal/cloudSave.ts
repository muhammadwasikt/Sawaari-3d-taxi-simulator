import { calculateLevelFromXp } from '../game/economy';
import { readSave } from '../game/saveManager';
import { added, vehicle } from '../game/saveMerge';
import type { PlayerSaveData } from '../types';

/** `SDK.data`: works like localStorage; the portal keeps it with the player's account. */
export interface CloudStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): unknown;
}

const KEY = 'sawari_save_v1';
/** On this device: the time of the save that it last had in common with the portal. */
const AGREED = 'sawari_cloud_at_v1';
/** The portal takes 1 MB in all. */
const MOST = 900_000;

/** Nothing has been earned yet. */
export const isEmpty = (s: PlayerSaveData): boolean => s.xp === 0 && s.totalRidesCompleted === 0 && Object.keys(s.ownedVehicles).length <= 1;

/**
 * Two careers of which nobody knows what they have in common. Nothing of either is lost, and what stands in both counts
 * once: joined again it stays the same.
 */
export function joinCareers(a: PlayerSaveData, b: PlayerSaveData): PlayerSaveData {
  const [newer, older] = a.lastSavedAt >= b.lastSavedAt ? [a, b] : [b, a];
  const most = (k: 'wallet' | 'xp' | 'level' | 'totalRidesCompleted' | 'totalDistanceM'): number => Math.max(a[k], b[k]);
  const ids = new Set([...Object.keys(newer.ownedVehicles), ...Object.keys(older.ownedVehicles)]);
  return {
    ...newer,
    wallet: most('wallet'),
    xp: most('xp'),
    level: Math.max(most('level'), calculateLevelFromXp(most('xp'))),
    totalRidesCompleted: most('totalRidesCompleted'),
    totalDistanceM: most('totalDistanceM'),
    ownedVehicles: Object.fromEntries([...ids].map((id) => [id, vehicle(undefined, newer.ownedVehicles[id], older.ownedVehicles[id])])),
    unlockedAchievements: [...new Set([...newer.unlockedAchievements, ...older.unlockedAchievements])],
    rideHistory: added([], newer.rideHistory, older.rideHistory, 30),
    transactions: added([], newer.transactions, older.transactions, 50),
  };
}

/**
 * Which save to go on with. `agreed` is the time of the save that this device and the portal last had in common, 0 if none.
 * One takes the place of the other only when it is known to follow from it; otherwise both are joined.
 */
export function settle(own: PlayerSaveData, cloud: PlayerSaveData | null, agreed: number): PlayerSaveData {
  if (!cloud || isEmpty(cloud)) return own;
  if (isEmpty(own)) return cloud;
  if (cloud.lastSavedAt === agreed && own.lastSavedAt >= agreed) return own;
  if (agreed > 0 && own.lastSavedAt === agreed && cloud.lastSavedAt > agreed) return cloud;
  return joinCareers(own, cloud);
}

/** The player's save beside the local one, which stays as it is and is always written first. */
export class CloudSave {
  private agreedHere = 0;
  /** The time of the portal's save that the game's own already holds. */
  private holds = 0;

  constructor(private store: CloudStore) {}

  private get agreed(): number {
    try {
      return Number(localStorage.getItem(AGREED)) || this.agreedHere;
    } catch {
      return this.agreedHere;
    }
  }

  private agree(at: number): void {
    this.agreedHere = at;
    try {
      localStorage.setItem(AGREED, String(at));
    } catch {
      // Then both are joined at the next start
    }
  }

  /** Throws when the store does not answer: then nothing may be written over it. */
  private read(): PlayerSaveData | null {
    const text = this.store.getItem(KEY);
    return typeof text === 'string' ? readSave(text) : null;
  }

  /** The save to go on with. */
  take(own: PlayerSaveData): PlayerSaveData {
    try {
      const cloud = this.read();
      const next = settle(own, cloud, this.agreed);
      this.holds = cloud?.lastSavedAt ?? 0;
      return next;
    } catch {
      return own;
    }
  }

  /** What lies there may have come from another device or belong to another account since: it is joined, never lost. */
  put(save: PlayerSaveData): void {
    try {
      if (isEmpty(save)) return;
      const there = this.read();
      const known = !there || isEmpty(there) || there.lastSavedAt === this.holds || there.lastSavedAt === this.agreed;
      const next = known ? save : joinCareers(save, there);
      const text = JSON.stringify(next);
      if (text.length > MOST) return;
      void Promise.resolve(this.store.setItem(KEY, text)).catch(() => {});
      // After a join this device holds less than the portal, and has to join at its next start
      this.holds = known ? next.lastSavedAt : 0;
      this.agree(this.holds);
    } catch {
      // The local save is there
    }
  }
}
