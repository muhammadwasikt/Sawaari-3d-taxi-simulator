/** What stands in the windows of the shops. Everything is drawn here: no photographs, no brands. */

export type Trade = 'cafe' | 'pharmacy' | 'deli' | 'books' | 'flowers' | 'bakery' | 'optician' | 'clothes' | 'diner' | 'juice' | 'cloth';

type Ctx = CanvasRenderingContext2D;

/** Size of a shop unit's window front in metres: as wide as the unit, and up to the lintel. */
export const FRONT_W = 4;
export const FRONT_H = 3;

function seeded(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Draws in metres, with the pavement at y = 0 and up being up. */
class Pen {
  constructor(private ctx: Ctx, private x0: number, private y0: number, private k: number) {}
  box(x: number, y: number, w: number, h: number, colour: string): void {
    this.ctx.fillStyle = colour;
    this.ctx.fillRect(this.x0 + x * this.k, this.y0 - (y + h) * this.k, w * this.k, h * this.k);
  }
  /** A box with light from above and a dark foot. */
  solid(x: number, y: number, w: number, h: number, colour: string): void {
    this.box(x, y, w, h, colour);
    this.box(x, y + h * 0.82, w, h * 0.18, 'rgba(255,255,255,0.22)');
    this.box(x, y, w, h * 0.12, 'rgba(0,0,0,0.3)');
    this.box(x + w * 0.86, y, w * 0.14, h, 'rgba(0,0,0,0.18)');
  }
  oval(x: number, y: number, rx: number, ry: number, colour: string, turn = 0): void {
    this.ctx.fillStyle = colour;
    this.ctx.beginPath();
    this.ctx.ellipse(this.x0 + x * this.k, this.y0 - y * this.k, rx * this.k, ry * this.k, -turn, 0, Math.PI * 2);
    this.ctx.fill();
  }
  ball(x: number, y: number, r: number, colour: string): void {
    this.oval(x, y, r, r, colour);
    this.oval(x - r * 0.3, y + r * 0.35, r * 0.35, r * 0.28, 'rgba(255,255,255,0.35)');
  }
  shape(points: [number, number][], colour: string): void {
    this.ctx.fillStyle = colour;
    this.ctx.beginPath();
    points.forEach(([x, y], i) => (i ? this.ctx.lineTo(this.x0 + x * this.k, this.y0 - y * this.k) : this.ctx.moveTo(this.x0 + x * this.k, this.y0 - y * this.k)));
    this.ctx.closePath();
    this.ctx.fill();
  }
  line(x: number, y: number, x1: number, y1: number, w: number, colour: string): void {
    this.ctx.strokeStyle = colour;
    this.ctx.lineWidth = Math.max(1, w * this.k);
    this.ctx.beginPath();
    this.ctx.moveTo(this.x0 + x * this.k, this.y0 - y * this.k);
    this.ctx.lineTo(this.x0 + x1 * this.k, this.y0 - y1 * this.k);
    this.ctx.stroke();
  }
}

const pick = <T>(list: readonly T[], r: number): T => list[Math.floor(r * list.length) % list.length];

/** A pendant lamp over the display. */
function lamp(p: Pen, x: number, y: number, colour: string): void {
  p.line(x, y, x, FRONT_H, 0.02, '#26241f');
  p.shape([[x - 0.17, y], [x + 0.17, y], [x + 0.07, y + 0.17], [x - 0.07, y + 0.17]], colour);
  p.oval(x, y, 0.14, 0.035, '#fff3cf');
}

const DRAW: Record<Trade, (p: Pen, r: () => number) => void> = {
  cafe(p, r) {
    for (const x of [0.7, 2, 3.3]) lamp(p, x, 2.2, '#8d3b22');
    // Two round tables with chairs, cups and a cake under glass
    for (const x of [0.95, 2.95]) {
      for (const s of [-1, 1]) {
        p.box(x + s * 0.5 - 0.17, 0.45, 0.34, 0.06, '#7a4e2c');
        p.box(x + s * 0.64 - 0.03, 0.45, 0.06, 0.5, '#6a4224');
        for (const l of [-0.14, 0.12]) p.box(x + s * 0.5 + l, 0.05, 0.03, 0.42, '#4a2f1b');
      }
      p.oval(x, 0.76, 0.36, 0.05, '#d8cdb8');
      p.box(x - 0.03, 0.05, 0.06, 0.7, '#3a3a3a');
      p.solid(x - 0.2, 0.79, 0.1, 0.09, '#f4f1ea');
      p.solid(x + 0.1, 0.79, 0.1, 0.09, pick(['#b8412c', '#2f6f73', '#e2b23b'], r()));
    }
    p.box(1.62, 0.05, 0.76, 1.02, '#6b4a30');
    p.solid(1.56, 1.05, 0.88, 0.07, '#cfb48c');
    p.oval(2, 1.2, 0.27, 0.09, '#6a3b20');
    p.oval(2, 1.27, 0.27, 0.07, '#f0dcc3');
    for (let i = 0; i < 4; i++) p.ball(1.83 + i * 0.115, 1.33, 0.04, '#b8242a');
  },
  diner(p, r) {
    for (const x of [0.6, 1.55, 2.5, 3.45]) lamp(p, x, 2.25, '#a32a20');
    p.box(0.1, 0.05, 3.8, 0.9, '#5a3a24');
    p.solid(0.05, 0.93, 3.9, 0.07, '#b58a58');
    // Bowls and plates as they are shown to choose from
    for (let i = 0; i < 7; i++) {
      const x = 0.4 + i * 0.54;
      const c = pick(['#b52a22', '#22385e', '#e9e4d8', '#2c2c2c'], r());
      p.shape([[x - 0.19, 1.17], [x + 0.19, 1.17], [x + 0.1, 1.02], [x - 0.1, 1.02]], c);
      p.oval(x, 1.17, 0.19, 0.05, '#e6c27a');
      p.oval(x - 0.05, 1.19, 0.07, 0.03, '#8a3b22');
      p.oval(x + 0.07, 1.185, 0.05, 0.025, '#5c8a35');
    }
    for (let i = 0; i < 4; i++) {
      p.oval(0.6 + i * 0.93, 0.62, 0.2, 0.05, '#b03028');
      p.box(0.57 + i * 0.93, 0.05, 0.06, 0.55, '#8b8b8b');
    }
  },
  pharmacy(p, r) {
    // A cross and glass shelves with bottles and cartons
    p.box(1.86, 2.0, 0.28, 0.74, '#1fa35c');
    p.box(1.63, 2.23, 0.74, 0.28, '#1fa35c');
    for (const y of [0.42, 0.98, 1.5]) {
      p.box(0.12, y - 0.05, 3.76, 0.05, '#c9d6d8');
      for (let x = 0.2; x < 3.7; ) {
        const w = 0.09 + r() * 0.14;
        const h = 0.16 + r() * 0.24;
        const c = pick(['#f3f5f4', '#e8f0ee', '#6fb7a5', '#3f87b8', '#f0b8b0', '#dfe7a8'], r());
        if (r() > 0.6) {
          p.solid(x + 0.02, y, w * 0.8, h * 0.72, c);
          p.box(x + w * 0.3, y + h * 0.72, w * 0.36, h * 0.2, '#f7f7f5');
        } else {
          p.solid(x, y, w, h, c);
          p.box(x, y + h * 0.4, w, h * 0.16, pick(['#1e6b8a', '#1f8f5a', '#c4473a'], r()));
        }
        x += w + 0.03;
      }
    }
    p.box(0.1, 0.05, 3.8, 0.32, '#dfe6e4');
  },
  deli(p, r) {
    p.line(0.1, 2.5, 3.9, 2.5, 0.03, '#8d8d88');
    // Sausages and cheeses on a rail, a counter with salads, crates of fruit
    for (let i = 0; i < 9; i++) {
      const x = 0.35 + i * 0.41;
      const l = 0.35 + r() * 0.4;
      p.line(x, 2.5, x, 2.42, 0.012, '#d8cfb8');
      if (r() > 0.35) p.oval(x, 2.42 - l / 2, 0.055, l / 2, pick(['#7c2a1f', '#94402b', '#5f221c'], r()));
      else p.ball(x, 2.28, 0.13, '#e2b64a');
    }
    p.box(0.1, 0.05, 3.8, 0.5, '#e4e0d6');
    p.box(0.1, 0.55, 3.8, 0.52, '#39423d');
    for (let i = 0; i < 6; i++) {
      const x = 0.2 + i * 0.62;
      p.box(x, 0.6, 0.55, 0.1, '#c7cdca');
      const c = pick(['#5d8c38', '#c65a2c', '#d9b13c', '#a8352a', '#e6ddc0'], r());
      for (let k = 0; k < 9; k++) p.ball(x + 0.06 + r() * 0.43, 0.73 + r() * 0.12, 0.05, c);
    }
    p.solid(0.05, 1.06, 3.9, 0.06, '#d9d4c8');
    for (let i = 0; i < 7; i++) p.solid(0.3 + i * 0.52, 1.12, 0.17, 0.24, pick(['#a93a28', '#d4a12f', '#6d8f3c', '#7b4a2a'], r()));
  },
  juice(p, r) {
    for (const x of [0.9, 2, 3.1]) lamp(p, x, 2.35, '#d9861f');
    // Fruit in pyramids and nets, glasses on the counter
    for (const [i, c] of (['#e8891c', '#d8352c', '#e9c22e', '#7fa83a', '#e8891c'] as const).entries()) {
      const x = 0.45 + i * 0.78;
      p.box(x - 0.34, 0.5, 0.68, 0.16, '#8b5a30');
      for (let row = 0; row < 5; row++) for (let k = 0; k < 6 - row; k++) p.ball(x - 0.27 + row * 0.054 + k * 0.108, 0.72 + row * 0.095, 0.06, c);
    }
    p.box(0.1, 0.05, 3.8, 0.45, '#b4682c');
    for (let i = 0; i < 6; i++) {
      const x = 0.45 + i * 0.62;
      p.shape([[x - 0.06, 1.42], [x + 0.06, 1.42], [x + 0.045, 1.2], [x - 0.045, 1.2]], pick(['#e8891c', '#c92f3c', '#e4cc3a'], r()));
    }
    p.box(0.1, 1.15, 3.8, 0.05, '#cfd4d2');
    for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++) p.ball(0.4 + i * 0.46, 1.78 + k * 0.11, 0.06, '#e07f18');
  },
  books(p, r) {
    const dyes = ['#8e2b25', '#23466e', '#d6a53a', '#2f6b4f', '#e4dcc8', '#5b3a6b', '#c96b34', '#33393f'];
    // Covers on stands, spines on shelves, stacks in front
    for (const y of [1.45, 2.02]) {
      p.box(0.1, y - 0.05, 3.8, 0.05, '#6a4a2e');
      for (let x = 0.14; x < 3.8; ) {
        const w = 0.045 + r() * 0.05;
        const h = 0.26 + r() * 0.16;
        p.box(x, y, w, h, pick(dyes, r()));
        p.box(x + w * 0.2, y + h * 0.68, w * 0.6, h * 0.07, 'rgba(255,240,200,0.7)');
        x += w + 0.006;
      }
    }
    p.box(0.1, 0.05, 3.8, 0.5, '#5c3f27');
    p.solid(0.05, 0.53, 3.9, 0.06, '#94683f');
    for (let i = 0; i < 6; i++) {
      const x = 0.24 + i * 0.63;
      if (i % 3 === 1) for (let k = 0; k < 5; k++) p.solid(x + r() * 0.05, 0.59 + k * 0.075, 0.38, 0.07, pick(dyes, r()));
      else {
        const c = pick(dyes, r());
        p.solid(x, 0.59, 0.37, 0.54, c);
        p.box(x + 0.05, 0.95, 0.27, 0.06, 'rgba(255,248,225,0.85)');
        p.oval(x + 0.185, 0.77, 0.09, 0.09, pick(dyes, r()));
      }
    }
  },
  flowers(p, r) {
    // Buckets in two rows, and baskets that hang
    for (const [y, n, size] of [[1.12, 6, 0.8], [0.12, 5, 1]] as const) {
      p.box(0.1, y - 0.06, 3.8, 0.06, '#7d8a78');
      for (let i = 0; i < n; i++) {
        const x = 0.42 + (i * 3.2) / (n - 1);
        const c = pick(['#d3365a', '#f0c02e', '#f4efe6', '#a350b8', '#ec7a33', '#e88fb0'], r());
        p.shape([[x - 0.17 * size, y + 0.34 * size], [x + 0.17 * size, y + 0.34 * size], [x + 0.12 * size, y], [x - 0.12 * size, y]], '#8f9a9c');
        for (let k = 0; k < 16; k++) p.oval(x + (r() - 0.5) * 0.52 * size, y + (0.36 + r() * 0.4) * size, 0.07, 0.04, pick(['#2f6b34', '#47863c', '#295a2c'], r()), r() * 3);
        for (let k = 0; k < 13; k++) p.ball(x + (r() - 0.5) * 0.5 * size, y + (0.46 + r() * 0.36) * size, 0.055 * size, c);
      }
    }
    for (const x of [0.9, 2.9]) {
      p.line(x, 2.62, x, FRONT_H, 0.015, '#4c4c44');
      for (let k = 0; k < 26; k++) p.oval(x + (r() - 0.5) * 0.6, 2.32 + r() * 0.34, 0.07, 0.035, pick(['#3c7a38', '#2c6430', '#5f9a48'], r()), r() * 3);
    }
  },
  bakery(p, r) {
    for (const x of [0.8, 2, 3.2]) lamp(p, x, 2.4, '#5a4632');
    // Loaves on slanted boards, long bread in baskets, cakes in front
    for (const y of [1.2, 1.68]) {
      p.box(0.15, y - 0.05, 3.7, 0.05, '#a8794a');
      for (let i = 0; i < 9; i++) {
        const x = 0.4 + i * 0.4;
        p.oval(x, y + 0.1, 0.18, 0.1, pick(['#b87333', '#a5612a', '#c98a45', '#8c4f22'], r()));
        for (const k of [-0.07, 0, 0.07]) p.line(x + k - 0.02, y + 0.06, x + k + 0.03, y + 0.16, 0.014, '#ecc98f');
      }
    }
    p.box(0.1, 0.05, 3.8, 0.55, '#6f4b2d');
    p.solid(0.05, 0.58, 3.9, 0.06, '#c49a66');
    for (let i = 0; i < 4; i++) {
      const x = 0.55 + i * 0.96;
      p.oval(x, 0.68, 0.24, 0.04, '#efece4');
      p.solid(x - 0.19, 0.69, 0.38, 0.15, pick(['#f3dfc4', '#6a3a22', '#f0c9cf'], r()));
      for (let k = 0; k < 4; k++) p.ball(x - 0.14 + k * 0.093, 0.87, 0.035, '#b8242a');
    }
    for (let k = 0; k < 7; k++) p.line(3.42 + k * 0.05, 0.62, 3.36 + k * 0.075, 1.12, 0.05, k % 2 ? '#b0702f' : '#c98a45');
  },
  optician(p, r) {
    // Frames on lit shelves, and a mirror
    for (const y of [0.75, 1.2, 1.65, 2.1]) {
      p.box(0.15, y - 0.04, 2.7, 0.04, '#d9dedf');
      for (let i = 0; i < 6; i++) {
        const x = 0.4 + i * 0.44;
        const c = pick(['#1e1e20', '#7a3f22', '#a32a32', '#2a4a6b', '#b08a3a'], r());
        for (const s of [-1, 1]) {
          p.oval(x + s * 0.075, y + 0.1, 0.066, 0.052, c);
          p.oval(x + s * 0.075, y + 0.1, 0.048, 0.036, '#c9dbe2');
        }
        p.line(x - 0.02, y + 0.11, x + 0.02, y + 0.11, 0.016, c);
      }
    }
    p.box(0.1, 0.05, 2.8, 0.55, '#cfd6d6');
    p.box(3.12, 0.6, 0.62, 1.7, '#5b6062');
    p.box(3.17, 0.65, 0.52, 1.6, '#aebfc6');
    p.shape([[3.2, 0.9], [3.5, 2.2], [3.62, 2.2], [3.32, 0.9]], 'rgba(255,255,255,0.35)');
  },
  clothes(p, r) {
    // Three busts in jackets, shirts on a rail, folded things below
    p.line(0.1, 2.55, 3.9, 2.55, 0.03, '#a9a9a4');
    for (const [i, x] of [0.7, 2, 3.3].entries()) {
      const c = ['#27324a', '#6b2f33', '#4b5340'][(i + Math.floor(r() * 3)) % 3];
      p.box(x - 0.02, 0.1, 0.04, 0.8, '#6e655a');
      p.oval(x, 0.1, 0.2, 0.04, '#4d463d');
      p.shape([[x - 0.3, 1.62], [x - 0.1, 1.78], [x + 0.1, 1.78], [x + 0.3, 1.62], [x + 0.25, 1.2], [x + 0.28, 0.82], [x - 0.28, 0.82], [x - 0.25, 1.2]], c);
      p.shape([[x - 0.09, 1.78], [x + 0.09, 1.78], [x, 1.28]], '#ece7dc');
      p.shape([[x - 0.025, 1.7], [x + 0.025, 1.7], [x + 0.03, 1.38], [x, 1.32], [x - 0.03, 1.38]], pick(['#a5302c', '#c79a35', '#2f5d7c'], r()));
      p.oval(x, 1.88, 0.055, 0.1, '#cbb99c');
      p.line(x, 1.24, x, 0.84, 0.012, 'rgba(0,0,0,0.5)');
    }
    for (const x of [1.35, 2.65]) for (let k = 0; k < 4; k++) p.shape([[x - 0.24 + k * 0.13, 2.48], [x - 0.1 + k * 0.13, 2.48], [x - 0.06 + k * 0.13, 1.86], [x - 0.28 + k * 0.13, 1.86]], pick(['#dcd6c8', '#7f95ad', '#b56a55', '#5b6b52', '#2f3338'], r()));
    p.solid(1.05, 0.12, 0.6, 0.5, '#8a6a48');
    p.solid(2.35, 0.12, 0.6, 0.5, '#8a6a48');
    for (const x of [1.1, 2.4]) for (let k = 0; k < 4; k++) p.solid(x, 0.62 + k * 0.075, 0.5, 0.07, pick(['#c9b28a', '#54687e', '#8f3b38', '#e6e0d2'], r()));
  },
  cloth(p, r) {
    // Rolls that stand and lengths that hang
    for (let i = 0; i < 7; i++) {
      const x = 0.12 + i * 0.55;
      const c = pick(['#b0323a', '#1f6f78', '#d39a2c', '#6a3a78', '#2c4f8a', '#e2d7be', '#3f7a48'], r());
      p.box(x, 1.25, 0.48, 1.45, c);
      for (let k = 0; k < 5; k++) p.box(x + 0.04 + k * 0.095, 1.25, 0.03, 1.45, k % 2 ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.16)');
      p.box(x, 1.32, 0.48, 0.05, 'rgba(255,235,180,0.7)');
    }
    p.box(0.1, 0.05, 3.8, 0.35, '#7b5836');
    for (let i = 0; i < 15; i++) {
      const c = pick(['#c4505a', '#3a8f8a', '#e0ab42', '#8a559a', '#4a74b4', '#efe6d2'], r());
      p.solid(0.18 + i * 0.245, 0.4, 0.2, 0.55 + r() * 0.25, c);
    }
  },
};

/** One shop's display into a canvas; `k` pixels a metre, the foot of the window at `y0`. */
export function drawGoods(ctx: CanvasRenderingContext2D, trade: Trade, x0: number, y0: number, k: number, seed: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0 - FRONT_H * k, FRONT_W * k, FRONT_H * k);
  ctx.clip();
  DRAW[trade](new Pen(ctx, x0, y0, k), seeded(seed));
  ctx.restore();
}
