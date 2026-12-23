import './shell';
import { stageRect } from './viewport';

/** Moves the focus through menus with the arrow keys or a gamepad. */
const FOCUSABLE = 'button:not([disabled]):not([tabindex="-1"]), a[href], input, select, textarea';

function menuItems(): HTMLElement[] {
  const layer = [...document.querySelectorAll<HTMLElement>('.gar-ask, .gar, .sheet, .result, .pause, .title')][0];
  return layer ? [...layer.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.offsetParent !== null) : [];
}

function moveFocus(dx: number, dy: number): void {
  const items = menuItems();
  const from = document.activeElement as HTMLElement | null;
  if (!from || !items.includes(from)) {
    items[0]?.focus();
    return;
  }
  const a = stageRect(from);
  let best: HTMLElement | null = null;
  let score = Infinity;
  for (const item of items) {
    if (item === from) continue;
    const b = stageRect(item);
    const x = b.left + b.width / 2 - (a.left + a.width / 2);
    const y = b.top + b.height / 2 - (a.top + a.height / 2);
    const ahead = x * dx + y * dy;
    if (ahead < 4) continue;
    const distance = ahead + Math.abs(x * dy + y * dx) * 2.2;
    if (distance < score) [score, best] = [distance, item];
  }
  best?.focus();
}

export class MenuKeys {
  private held = new Set<number>();
  private frame = 0;
  private lastMove = 0;

  /** `inMenu` tells when arrows belong to a menu, `back` is the B button. */
  constructor(private inMenu: () => boolean, private back: () => void, private pause: () => void) {
    const input = (kind: string) => () => (document.documentElement.dataset.input = kind);
    window.addEventListener('keydown', input('keys'), true);
    window.addEventListener('pointerdown', input('pointer'), true);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('gamepadconnected', () => {
      if (!this.frame) this.poll();
    });
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.inMenu() || e.defaultPrevented || window.sawariShell.isOpen()) return;
    const target = e.target as HTMLElement;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) && e.code !== 'Escape') return;
    const move = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[e.code];
    if (!move) return;
    e.preventDefault();
    moveFocus(...move);
  };

  private poll = (): void => {
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (!pad) {
      this.frame = 0;
      return;
    }
    this.frame = requestAnimationFrame(this.poll);
    const pressed = (i: number) => {
      const down = Boolean(pad.buttons[i]?.pressed);
      const fresh = down && !this.held.has(i);
      if (down) this.held.add(i);
      else this.held.delete(i);
      return fresh;
    };
    const [confirm, cancel, start] = [pressed(0), pressed(1), pressed(9)];
    if (start) this.pause();
    if (window.sawariShell.isOpen()) {
      if (cancel) window.sawariShell.back();
      window.sawariShell.scroll(((pad.buttons[13]?.pressed ? 1 : 0) - (pad.buttons[12]?.pressed ? 1 : 0) || (Math.abs(pad.axes[1]) > 0.2 ? pad.axes[1] : 0)) * 12);
      return;
    }
    if (!this.inMenu()) return;
    if (confirm) (document.activeElement as HTMLElement | null)?.click();
    if (cancel) this.back();
    const x = (pad.buttons[15]?.pressed ? 1 : 0) - (pad.buttons[14]?.pressed ? 1 : 0) || (Math.abs(pad.axes[0]) > 0.6 ? Math.sign(pad.axes[0]) : 0);
    const y = (pad.buttons[13]?.pressed ? 1 : 0) - (pad.buttons[12]?.pressed ? 1 : 0) || (Math.abs(pad.axes[1]) > 0.6 ? Math.sign(pad.axes[1]) : 0);
    if (x || y || confirm || cancel) document.documentElement.dataset.input = 'keys';
    if (!x && !y) this.lastMove = 0;
    else if (performance.now() - this.lastMove > 220) {
      this.lastMove = performance.now();
      if (y) moveFocus(0, y);
      else moveFocus(x, 0);
    }
  };
}
