import type { Colour } from './layers.ts';

export interface KitPart { pos: Float32Array; uv: Float32Array; nor: Int8Array; col: Uint8Array; kind: Uint8Array; idx: Uint16Array; solid: number; box: number[] }
export type Kit = Record<string, KitPart>;
/** Colours for the slots wall, trim, gate, bar */
export type Palette = readonly [Colour, Colour, Colour, Colour];

type Table = Record<string, { v: number; at: number; i: number; solid: number; leaf: number; box: number[] }>;

export function readKit(table: Table, blob: ArrayBuffer): Kit {
  const kit: Kit = {};
  for (const [name, { v, at, i, solid, leaf, box }] of Object.entries(table)) {
    let p = at;
    const pos = new Float32Array(blob, p, v * 3); p += v * 12;
    const uv = new Float32Array(blob, p, v * 2); p += v * 8;
    const nor = new Int8Array(blob, p, v * 3); p += v * 3;
    const col = new Uint8Array(blob, p, v * 4); p += v * 4;
    const kind = new Uint8Array(blob, p, v * 2);
    kit[name] = { pos, uv, nor, col, kind, idx: new Uint16Array(blob, i, solid + leaf), solid, box };
  }
  return kit;
}
