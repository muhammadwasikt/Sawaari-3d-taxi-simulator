import { GLOBAL_CITIES } from '../data/cities';
import type { CityGeographyData } from '../types';

export interface CitySource {
  getCityGeography(cityId: string): Promise<CityGeographyData | null>;
  downloadCity(cityId: string, atOnce?: boolean): Promise<boolean>;
}

const FALLBACK_CITY_ID = 'tokyo_shibuya';

/**
 * Picks the city to open. A valid `?city=` link wins and is downloaded if this
 * device does not have it yet; otherwise the last city played, which is downloaded in the same way.
 * Only when that cannot be had another one steps in, and `unavailableCityId` tells for which.
 */
export async function resolveStartCity(
  source: CitySource,
  requestedCityId: string | null,
  savedCityId: string
): Promise<{ cityId: string; geography: CityGeographyData | null; unavailableCityId?: string }> {
  const requested = GLOBAL_CITIES.some((c) => c.id === requestedCityId) ? requestedCityId : null;
  if (requested) {
    let geography = await source.getCityGeography(requested);
    if (!geography && (await source.downloadCity(requested, true))) {
      geography = await source.getCityGeography(requested);
    }
    if (geography) return { cityId: requested, geography };
  }

  let saved = await source.getCityGeography(savedCityId);
  if (!saved && (await source.downloadCity(savedCityId, true))) saved = await source.getCityGeography(savedCityId);
  let result = { cityId: savedCityId, geography: saved };
  if (!saved) {
    await source.downloadCity(FALLBACK_CITY_ID, true);
    result = {
      cityId: FALLBACK_CITY_ID,
      geography: await source.getCityGeography(FALLBACK_CITY_ID),
    };
  }
  const missing = requested ?? (saved ? undefined : savedCityId);
  return missing && missing !== result.cityId ? { ...result, unavailableCityId: missing } : result;
}

/**
 * The same, for a player who may choose another city in the menu meanwhile: his latest choice is the one that counts,
 * also against the link that he came by.
 */
export async function settleStartCity(source: CitySource, requested: string | null, saved: () => string) {
  let link = requested;
  for (;;) {
    const own = saved();
    const start = await resolveStartCity(source, link, own);
    if (saved() === own) return start;
    link = null;
  }
}
