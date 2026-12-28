import {
  ACHIEVEMENTS,
  DRIVER_SHARE_RATIO,
  INITIAL_DRIVER_PRIORITY,
  PLATFORM_FEE_RATIO,
  PRISTINE_DAMAGE,
  VEHICLE_CATALOG,
} from '../constants';
import type {
  DayBook,
  DamageState,
  FareBreakdown,
  PlayerSaveData,
  VehicleOwnedState,
  VehicleSpec,
  VehicleUpgrades,
} from '../types';

export function xpRequiredForLevel(level: number): number {
  return Math.round(250 * Math.pow(level, 1.35));
}

export function calculateLevelFromXp(xp: number): number {
  let level = 1;
  let remaining = Math.max(0, xp);
  while (remaining >= xpRequiredForLevel(level)) {
    remaining -= xpRequiredForLevel(level);
    level++;
  }
  return level;
}

export function computeOverallCondition(damage: Omit<DamageState, 'overallCondition'>): number {
  const weighted =
    damage.front * 0.28 +
    damage.rear * 0.2 +
    damage.left * 0.2 +
    damage.right * 0.2 +
    damage.windshield * 0.12;
  return Math.max(0, Math.min(100, Math.round(100 - weighted)));
}

export function calculateRepairCost(damage: DamageState, vehicle: VehicleSpec): number {
  const missingCondition = Math.max(0, 100 - damage.overallCondition);
  if (missingCondition === 0) return 0;
  const tierFactor = 1 + vehicle.price / 8000;
  return Math.max(15, Math.round(missingCondition * 3.5 * tierFactor * (vehicle.thrift ?? 1)));
}

export function calculateUpgradeCost(
  upgradeType: keyof VehicleUpgrades,
  currentLevel: number,
  vehicle: VehicleSpec
): number {
  if (currentLevel >= 3) return 0;
  const baseByType: Record<keyof VehicleUpgrades, number> = {
    engine: 320,
    handling: 280,
    armor: 300,
  };
  const vehicleTier = 1 + vehicle.price / 10000;
  return Math.round(baseByType[upgradeType] * (currentLevel + 1) * vehicleTier);
}

export function calculateFareBreakdown(params: {
  jobId: string;
  passengerName: string;
  pickupLabel: string;
  dropoffLabel: string;
  distanceM: number;
  durationSec: number;
  baseFare: number;
  timeBonusThresholdSec: number;
  vipMultiplier: number;
  satisfaction: number;
  collisionsDuringRide: number;
  vehicleBaseFareMultiplier: number;
  /** No rule broken and nothing hit. */
  cleanDrive?: boolean;
  timestamp?: number;
}): FareBreakdown {
  const clampedSat = Math.max(0, Math.min(100, Math.round(params.satisfaction)));
  const scaledBase = Math.round(
    params.baseFare * params.vipMultiplier * params.vehicleBaseFareMultiplier
  );
  const onTime = params.durationSec <= params.timeBonusThresholdSec;
  const satTipFactor = clampedSat >= 85 ? 0.18 : clampedSat >= 65 ? 0.08 : 0;
  const tipBonus = Math.round(scaledBase * (satTipFactor + (onTime ? 0.1 : 0)));
  const damagePenalty = Math.min(
    Math.round(scaledBase * 0.45),
    params.collisionsDuringRide * 14
  );

  const cleanBonus = params.cleanDrive ? Math.max(5, Math.round(scaledBase * 0.08)) : 0;
  const grossFare = Math.max(20, scaledBase + tipBonus + cleanBonus - damagePenalty);
  const driverShare = Math.round(grossFare * DRIVER_SHARE_RATIO);
  const platformFee = grossFare - driverShare;

  const xpEarned = Math.round(35 + grossFare * 0.4 + (clampedSat >= 90 ? 25 : 0));

  return {
    jobId: params.jobId,
    passengerName: params.passengerName,
    pickupLabel: params.pickupLabel,
    dropoffLabel: params.dropoffLabel,
    distanceM: Math.round(params.distanceM),
    durationSec: Math.round(params.durationSec),
    baseFare: scaledBase,
    tipBonus,
    cleanBonus,
    damagePenalty,
    grossFare,
    driverShare,
    platformFee,
    satisfaction: clampedSat,
    xpEarned,
    timestamp: params.timestamp ?? Date.now(),
  };
}

