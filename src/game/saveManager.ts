import { CLOSED, hasTouch } from '../config/paths';
import { graphicsChip } from '../start/graphics';
import { hasFailed, isLight } from '../start/light';
import { DEFAULT_SETTINGS, PRISTINE_DAMAGE, VEHICLE_CATALOG } from '../constants';
import { computeGeographyChecksum } from '../data/cities';
import type { CityGeographyData, DayBook, GameSettings, PlayerSaveData } from '../types';
import { createDefaultSaveData } from './economy';
import { mergeSaves } from './saveMerge';

const DB_NAME = 'sawari_offline_db';
const DB_VERSION = 1;
const STORE_SAVES = 'saves';
const STORE_CITIES = 'cities';
const SETTINGS_STORAGE_KEY = 'sawari_settings_v1';
const SAVE_MIRROR_KEY = 'sawari_save_backup_v1';

const REPAIR_KEY = 'sawari_free_repair_v1';

/**
 * Until 23 December 2026 slow devices counted damage without a crash. Every car is made whole
 * once. Returns the save to go on with, and whether there was anything to repair.
 */
export function repairOnce(save: PlayerSaveData): { save: PlayerSaveData; repaired: boolean } {
  try {
    if (localStorage.getItem(REPAIR_KEY)) return { save, repaired: false };
    localStorage.setItem(REPAIR_KEY, '1');
  } catch {
    // Without storage there is no old damage either
    return { save, repaired: false };
  }
  const repaired = Object.values(save.ownedVehicles).some((v) => v.damage.overallCondition < 100);
  if (!repaired) return { save, repaired };
  const ownedVehicles = Object.fromEntries(Object.entries(save.ownedVehicles).map(([id, v]) => [id, { ...v, damage: { ...PRISTINE_DAMAGE } }]));
  return { save: { ...save, ownedVehicles, lastSavedAt: Date.now() }, repaired };
}

const RICKSHAW_KEY = 'sawari_rickshaw_refund_v1';
const RICKSHAW_WAS = 1600;

/** The rickshaw became the cheapest vehicle on 23 December 2026. Who paid the old price gets the difference, once. */
export function refundRickshawOnce(save: PlayerSaveData): { save: PlayerSaveData; refund: number } {
  try {
    if (localStorage.getItem(RICKSHAW_KEY)) return { save, refund: 0 };
    localStorage.setItem(RICKSHAW_KEY, '1');
  } catch {
    return { save, refund: 0 };
  }
  const now = VEHICLE_CATALOG.find((v) => v.id === 'city_tuk_tuk')!.price;
  if (!save.ownedVehicles.city_tuk_tuk) return { save, refund: 0 };
  const refund = RICKSHAW_WAS - now;
  const entry = { id: `tx_refund_${Date.now()}`, type: 'vehicle_purchase' as const, label: 'Rickshaw refund', amount: refund, timestamp: Date.now() };
  return { save: { ...save, wallet: save.wallet + refund, transactions: [entry, ...save.transactions].slice(0, 50), lastSavedAt: Date.now() }, refund };
}

