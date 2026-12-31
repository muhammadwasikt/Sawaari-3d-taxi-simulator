/**
 * The CrazyGames SDK, version 3. Only the build for that portal holds this file (`CLOSED`).
 * Nothing of the game waits for it: blocked, slow or broken, the game runs as if there were none.
 */
const SCRIPT = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';

interface AdCallbacks {
  adStarted(): void;
  adFinished(): void;
  adError(error?: unknown): void;
}
interface PortalSettings {
  muteAudio?: boolean;
}
/** The part of the SDK that is used here. Its calls may give back promises that fail. */
export interface Sdk {
  init(): Promise<void>;
  environment?: string;
  ad?: { requestAd(kind: 'midgame', callbacks: AdCallbacks): unknown };
  data?: { getItem(key: string): string | null; setItem(key: string, value: string): unknown };
  game: {
    loadingStart(): unknown;
    loadingStop(): unknown;
    gameplayStart(): unknown;
    gameplayStop(): unknown;
    settings?: PortalSettings;
    addSettingsChangeListener?(listener: (next?: PortalSettings) => void): void;
  };
}

/** What the portal's code does wrong must never reach the game. */
export function quietly(work: () => unknown): void {
  try {
    void Promise.resolve(work()).catch(() => {});
  } catch {
    // The game goes on without it
  }
}

/** Tells the portal when the game loads and when somebody drives: every start has its stop, and nothing is said twice. */
export class Moments {
  private game: Sdk['game'] | null = null;
  private now = { loading: false, driving: false };
  private told = { loading: false, driving: false };

  /** The SDK may come late; it then hears only what holds at that moment. */
  attach(game: Sdk['game']): void {
    this.game = game;
    this.tell();
  }

  set(loading: boolean, driving: boolean): void {
    this.now = { loading, driving: driving && !loading };
    this.tell();
  }

  private tell(): void {
    const { game, now, told } = this;
    if (!game) return;
    this.told = now;
    if (told.driving && !now.driving) quietly(() => game.gameplayStop());
    if (told.loading && !now.loading) quietly(() => game.loadingStop());
    if (!told.loading && now.loading) quietly(() => game.loadingStart());
    if (!told.driving && now.driving) quietly(() => game.gameplayStart());
  }
}

/** The script and its `init`. Null where it is blocked, refuses, or does not know the page it runs on. */
export async function loadSdk(): Promise<Sdk | null> {
  try {
    await new Promise<void>((resolve, reject) => {
      document.head.append(Object.assign(document.createElement('script'), { src: SCRIPT, async: true, onload: () => resolve(), onerror: () => reject(new Error('blocked')) }));
    });
    const sdk = (window as unknown as { CrazyGames?: { SDK?: Sdk } }).CrazyGames?.SDK;
    if (!sdk) return null;
    await sdk.init();
    return sdk.environment === 'disabled' ? null : sdk;
  } catch {
    return null;
  }
}

/** The switch for the sound in the portal's own bar. */
export function followMute(sdk: Sdk, silence: (on: boolean) => void): void {
  quietly(() => {
    silence(Boolean(sdk.game.settings?.muteAudio));
    sdk.game.addSettingsChangeListener?.((next) => silence(Boolean((next ?? sdk.game.settings)?.muteAudio)));
  });
}

/** Without a word from the portal the game goes on: so long until an advertisement begins, and until it ends. */
export const AD_LIMITS = { begins: 4000, ends: 120_000, between: 180_000 };

/** The portal's advertisement between two rides. */
export class AdBreak {
  private lastAt = -Infinity;
  private busy = false;

  /**
   * `hold` silences the game and gives the sound back. `late`: an advertisement began after the game had stopped waiting
   * for it, so a drive has to pause.
   */
  constructor(private sdk: Sdk, private hold: (on: boolean) => void, private late: () => void, private limits = AD_LIMITS, private now = () => performance.now()) {}

  /** Is over when the game may go on, whatever has become of the advertisement. Never fails. */
  show(): Promise<void> {
    const { ad } = this.sdk;
    if (!ad || this.busy || this.now() - this.lastAt < this.limits.between) return Promise.resolve();
    return new Promise((goOn) => {
      this.busy = true;
      let waiting = true;
      let closed = false;
      let timer: ReturnType<typeof setTimeout>;
      this.hold(true);
      const release = () => {
        clearTimeout(timer);
        this.busy = false;
        this.hold(false);
        if (waiting) goOn();
        waiting = false;
      };
      const end = () => {
        if (closed) return;
        closed = true;
        release();
      };
      timer = setTimeout(release, this.limits.begins);
      const failed = () => end();
      try {
        const answer = ad.requestAd('midgame', {
          adStarted: () => {
            if (closed) return;
            clearTimeout(timer);
            this.lastAt = this.now();
            if (!waiting) {
              this.busy = true;
              this.hold(true);
              this.late();
            }
            timer = setTimeout(end, this.limits.ends);
          },
          adFinished: end,
          adError: failed,
        });
        void Promise.resolve(answer).catch(failed);
      } catch {
        end();
      }
    });
  }
}

/** Gives up waiting, not the work itself. */
export function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([work, new Promise<null>((done) => setTimeout(() => done(null), ms))]);
}
