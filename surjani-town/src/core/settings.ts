import { Cell } from './store.ts';

export type Level = 'low' | 'medium' | 'high' | 'ultra';
export interface Settings { level: Level | 'auto'; look: number; invert: boolean; buttons: number; lefty: boolean; sound: number }

export const LEVELS: Record<Level, { sight: number; detail: number; plain: number; scale: number; shadows: number; shade: number; traffic: number; people: number; /** sellers, customers and other people with a place of their own */ posts: number; texture: number; /** how soon people and vehicles get simpler */ near: number }> = {
  low: { sight: 220, detail: 0.1, plain: 34, scale: 1, shadows: 0, shade: 0, traffic: 6, people: 10, posts: 10, texture: 512, near: 0.35 },
  medium: { sight: 380, detail: 5, plain: 60, scale: 1.25, shadows: 1, shade: 22, traffic: 12, people: 20, posts: 18, texture: 512, near: 0.75 },
  high: { sight: 620, detail: 26, plain: 95, scale: 1.75, shadows: 2, shade: 50, traffic: 20, people: 40, posts: 34, texture: 1024, near: 1 },
  ultra: { sight: 1000, detail: 110, plain: 300, scale: 2, shadows: 4, shade: 150, traffic: 30, people: 70, posts: 60, texture: 1024, near: 1.5 },
};

const KEY = 'surjani-settings';
const first: Settings = { level: 'auto', look: 1, invert: false, buttons: 1, lefty: false, sound: 0.7 };

function read(): Settings {
  try { return { ...first, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return first; }
}

export const settings = new Cell<Settings>(read());

export function change(part: Partial<Settings>): void {
  settings.set({ ...settings.get(), ...part });
  try { localStorage.setItem(KEY, JSON.stringify(settings.get())); } catch { /* private window: lasts until the page is closed */ }
}

/** A guess from what the browser tells; a measured choice follows with gate G4. */
export function level(): Level {
  const { level } = settings.get();
  if (level !== 'auto') return level;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
  const touch = matchMedia('(pointer: coarse)').matches;
  if (memory <= 3 || navigator.hardwareConcurrency <= 4) return 'low';
  return touch ? 'medium' : 'high';
}
