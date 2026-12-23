const BRAKE_MS2 = 8;

/** Next speed of a traffic car that wants to reach `limit`, at any frame rate. */
export function approachSpeed(speed: number, limit: number, acceleration: number, dt: number): number {
  if (limit > speed) return Math.min(limit, speed + acceleration * dt);
  const slowed = Math.max(limit, speed - BRAKE_MS2 * dt);
  // Settle completely, but only when stopping: a car pulling away starts with tiny speeds
  return slowed < 0.05 ? 0 : slowed;
}
