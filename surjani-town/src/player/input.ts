import { settings } from '../core/settings.ts';

export type Button = 'run' | 'jump' | 'use' | 'horn' | 'brake';

/** One picture of all controls: keys, mouse, two thumbs or a gamepad. Polled once a frame. */
class Input {
  /** right, forward: -1 to 1 */
  move = { x: 0, y: 0 };
  look = { x: 0, y: 0 };
  /** The thumb is on the glass, so the camera should not turn by itself */
  looking = false;
  private keys = new Set<string>();
  private held = new Set<Button>();
  private fresh = new Set<Button>();
  private stick = { x: 0, y: 0 };
  private padBefore = new Set<Button>();
  onKey: (code: string) => void = () => {};

  start(canvas: HTMLElement): void {
    const map: Record<string, Button> = { Space: 'jump', KeyE: 'use', KeyF: 'use', KeyH: 'horn', ShiftLeft: 'run', ShiftRight: 'run' };
    addEventListener('keydown', (e) => {
      if (e.repeat || (e.target as HTMLElement).closest?.('input,select')) return;
      this.keys.add(e.code);
      if (map[e.code]) { this.press(map[e.code], true); if (e.code === 'Space') e.preventDefault(); }
      this.onKey(e.code);
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); if (map[e.code]) this.press(map[e.code], false); });
    addEventListener('blur', () => this.release());
    canvas.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas || e.buttons & 1) this.turn(e.movementX * 0.0026, e.movementY * 0.0026);
    });
  }

  release(): void { this.keys.clear(); this.held.clear(); this.fresh.clear(); this.stick.x = this.stick.y = 0; this.looking = false; }

  press(b: Button, down: boolean): void {
    if (down) { if (!this.held.has(b)) this.fresh.add(b); this.held.add(b); } else this.held.delete(b);
  }

  toggle(b: Button): boolean { this.press(b, !this.held.has(b)); return this.held.has(b); }

  setStick(x: number, y: number): void { this.stick.x = x; this.stick.y = y; }

  turn(x: number, y: number): void {
    const { look, invert } = settings.get();
    this.look.x += x * look;
    this.look.y += y * look * (invert ? -1 : 1);
  }

  isDown(b: Button): boolean { return this.held.has(b); }

  /** True once per press */
  take(b: Button): boolean { return this.fresh.delete(b); }

  poll(dt: number): void {
    const k = (a: string, b: string) => Number(this.keys.has(a) || this.keys.has(b));
    let x = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft') + this.stick.x;
    let y = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') + this.stick.y;
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (pad) {
      const dead = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
      x += dead(pad.axes[0]); y -= dead(pad.axes[1]);
      this.turn(dead(pad.axes[2] ?? 0) * dt * 2.6, dead(pad.axes[3] ?? 0) * dt * 1.8);
      for (const [i, b] of [[0, 'jump'], [3, 'use'], [1, 'horn'], [5, 'run'], [2, 'brake']] as [number, Button][]) {
        const down = !!pad.buttons[i]?.pressed;
        if (down !== this.padBefore.has(b)) { this.press(b, down); if (down) this.padBefore.add(b); else this.padBefore.delete(b); }
      }
    }
    const n = Math.max(1, Math.hypot(x, y));
    this.move.x = x / n; this.move.y = y / n;
  }
}

export const input = new Input();
