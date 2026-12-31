import { hurry } from '../3d/pace';
import { text, type TextKey } from './strings';

/** The work between the first paint and the menu: where the bar goes in each part and how long that takes on a slow phone. */
export const STEPS = {
  start: { to: 0.24, seconds: 6, says: 'loadStart' },
  car: { to: 0.46, seconds: 6, says: 'loadCar' },
  streets: { to: 0.7, seconds: 7, says: 'loadStreets' },
  traffic: { to: 0.8, seconds: 4, says: 'loadTraffic' },
  light: { to: 0.97, seconds: 7, says: 'loadLight' },
  ready: { to: 1, seconds: 0.25, says: 'loadReady' },
} as const satisfies Record<string, { to: number; seconds: number; says: TextKey }>;
export type LoadStep = keyof typeof STEPS;
const TIPS = ['loadTip1', 'loadTip2', 'loadTip3', 'loadTip4'] as const;

/**
 * Takes over the loading screen that index.html shows from the first paint on. There is only
 * this one; a change of city uses it again.
 */
export class Loader {
  private root = document.getElementById('loader');
  private bar = this.root?.querySelector<HTMLElement>('.ld-bar i') ?? null;
  private tipTimer = 0;
  /** The start and changes of city that are not finished yet. */
  private tasks = 1;
  get busy(): boolean {
    return this.tasks > 0;
  }
  /** Something began to load, or the last of it is there. */
  onBusy: (() => void) | null = null;
  private tip = Math.floor(Math.random() * TIPS.length);
  /** Marks for the question which part takes how long. */
  readonly marks: [LoadStep | 'menu' | 'city', number][] = [];

  constructor() {
    hurry(true);
    this.speak();
  }

  private speak(): void {
    if (!this.root) return;
    this.nextTip();
    window.clearInterval(this.tipTimer);
    this.tipTimer = window.setInterval(() => this.nextTip(), 5000);
  }

  nextTip(): void {
    const line = this.root?.querySelector('.ld-tip');
    if (line) line.textContent = text(TIPS[this.tip++ % TIPS.length]);
  }

  private says: TextKey = 'loadStart';
  private isWeak = false;
  private write(): void {
    const line = this.root?.querySelector('.ld-step');
    if (line) line.textContent = text(this.isWeak ? 'loadWeak' : this.isPreparing ? 'loadGraphics' : this.says);
  }

  private isPreparing = false;
  /** The phone has refused graphics or memory; it is asked again. */
  preparing(on: boolean): void {
    if (this.isPreparing === on) return;
    this.isPreparing = on;
    this.write();
  }

  /** A file that the start waits for does not come through; it is asked for again by itself. */
  weak(on: boolean): void {
    if (this.isWeak === on) return;
    this.isWeak = on;
    this.write();
  }

  private shown(): number {
    const m = this.bar && new DOMMatrixReadOnly(getComputedStyle(this.bar).transform);
    return m ? m.a : 0;
  }

  /** The bar goes on from where it is, never back, and keeps moving inside a step. */
  step(name: LoadStep): void {
    const { root, bar } = this;
    if (!root || !bar) return;
    this.marks.push([name, Math.round(performance.now())]);
    performance.mark(`start ${name}`);
    const { to, seconds, says } = STEPS[name];
    this.says = says;
    this.write();
    const from = this.shown();
    bar.style.animation = 'none';
    bar.style.transition = 'none';
    bar.style.transform = `scaleX(${from})`;
    void bar.offsetWidth;
    bar.style.transition = `transform ${seconds}s cubic-bezier(0.12, 0.6, 0.3, 1)`;
    bar.style.transform = `scaleX(${Math.max(from, to)})`;
  }

  /** The menu comes on top; of the loading screen only the picture and a thin bar are left. */
  behind(): void {
    if (!this.root) return;
    this.root.querySelector('.ld-foot')?.remove();
    this.root.classList.add('behind');
    hurry(false);
    this.marks.push(['menu', Math.round(performance.now())]);
  }

  /** Drive was pressed before the city was there: the whole screen once more, the bar where it is. */
  front(): void {
    hurry(true);
    this.root?.classList.remove('behind');
  }

  /** The same screen again, for another city. */
  again(): void {
    const { root, bar } = this;
    if (!root || !bar) return;
    this.tasks++;
    this.onBusy?.();
    this.front();
    if (!root.hidden) return;
    root.hidden = false;
    root.querySelector('.ld-foot')?.remove();
    bar.style.transition = bar.style.animation = 'none';
    bar.style.transform = 'scaleX(0.02)';
    void root.offsetWidth;
    root.classList.remove('done');
    this.speak();
  }

  /** Fades into whatever the game shows by now. */
  done(): void {
    const { root } = this;
    if (!root || --this.tasks > 0 || root.classList.contains('done')) return;
    this.marks.push(['city', Math.round(performance.now())]);
    this.onBusy?.();
    window.clearInterval(this.tipTimer);
    root.classList.add('done');
    window.setTimeout(() => {
      if (!root.classList.contains('done')) return;
      root.hidden = true;
      // The menu has the introduction from here on, with the one main heading
      root.querySelector('.ld-foot')?.remove();
    }, 600);
  }
}
