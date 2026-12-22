import type { LanguageCode, TelemetrySnapshot } from '../types';
import { icon } from './icons';
import { esc } from './screens';
import { text, type TextKey } from './strings';

const STORAGE_KEY = 'sawari_first_ride_done_v1';

/** Four short hints during the first ride. Each one goes when the player has done it. */
export class FirstRide {
  private el: HTMLElement | null = null;
  private step = -1;
  private moved = false;

  constructor(private language: () => LanguageCode) {}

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
    const step = state === 'EN_ROUTE_DROPOFF' || state === 'EXITING' ? 3 : state ? 2 : this.moved ? 1 : 0;
    if (step === this.step) return;
    this.step = step;
    const key = ([touch ? 'tipDriveTouch' : 'tipDriveKeys', 'tipAccept', 'tipFollow', 'tipDeliver'] as TextKey[])[step];
    const lang = this.language();
    this.el.dir = lang === 'ar' ? 'rtl' : 'ltr';
    this.el.innerHTML = `<b class="g-num">${step + 1}/4</b><p>${esc(text(lang, key))}</p><button type="button" class="g-btn" tabindex="-1">${icon('close', 18)}${esc(text(lang, 'skip'))}</button>`;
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
