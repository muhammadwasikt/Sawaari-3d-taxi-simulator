import * as THREE from 'three';
import type { Actor } from '../../3d/actor';
import roofs from '../../3d/vehicles/roofs.json';

/** Heights of the outer sheet of a roof every five centimetres along the car. */
interface Line {
  from: number;
  heights: (number | null)[];
}

/** How one person sits in one place of one car, so that head and hair have room under the roof. */
export interface Posture {
  /** The seat for `CarFrame.seat`: a tall person slides forward under a low roof. */
  seat: THREE.Vector3;
  /** How far back the upper body leans (forward with less than 0), and how far neck and head bend forward again, in radians. */
  back: number;
  neck: number;
  /** How far before the hips the feet stand: nearer, and the knees come up. */
  feet: number;
}

/** The outer sheet, its lining, and air above the hair for a kerb. */
const LINING_M = 0.03;
const AIR_M = 0.03;
/** From the joints of the back to the shirt, and from the joint of the knee to the trousers. */
const BACK_M = 0.115;
const KNEE_M = 0.065;
const RAD = Math.PI / 180;

export interface Place {
  seat: THREE.Vector3;
  floor: number;
  /** The upright of the seat behind the shoulder blades, along the car. */
  rest: number;
  /** What the knees must not touch. */
  before: number;
  /** Most the hips may slide forward, and the most room for the feet. */
  slide: number;
  feet: number;
  /** No foot goes further ahead: there is the cushion of the seat in front, or a partition. */
  toes: number;
}

const heightAt = ({ from, heights }: Line, z: number): number => {
  const i = THREE.MathUtils.clamp((z - from) / 0.05, 0, heights.length - 1.001);
  const [a, b] = [heights[Math.floor(i)], heights[Math.floor(i) + 1]];
  // Behind the edge of the roof the rear window falls away
  return a === null || b === null ? (b ?? a ?? 0) - 0.08 : a + (b - a) * (i % 1);
};

/** Knees of somebody whose feet stand `feet` before the hips: how far forward the joint is. */
function kneeAhead(hipY: number, floor: number, feet: number, thigh: number, shin: number): number {
  const down = Math.min(hipY - floor - 0.1, (thigh + shin) * 0.95);
  const line = Math.min(Math.hypot(down, feet), thigh + shin - 0.003);
  const up = Math.acos(THREE.MathUtils.clamp((thigh * thigh + line * line - shin * shin) / (2 * thigh * line), -1, 1));
  return Math.cos(up - Math.atan2(down, feet)) * thigh;
}

/** Tries postures from the most comfortable on and takes the cheapest that leaves enough room; the roomiest where none does. */
export function fitPosture(actor: Actor, model: string, who: 'driver' | 'guest', place: Place): Posture {
  const line = (roofs as Record<string, Record<'driver' | 'guest', Line>>)[model]?.[who];
  const plain: Posture = { seat: place.seat.clone(), back: 0, neck: 0, feet: place.feet };
  const b = actor.build;
  if (!line || !b) return plain;
  let best = { cost: Infinity, p: plain };
  const { seat } = place;
  for (const slide of who === 'driver' ? [0, 0.03, 0.06] : [0, 0.04, 0.08, 0.12, 0.16, 0.2, 0.24, 0.28, 0.32]) {
    if (slide > place.slide) break;
    for (const lower of [0, 0.015, 0.03, 0.045, 0.06]) for (const feet of [place.feet - slide * 0.3, place.feet - slide * 0.65, place.feet - slide]) {
      const hipY = seat.y - lower + b.sitsAt;
      const hipZ = seat.z + slide;
      const ahead = Math.max(0.26, Math.min(feet, place.toes - hipZ));
      const knees = hipZ + kneeAhead(hipY, place.floor, ahead, b.thigh, b.shin) + KNEE_M;
      const tight = Math.max(0, knees - place.before);
      for (let back = who === 'driver' ? 0 : -20; back <= 34; back += 4) for (let neck = Math.max(0, back - 8); neck <= Math.min(44, back + 24); neck += 4) {
        const { room, shoulders } = b.sitting(back * RAD, neck * RAD, (y, z) => heightAt(line, hipZ + z) - LINING_M - (hipY + y));
        // The back of a driver is right as it is: there it is only about the roof
        const into = Math.max(0, place.rest - (hipZ + shoulders - BACK_M));
        const gap = who === 'driver' ? 0 : Math.max(0, hipZ + shoulders - BACK_M - place.rest);
        const cost =
          (Math.max(0, AIR_M - room) * 100) ** 2 * 40 + (into * 100) ** 2 * 6 + (tight * 100) ** 2 * 8 +
          (slide * 100) ** 2 * 0.02 + (lower * 100) ** 2 * 1.5 + back ** 2 * (back < 0 ? 0.15 : 0.02) + neck ** 2 * 0.01 + Math.max(0, neck - back) ** 2 * 0.06 + Math.min(gap * 100, 14) ** 2 * 0.15 + (place.feet - feet) * 8;
        if (cost < best.cost) best = { cost, p: { seat: new THREE.Vector3(seat.x, seat.y - lower, hipZ), back: back * RAD, neck: neck * RAD, feet: ahead } };
      }
    }
  }
  return best.p;
}