export function getTodayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createDefaultSaveData(now = Date.now()): PlayerSaveData {
  const starter = VEHICLE_CATALOG[0];
  return {
    schemaVersion: 1,
    playerName: 'Sawari Driver',
    wallet: 550,
    xp: 0,
    level: 1,
    driverPriority: INITIAL_DRIVER_PRIORITY,
    dailyEarnings: 0,
    dailyTarget: 600,
    dailyDateKey: getTodayKey(new Date(now)),
    totalRidesCompleted: 0,
    totalDistanceM: 0,
    averageSatisfaction: 100,
    selectedCityId: 'tokyo_shibuya',
    selectedVehicleId: starter.id,
    ownedVehicles: {
      [starter.id]: {
        id: starter.id,
        paintHex: starter.defaultPaintHex,
        upgrades: { engine: 0, handling: 0, armor: 0 },
        damage: { ...PRISTINE_DAMAGE },
      },
    },
    unlockedAchievements: [],
    rideHistory: [],
    transactions: [],
    lastSavedAt: now,
  };
}

/** What was earned today; the save keeps the sum of the last day with a ride. */
export const earnedToday = (save: PlayerSaveData, now = new Date()): number => (save.dailyDateKey === getTodayKey(now) ? save.dailyEarnings : 0);

const EMPTY_DAY = { rides: 0, fares: 0, tips: 0, bonuses: 0, damage: 0, platform: 0, fuel: 0, repairs: 0, fines: 0 };

/** The book of today; a new day begins with an empty one. */
export const dayBook = (save: PlayerSaveData, now = new Date()): DayBook => (save.day?.date === getTodayKey(now) ? save.day : { date: getTodayKey(now), ...EMPTY_DAY });

/** The book with these sums added. */
export function noted(save: PlayerSaveData, sums: Partial<Omit<DayBook, 'date'>>, now = Date.now()): DayBook {
  const day = { ...dayBook(save, new Date(now)) };
  for (const [key, sum] of Object.entries(sums) as [keyof typeof EMPTY_DAY, number][]) day[key] += sum;
  return day;
}

/** What is left of a day: taken in, less what driving cost. Below zero after a bad one. */
export const keptOf = (d: DayBook): number => d.fares + d.tips + d.bonuses - d.damage - d.platform - d.fuel - d.repairs - d.fines;

/** A fine, as far as there is money for it. */
export function payFine(save: PlayerSaveData, fine: number, type: 'traffic_fine' | 'accident_penalty', label: string, now = Date.now()): PlayerSaveData {
  const paid = Math.min(fine, save.wallet);
  if (paid <= 0) return save;
  const entry = { id: `tx_fine_${now}`, type, label, amount: -paid, timestamp: now };
  return { ...save, wallet: save.wallet - paid, day: noted(save, { fines: paid }, now), transactions: [entry, ...save.transactions].slice(0, 50), lastSavedAt: now };
}

/** Fuel in percent and its price for the money at hand. With an empty wallet the road service gives a little. */
export function fuelOffer(save: PlayerSaveData, fuel: number): { percent: number; cost: number } {
  const missing = Math.max(0, 100 - Math.floor(fuel));
  const cost = Math.ceil(missing * FUEL_PRICE);
  if (cost <= save.wallet) return { percent: missing, cost };
  const percent = Math.floor(Math.max(0, save.wallet) / FUEL_PRICE);
  return percent >= 10 ? { percent, cost: Math.ceil(percent * FUEL_PRICE) } : { percent: Math.max(0, 25 - Math.floor(fuel)), cost: 0 };
}

