import { RICKSHAW_ID } from './homeCity';
import type { PlayerSaveData, VehicleSpec, VehicleUpgrades } from '../types';
import { VEHICLE_CATALOG } from '../constants';
import { purchaseVehicleInSave } from './economy';

export type VehicleStatus =
  | { kind: 'active' }
  | { kind: 'owned' }
  | { kind: 'buyable'; balanceAfter: number }
  | { kind: 'short'; missing: number }
  | { kind: 'locked'; level: number };

/** What the player can do with a vehicle right now. */
export function vehicleStatus(save: PlayerSaveData, spec: VehicleSpec): VehicleStatus {
  if (save.selectedVehicleId === spec.id) return { kind: 'active' };
  if (save.ownedVehicles[spec.id]) return { kind: 'owned' };
  if (save.level < spec.unlockLevel) return { kind: 'locked', level: spec.unlockLevel };
  const balanceAfter = save.wallet - spec.price;
  return balanceAfter < 0 ? { kind: 'short', missing: -balanceAfter } : { kind: 'buyable', balanceAfter };
}

export type GarageResult =
  | { ok: true; updated: PlayerSaveData }
  | { ok: false; reason: 'owned' | 'locked' | 'short' | 'not_owned' | 'in_ride'; updated: PlayerSaveData };

/** Buys a vehicle without switching to it. A second call changes nothing, so a double click cannot charge twice. */
export function buyVehicle(save: PlayerSaveData, spec: VehicleSpec): GarageResult {
  const status = vehicleStatus(save, spec);
  if (status.kind === 'locked' || status.kind === 'short') return { ok: false, reason: status.kind, updated: save };
  if (status.kind !== 'buyable') return { ok: false, reason: 'owned', updated: save };
  const { updated } = purchaseVehicleInSave(save, spec);
  return { ok: true, updated: { ...updated, selectedVehicleId: save.selectedVehicleId } };
}

/** Makes an owned vehicle the one the player drives. Not possible with a passenger waiting or on board. */
export function driveVehicle(save: PlayerSaveData, spec: VehicleSpec, rideActive: boolean): GarageResult {
  if (!save.ownedVehicles[spec.id]) return { ok: false, reason: 'not_owned', updated: save };
  if (save.selectedVehicleId === spec.id) return { ok: true, updated: save };
  if (rideActive) return { ok: false, reason: 'in_ride', updated: save };
  return { ok: true, updated: { ...save, selectedVehicleId: spec.id, lastCarId: spec.id === RICKSHAW_ID ? save.selectedVehicleId : spec.id, lastSavedAt: Date.now() } };
}

export function paintVehicle(save: PlayerSaveData, spec: VehicleSpec, paintHex: string): GarageResult {
  const owned = save.ownedVehicles[spec.id];
  if (!owned) return { ok: false, reason: 'not_owned', updated: save };
  return {
    ok: true,
    updated: { ...save, ownedVehicles: { ...save.ownedVehicles, [spec.id]: { ...owned, paintHex } }, lastSavedAt: Date.now() },
  };
}

export interface VehicleStats {
  /** km/h */
  speed: number;
  /** Ratings from 0 to 100, compared with the best fully upgraded vehicle. */
  acceleration: number;
  handling: number;
  braking: number;
  strength: number;
  seats: number;
  fare: number;
}

const NO_UPGRADES: VehicleUpgrades = { engine: 0, handling: 0, armor: 0 };
const FULL_UPGRADES: VehicleUpgrades = { engine: 3, handling: 3, armor: 3 };

/** The same upgrade effects the physics applies. */
const raw = (spec: VehicleSpec, up: VehicleUpgrades) => ({
  speed: spec.topSpeedKmh * (1 + up.engine * 0.08),
  acceleration: (spec.accelerationForce / spec.massKg) * (1 + up.engine * 0.14),
  handling: spec.handlingGrip * (1 + up.handling * 0.16),
  braking: spec.brakeForce / spec.massKg,
  strength: spec.massKg / (1 - up.armor * 0.18),
});

const best = VEHICLE_CATALOG.map((v) => raw(v, FULL_UPGRADES)).reduce((a, b) => ({
  speed: Math.max(a.speed, b.speed),
  acceleration: Math.max(a.acceleration, b.acceleration),
  handling: Math.max(a.handling, b.handling),
  braking: Math.max(a.braking, b.braking),
  strength: Math.max(a.strength, b.strength),
}));

export const TOP_SPEED_MAX = best.speed;

export function vehicleStats(spec: VehicleSpec, upgrades: VehicleUpgrades = NO_UPGRADES): VehicleStats {
  const r = raw(spec, upgrades);
  const rate = (key: 'acceleration' | 'handling' | 'braking' | 'strength') => Math.round((r[key] / best[key]) * 100);
  return {
    speed: Math.round(r.speed),
    acceleration: rate('acceleration'),
    handling: rate('handling'),
    braking: rate('braking'),
    strength: rate('strength'),
    seats: spec.passengerCapacity,
    fare: spec.baseFareMultiplier,
  };
}
