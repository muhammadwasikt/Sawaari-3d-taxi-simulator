import { CLOSED } from '../config/paths';

/**
 * Notes for the counting of visits: that somebody pressed Drive, and that a ride was paid. With the city and the
 * vehicle and nothing else, so nothing about a person. The names are used in Tag Manager and in docs/ANALYTICS.md;
 * whoever changes one here has to change it there.
 */
export function count(event: 'drive_pressed' | 'ride_completed', city: string, vehicle: string): void {
  // The build for a portal that allows nobody who counts
  if (CLOSED) return;
  (window as unknown as { dataLayer?: object[] }).dataLayer?.push({ event, game_city: city, game_vehicle: vehicle });
}
