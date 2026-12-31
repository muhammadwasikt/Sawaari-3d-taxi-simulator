import { Cell } from './store.ts';

export type Level = 'low' | 'medium' | 'high' | 'ultra';
export type Language = 'roman' | 'urdu' | 'english';
export interface Settings { level: Level | 'auto'; language: Language; look: number; invert: boolean; buttons: number; lefty: boolean; sound: number }

export const LEVELS: Record<Level, { sight: number; detail: number; plain: number; scale: number; shadows: number; traffic: number; people: number; texture: number }> = {
  low: { sight: 230, detail: 40, plain: 90, scale: 1, shadows: 0, traffic: 6, people: 10, texture: 512 },
  medium: { sight: 380, detail: 60, plain: 150, scale: 1.25, shadows: 1, traffic: 12, people: 20, texture: 512 },
  high: { sight: 650, detail: 90, plain: 260, scale: 1.75, shadows: 2, traffic: 20, people: 40, texture: 1024 },
  ultra: { sight: 1000, detail: 140, plain: 400, scale: 2, shadows: 4, traffic: 30, people: 70, texture: 1024 },
};

const KEY = 'surjani-settings';
const first: Settings = { level: 'auto', language: 'roman', look: 1, invert: false, buttons: 1, lefty: false, sound: 0.7 };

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
