import { useSyncExternalStore } from 'react';

/** A value that the game writes and the menus read. Writing the same value again wakes nobody. */
export class Cell<T> {
  private listeners = new Set<() => void>();
  constructor(private value: T) {}
  get = (): T => this.value;
  set(v: T): void {
    if (Object.is(v, this.value)) return;
    this.value = v;
    for (const l of this.listeners) l();
  }
  on = (l: () => void): (() => void) => { this.listeners.add(l); return () => void this.listeners.delete(l); };
}

export const useCell = <T,>(c: Cell<T>): T => useSyncExternalStore(c.on, c.get);

export type Screen = 'loading' | 'title' | 'menu' | 'play' | 'pause' | 'map' | 'settings' | 'credits' | 'install' | 'talk' | 'reward' | 'anew' | 'progress' | 'error';
export const screen = new Cell<Screen>('loading');
export const progress = new Cell(0);
export const problem = new Cell('');
export const place = new Cell('');
/** Frames in a second and how it is drawn, if one wants to see it */
export const rate = new Cell('');
export const debugText = new Cell('');
/** Where the player stands, for the maps; written a few times a second */
export const position = new Cell({ x: 0, z: 0, heading: 0 });
/** What the use button would do now, and the speed in km/h, or -1 on foot */
export const hint = new Cell<'getIn' | 'getOut' | 'slower' | 'noRoom' | 'talk' | 'give' | 'take' | 'fetch' | 'pull' | ''>('');
export const speed = new Cell(-1);

/** What a job wants now: goal line, metres of way (-1: one has to find out), seconds left (-1 without a clock), and what else counts */
export const goal = new Cell<{ text: string; far: number; left: number; meter: { word: string; v: number; note: string; lean?: number } | null } | null>(null);
/** Somebody says something while one plays on */
export const line = new Cell<{ who: string; says: string } | null>(null);
/** The talk before a job */
export const talk = new Cell<{ who: string; lines: string[]; name: string; pay: number; tip: number; well: string; time: number } | null>(null);
export const reward = new Cell<{ ok: boolean; name: string; pay: number; tip: number; seconds: number; best: boolean; late: string; done: number; need: number; /** a star of the sector that was earned just now */ star: string } | null>(null);
/** For the maps: the way to go, and places of interest */
export const trail = new Cell<{ way: number[] | null; marks: { x: number; z: number; now: boolean; side?: boolean }[] }>({ way: null, marks: [] });
/** Black between two places */
export const dark = new Cell(false);
/** A place somebody has just come to for the first time */
export const found = new Cell<{ name: string; says: string; n: number; star: boolean } | null>(null);
