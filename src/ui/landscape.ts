import { CLOSED } from '../config/paths';
import { screenAngle } from './controls/touchControls';
import { upOnScreen } from './controls/tilt';
import { holdIsOver, holdStage, isHeld, isOtherWay, setOtherWay, UPRIGHT } from './viewport';

type LockableOrientation = ScreenOrientation & { lock?: (to: string) => Promise<void> };

/** Phones and tablets: the finger is the main pointer. Desktop windows are left alone. */
export function isHandheld(): boolean {
  return navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;
}

const TYPING = 'textarea, input:not([type=range], [type=checkbox], [type=radio], [type=button])';
/** Only these fill the screen. Menus take it as it is. */
const DRIVES = '[data-start], [data-action="resume-game"], [data-action="continue-after-fare"]';
/** So long the phone has to be the other way round before the picture follows. */
const OTHER_WAY_MS = 700;

/**
 * The picture always lies on its side, and the window is never turned by the game: the system
 * needs a second for that, and every lost full screen would turn it back. An upright window shows
 * a turned stage instead (index.css). In full screen the window is only kept as it is.
 */
export class Landscape {
  private wasFull = false;
  private asking = false;
  /** The installed app fills the screen and lies on its side by its manifest. */
  private installed = !document.fullscreenElement && matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
  private otherSince = 0;

  /**
   * `onLeave` runs when the player leaves full screen, for example with the back gesture.
   * `steady` says when the picture must not turn, because the player steers by turning the phone.
   */
  constructor(private onLeave: () => void, private steady: () => boolean) {
    if (!isHandheld()) return;
    this.keep();
    if (!CLOSED) window.addEventListener('click', (e) => {
      if ((e.target as Element).closest?.(DRIVES)) void this.enter();
    }, true);
    document.addEventListener('fullscreenchange', () => {
      const full = document.fullscreenElement !== null;
      if (this.wasFull && !full) this.onLeave();
      this.wasFull = full;
      if (full) this.keep();
    });
    // The browser may have dropped the lock behind our back
    const again = () => {
      if (!document.hidden) this.keep();
    };
    document.addEventListener('visibilitychange', again);
    for (const event of ['pageshow', 'focus', 'appinstalled']) window.addEventListener(event, again);
    UPRIGHT.addEventListener('change', () => {
      setOtherWay(false);
      this.soften();
      window.dispatchEvent(new Event('sawari:stage'));
    });
    this.watchHand();
    this.watchTyping();
  }

  private async enter(): Promise<void> {
    if (CLOSED || this.asking || this.installed || !document.fullscreenEnabled || document.fullscreenElement) return;
    this.asking = true;
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      // In-app browsers may not allow it. The game goes on in the window.
    }
    this.asking = false;
  }

  /** Keeps the window as it is, so that turning the phone while driving does not turn it. */
  private keep(): void {
    const { orientation } = screen as { orientation?: LockableOrientation };
    if (CLOSED || !orientation?.lock || (!document.fullscreenElement && !this.installed)) return;
    // The installed app may still be on its way to lying down
    if (this.installed && UPRIGHT.matches) return;
    orientation.lock(orientation.type).catch(() => {
      // Not supported here; the stage follows the window
    });
  }

  /** Hides the step between two ways of holding the phone. */
  private soften(): void {
    document.getElementById('stage')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
  }

  /** Follows somebody who holds the phone the other way round, where the sensor may be read without a question. */
  private watchHand(): void {
    if (typeof DeviceOrientationEvent === 'undefined') return;
    window.addEventListener('deviceorientation', (e) => {
      if (e.beta === null || e.gamma === null) return;
      const up = upOnScreen(e.beta, e.gamma, screenAngle());
      if (up.top > -0.45 || Math.abs(up.right) > -up.top || this.steady() || isHeld()) {
        this.otherSince = 0;
        return;
      }
      const now = performance.now();
      this.otherSince ||= now;
      if (now - this.otherSince < OTHER_WAY_MS) return;
      this.otherSince = 0;
      setOtherWay(!isOtherWay());
      this.soften();
    });
    screen.orientation?.addEventListener?.('change', () => {
      this.otherSince = 0;
      setOtherWay(false);
    });
  }

  private watchTyping(): void {
    const typing = () => Boolean(document.activeElement?.matches(TYPING));
    document.addEventListener('focusin', () => {
      if (typing()) holdStage(true);
    });
    document.addEventListener('focusout', () => {
      // The keyboard needs a moment to go away, and the next field may keep it
      window.setTimeout(() => {
        if (!typing()) holdStage(false);
      }, 500);
    });
    window.addEventListener('resize', () => {
      if (isHeld() && holdIsOver() && (!typing() || !UPRIGHT.matches)) holdStage(false);
    });
  }
}
