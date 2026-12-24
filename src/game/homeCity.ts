import type { PlayerSaveData, VehicleSpec } from '../types';
import { VEHICLE_CATALOG } from '../constants';

/** Rickshaws drive in Cairo only, the player's own as well. */
export const RICKSHAW_ID = 'city_tuk_tuk';
export const RICKSHAW_CITY = 'cairo_nile';
/** Everybody has this one. */
const FIRST_CAR = 'compact_hatch';

export const drivesIn = (vehicleId: string, cityId: string): boolean => vehicleId !== RICKSHAW_ID || cityId === RICKSHAW_CITY;

/**
 * The save with a vehicle that may drive in this city. A rickshaw elsewhere stays in the garage with
 * everything it has, and the last other car takes its place. `moved` is that car, for the notice.
 */
export function carForCity(save: PlayerSaveData, cityId: string): { save: PlayerSaveData; moved: VehicleSpec | null } {
  if (drivesIn(save.selectedVehicleId, cityId)) return { save, moved: null };
  const owned = Object.keys(save.ownedVehicles).filter((id) => drivesIn(id, cityId));
  const id = save.lastCarId && owned.includes(save.lastCarId) ? save.lastCarId : owned.includes(FIRST_CAR) || owned.length === 0 ? FIRST_CAR : owned[0];
  const spec = VEHICLE_CATALOG.find((v) => v.id === id)!;
  const ownedVehicles = save.ownedVehicles[id]
    ? save.ownedVehicles
    : {
        ...save.ownedVehicles,
        [id]: { id, paintHex: spec.defaultPaintHex, upgrades: { engine: 0, handling: 0, armor: 0 }, damage: { front: 0, rear: 0, left: 0, right: 0, windshield: 0, overallCondition: 100 } },
      };
  return { save: { ...save, ownedVehicles, selectedVehicleId: id, lastSavedAt: Date.now() }, moved: spec };
}
