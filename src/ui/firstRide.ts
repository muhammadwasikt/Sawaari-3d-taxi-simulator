import type { TelemetrySnapshot } from '../types';
import { icon } from './icons';
import { esc } from './screens';
import { text, type TextKey } from './strings';

const STORAGE_KEY = 'sawari_first_ride_done_v1';
const NEAR_M = 60;
const SHOWN_MS = 6000;

/** Five short hints during the first ride. Each one goes when the player has done it. */
export class FirstRide {
  private el: HTMLElement | null = null;
  private step = -1;
  private moved = false;
  private shownAt = 0;

  start(parent: HTMLElement, ridesDone: number): void {
    if (this.el || ridesDone > 0 || this.isDone()) return;
    this.el = document.createElement('div');
    this.el.className = 'g hint';
    this.el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) this.finish();
    });
    parent.after(this.el);
    this.step = -1;
    this.moved = false;
  }

  update(t: TelemetrySnapshot, touch: boolean): void {
    if (!this.el) return;
    if (Math.abs(t.speedKmh) > 12) this.moved = true;
    const state = t.activeJob?.state;
    const near = state === 'EN_ROUTE_PICKUP' && t.nearestDistToTargetM < NEAR_M;
    const step = state === 'EN_ROUTE_DROPOFF' || state === 'EXITING' ? 4 : near || state === 'BOARDING' ? 3 : state ? 2 : this.moved ? 1 : 0;
    // What has been read goes away; the first two wait until it is done
    if (step === this.step) {
      if (step > 1 && performance.now() - this.shownAt > SHOWN_MS) this.el.classList.add('read');
      return;
    }
    // Once near the passenger there is no way back to an earlier hint
    if (step === 2 && this.step === 3) return;
    this.step = step;
    this.shownAt = performance.now();
    this.el.classList.remove('read');
    const key = ([touch ? 'tipDriveTouch' : 'tipDriveKeys', touch ? 'tipAccept' : 'tipAcceptMouse', 'tipFollow', 'tipRing', 'tipDeliver'] as TextKey[])[step];
    this.el.innerHTML = `<p>${esc(text(key))}</p><button type="button" class="g-btn g-icon-btn" tabindex="-1" aria-label="${esc(text('skip'))}">${icon('close', 20)}</button>`;
  }

  /** Hides the hint while a menu is open. */
  setVisible(visible: boolean): void {
    if (this.el) this.el.hidden = !visible;
  }

  finish(): void {
    this.el?.remove();
    this.el = null;
    try {
      localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // Without storage the hints simply come back next time
    }
  }

  private isDone(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return true;
    }
  }
}
