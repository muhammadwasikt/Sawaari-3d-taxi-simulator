import type { VehicleSpec } from '../types';

/** The shape of a vehicle from above, as its model is drawn: corners of a convex outline, [x, z]. */
export type Outline = [number, number][];

export interface VehicleOutline {
  body: Outline;
  /** Mirrors with the body between them, or the handlebar; a slope in front lets them slide past. */
  mirrors: { outline: Outline; from: number; to: number } | null;
}

const mirrored = (half: Outline): Outline => [...half, ...half.map(([x, z]) => [-x, z] as [number, number])];

/** How far mirrors stand out from the body, where, and at what height. Measured on the models. */
function mirrorsOf(spec: VehicleSpec): { out: number; z: number; from: number; to: number } {
  const l = spec.chassisLength;
  switch (spec.vehicleClass) {
    case 'tuk_tuk': return { out: 0.08, z: l * 0.335, from: 1.33, to: 1.52 };
    case 'moto_rickshaw': return { out: 0.02, z: l * 0.29, from: 1.1, to: 1.3 };
    case 'van': return { out: 0.13, z: l * 0.4, from: 0.95, to: 1.3 };
    case 'ambulance': return { out: 0.07, z: l * 0.36, from: 1, to: 1.4 };
    case 'firetruck': case 'garbage_truck': case 'art_truck': return { out: 0.24, z: l * 0.47, from: 1.2, to: 1.65 };
    case 'bus': return { out: 0.11, z: l * 0.47, from: 1.2, to: 1.65 };
    case 'jeep_4x4': return { out: 0.07, z: l * 0.18, from: 0.95, to: 1.3 };
    default: return { out: 0.04, z: l * 0.17, from: 0.85, to: 1.15 };
  }
}

/** Front and rear end where a model reaches further than half its length: spare wheel, bull bar, bumper. */
const ENDS: Partial<Record<VehicleSpec['vehicleClass'], [number, number]>> = {
  jeep_4x4: [2.35, 2.46], police_sedan: [2.5, 2.38], tuk_tuk: [1.28, 1.4], moto_rickshaw: [1.31, 1.5],
};

export const isTwoWheels = (spec: VehicleSpec): boolean => /^(motorcycle|scooter|bicycle)$/.test(spec.vehicleClass);

export function outlineOf(spec: VehicleSpec): VehicleOutline {
  const [w, l] = [spec.chassisWidth / 2, spec.chassisLength / 2];
  const [front, rear] = ENDS[spec.vehicleClass] ?? [l, l];
  if (isTwoWheels(spec)) {
    // Wheels and engine are slim, legs and handlebar are not
    return {
      body: mirrored([[0.06, l], [0.2, l * 0.45], [0.22, -l * 0.3], [0.1, -l]]),
      mirrors: { outline: mirrored([[0.1, l * 0.62], [w, l * 0.35], [w, l * 0.05], [0.18, -l * 0.35]]), from: 0.75, to: 1.25 },
    };
  }
  const boxy = /bus|truck/.test(spec.vehicleClass);
  if (/tuk_tuk|moto_rickshaw/.test(spec.vehicleClass)) {
    const m = mirrorsOf(spec);
    return { body: mirrored([[0.1, front], [w * 0.55, l * 0.5], [w, l * 0.3], [w, -rear]]), mirrors: { outline: mirrored([[0.3, m.z + 0.3], [w + m.out, m.z], [w, m.z - 0.5]]), from: m.from, to: m.to } };
  }
  // Rounded towards the bumpers
  const nose = boxy ? w * 0.98 : w * 0.85;
  const taper = boxy ? 0.12 : l * 0.22;
  const m = mirrorsOf(spec);
  return {
    body: mirrored([[nose, front], [w, front - taper], [w, -rear + taper], [nose, -rear]]),
    mirrors: { outline: mirrored([[w - 0.02, Math.min(l, m.z + 0.7)], [w + m.out, m.z + 0.05], [w + m.out, m.z - 0.08], [w - 0.02, m.z - 0.7]]), from: m.from, to: m.to },
  };
}

/** The corners of an upright block with this outline, for the physics; `less` leaves room for rounded edges. */
export function blockOf(outline: Outline, from: number, to: number, less = 0): Float32Array {
  if (less) {
    const in_ = (v: number) => v - Math.sign(v) * less;
    return blockOf(outline.map(([x, z]) => [in_(x), in_(z)]), from + less, to - less);
  }
  return new Float32Array(outline.flatMap(([x, z]) => [x, from, z, x, to, z]));
}
