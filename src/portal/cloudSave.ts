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
/** On this device: which career it is, and the time of the save that it last had in common with the portal. */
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
 * `other`: the portal's save is another career, for several accounts can share a device. Then the one here stays with its
 * own account, if it has got there.
 */
export function settle(own: PlayerSaveData, cloud: PlayerSaveData | null, agreed: number, other = false): PlayerSaveData {
  if (!cloud || isEmpty(cloud)) return own;
  if (isEmpty(own) || (other && own.lastSavedAt === agreed)) return cloud;
  if (other) return joinCareers(own, cloud);
  if (cloud.lastSavedAt === agreed && own.lastSavedAt >= agreed) return own;
  if (agreed > 0 && own.lastSavedAt === agreed && cloud.lastSavedAt > agreed) return cloud;
  return joinCareers(own, cloud);
}

interface Kept {
  career: string;
  save: PlayerSaveData;
}
interface Agreed {
  career: string;
  at: number;
}

/** The player's save beside the local one, which stays as it is and is always written first. */
export class CloudSave {
  private agreedHere: Agreed = { career: '', at: 0 };
  /** The time of the portal's save that the game's own already holds. */
  private holds = 0;
  /** The portal loads the game again when somebody logs in or out, so it stays the same until then. */
  private career = '';

  constructor(private store: CloudStore) {}

  private get agreed(): Agreed {
    try {
      const { career, at } = JSON.parse(localStorage.getItem(AGREED) ?? '{}') as Partial<Agreed>;
      if (typeof career === 'string' && typeof at === 'number') return { career, at };
    } catch {
      // What this page remembers itself has to do
    }
    return this.agreedHere;
  }

  private agree(at: number): void {
    this.agreedHere = { career: this.career, at };
    try {
      localStorage.setItem(AGREED, JSON.stringify(this.agreedHere));
    } catch {
      // Then both are joined at the next start
    }
  }

  /** Throws when the store is switched off or does not answer: then nothing may be written over it. */
  private read(): Kept | null {
    const text = this.store.getItem(KEY);
    if (typeof text !== 'string') return null;
    try {
      const { career, save } = JSON.parse(text) as { career?: unknown; save?: unknown };
      const whole = readSave(JSON.stringify(save ?? null));
      return whole && { career: String(career), save: whole };
    } catch {
      return null;
    }
  }

  /** The save to go on with. */
  take(own: PlayerSaveData): PlayerSaveData {
    try {
      const cloud = this.read();
      const { career, at } = this.agreed;
      this.holds = cloud?.save.lastSavedAt ?? 0;
      this.career = cloud?.career || career || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      return settle(own, cloud?.save ?? null, at, Boolean(cloud) && cloud?.career !== career);
    } catch {
      return own;
    }
  }

  /** What lies there may have come from another tab or device since: it is joined, never lost. */
  put(save: PlayerSaveData): void {
    try {
      if (isEmpty(save) || !this.career) return;
      const there = this.read()?.save;
      const { career, at } = this.agreed;
      const known = !there || isEmpty(there) || there.lastSavedAt === this.holds || (career === this.career && there.lastSavedAt === at);
      const next = known ? save : joinCareers(save, there);
      const text = JSON.stringify({ career: this.career, save: next } satisfies Kept);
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
