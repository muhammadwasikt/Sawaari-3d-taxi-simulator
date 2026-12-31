/** What tools/pack-sector.py writes. Map y (north) is z in the game; angles count from east to north. */
export interface Road { a: number; b: number; p: number[]; w: number; k: string; o: 0 | 1; n: number; in: 0 | 1 }
export interface Strip { p: number[]; main: 0 | 1; w: number; sunk: 0 | 1 }
/** cx, cy, width, depth, face, rank of the road, apron, free sides (left 1, right 2, back 4), big, inside, seed, floors */
export type PlotRow = [number, number, number, number, number, number, number, number, 0 | 1, 0 | 1, number, number];
export interface SectorPack {
  version: number; sector: number; origin: [number, number]; bounds: [number, number, number, number]; licence: string; sdf: number;
  play: number[]; names: string[]; nodes: number[]; roads: Road[]; strips: Strip[]; ground: { v: number[]; f: number[] };
  plots: PlotRow[]; walls: number[][]; blocks: number[][]; lamps: number[][]; pylons: number[][];
  spots: { x: number; y: number; k: string; n: string | null }[]; start: [number, number, number];
  /** x, z, radius: stretches of the main streets where the market is at its thickest. Chosen, not known */
  bazaars: [number, number, number][];
  /** Only in the sample: number of a house -> its front, wall and gate, chosen by hand after photographs of such lanes */
  paint?: Record<number, { front: number; wall: string; trim: string; gate: string }>;
}

export interface Plot { x: number; z: number; w: number; d: number; face: number; rank: number; apron: number; free: number; big: boolean; inside: boolean; seed: number; floors: number }

export const readPlot = (r: PlotRow): Plot => ({
  x: r[0], z: r[1], w: r[2], d: r[3], face: r[4], rank: r[5], apron: r[6], free: r[7], big: !!r[8], inside: !!r[9], seed: r[10], floors: r[11],
});

export const inBazaar = (p: SectorPack, x: number, z: number): boolean => p.bazaars.some(([a, b, r]) => Math.hypot(a - x, b - z) < r);

export function insidePolygon(p: number[], x: number, y: number): boolean {
  let odd = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) odd = !odd;
  }
  return odd;
}

export async function fetchWithProgress(url: string, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for (const reader = res.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
    onBytes(value.length);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  // The build packs the .bin files, because hosts send them as they are
  if (all[0] === 0x1f && all[1] === 0x8b) return new Response(new Blob([all]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return all.buffer;
}