export function payFuel(save: PlayerSaveData, cost: number, now = Date.now()): PlayerSaveData {
  if (cost === 0) return save;
  const entry = { id: `tx_fuel_${now}`, type: 'fuel' as const, label: 'Fuel', amount: -cost, timestamp: now };
  return { ...save, wallet: save.wallet - cost, day: noted(save, { fuel: cost }, now), transactions: [entry, ...save.transactions].slice(0, 50), lastSavedAt: now };
}

/** Credits for one percent of the tank. */
const FUEL_PRICE = 0.5;

export function applyCompletedRideToSave(
  save: PlayerSaveData,
  breakdown: FareBreakdown
): { updated: PlayerSaveData; newlyUnlocked: string[] } {
  const today = getTodayKey(new Date(breakdown.timestamp));
  const sameDay = save.dailyDateKey === today;
  const newRides = save.totalRidesCompleted + 1;
  const newAvgSat = Math.round(
    (save.averageSatisfaction * save.totalRidesCompleted + breakdown.satisfaction) / newRides
  );
  const newXp = save.xp + breakdown.xpEarned;
  const newLevel = calculateLevelFromXp(newXp);
  const newDailyEarnings = (sameDay ? save.dailyEarnings : 0) + breakdown.driverShare;

  let wallet = save.wallet + breakdown.driverShare;
  const transactions = [
    {
      id: `tx_fare_${breakdown.timestamp}`,
      type: 'ride_fare' as const,
      label: `Fare: ${breakdown.pickupLabel} → ${breakdown.dropoffLabel} (85%)`,
      amount: breakdown.driverShare,
      timestamp: breakdown.timestamp,
    },
    ...save.transactions,
  ].slice(0, 50);

  const updated: PlayerSaveData = {
    ...save,
    wallet,
    xp: newXp,
    level: newLevel,
    dailyEarnings: newDailyEarnings,
    dailyDateKey: today,
    day: noted(save, { rides: 1, fares: breakdown.baseFare, tips: breakdown.tipBonus, bonuses: breakdown.cleanBonus ?? 0, damage: breakdown.damagePenalty, platform: breakdown.platformFee }, breakdown.timestamp),
    totalRidesCompleted: newRides,
    totalDistanceM: save.totalDistanceM + breakdown.distanceM,
    averageSatisfaction: newAvgSat,
    rideHistory: [breakdown, ...save.rideHistory].slice(0, 30),
    transactions,
    lastSavedAt: breakdown.timestamp,
  };

  const newlyUnlocked: string[] = [];
  for (const ach of ACHIEVEMENTS) {
    if (updated.unlockedAchievements.includes(ach.id)) continue;
    let met = false;
    if (ach.id === 'first_fare' && updated.totalRidesCompleted >= 1) met = true;
    if (ach.id === 'five_rides' && updated.totalRidesCompleted >= 5) met = true;
    if (ach.id === 'smooth_operator' && breakdown.satisfaction >= 95) met = true;
    if (ach.id === 'collector' && Object.keys(updated.ownedVehicles).length >= 2) met = true;
    if (ach.id === 'distance_10km' && updated.totalDistanceM >= 10000) met = true;
    if (met) {
      updated.unlockedAchievements = [...updated.unlockedAchievements, ach.id];
      updated.wallet += ach.rewardCredits;
      updated.day = noted(updated, { bonuses: ach.rewardCredits }, breakdown.timestamp);
      updated.transactions = [
        {
          id: `tx_ach_${ach.id}`,
          type: 'ride_fare' as const,
          label: `Achievement Bonus: ${ach.title}`,
          amount: ach.rewardCredits,
          timestamp: breakdown.timestamp,
        },
        ...updated.transactions,
      ].slice(0, 50);
      newlyUnlocked.push(ach.id);
    }
  }

  return { updated, newlyUnlocked };
}

