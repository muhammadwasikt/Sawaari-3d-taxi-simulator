/** New York and London measure speed in miles, the other cities in kilometres. */
export const usesMiles = (cityId: string): boolean => cityId === 'metro_central' || cityId === 'london_thames';

const KM_PER_MILE = 1.609344;

export const speedIn = (kmh: number, miles: boolean): number => (miles ? kmh / KM_PER_MILE : kmh);

/** A limit as it stands on the sign: whole fives. */
export const limitOnSign = (kmh: number, miles: boolean): number => (miles ? Math.max(5, Math.round(speedIn(kmh, true) / 5) * 5) : Math.round(kmh / 10) * 10);

/** What the sign means in kilometres an hour, so that the rules and the sign agree. */
export const signLimitKmh = (kmh: number, miles: boolean): number => limitOnSign(kmh, miles) * (miles ? KM_PER_MILE : 1);
