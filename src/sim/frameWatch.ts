import type * as THREE from 'three';

export interface FrameNote {
  atSec: number;
  what: string;
  step: string;
}

/**
 * Looks after every picture for faults that are over before anybody can take a screenshot:
 * a street that is suddenly not drawn, a picture that is all white or black, draw calls the
 * driver refuses. Reading the picture back costs time, so that part runs only on request.
 */
export class FrameWatch {
  /** Set by `?debug=1`. */
  thorough = false;
  readonly counts = { thin: 0, white: 0, black: 0, refused: 0, camera: 0 };
  readonly notes: FrameNote[] = [];
  private lastCalls = 0;
  private pixels = new Uint8Array(0);

  note(what: keyof FrameWatch['counts'], nowMs: number, step: string, detail = ''): void {
    this.counts[what]++;
    this.notes.push({ atSec: Math.round(nowMs / 100) / 10, what: detail ? `${what} ${detail}` : what, step });
    if (this.notes.length > 6) this.notes.shift();
  }

  /** A cut to another place may show less without being a fault. */
  forget(): void {
    this.lastCalls = 0;
  }

  after(renderer: THREE.WebGLRenderer, nowMs: number, step: string): void {
    const { calls } = renderer.info.render;
    if (calls < this.lastCalls * 0.5) this.note('thin', nowMs, step, `${this.lastCalls}>${calls}`);
    this.lastCalls = calls;
    if (!this.thorough) return;
    const gl = renderer.getContext();
    const error = gl.getError();
    if (error) this.note('refused', nowMs, step, String(error));
    // Two lines across the picture, above and below the middle
    const width = gl.drawingBufferWidth;
    if (this.pixels.length !== width * 4) this.pixels = new Uint8Array(width * 4);
    let [white, black] = [0, 0];
    for (const at of [0.42, 0.62]) {
      gl.readPixels(0, Math.floor(gl.drawingBufferHeight * at), width, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pixels);
      for (let i = 0; i < this.pixels.length; i += 16) {
        const [r, g, b] = [this.pixels[i], this.pixels[i + 1], this.pixels[i + 2]];
        if (Math.min(r, g, b) > 236) white++;
        else if (Math.max(r, g, b) < 5) black++;
      }
    }
    const share = (n: number) => n / (this.pixels.length / 8);
    if (share(white) > 0.75) this.note('white', nowMs, step, `${Math.round(share(white) * 100)}%`);
    if (share(black) > 0.9) this.note('black', nowMs, step, `${Math.round(share(black) * 100)}%`);
  }

  get lines(): string[] {
    const { thin, white, black, refused, camera } = this.counts;
    return [`frames: thin ${thin}, white ${white}, black ${black}, refused ${refused}, camera ${camera}`, ...this.notes.map((n) => ` ${n.atSec}s ${n.what} (${n.step})`)];
  }
}