export function migrateAndValidateSaveData(raw: unknown): PlayerSaveData {
  const defaults = createDefaultSaveData();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Partial<PlayerSaveData>;

  const wallet = typeof obj.wallet === 'number' && Number.isFinite(obj.wallet) ? Math.max(0, Math.round(obj.wallet)) : defaults.wallet;
  const xp = typeof obj.xp === 'number' && Number.isFinite(obj.xp) ? Math.max(0, Math.round(obj.xp)) : defaults.xp;
  const level = typeof obj.level === 'number' && obj.level >= 1 ? Math.round(obj.level) : defaults.level;

  const ownedVehicles: PlayerSaveData['ownedVehicles'] = { ...defaults.ownedVehicles };
  if (obj.ownedVehicles && typeof obj.ownedVehicles === 'object') {
    for (const [id, v] of Object.entries(obj.ownedVehicles)) {
      const spec = VEHICLE_CATALOG.find((s) => s.id === id);
      if (!spec || !v || typeof v !== 'object') continue;
      ownedVehicles[id] = {
        id,
        paintHex: typeof v.paintHex === 'string' ? v.paintHex : spec.defaultPaintHex,
        upgrades: {
          engine: clampUpgrade(v.upgrades?.engine),
          handling: clampUpgrade(v.upgrades?.handling),
          armor: clampUpgrade(v.upgrades?.armor),
        },
        damage: {
          front: clampDamage(v.damage?.front),
          rear: clampDamage(v.damage?.rear),
          left: clampDamage(v.damage?.left),
          right: clampDamage(v.damage?.right),
          windshield: clampDamage(v.damage?.windshield),
          overallCondition:
            typeof v.damage?.overallCondition === 'number'
              ? Math.max(0, Math.min(100, Math.round(v.damage.overallCondition)))
              : PRISTINE_DAMAGE.overallCondition,
        },
      };
    }
  }

  const selectedVehicleId =
    typeof obj.selectedVehicleId === 'string' && ownedVehicles[obj.selectedVehicleId]
      ? obj.selectedVehicleId
      : defaults.selectedVehicleId;

  return {
    schemaVersion: 1,
    playerName: typeof obj.playerName === 'string' && obj.playerName.trim() ? obj.playerName : defaults.playerName,
    wallet,
    xp,
    level,
    driverPriority:
      typeof obj.driverPriority === 'number' && Number.isFinite(obj.driverPriority)
        ? Math.max(0, Math.min(100, Math.round(obj.driverPriority)))
        : defaults.driverPriority,
    dailyEarnings: typeof obj.dailyEarnings === 'number' ? Math.max(0, Math.round(obj.dailyEarnings)) : 0,
    dailyTarget: typeof obj.dailyTarget === 'number' && obj.dailyTarget > 0 ? obj.dailyTarget : defaults.dailyTarget,
    dailyDateKey: typeof obj.dailyDateKey === 'string' ? obj.dailyDateKey : defaults.dailyDateKey,
    totalRidesCompleted: typeof obj.totalRidesCompleted === 'number' ? Math.max(0, Math.round(obj.totalRidesCompleted)) : 0,
    totalDistanceM: typeof obj.totalDistanceM === 'number' ? Math.max(0, Math.round(obj.totalDistanceM)) : 0,
    averageSatisfaction:
      typeof obj.averageSatisfaction === 'number'
        ? Math.max(0, Math.min(100, Math.round(obj.averageSatisfaction)))
        : 100,
    selectedCityId: typeof obj.selectedCityId === 'string' ? obj.selectedCityId : defaults.selectedCityId,
    selectedVehicleId,
    ...(typeof obj.lastCarId === 'string' && ownedVehicles[obj.lastCarId] ? { lastCarId: obj.lastCarId } : {}),
    ownedVehicles,
    unlockedAchievements: Array.isArray(obj.unlockedAchievements)
      ? obj.unlockedAchievements.filter((x): x is string => typeof x === 'string')
      : [],
    rideHistory: Array.isArray(obj.rideHistory) ? obj.rideHistory.slice(0, 30) : [],
    transactions: Array.isArray(obj.transactions) ? obj.transactions.slice(0, 50) : [],
    ...(validDay(obj.day) ? { day: validDay(obj.day)! } : {}),
    lastSavedAt: typeof obj.lastSavedAt === 'number' ? obj.lastSavedAt : Date.now(),
  };
}

const copyOf = (save: PlayerSaveData): PlayerSaveData => JSON.parse(JSON.stringify(save)) as PlayerSaveData;

/** Something that a save can be read from: at the least the money is there. */
function usable(raw: unknown): raw is object {
  return typeof raw === 'object' && raw !== null && Number.isFinite((raw as Partial<PlayerSaveData>).wallet);
}

/** A save that was kept as text, or null when it is none. */
export function readSave(text: string): PlayerSaveData | null {
  try {
    const raw: unknown = JSON.parse(text);
    return usable(raw) ? migrateAndValidateSaveData(raw) : null;
  } catch {
    return null;
  }
}

function validDay(raw: unknown): DayBook | null {
  const d = raw as Partial<DayBook> | null | undefined;
  if (!d || typeof d !== 'object' || typeof d.date !== 'string') return null;
  const sum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
  return { date: d.date, rides: sum(d.rides), fares: sum(d.fares), tips: sum(d.tips), bonuses: sum(d.bonuses), damage: sum(d.damage), platform: sum(d.platform), fuel: sum(d.fuel), repairs: sum(d.repairs), fines: sum(d.fines) };
}

function clampUpgrade(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(3, Math.round(v)));
}

