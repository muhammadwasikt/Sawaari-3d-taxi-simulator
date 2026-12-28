import type { SoundEngine } from '../audio/soundEngine';
import { getCityDefinition } from '../data/cities';
import type { GameSettings, PlayerSaveData } from '../types';
import type { SawariGameEngine } from './gameEngine';

/**
 * Stands in for the game while its code is on the way and the city is being built, so that the
 * menus work from the first second. What the player changes meanwhile is handed on when the
 * game itself takes over; from then on every call goes straight through.
 */
export class LateEngine {
  private real: SawariGameEngine | null = null;
  private take!: (engine: SawariGameEngine) => void;
  readonly ready = new Promise<SawariGameEngine>((done) => (this.take = done));
  private newSettings: GameSettings | null = null;
  private newSave: PlayerSaveData | null = null;
  private garage = false;
  /** The last city chosen before the game was there. */
  private city = '';
  /** Drive was pressed before there was anything to drive in. */
  wantsToDrive = false;
  pressedAt = 0;

  constructor(
    private sound: SoundEngine,
    private save: () => PlayerSaveData,
    private onDrive: () => void
  ) {
    this.early.sound = sound;
  }

  /** For the interface: looks like the game at any time. */
  readonly engine: SawariGameEngine = new Proxy({} as SawariGameEngine, {
    get: (_, name) => {
      const from = (this.real ?? this.early) as unknown as Record<string | symbol, unknown>;
      const value = from[name];
      if (typeof value === 'function') return value.bind(from);
      // Before the start nothing else is asked for that would need an answer
      return this.real || name in this.early ? value : () => undefined;
    },
    set: (_, name, value) => (this.real ? Reflect.set(this.real, name, value) : true),
  });

  private early: Partial<Record<keyof SawariGameEngine, unknown>> = {
    fuel: 100,
    sound: undefined,
    isRideActive: () => false,
    getShowroom: () => null,
    getPlateText: () => `${getCityDefinition(this.save().selectedCityId).taxiPlatePrefix}-742`,
    setGaragePreviewMode: (on: boolean) => (this.garage = on),
    updateSettings: (next: GameSettings) => {
      this.newSettings = next;
      this.sound.updateSettings(next);
    },
    refreshPlayerAppearance: (next: PlayerSaveData) => (this.newSave = next),
    setGameState: (state: string) => {
      if (state !== 'playing' || this.wantsToDrive) return;
      this.wantsToDrive = true;
      this.pressedAt = performance.now();
      this.onDrive();
    },
    loadCity: async (...city: Parameters<SawariGameEngine['loadCity']>) => {
      this.city = city[0];
      const engine = await this.ready;
      // Another one was chosen after it, or it was chosen early enough and is the one that was built
      if (this.city === city[0] && engine.cityId !== city[0]) await engine.loadCity(...city);
    },
    nextPicture: async () => (await this.ready).nextPicture(),
  };

  /** The game was just made with the latest state; only what changes from here on has to be handed over. */
  forget(): void {
    this.newSettings = this.newSave = null;
  }

  attach(engine: SawariGameEngine): void {
    this.real = engine;
    if (this.newSettings) engine.updateSettings(this.newSettings);
    if (this.newSave) engine.refreshPlayerAppearance(this.newSave);
    if (this.garage) engine.setGaragePreviewMode(true);
    this.take(engine);
  }
}
