import type { Colour } from '../world/layers.ts';

export type Clip = 'idle' | 'walk' | 'run' | 'talk' | 'sit' | 'jump' | 'ride' | 'pillion' | 'drive' | 'rickshaw';
export interface Lod { v: number; pos: number; nor: number; uv: number; col: number; bone: number; weight: number; idx: number; i: number }
export interface Kind { lods: Lod[]; row: number; clips: Record<Clip, [from: number, count: number, pace: number, rate: number, hips: [up: number, ahead: number]]>; tall: number }
export interface PeopleTable { people: Record<string, Kind>; bones: number; rows: number; moves: number }

/** What the crowd has to know about a person to draw it. Everybody is drawn anew in every frame. */
export interface Actor {
  kind: string; x: number; y: number; z: number; heading: number;
  clip: Clip; /** in seconds, or in metres walked for the clips that have a pace */ t: number;
  /** the clip one comes from, and how much of it is left */ from: Clip; fade: number; fromT: number;
  dye: Colour; /** second cloth: 0 the same colour, 1 white, below 0 darker */ second: number; skin: number; size: number; /** sideways, with a motorcycle */ lean?: number;
}

/** Goes over to another clip without a jerk */
export function turnTo(a: Actor, clip: Clip): void {
  if (a.clip === clip) return;
  a.from = a.clip; a.fromT = a.t; a.fade = 1; a.clip = clip; a.t = 0;
}

/** Speed at which a clip's feet stand still on the ground */
export const paceOf = (t: PeopleTable, kind: string, clip: Clip): number => t.people[kind].clips[clip][2];
