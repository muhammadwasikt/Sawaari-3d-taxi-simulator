import { Cell } from './store.ts';

export type Level = 'low' | 'medium' | 'high' | 'ultra';
export interface Settings { level: Level | 'auto'; look: number; invert: boolean; buttons: number; lefty: boolean; /** shows the frame rate */ fps: boolean; sound: number }

export const LEVELS: Record<Level, { sight: number; detail: number; plain: number; scale: number; shadows: number; shade: number; traffic: number; people: number; /** sellers, customers and other people with a place of their own */ posts: number; texture: number; /** people in full detail at one time */ full: number; /** how soon people and vehicles get simpler */ near: number }> = {
  low: { sight: 200, detail: 0.1, plain: 34, scale: 1, shadows: 0, shade: 0, traffic: 6, people: 10, posts: 10, texture: 512, full: 2, near: 0.3 },
  medium: { sight: 380, detail: 5, plain: 60, scale: 1.25, shadows: 1, shade: 22, traffic: 12, people: 20, posts: 22, texture: 512, full: 3, near: 0.75 },
  high: { sight: 620, detail: 26, plain: 95, scale: 1.75, shadows: 2, shade: 50, traffic: 20, people: 40, posts: 50, texture: 1024, full: 7, near: 1 },
  ultra: { sight: 1000, detail: 110, plain: 300, scale: 2, shadows: 4, shade: 150, traffic: 30, people: 70, posts: 80, texture: 1024, full: 16, near: 1.5 },
};

const KEY = 'surjani-settings';
const first: Settings = { level: 'auto', look: 1, invert: false, buttons: 1, lefty: false, fps: false, sound: 0.7 };

function read(): Settings {
  try { return { ...first, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return first; }
}

export const settings = new Cell<Settings>(read());

export function change(part: Partial<Settings>): void {
  settings.set({ ...settings.get(), ...part });
  try { localStorage.setItem(KEY, JSON.stringify(settings.get())); } catch { /* private window: lasts until the page is closed */ }
}

/** How far Auto has gone down after measuring: first fewer dots, then a level less, then fewer dots again. Kept for the next start. */
const TUNE = 'surjani-tune';
export const tune = new Cell(((): number => { try { return Math.min(4, Math.max(0, Number(localStorage.getItem(TUNE)) || 0)); } catch { return 0; } })());
const auto = (): boolean => settings.get().level === 'auto';
export function tuneDown(): void {
  if (!auto() || tune.get() >= 4) return;
  tune.set(tune.get() + 1);
  try { localStorage.setItem(TUNE, String(tune.get())); } catch { /* only for this time */ }
}
/** Share of the dots that are drawn */
export const share = (): number => (auto() ? [1, 0.8, 0.8, 0.65, 0.5][tune.get()] : 1);

/** A guess from what the browser tells, corrected by what was measured while playing. */
export function level(): Level {
  const { level } = settings.get();
  if (level !== 'auto') return level;
  const g = guess();
  return tune.get() < 2 ? g : g === 'high' ? 'medium' : 'low';
}

function guess(): Level {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
  const touch = matchMedia('(pointer: coarse)').matches;
  if (memory <= 3 || navigator.hardwareConcurrency <= 4) return 'low';
  return touch ? 'medium' : 'high';
}
