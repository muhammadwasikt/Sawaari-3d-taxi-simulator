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

export type Screen = 'loading' | 'title' | 'menu' | 'play' | 'pause' | 'map' | 'settings' | 'credits' | 'install' | 'error';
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
export const hint = new Cell<'getIn' | 'getOut' | 'slower' | 'noRoom' | ''>('');
export const speed = new Cell(-1);
