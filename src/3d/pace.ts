/** Longest piece of work in one go while somebody may be touching a menu, in milliseconds. */
const PIECE_MS = 12;
/** Nobody can touch anything behind the full loading screen: fewer breaks, sooner done. */
const HURRY_MS = 60;
let piece = PIECE_MS;
export const hurry = (on: boolean): void => {
  piece = on ? HURRY_MS : PIECE_MS;
};
let since = 0;

const channel = typeof MessageChannel === 'undefined' ? null : new MessageChannel();
const waiting: (() => void)[] = [];
if (channel) {
  channel.port1.onmessage = () => waiting.shift()?.();
  // Tests end although the channel is open
  (channel.port1 as unknown as { unref?: () => void }).unref?.();
}

/** Lets the browser draw and answer touches between two pieces of work. A timer would add idle time every round. */
export function breathe(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (!channel) setTimeout(resolve, 0);
    else {
      waiting.push(resolve);
      channel.port2.postMessage(0);
    }
  }).then(() => {
    since = performance.now();
  });
}

/** For long loops: breathes only when a piece of work is long enough. */
export async function rest(): Promise<void> {
  if (performance.now() - since > piece) await breathe();
}

/** While somebody drives: at most this long at a stretch, and then only after the next picture. */
const SLICE_MS = 3;
let sliceFrom = 0;
/** Before the first picture of the road nobody waits for a smooth one: the same work goes through at full speed. */
let loading = false;
export const beforeDriving = (on: boolean): void => {
  loading = on;
};
export const isBeforeDriving = (): boolean => loading;

export async function slice(): Promise<void> {
  if (loading) return rest();
  if (performance.now() - sliceFrom < SLICE_MS || typeof requestAnimationFrame === 'undefined') return;
  // A page in the background draws nothing and hurries nowhere either
  await new Promise<void>((go) => {
    const wait = setTimeout(go, 200);
    requestAnimationFrame(() => {
      clearTimeout(wait);
      setTimeout(go, 0);
    });
  });
  sliceFrom = performance.now();
}

/** Milliseconds of the longer parts of the start, some of them side by side, for `?fps=1`. */
export const spans: [string, number][] = [];
export async function span<T>(name: string, work: Promise<T>): Promise<T> {
  const from = performance.now();
  try {
    return await work;
  } finally {
    if (loading) spans.push([name, performance.now() - from]);
  }
}

/** What was built since the last picture, for `?fps=1`. */
const built: string[] = [];
/** Does a piece of work and remembers its name when it took long enough to be felt. */
export function timed<T>(name: string, work: () => T): T {
  const from = performance.now();
  const out = work();
  const ms = performance.now() - from;
  if (ms > 1.5 && built.length < 12) built.push(`${name} ${Math.round(ms)}`);
  return out;
}
export const takeBuilt = (): string => built.splice(0).join(', ');

interface LongFrame extends PerformanceEntry {
  styleAndLayoutStart: number;
  scripts?: (PerformanceEntry & { invoker?: string; sourceFunctionName?: string })[];
}

/** What the browser did between two pictures, as far as it tells: work of other scripts, layout of the page. */
export class Between {
  private frames: LongFrame[] = [];
  private heap = 0;
  /** Memory given back since the last look, in MB: then the browser has cleaned up. */
  freed = 0;

  constructor() {
    try {
      new PerformanceObserver((list) => {
        this.frames.push(...(list.getEntries() as LongFrame[]));
        this.frames.splice(0, this.frames.length - 60);
      }).observe({ type: 'long-animation-frame', buffered: false });
    } catch {
      // Not every browser tells
    }
  }

  look(): void {
    const { usedJSHeapSize = 0 } = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory ?? {};
    this.freed = Math.max(0, this.heap - usedJSHeapSize) / 2 ** 20;
    this.heap = usedJSHeapSize;
  }

  /** The largest things between two moments; the game's own pictures are left out. */
  during(from: number, to: number): string {
    const sums = new Map<string, number>();
    const add = (name: string, a: number, b: number) => {
      const ms = Math.min(b, to) - Math.max(a, from);
      if (ms > 3) sums.set(name, (sums.get(name) ?? 0) + ms);
    };
    for (const f of this.frames) {
      const end = f.startTime + f.duration;
      if (end < from || f.startTime > to) continue;
      if (f.styleAndLayoutStart) add('layout', f.styleAndLayoutStart, end);
      for (const s of f.scripts ?? []) if (!/requestAnimationFrame|FrameRequestCallback/.test(s.invoker ?? '')) add((s.sourceFunctionName || s.invoker || 'script').slice(0, 18), s.startTime, s.startTime + s.duration);
    }
    return [...sums].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([name, ms]) => `${name} ${Math.round(ms)}`).join(', ');
  }
}

/** Finds things near a place in a list that keeps growing, without looking at all of them. */
export class Nearby<T> {
  private cells = new Map<number, T[]>();
  private taken = 0;

  constructor(
    private list: readonly T[],
    private at: (item: T) => { x: number; z: number },
    private cell = 8
  ) {}

  private key(cx: number, cz: number): number {
    return (cx + 5000) * 10000 + cz + 5000;
  }

  /** `test` gets everything within `reach` of the place in both directions, and a little more. */
  some(x: number, z: number, reach: number, test: (item: T) => boolean): boolean {
    for (; this.taken < this.list.length; this.taken++) {
      const item = this.list[this.taken];
      const p = this.at(item);
      const key = this.key(Math.floor(p.x / this.cell), Math.floor(p.z / this.cell));
      const cell = this.cells.get(key);
      if (cell) cell.push(item);
      else this.cells.set(key, [item]);
    }
    const [x0, x1, z0, z1] = [x - reach, x + reach, z - reach, z + reach].map((v) => Math.floor(v / this.cell));
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const cell = this.cells.get(this.key(cx, cz));
        if (cell?.some(test)) return true;
      }
    }
    return false;
  }
}
