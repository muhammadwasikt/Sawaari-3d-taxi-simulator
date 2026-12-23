import { holdIsOver, holdStage, isHeld, UPRIGHT } from './viewport';

type LockableOrientation = ScreenOrientation & { lock?: (to: string) => Promise<void> };

/** Phones and tablets: the finger is the main pointer. Desktop windows are left alone. */
export function isHandheld(): boolean {
  return navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;
}

const TYPING = 'textarea, input:not([type=range], [type=checkbox], [type=radio], [type=button])';

/**
 * Keeps the game in landscape on phones and tablets. A tap opens full screen and
 * locks the screen; where that is impossible the style sheet turns the stage.
 */
export class Landscape {
  private wasFull = false;
  private asking = false;
  /** The installed app fills the screen by itself. Asking again would only make the back gesture leave it. */
  private ownScreen = !document.fullscreenElement && matchMedia('(display-mode: fullscreen)').matches;

  /** `onLeave` runs when the player leaves full screen, for example with the back gesture. */
  constructor(private onLeave: () => void) {
    if (!isHandheld()) return;
    void this.lock();
    // Full screen needs a tap, and every tap is a chance to restore it. Links keep working as links.
    window.addEventListener('click', (e) => {
      if (!(e.target as Element).closest?.('a[href]')) void this.enter();
    }, true);
    document.addEventListener('fullscreenchange', () => {
      const full = document.fullscreenElement !== null;
      if (this.wasFull && !full) this.onLeave();
      this.wasFull = full;
      if (full) void this.lock();
    });
    // The browser may have dropped the lock behind our back
    const again = () => {
      if (!document.hidden) void this.lock();
    };
    document.addEventListener('visibilitychange', again);
    for (const event of ['pageshow', 'focus', 'appinstalled']) window.addEventListener(event, again);
    UPRIGHT.addEventListener('change', () => {
      if (UPRIGHT.matches) again();
      // Softens the step between two ways of holding the phone
      document.getElementById('stage')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
      window.dispatchEvent(new Event('sawari:stage'));
    });

    document.addEventListener('focusin', (e) => {
      if ((e.target as Element).matches?.(TYPING)) holdStage(true);
    });
    document.addEventListener('focusout', () => {
      // The keyboard needs a moment to go away, and the next field may keep it
      window.setTimeout(() => {
        if (!document.activeElement?.matches(TYPING)) holdStage(false);
      }, 500);
    });
    window.addEventListener('resize', () => {
      const typing = document.activeElement?.matches(TYPING);
      if (isHeld() && holdIsOver() && (!typing || !UPRIGHT.matches)) holdStage(false);
    });
  }

  private async enter(): Promise<void> {
    if (this.asking) return;
    this.asking = true;
    try {
      if (!this.ownScreen && document.fullscreenEnabled && !document.fullscreenElement) {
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
      // Not supported or not allowed here; the turned stage takes its place
    }
  }
}
