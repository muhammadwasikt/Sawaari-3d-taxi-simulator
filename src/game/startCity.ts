import { GLOBAL_CITIES } from '../data/cities';
import type { CityGeographyData } from '../types';

export interface CitySource {
  getCityGeography(cityId: string): Promise<CityGeographyData | null>;
  downloadCity(cityId: string): Promise<boolean>;
}

const FALLBACK_CITY_ID = 'tokyo_shibuya';

/**
 * Picks the city to open. A valid `?city=` link wins and is downloaded if this
 * device does not have it yet; otherwise the last city played is used.
 */
export async function resolveStartCity(
  source: CitySource,
  requestedCityId: string | null,
  savedCityId: string
): Promise<{ cityId: string; geography: CityGeographyData | null; unavailableCityId?: string }> {
  const requested = GLOBAL_CITIES.some((c) => c.id === requestedCityId) ? requestedCityId : null;
  if (requested) {
    let geography = await source.getCityGeography(requested);
    if (!geography && (await source.downloadCity(requested))) {
      geography = await source.getCityGeography(requested);
    }
    if (geography) return { cityId: requested, geography };
  }

  const saved = await source.getCityGeography(savedCityId);
  let result = { cityId: savedCityId, geography: saved };
  if (!saved) {
    await source.downloadCity(FALLBACK_CITY_ID);
    result = {
      cityId: FALLBACK_CITY_ID,
      geography: await source.getCityGeography(FALLBACK_CITY_ID),
    };
  }
  return requested ? { ...result, unavailableCityId: requested } : result;
}