function clampDamage(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function verifyCityGeography(data: CityGeographyData | null | undefined): boolean {
  if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.segments) || !Array.isArray(data.buildings)) {
    return false;
  }
  const { checksum, ...rest } = data;
  return computeGeographyChecksum(rest) === checksum;
}

/** Where automatic quality starts on this device, before anything has been measured. */
const QUALITY_KEY = 'sawari_auto_quality_v1';

/** Automatic quality starts the next time where it settled, so a weak phone need not find out again. */
const STEP_KEY = 'sawari_auto_step_v2';

/** The number of the step it settled on, or -1. */
export function lastStep(): number {
  try {
    const n = Number(localStorage.getItem(STEP_KEY) ?? -1);
    return Number.isInteger(n) ? n : -1;
  } catch {
    return -1;
  }
}

export function rememberQuality(tier: string, step: number): void {
  try {
    localStorage.setItem(QUALITY_KEY, tier);
    localStorage.setItem(STEP_KEY, String(step));
  } catch {
    // Private windows may refuse; then it is measured again
  }
}

/** Phones with little memory or an older chip begin with the plainest picture and rise from there. */
const WEAK_CHIP = /Adreno \(TM\) (?:[1-5]\d\d|6[0-3]\d)\b|Mali-(?:4|T|G3|G5)\d|PowerVR/i;

export function startingQuality(): 'lowest' | 'low' | 'medium' | 'high' {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'high';
  const guess = guessQuality();
  const order = ['lowest', 'low', 'medium', 'high'] as const;
  let settled: string | null = null;
  try {
    settled = localStorage.getItem(QUALITY_KEY);
  } catch {
    // as above
  }
  const known = order.find((q) => q === settled);
  if (isLight()) return 'lowest';
  // It has run richer on this phone, and never failed
  if (guess === 'lowest' && known && known !== 'lowest' && !hasFailed()) return 'low';
  return known && order.indexOf(known) < order.indexOf(guess) ? known : guess;
}

function guessQuality(): 'lowest' | 'low' | 'medium' | 'high' {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const memGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : 0;
  const cores = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : 0;
  const isTouch = hasTouch();
  // In the frame of a page the window says nothing about the device
  const isSmallScreen = CLOSED ? Math.min(screen.width, screen.height) < 700 : Math.min(window.innerWidth, window.innerHeight) < 700;
  if ((isTouch && memGb > 0 && memGb <= 4) || WEAK_CHIP.test(graphicsChip())) return 'lowest';
  if (
    (memGb > 0 && memGb <= 3) ||
    (cores > 0 && cores <= 4 && (isTouch || isSmallScreen))
  ) {
    return 'low';
  }
  return isTouch || isSmallScreen || (memGb > 0 && memGb <= 6) || (cores > 0 && cores <= 6) ? 'medium' : 'high';
}

function detectRecommendedDefaults(): GameSettings {
  const base: GameSettings = {
    ...DEFAULT_SETTINGS,
    keyBindings: { ...DEFAULT_SETTINGS.keyBindings },
  };
  return base;
}

const CHOICES: { [K in keyof GameSettings]?: readonly GameSettings[K][] } = {
  graphicsQuality: ['auto', 'lowest', 'low', 'medium', 'high', 'ultra'],
  cameraMode: ['chase', 'inside', 'hood', 'far', 'cinematic'],
  steeringMode: ['buttons', 'wheel', 'tilt'],
  timeOfDay: ['day', 'sunset', 'night'],
  weather: ['clear', 'rain'],
  trafficRules: ['full', 'warn'],
  traffic: ['low', 'normal', 'busy'],
};
const RANGES: { [K in keyof GameSettings]?: [number, number] } = {
  masterVolume: [0, 1], sfxVolume: [0, 1], engineVolume: [0, 1], cameraDistance: [0.5, 2], cameraSensitivity: [0.2, 3],
  steeringSensitivity: [0.2, 3], tiltCalibrationOffset: [-180, 180], trafficDensity: [0, 2], pedestrianDensity: [0, 2],
};