export function purchaseVehicleInSave(
  save: PlayerSaveData,
  vehicle: VehicleSpec
): { ok: boolean; reason?: string; updated: PlayerSaveData } {
  if (save.ownedVehicles[vehicle.id]) {
    return {
      ok: true,
      updated: { ...save, selectedVehicleId: vehicle.id, lastSavedAt: Date.now() },
    };
  }
  if (save.level < vehicle.unlockLevel) {
    return { ok: false, reason: `Requires Career Level ${vehicle.unlockLevel}.`, updated: save };
  }
  if (save.wallet < vehicle.price) {
    return { ok: false, reason: 'Insufficient funds in wallet.', updated: save };
  }
  const now = Date.now();
  const ownedState: VehicleOwnedState = {
    id: vehicle.id,
    paintHex: vehicle.defaultPaintHex,
    upgrades: { engine: 0, handling: 0, armor: 0 },
    damage: { ...PRISTINE_DAMAGE },
  };
  return {
    ok: true,
    updated: {
      ...save,
      wallet: save.wallet - vehicle.price,
      selectedVehicleId: vehicle.id,
      ownedVehicles: {
        ...save.ownedVehicles,
        [vehicle.id]: ownedState,
      },
      transactions: [
        {
          id: `tx_buy_${vehicle.id}_${now}`,
          type: 'vehicle_purchase' as const,
          label: `Purchased ${vehicle.name}`,
          amount: -vehicle.price,
          timestamp: now,
        },
        ...save.transactions,
      ].slice(0, 50),
      lastSavedAt: now,
    },
  };
}

export function upgradeVehicleInSave(
  save: PlayerSaveData,
  vehicle: VehicleSpec,
  upgradeType: keyof VehicleUpgrades
): { ok: boolean; reason?: string; updated: PlayerSaveData } {
  const owned = save.ownedVehicles[vehicle.id];
  if (!owned) {
    return { ok: false, reason: 'Vehicle not owned.', updated: save };
  }
  const currentLvl = owned.upgrades[upgradeType];
  if (currentLvl >= 3) {
    return { ok: false, reason: 'Upgrade already at max level.', updated: save };
  }
  const cost = calculateUpgradeCost(upgradeType, currentLvl, vehicle);
  if (save.wallet < cost) {
    return { ok: false, reason: 'Insufficient funds for upgrade.', updated: save };
  }
  const now = Date.now();
  return {
    ok: true,
    updated: {
      ...save,
      wallet: save.wallet - cost,
      ownedVehicles: {
        ...save.ownedVehicles,
        [vehicle.id]: {
          ...owned,
          upgrades: {
            ...owned.upgrades,
            [upgradeType]: currentLvl + 1,
          },
        },
      },
      transactions: [
        {
          id: `tx_upg_${upgradeType}_${now}`,
          type: 'upgrade' as const,
          label: `${vehicle.name}: ${upgradeType.toUpperCase()} Lv.${currentLvl + 1}`,
          amount: -cost,
          timestamp: now,
        },
        ...save.transactions,
      ].slice(0, 50),
      lastSavedAt: now,
    },
  };
}

export function repairVehicleInSave(
  save: PlayerSaveData,
  vehicle: VehicleSpec
): { ok: boolean; reason?: string; cost: number; updated: PlayerSaveData } {
  const owned = save.ownedVehicles[vehicle.id];
  if (!owned) {
    return { ok: false, reason: 'Vehicle not owned.', cost: 0, updated: save };
  }
  const cost = calculateRepairCost(owned.damage, vehicle);
  if (cost === 0) {
    return { ok: false, reason: 'Vehicle is already in 100% condition.', cost: 0, updated: save };
  }
  if (save.wallet < cost) {
    return { ok: false, reason: 'Insufficient funds for repair.', cost, updated: save };
  }
  const now = Date.now();
  return {
    ok: true,
    cost,
    updated: {
      ...save,
      wallet: save.wallet - cost,
      day: noted(save, { repairs: cost }, now),
      ownedVehicles: {
        ...save.ownedVehicles,
        [vehicle.id]: {
          ...owned,
          damage: { ...PRISTINE_DAMAGE },
        },
      },
      transactions: [
        {
          id: `tx_rep_${vehicle.id}_${now}`,
          type: 'repair' as const,
          label: `Repaired ${vehicle.name}`,
          amount: -cost,
          timestamp: now,
        },
        ...save.transactions,
      ].slice(0, 50),
      lastSavedAt: now,
    },
  };
}
