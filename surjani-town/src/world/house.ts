import { random } from '../core/random.ts';
import { dye, L, type Colour } from './layers.ts';
import type { Palette } from './kit.ts';
import { inBazaar, readPlot, type Plot, type SectorPack } from './pack.ts';

export const STOREY = 3.15;
export const SHOP_STOREY = 3.55;
export const PARAPET = 0.9;

export type Kind = 'house' | 'shops' | 'flats' | 'shed';
export type Upper = 'windows' | 'gallery' | 'raw';
export interface Opening { part: string; x: number; w: number; h: number; y: number }

/** Everything that is decided about a house by its seed. Drawing and collision both read this. */
export interface House {
  plot: Plot; kind: Kind; floors: number; plinth: number; ground: number; height: number;
  /** How far the upper floors stand over the street front; the ledge lies beneath */
  over: number;
  front: number; colour: string; palette: Palette; side: number; sideColour: Colour;
  upper: Upper; window: string; rail: string; openings: Opening[]; steps: { x: number; n: number; deep: number; ramp: boolean; w: number }[];
  bands: boolean; sign: number; roof: { hut: number; tank: string | null; solar: boolean; washing: boolean; dish: boolean; rods: boolean }; seed: number;
}

const WALLS = ['#e9dfc6', '#ece8dd', '#e6c9a8', '#dba9a0', '#a9c6d3', '#b4cfb9', '#d9c39a', '#efe9da', '#cdb7a0', '#c9d0cf', '#e2b8a8', '#d8d3c2'];
const TRIMS = ['#7d2a28', '#e8e2d2', '#5b3a2c', '#35586e', '#7a6a58', '#9a3b34', '#3f6b58', '#c8bfae'];
const GATES = ['#6e1f22', '#7c2622', '#4a2a1f', '#26282a', '#a8772c', '#2f5f86', '#8fb4c9', '#8a3a24', '#39604c', '#5c5f61', '#c4beb0'];
const TILES = ['#c79a8c', '#a9826a', '#b7a488', '#7f8b96', '#c4ab7f', '#9a6a4e'];

export const pick = <T,>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length)];

