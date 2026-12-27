import { EYE_M, PIECE_M, PLACE_M } from './insightRules.mjs';

interface SeenFile {
  from: number;
  side: number;
  places: Record<string, string>;
}

/**
 * Which pieces of the city can be seen from a place on the streets at all; most of them stand behind the first row of
 * houses. Worked out beforehand by scripts/build-insight.mjs. Where it is not known everything is drawn.
 */
export class Insight {
  private known = new Map<string, Uint8Array>();

  constructor(private file: SeenFile) {}

  static async load(address: string): Promise<Insight | null> {
    try {
      const answer = await fetch(address);
      return answer.ok ? new Insight((await answer.json()) as SeenFile) : null;
    } catch {
      return null;
    }
  }

  pieceAt(x: number, z: number): number {
    const { from, side } = this.file;
    return (Math.floor(x / PIECE_M) - from) * side + Math.floor(z / PIECE_M) - from;
  }

  /** One byte for each piece, 1 for those that can be seen; null: not known, or the camera is higher than one ever drives. */
  seenFrom(x: number, y: number, z: number): Uint8Array | null {
    if (y >= EYE_M) return null;
    const key = `${Math.floor(x / PLACE_M)},${Math.floor(z / PLACE_M)}`;
    const old = this.known.get(key);
    if (old) return old;
    const text = this.file.places[key];
    if (!text) return null;
    const bits = atob(text);
    const seen = new Uint8Array(this.file.side ** 2);
    for (let i = 0; i < seen.length; i++) seen[i] = (bits.charCodeAt(i >> 3) >> (i & 7)) & 1;
    this.known.set(key, seen);
    return seen;
  }
}
