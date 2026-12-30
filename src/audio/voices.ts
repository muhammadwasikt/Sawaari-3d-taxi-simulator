import type { VehicleSpec } from '../types';

/** How the engine of a kind of vehicle sounds. All of it is made of oscillators and noise; no recording is used. */
export interface Voice {
  /** Note at idle and how far it climbs, in hertz. */
  idle: number;
  climb: number;
  wave: OscillatorType;
  /** Share of the deep tone below, of the exhaust, and of the hum of an electric motor. */
  deep: number;
  exhaust: number;
  hum: number;
  /** How open it sounds: 1 is a saloon. */
  bright: number;
  /** Beats of a rough small engine: how deep they are, 0 to 1. */
  beat: number;
  loud: number;
  horn: [number, number];
}

const SALOON: Voice = { idle: 34, climb: 118, wave: 'sawtooth', deep: 1, exhaust: 1, hum: 0, bright: 1, beat: 0, loud: 1, horn: [392, 494] };

const VOICES: Partial<Record<VehicleSpec['vehicleClass'], Partial<Voice>>> = {
  hatchback: { idle: 40, climb: 138, bright: 1.1, deep: 0.7, loud: 0.92, horn: [440, 554] },
  taxi_modern: { idle: 24, climb: 60, wave: 'triangle', deep: 0.5, exhaust: 0.15, hum: 1, bright: 0.6, loud: 0.55, horn: [415, 523] },
  suv: { idle: 30, climb: 96, bright: 0.85, deep: 1.3, exhaust: 1.2, horn: [349, 440] },
  van: { idle: 27, climb: 82, bright: 0.75, deep: 1.35, exhaust: 1.3, beat: 0.16, horn: [330, 415] },
  pickup: { idle: 26, climb: 84, bright: 0.85, deep: 1.5, exhaust: 1.5, beat: 0.1, loud: 1.08, horn: [311, 392] },
  jeep_4x4: { idle: 28, climb: 90, bright: 0.95, deep: 1.4, exhaust: 1.4, beat: 0.08, loud: 1.06, horn: [330, 392] },
  sport_coupe: { idle: 38, climb: 178, bright: 1.5, deep: 1.1, exhaust: 1.7, loud: 1.15, horn: [466, 587] },
  // One small cylinder: it putters, and one hears every stroke
  tuk_tuk: { idle: 46, climb: 92, wave: 'square', bright: 0.9, deep: 0.6, exhaust: 2.1, beat: 0.62, loud: 0.8, horn: [622, 659] },
};

export const voiceOf = (vehicleClass: VehicleSpec['vehicleClass']): Voice => ({ ...SALOON, ...VOICES[vehicleClass] });
