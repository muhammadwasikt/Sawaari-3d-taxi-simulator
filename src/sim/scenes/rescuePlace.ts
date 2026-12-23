import type { Place, Size } from './drive';
import { footpath, gapBetween, pathLength, type Box, type Ground } from './ground';
import { choosePlaces, type Streets } from './responder';

type Point = { x: number; z: number };

export interface RescuePlan {
  place: Place;
  /** From behind the ambulance to the patient's side, for the stretcher. */
  way: Point[];
  /** The side of the patient where the stretcher stops: 1 is their right. */
  side: 1 | -1;
}

/** Somebody lying on the ground. */
export const lying = (x: number, z: number, yaw: number): Box => ({ x, z, headingRad: yaw, halfW: 0.45, halfL: 1, height: 0.4 });

/** Behind the rear doors, `gap` metres away from them. */
export function rearOf(box: Box, gap: number): Point {
  const d = box.halfL + gap;
  return { x: box.x - Math.sin(box.headingRad) * d, z: box.z - Math.cos(box.headingRad) * d };
}

/** What the open doors, the stretcher and two people need behind the ambulance. */
export function rearRoom(box: Box): Box {
  return { ...rearOf(box, 1.5), headingRad: box.headingRad, halfW: 0.75, halfL: 1.45, soft: true };
}

export function besideOf(patient: Box, side: 1 | -1): Point {
  return { x: patient.x + Math.cos(patient.headingRad) * side * 0.85, z: patient.z - Math.sin(patient.headingRad) * side * 0.85 };
}

/** The sides of the patient where a stretcher and those who kneel have room. */
export function openSides(ground: Ground, patient: Box, others: readonly Box[]): (1 | -1)[] {
  return ([1, -1] as const).filter((s) => {
    const bed: Box = { ...besideOf(patient, s), headingRad: patient.headingRad, halfW: 0.3, halfL: 1.1 };
    const kneel = besideOf(patient, -s as 1 | -1);
    return ground.fits(bed, 0) && others.every((o) => gapBetween(o, bed) > 0.2) && ground.clear(kneel.x, kneel.z, 0.2) && others.every((o) => gapBetween(o, { ...bed, ...kneel, halfW: 0.2, halfL: 0.8 }) > 0.05);
  });
}

/** The way for the stretcher from an ambulance that stands at `box`. */
export function stretcherWay(ground: Ground, box: Box, patient: Box, others: readonly Box[]): { way: Point[]; side: 1 | -1 } | null {
  const from = rearOf(box, 0.9);
  let best: { way: Point[]; side: 1 | -1 } | null = null;
  for (const side of openSides(ground, patient, others)) {
    const way = footpath(ground, from, besideOf(patient, side), [...others, { ...box, halfL: box.halfL - 0.1 }], 0.42, 17);
    if (way && (!best || pathLength(way) < pathLength(best.way))) best = { way, side };
  }
  return best;
}

/**
 * Places for the ambulance, the best first. They are worked out one by one, because most are never needed.
 * What the caller adds to `failed` on the way keeps the neighbours of that place from being offered.
 */
export function* rescuePlans(streets: Streets, patient: Box, size: Size, others: readonly Box[], failed: readonly Place[] = []): Generator<RescuePlan> {
  const { ground, graph } = streets;
  const kerbward = graph.drivingSide === 'right' ? 1 : -1;
  const all = [...others, patient];
  const places = choosePlaces(streets, patient, 21, size, all, (p) => {
    const room = rearRoom(p.box);
    if (!ground.fits(room, 0) || others.some((o) => gapBetween(o, room) < 0.3) || gapBetween(patient, room) < 0.1) return null;
    const rear = rearOf(p.box, 0.9);
    const far = Math.hypot(rear.x - patient.x, rear.z - patient.z);
    return Math.abs(far - 4.5) * 0.5 + ground.offRoad(p.box) * 12 + (p.offset * kerbward < -0.1 ? 0.8 : 0);
  });
  let tried = 0;
  let last: Place | null = null;
  for (const place of places) {
    // Neighbouring places fail for the same reason
    if (last && tried > 6 && Math.hypot(last.box.x - place.box.x, last.box.z - place.box.z) < 1.6) continue;
    if (failed.some((f) => f.edge === place.edge && Math.abs(f.along - place.along) < 5)) continue;
    last = place;
    if (++tried > 60) return;
    const found = stretcherWay(ground, place.box, patient, others);
    if (found) yield { place, ...found };
  }
}