/** Only values that the game knows; anything else falls back to the default. */
export function knownSettings(raw: Partial<GameSettings>, defaults: GameSettings): Partial<GameSettings> {
  const out: Record<string, unknown> = {};
  for (const [key, standard] of Object.entries(defaults)) {
    const value = (raw as Record<string, unknown>)[key];
    if (key === 'keyBindings' || typeof value !== typeof standard) continue;
    const choices = CHOICES[key as keyof GameSettings] as readonly unknown[] | undefined;
    const range = RANGES[key as keyof GameSettings];
    if (choices && !choices.includes(value)) continue;
    if (typeof value === 'number' && !Number.isFinite(value)) continue;
    out[key] = range ? Math.min(range[1], Math.max(range[0], value as number)) : value;
  }
  return out;
}

export function loadSettings(): GameSettings {
  const defaults = detectRecommendedDefaults();
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    // Settings saved before automatic quality existed hold the old default, not a choice
    // The emptier streets of weaker devices were never anybody's choice
    if (parsed.traffic === undefined && [0.45, 0.6, 0.75].includes(parsed.trafficDensity ?? 0)) parsed.trafficDensity = parsed.pedestrianDensity = 1;
    if (parsed.limitFps === undefined && parsed.graphicsQuality === startingQuality()) parsed.graphicsQuality = 'auto';
    return {
      ...defaults,
      ...knownSettings(parsed, defaults),
      keyBindings: {
        ...defaults.keyBindings,
        ...Object.fromEntries(Object.entries(parsed.keyBindings ?? {}).filter(([k, v]) => k in defaults.keyBindings && typeof v === 'string')),
      },
    };
  } catch {
    return defaults;
  }
}

export function persistSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors for lightweight settings
  }
}

