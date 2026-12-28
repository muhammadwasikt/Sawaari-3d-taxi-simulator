import type { Place, Size } from './drive';
import { atOnce, footpathSteps, gapBetween, pathLength, toBox, type Box, type Ground } from './ground';
import { chooseSteps, type Streets } from './responder';

type Point = { x: number; z: number };

export interface RescuePlan {
  place: Place;
  /** From behind the ambulance to the patient's side, for the stretcher: out of the doors, a place to turn, streets, and alongside. */
  way: Point[];
  /** The last stretch runs along the patient, so that the stretcher never swings over them. */
  alongside: boolean;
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
  return { ...rearOf(box, 1.8), headingRad: box.headingRad, halfW: 0.85, halfL: 1.75, soft: true };
}

/** Middle of the stretcher beside the patient: 60 cm of free ground lie between them. */
export function besideOf(patient: Box, side: 1 | -1, off = 1.15, along = 0): Point {
  const [sin, cos] = [Math.sin(patient.headingRad), Math.cos(patient.headingRad)];
  return { x: patient.x + cos * side * off + sin * along, z: patient.z - sin * side * off + cos * along };
}

/** Where the stretcher stands when it is out of the doors, and where it turns. */
export const DOCK_M = 1.36;
export const TURN_M = 2.5;

/** The sides of the patient where a stretcher and those who kneel have room. */
export function openSides(ground: Ground, patient: Box, others: readonly Box[]): (1 | -1)[] {
  return ([1, -1] as const).filter((s) => {
    const bed: Box = { ...besideOf(patient, s), headingRad: patient.headingRad, halfW: 0.3, halfL: 1.1 };
    const kneel = besideOf(patient, -s as 1 | -1, 0.6);
    return ground.fits(bed, 0) && others.every((o) => gapBetween(o, bed) > 0.2) && ground.clear(kneel.x, kneel.z, 0.2) && others.every((o) => gapBetween(o, { ...bed, ...kneel, halfW: 0.2, halfL: 0.8 }) > 0.05);
  });
}

/** The way for the stretcher from an ambulance that stands at `box`. */
export const stretcherWay = (...args: Parameters<typeof stretcherSteps>): { way: Point[]; side: 1 | -1; alongside: boolean } | null => atOnce(stretcherSteps(...args));

export function* stretcherSteps(ground: Ground, box: Box, patient: Box, others: readonly Box[]): Generator<void, { way: Point[]; side: 1 | -1; alongside: boolean } | null> {
  const [dock, turn] = [rearOf(box, DOCK_M), rearOf(box, TURN_M)];
  const all = [...others, { ...box, halfL: box.halfL - 0.1 }];
  type Found = { way: Point[]; side: 1 | -1; alongside: boolean; cost: number };
  let best: Found | null = null;
  const lies = { ...patient, halfW: 0.3, halfL: 0.95 };
  // Straight from the doors to the turning place, and nobody lies there
  if (!ground.clear(turn.x, turn.z, 0.5) || toBox(lies, turn.x, turn.z) < 0.5) return null;
  for (const side of openSides(ground, patient, others)) {
    const beside = besideOf(patient, side);
    // From the head or from the feet, along the patient
    for (const end of [1, -1]) {
      const entry = besideOf(patient, side, 1.2, end * 2.3);
      const free = ground.clear(entry.x, entry.z, 0.6) && all.every((o) => toBox(o, entry.x, entry.z) > 0.6);
      const way = free && (yield* footpathSteps(ground, turn, entry, [...all, lies], 0.42, 17));
      if (!way) continue;
      const cost = pathLength(way) + 2.3;
      if (!best || cost < best.cost) best = { way: [dock, ...way, beside], side, alongside: true, cost };
    }
    if (best?.side === side) continue;
    const way = yield* footpathSteps(ground, turn, beside, [...all, lies], 0.42, 17);
    if (way && (!best || pathLength(way) + 6 < best.cost)) best = { way: [dock, ...way], side, alongside: false, cost: pathLength(way) + 6 };
  }
  return best && { way: best.way, side: best.side, alongside: best.alongside };
}

/** When something bars every tidy way: straight there, but round the patient and never over them. */
export function plainWay(box: Box, patient: Box, planned: 1 | -1): { way: Point[]; side: 1 | -1; alongside: boolean } {
  const turn = rearOf(box, TURN_M);
  const [sin, cos] = [Math.sin(patient.headingRad), Math.cos(patient.headingRad)];
  const across = (turn.x - patient.x) * cos - (turn.z - patient.z) * sin;
  const along = (turn.x - patient.x) * sin + (turn.z - patient.z) * cos;
  // The side on which the ambulance stands; exactly at the head or the feet, the planned one
  const side = Math.abs(across) < 0.4 ? planned : across > 0 ? 1 : -1;
  const end = along > 0 ? 1 : -1;
  return { way: [rearOf(box, DOCK_M), turn, besideOf(patient, side, 1.25, end * 2.3), besideOf(patient, side)], side, alongside: true };
}

/** The next one of `rescuePlans`, with its stops handed on. */
export function* nextPlan(plans: Generator<RescuePlan | void, void>): Generator<void, RescuePlan | null> {
  for (;;) {
    const { done, value } = plans.next();
    if (done) return null;
    if (value) return value;
    yield;
  }
}

/**
 * Places for the ambulance, the best first. They are worked out one by one, because most are never needed.
 * In between it stops with nothing, see `atOnce`. What the caller adds to `failed` on the way keeps the neighbours of that place from being offered.
 */
export function* rescuePlans(streets: Streets, patient: Box, size: Size, others: readonly Box[], failed: readonly Place[] = []): Generator<RescuePlan | void, void> {
  const { ground, graph } = streets;
  const kerbward = graph.drivingSide === 'right' ? 1 : -1;
  const all = [...others, patient];
  const places = yield* chooseSteps(streets, patient, 21, size, all, (p) => {
    const room = rearRoom(p.box);
    if (!ground.fits(room, 0) || others.some((o) => gapBetween(o, room) < 0.3) || gapBetween(patient, room) < 0.1) return null;
    const rear = rearOf(p.box, TURN_M);
    const far = Math.hypot(rear.x - patient.x, rear.z - patient.z);
    return Math.abs(far - 4) * 0.5 + ground.offRoad(p.box) * 12 + (p.offset * kerbward < -0.1 ? 0.8 : 0);
  });
  let tried = 0;
  let last: Place | null = null;
  for (const place of places) {
    // Neighbouring places fail for the same reason
    if (last && tried > 6 && Math.hypot(last.box.x - place.box.x, last.box.z - place.box.z) < 1.6) continue;
    if (failed.some((f) => f.edge === place.edge && Math.abs(f.along - place.along) < 5)) continue;
    last = place;
    if (++tried > 60) return;
    const found = yield* stretcherSteps(ground, place.box, patient, others);
    if (found) yield { place, ...found };
  }
}
