/** Two vehicles meet: what both do afterwards, by their weight and the way they touched. */

export interface Rolling {
  vx: number;
  vz: number;
  massKg: number;
}

/** Metal gives way and springs back hardly at all. */
const SPRING = 0.12;

/**
 * Speeds after a crash. `n` points from the first to the second. Only what goes straight into the
 * surface is exchanged; along it both slide on.
 */
export function crash(a: Rolling, b: Rolling, nx: number, nz: number): { a: { vx: number; vz: number }; b: { vx: number; vz: number }; closing: number } {
  const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (closing <= 0) return { a: { vx: a.vx, vz: a.vz }, b: { vx: b.vx, vz: b.vz }, closing: 0 };
  const push = ((1 + SPRING) * closing) / (1 / a.massKg + 1 / b.massKg);
  return {
    a: { vx: a.vx - (push / a.massKg) * nx, vz: a.vz - (push / a.massKg) * nz },
    b: { vx: b.vx + (push / b.massKg) * nx, vz: b.vz + (push / b.massKg) * nz },
    closing,
  };
}

/** How fast something turns when it is hit beside its middle: `off` metres to the side of the push. */
export const spinOf = (pushed: number, off: number, lengthM: number): number => Math.max(-3, Math.min(3, (pushed * off * 5) / Math.max(4, lengthM * lengthM)));