export class IndexedDBPersistence {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private openDB(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB unavailable'));
    }
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SAVES)) {
          db.createObjectStore(STORE_SAVES, { keyPath: 'slot' });
        }
        if (!db.objectStoreNames.contains(STORE_CITIES)) {
          db.createObjectStore(STORE_CITIES, { keyPath: 'cityId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
    });
    return this.dbPromise;
  }

  /** The save as this tab last had it in common with the store. */
  private seen: PlayerSaveData | null = null;
  /** Saves of this tab that wait to be written, one after the other. */
  private waiting: { mine: PlayerSaveData }[] = [];
  private turn: Promise<void> = Promise.resolve();
  /** Another tab has written since. The change is to be made to the save that this tab holds, at once. */
  onOther: ((change: (held: PlayerSaveData) => PlayerSaveData) => void) | null = null;

  /** A save has gone into the store. */
  onWritten: ((save: PlayerSaveData) => void) | null = null;

  async loadSave(): Promise<PlayerSaveData> {
    const save = await this.readSave();
    this.seen = copyOf(save);
    return save;
  }

  private async readSave(): Promise<PlayerSaveData> {
    let unreadable: unknown;
    try {
      const db = await this.openDB();
      for (const slot of ['primary', 'backup']) {
        const record = await this.getRecord<{ slot: string; data: unknown }>(db, STORE_SAVES, slot);
        if (usable(record?.data)) return migrateAndValidateSaveData(record.data);
        unreadable ??= record?.data;
      }
    } catch {
      // Fallback to localStorage mirror if IndexedDB is blocked
    }
    return this.readMirror() ?? (unreadable ? migrateAndValidateSaveData(unreadable) : createDefaultSaveData());
  }

  private readMirror(): PlayerSaveData | null {
    try {
      const mirror: unknown = JSON.parse(localStorage.getItem(SAVE_MIRROR_KEY) ?? 'null');
      return usable(mirror) ? migrateAndValidateSaveData(mirror) : null;
    } catch {
      return null;
    }
  }

  private writeMirror(save: PlayerSaveData): void {
    try {
      localStorage.setItem(SAVE_MIRROR_KEY, JSON.stringify(save));
    } catch {
      // ignore mirror quota errors
    }
  }

  /** The map of the player's own city could not be had; the one that is shown is not written down as his choice. */
  standIn: { shown: string; own: string } | null = null;

  writeSave(save: PlayerSaveData): Promise<void> {
    const mine = { ...copyOf(migrateAndValidateSaveData(save)), lastSavedAt: Date.now() };
    if (this.standIn?.shown === mine.selectedCityId) mine.selectedCityId = this.standIn.own;
    else this.standIn = null;
    const job = { mine };
    this.waiting.push(job);
    return (this.turn = this.turn.then(() => this.write(job)));
  }

  private async write(job: { mine: PlayerSaveData }): Promise<void> {
    // One that is older than what this tab has seen comes from a write that failed, or from an old version of the game
    const joined = (stored: PlayerSaveData | null): PlayerSaveData =>
      stored && this.seen && stored.lastSavedAt >= this.seen.lastSavedAt ? migrateAndValidateSaveData(mergeSaves(this.seen, job.mine, stored)) : job.mine;
    let written: PlayerSaveData;
    try {
      written = await this.exchange(await this.openDB(), joined);
    } catch {
      // Without a database the mirror is the store
      written = joined(this.readMirror());
    }
    this.writeMirror(written);
    this.onWritten?.(written);
    this.waiting.splice(this.waiting.indexOf(job), 1);
    this.agree(job.mine, written);
  }

  /**
   * Reads what is stored, joins it and writes it, in one transaction: no other tab gets in between.
   * The save before goes to the backup.
   */
  private exchange(db: IDBDatabase, joined: (stored: PlayerSaveData | null) => PlayerSaveData): Promise<PlayerSaveData> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SAVES, 'readwrite');
      const saves = tx.objectStore(STORE_SAVES);
      const ask = saves.get('primary') as IDBRequest<{ slot: string; data: unknown } | undefined>;
      let next: PlayerSaveData;
      ask.onsuccess = () => {
        const data = ask.result?.data;
        next = joined(usable(data) ? migrateAndValidateSaveData(data) : null);
        if (usable(data)) saves.put({ slot: 'backup', data });
        saves.put({ slot: 'primary', data: next });
      };
      tx.oncomplete = () => resolve(next);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }

  /** This tab held `from`, the store holds `to`: from here on both start from the same again. */
  private agree(from: PlayerSaveData, to: PlayerSaveData): void {
    this.seen = to;
    if (JSON.stringify(from) === JSON.stringify(to)) return;
    // A copy, for the damage of a car is written into the save that the game holds
    const change = (held: PlayerSaveData): PlayerSaveData => copyOf(mergeSaves(from, migrateAndValidateSaveData(held), to));
    for (const job of this.waiting) job.mine = change(job.mine);
    this.onOther?.(change);
  }

  /** Takes over what other tabs have written. For the moment this one comes to the front. */
  catchUp(): Promise<void> {
    return (this.turn = this.turn.then(async () => {
      if (!this.seen) return;
      let stored: PlayerSaveData | null;
      try {
        const record = await this.getRecord<{ slot: string; data: unknown }>(await this.openDB(), STORE_SAVES, 'primary');
        stored = usable(record?.data) ? migrateAndValidateSaveData(record.data) : null;
      } catch {
        stored = this.readMirror();
      }
      if (stored && stored.lastSavedAt >= this.seen.lastSavedAt) this.agree(this.seen, stored);
    }));
  }

  /** Where a page may not store anything, as in some frames, downloaded cities last until it is closed. */
  private citiesHere = new Map<string, CityGeographyData>();

  async saveCityGeography(geo: CityGeographyData): Promise<void> {
    try {
      const db = await this.openDB();
      await this.putRecord(db, STORE_CITIES, geo);
    } catch {
      this.citiesHere.set(geo.cityId, geo);
    }
  }

  async loadCityGeography(cityId: string): Promise<CityGeographyData | null> {
    const here = this.citiesHere.get(cityId);
    if (here) return here;
    try {
      const db = await this.openDB();
      const rec = await this.getRecord<CityGeographyData>(db, STORE_CITIES, cityId);
      if (rec && verifyCityGeography(rec)) {
        return rec;
      }
      return null;
    } catch {
      return null;
    }
  }

  async deleteCityGeography(cityId: string): Promise<void> {
    this.citiesHere.delete(cityId);
    try {
      const db = await this.openDB();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_CITIES, 'readwrite');
        tx.objectStore(STORE_CITIES).delete(cityId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // ignore
    }
  }

  async listDownloadedCityIds(): Promise<string[]> {
    try {
      const db = await this.openDB();
      return await new Promise<string[]>((resolve, reject) => {
        const tx = db.transaction(STORE_CITIES, 'readonly');
        const req = tx.objectStore(STORE_CITIES).getAllKeys();
        req.onsuccess = () => resolve((req.result as string[]) ?? []);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return [];
    }
  }

  private getRecord<T>(db: IDBDatabase, store: string, key: string): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  }

  private putRecord(db: IDBDatabase, store: string, value: unknown): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export const saveManager = new IndexedDBPersistence();
