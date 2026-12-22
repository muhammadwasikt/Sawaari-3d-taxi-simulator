import { setTurned } from './viewport';

type LockableOrientation = ScreenOrientation & { lock?: (to: string) => Promise<void> };

/** Phones and tablets: the finger is the main pointer. Desktop windows are left alone. */
export function isHandheld(): boolean {
  return navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;
}

/**
 * Keeps the game in landscape on phones and tablets. A tap opens full screen and
 * locks the screen; where that is impossible the stage itself is turned.
 */
export class Landscape {
  private wasFull = false;
  private asking = false;

  /** `onLeave` runs when the player leaves full screen, for example with the back gesture. */
  constructor(private onLeave: () => void) {
    if (!isHandheld()) return;
    this.fit();
    window.addEventListener('resize', this.fit);
    window.addEventListener('orientationchange', this.fit);
    screen.orientation?.addEventListener?.('change', this.fit);
    // Full screen needs a tap, and every tap is a chance to restore it. Links keep working as links.
    window.addEventListener('click', (e) => {
      if (!(e.target as Element).closest?.('a[href]')) void this.enter();
    }, true);
    document.addEventListener('fullscreenchange', () => {
      const full = document.fullscreenElement !== null;
      if (this.wasFull && !full) this.onLeave();
      this.wasFull = full;
      if (full) void this.lock();
      this.fit();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void this.lock();
    });
  }

  private async enter(): Promise<void> {
    if (this.asking) return;
    this.asking = true;
    try {
      if (document.fullscreenEnabled && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      }
    } catch {
      // Refused: the installed app is full screen already, and in-app browsers may not allow it
    }
    await this.lock();
    this.asking = false;
  }

  private async lock(): Promise<void> {
    try {
      await (screen.orientation as LockableOrientation | undefined)?.lock?.('landscape');
    } catch {
      // Not supported or not allowed here; fit() turns the stage instead
    }
    this.fit();
  }

  /** An upright window means the lock is not in force. Once the phone lies on its side the turn goes away. */
  private fit = (): void => {
    const upright = innerHeight > innerWidth;
    if (document.documentElement.classList.contains('turned') === upright) return;
    setTurned(upright);
    window.dispatchEvent(new Event('sawari:stage'));
  };
}