function plan(plot: Plot, seed: number, busy: boolean): House {
  const r = random(seed);
  const area = plot.w * plot.d;
  const shops = busy && plot.rank >= 2 ? 1 : plot.rank >= 3 ? 0.82 : plot.rank === 2 ? 0.55 : plot.rank === 1 ? 0.05 : 0;
  const s = r();
  r();
  const kind: Kind = plot.big && plot.floors > 2 ? 'flats' : area < 26 || plot.w < 3.9 || plot.d < 4 ? 'shed' : s < shops ? 'shops' : 'house';
  const raw = r() < (kind === 'flats' ? 0.04 : 0.13);
  const floors = kind === 'shed' ? 1 : plot.floors;
  const plinth = kind === 'shed' ? 0.12 : kind === 'shops' || kind === 'flats' ? 0.3 : 0.3 + Math.floor(r() * 3) * 0.15;
  const ground = kind === 'shops' || kind === 'flats' ? SHOP_STOREY : STOREY;
  const over = kind === 'shed' || floors === 1 ? (r() < 0.4 && kind !== 'shed' ? 0.7 : 0) : plot.d > 8 && r() < 0.72 ? 0.9 : 0;
  const f = r();
  const front = kind === 'shed' ? (r() < 0.6 ? L.BLOCK : L.CEMENT) : raw ? L.BLOCK : kind === 'flats' ? L.PLASTER : f < 0.24 ? L.GROOVE : f < 0.34 ? L.STONE : f < 0.46 ? L.TILE : f < 0.58 ? L.STRIP : f < 0.94 ? L.PLASTER : L.CEMENT;
  const colour = front === L.BLOCK || front === L.CEMENT || front === L.STONE ? '#ffffff' : front === L.TILE || front === L.STRIP ? pick(r, TILES) : kind === 'flats' ? pick(r, ['#e4cf97', '#e0b9a3', '#e5dcc4']) : pick(r, WALLS);
  const trim = raw ? '#b7b0a2' : pick(r, TRIMS);
  const palette: Palette = [dye(front === L.STONE || front === L.TILE || front === L.STRIP ? pick(r, WALLS) : colour), dye(trim), dye(pick(r, GATES)), dye(pick(r, ['#2a2b2d', '#e4ded0', '#5a2a26', '#3b3d3f']))];
  const st = r();
  const side = kind === 'shed' ? front : st < 0.5 ? L.BLOCK : st < 0.68 ? L.CEMENT : L.PLASTER;
  const upper: Upper = raw ? 'raw' : r() < 0.42 && plot.d > 7 && kind !== 'flats' ? 'gallery' : 'windows';

  // The street front: openings side by side, the rest shared out between them
  const openings: Opening[] = [];
  const w = plot.w;
  if (kind === 'shops' || kind === 'flats') {
    const n = Math.max(1, Math.floor((w - 0.3) / 2.75));
    const kinds = ['shop_store', 'shop_store', 'shop_tyres', 'shop_cloth', 'shop_kitchen', 'shop_shut', ...(busy ? ['shop_store', 'shop_cloth'] : ['shop_shut', 'shop_shut'])];
    for (let i = 0; i < n; i++) openings.push({ part: kind === 'flats' && i === n >> 1 && n > 2 ? 'door_b' : pick(r, kinds), x: 0, w: 2.4, h: 2.5, y: 0 });
    for (const o of openings) if (o.part === 'door_b') { o.w = 1; o.h = 2.1; }
  } else if (kind === 'shed') openings.push({ part: pick(r, ['door_a', 'door_b']), x: 0, w: 1, h: 2.1, y: 0 });
  else {
    const gate: Opening = { part: pick(r, ['gate_a', 'gate_b', 'gate_c', 'gate_d', 'gate_e']), x: 0, w: 2.6, h: 2.35, y: 0 };
    const door: Opening = { part: pick(r, ['door_a', 'door_b']), x: 0, w: 1, h: 2.1, y: 0 };
    const win: Opening = { part: raw ? 'window_hole' : pick(r, ['window_a', 'window_b', 'window_d']), x: 0, w: 1.3, h: 1.2, y: 1.0 };
    if (w >= 6.2) openings.push(gate, ...(r() < 0.5 ? [door] : []), win);
    else if (w >= 4.7) openings.push(...(r() < 0.6 ? [gate, door] : [door, win]));
    else openings.push(r() < 0.5 ? gate : door);
    let used = openings.reduce((a, o) => a + o.w, 0);
    while (used + 0.3 * (openings.length + 1) > w && openings.length > 1) used -= openings.pop()!.w;
    if (r() < 0.5) openings.reverse();
  }
  const gap = (w - openings.reduce((a, o) => a + o.w, 0)) / (openings.length + 1);
  let x = -w / 2;
  for (const o of openings) { x += gap + o.w / 2; o.x = x; x += o.w / 2; }

  // Stairs before every door, as deep as the street allows
  const steps: House['steps'] = [];
  if (kind !== 'shed') {
    const n = Math.max(1, Math.round(plinth / 0.16) - 1), deep = 0.28 * n;
    if (plot.apron > deep + 0.15 || over) {
      if (kind === 'shops' || kind === 'flats') steps.push({ x: 0, n: 1, deep: 0.28, ramp: false, w: w - 0.3 });
      else for (const o of openings) if (!o.part.startsWith('window')) steps.push({ x: o.x, n, deep: Math.max(deep, o.w > 2 ? 0.9 : 0), ramp: o.w > 2, w: o.w > 2 ? 2.3 : 1.25 });
    }
  }
  const room = area > 45 && plot.d > 6.5;
  const hut = kind !== 'shed' && room && r() < 0.55 ? (r() < 0.5 ? -1 : 1) : 0;
  return {
    plot, kind, floors, plinth, ground, height: plinth + ground + (floors - 1) * STOREY, over, front, colour, palette, side,
    sideColour: side === L.PLASTER ? palette[0] : dye('#ffffff'), upper, window: raw ? 'window_hole' : pick(r, ['window_a', 'window_b', 'window_c', 'window_d']), rail: pick(r, ['rail_a', 'rail_b', 'rail_c', 'rail_d', 'rail_d']),
    openings, steps, bands: r() < 0.75, sign: Math.floor(r() * 12), seed,
    roof: { hut, tank: kind === 'shed' ? null : r() < 0.6 ? 'tank_blue' : r() < 0.5 ? 'tank_cement' : null, solar: room && r() < 0.24, washing: room && r() < 0.3, dish: r() < 0.16, rods: kind !== 'flats' && kind !== 'shed' && (raw || r() < 0.22) },
  };
}

/** Plans every house; a house that would look like one near it is thrown anew. */
export function planTown(pack: SectorPack): House[] {
  const cells = new Map<string, House[]>();
  return pack.plots.map((row, n) => {
    const plot = readPlot(row), i = Math.floor(plot.x / 20), j = Math.floor(plot.z / 20);
    const near: House[] = [], busy = inBazaar(pack, plot.x, plot.z);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) near.push(...(cells.get(`${i + a},${j + b}`) ?? []));
    let h = plan(plot, plot.seed, busy);
    for (let k = 1; k < 8 && near.some((n) => Math.hypot(n.plot.x - plot.x, n.plot.z - plot.z) < 20 && twins(n, h)); k++) h = plan(plot, (plot.seed + k * 7919) >>> 0, busy);
    const by = pack.paint?.[n];
    if (by) h = { ...h, front: by.front, colour: by.wall, palette: [dye(by.wall), dye(by.trim), dye(by.gate), h.palette[3]], sideColour: h.side === L.PLASTER ? dye(by.wall) : h.sideColour };
    const key = `${i},${j}`;
    if (cells.has(key)) cells.get(key)!.push(h); else cells.set(key, [h]);
    return h;
  });
}

export const twins = (a: House, b: House): boolean =>
  a.kind !== 'shed' && b.kind !== 'shed' && a.front === b.front && a.colour === b.colour && (a.front !== L.BLOCK || (a.floors === b.floors && a.openings[0].part === b.openings[0].part));
