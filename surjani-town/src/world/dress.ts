import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { random } from '../core/random.ts';
import type { House } from './house.ts';
import type { Kit } from './kit.ts';
import { dye, L } from './layers.ts';
import type { SectorPack } from './pack.ts';
import { frame, Sink, type Paint } from './sink.ts';

/** What makes a lane look lived in. Still only for the lane of the sample; each of these can become a rule for all houses. */
export const SAMPLE_PAINT: NonNullable<SectorPack['paint']> = {
  8412: { front: L.PLASTER, wall: '#3f9f9c', trim: '#efe7d6', gate: '#7b2a20' },
  4414: { front: L.GROOVE, wall: '#ecdfc2', trim: '#8a3a22', gate: '#6a2c1c' },
  4413: { front: L.PLASTER, wall: '#d97f3c', trim: '#f0e6d2', gate: '#3b2a22' },
  7135: { front: L.PLASTER, wall: '#8fc6c9', trim: '#20506e', gate: '#24465e' },
  6418: { front: L.TILE, wall: '#56626f', trim: '#e9e2d2', gate: '#2a2c30' },
  7477: { front: L.GROOVE, wall: '#e8c56a', trim: '#7a3b22', gate: '#74301f' },
  8078: { front: L.GROOVE, wall: '#e9e4d6', trim: '#2f6f8c', gate: '#2f5f86' },
  6702: { front: L.PLASTER, wall: '#d9948b', trim: '#f0e8da', gate: '#2f6a62' },
  6854: { front: L.STRIP, wall: '#a9614a', trim: '#efe6d4', gate: '#5b241c' },
};
const FINNED = new Set([8412, 4414, 4413, 7477, 6418]);

const paint = (layer: number, hex: string): Paint => ({ layer, colour: dye(hex) });
const BRASS = paint(L.PAINT, '#b98d3a'), STEEL = paint(L.PAINT, '#b9bfc3'), GREY = paint(L.TILE, '#8d9196'), DARKTILE = paint(L.TILE, '#5a4038'), WIRE = paint(L.PLAIN, '#17171a'), CEMENT = paint(L.CEMENT, '#d2cbbd');
const POTS = ['#a8502e', '#e8e2d4', '#2f6fa8', '#7d8a3a', '#a8502e'].map((c) => paint(L.PLAIN, c)), SCRAPS = ['#e9e6df', '#c43b3b', '#2f62b0', '#e2b838', '#4b8f55', '#d8d2c4', '#8d8478'].map((c) => paint(L.PLAIN, c));
const LIGHT: [number, number, number] = [1, 1, 1], WHITE = [LIGHT, LIGHT, LIGHT, LIGHT] as const;

export function dressLane(scene: Scene, kit: Kit, houses: House[], skin: MultiMaterial, spot: (along: number, right: number) => { x: number; z: number }, high: (x: number, z: number) => number): Mesh {
  const s = new Sink(kit), r = random(4711);
  const plant = (f: ReturnType<typeof frame>, x: number, y: number, z: number, big: number) => {
    const w = 0.13 + 0.05 * r() + big * 0.05, h = 0.22 + 0.1 * r(), p = POTS[Math.floor(r() * POTS.length)];
    s.box(f, x - w, x + w, y, y + h, z - w, z + w, p, 'b', 0.6); s.box(f, x - w - 0.02, x + w + 0.02, y + h - 0.05, y + h + 0.012, z - w - 0.02, z + w + 0.02, p, 'b');
    s.part(r() < 0.65 ? 'bush_a' : 'almond_a', f, x, y + h - 0.04, z, WHITE, { sx: 0.32 + big * 0.2, sy: 0.38 + big * 0.24, sz: 0.32 + big * 0.2, turn: r() * 6 });
  };
  for (const n of Object.keys(SAMPLE_PAINT).map(Number)) {
    const h = houses[n], { plot, over } = h, w = plot.w / 2 - 0.01, z0 = -over, g0 = h.plinth, g1 = g0 + h.ground, crown = h.height + 0.9;
    const f = frame(plot.x + (Math.cos(plot.face) * plot.d) / 2, plot.z + (Math.sin(plot.face) * plot.d) / 2, plot.face), trim: Paint = { layer: L.PLASTER, colour: h.palette[1] };
    f.y = 0;
    if (FINNED.has(n)) { // upright fins between the windows, slabs over and under them
      const k = Math.max(2, Math.floor((2 * w) / 2.6));
      for (let i = 0; i <= k; i++) { const x = -w + 0.07 + ((2 * w - 0.14) * i) / k; s.box(f, x - 0.06, x + 0.06, g1 + 0.02, crown + 0.12, 0, 0.42, trim, 'f', 0.85); }
      for (let q = 1; q <= h.floors; q++) s.box(f, -w, w, g1 + (q - 1) * 3.15 - 0.05, g1 + (q - 1) * 3.15 + 0.06, 0, 0.5, trim, 'f');
      s.box(f, -w, w, crown + 0.06, crown + 0.18, -0.12, 0.5, trim, 'f');
    }
    // tiles between the doors, darker than the wall
    const doors = [...h.openings].sort((a, b) => a.x - b.x), edges = [-w, ...doors.flatMap((o) => [o.x - o.w / 2 - 0.09, o.x + o.w / 2 + 0.09]), w];
    for (let i = 0; i < edges.length; i += 2) if (edges[i + 1] - edges[i] > 0.16) s.box(f, edges[i], edges[i + 1], g0, n % 2 ? g1 - 0.12 : g0 + 1.05, z0, z0 + 0.025, n % 2 ? DARKTILE : GREY, 'f', 0.75);
    for (const o of h.openings) if (o.part.startsWith('gate')) { // a gate in two metals
      const m = n % 3 ? BRASS : STEEL;
      for (let k = 0; k < 6; k++) { const y = g0 + 0.32 + k * 0.36; for (const e of [-1, 1]) s.box(f, Math.min(e * 0.09, e * (o.w / 2 - 0.12)) + o.x, Math.max(e * 0.09, e * (o.w / 2 - 0.12)) + o.x, y, y + 0.045, z0 - 0.02, z0 + 0.045, m, 'f'); }
    }
    for (const t of h.steps) {
      if (!t.ramp) { for (let k = 0; k < t.n; k++) { const y = (g0 * (t.n - k)) / (t.n + 1); s.box(f, t.x - t.w / 2 - 0.015, t.x + t.w / 2 + 0.015, y - 0.03, y + 0.012, (t.deep * k) / t.n, (t.deep * (k + 1)) / t.n + 0.02, n % 2 ? GREY : CEMENT, 'bf'); } continue; }
      const a = t.x - t.w / 2, b = t.x + t.w / 2, y = g0 - 0.02;
      s.quad(f, [a, 0.012, t.deep + 0.02, b, 0.012, t.deep + 0.02, b, y + 0.012, 0, a, y + 0.012, 0], GREY, [0.85, 0.85, 1, 1]);
      for (let k = 0; k < 4; k++) { const q = (k + 0.5) / 4; s.box(f, t.x - 0.24, t.x + 0.24, 0, y * (1 - q) + 0.085, t.deep * q - 0.115, t.deep * q + 0.115, CEMENT, 'bf', 0.8); }
    }
    // pots where no door is
    for (const o of h.openings) if (o.part.startsWith('window')) for (let k = 0; k < 2 + Math.floor(r() * 2); k++) plant(f, o.x - 0.5 + k * 0.48, over ? g0 : 0, over ? -0.28 : 0.24, r() < 0.3 ? 1 : 0);
  }
  // Cables: from house to house across the lane, and bundles along the fronts
  for (let k = 0; k < 17; k++) {
    const a = -4 + k * 1.9 + r() * 1.2, p = spot(a, -2.1), q = spot(a + (r() - 0.5) * 7, 2.7), y = 4.3 + r() * 4.6;
    s.wire([p.x, y, p.z], [q.x, y + (r() - 0.5) * 1.6, q.z], 0.12 + r() * 0.3, 0.007 + r() * 0.006, 9, WIRE);
  }
  for (const [right, y] of [[-1.35, 3.62], [-1.32, 3.7], [-1.3, 3.55], [2.05, 4.02], [2.08, 3.9]] as const) for (let k = 0; k < 7; k++) {
    const p = spot(-6 + k * 5, right), q = spot(-1 + k * 5, right); s.wire([p.x, y, p.z], [q.x, y, q.z], 0.1 + r() * 0.16, 0.011, 7, WIRE);
  }
  // A broken lump: a box with every corner pushed about, half sunk in what lies round it
  const lump = (x: number, y: number, z: number, big: number, p: Paint) => {
    const f = frame(x, z, r() * 6.3, y), c = [-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [-1, 1].map((k) => [i, j, k].map((v) => v * big * (0.45 + r() * 0.6))))), tilt = r() - 0.5;
    for (const q of c) { q[1] = q[1] * 0.7 + q[0] * tilt; }
    for (const [a, b, d, e] of [[1, 5, 7, 3], [4, 0, 2, 6], [0, 1, 3, 2], [5, 4, 6, 7], [3, 7, 6, 2]]) s.quad(f, [...c[a], ...c[b], ...c[d], ...c[e]], p, [0.6, 0.6, 1, 1]);
  };
  const BRICK = paint(L.CEMENT, '#b8735a'), rubble = (along: number, right: number, wide: number, n: number) => {
    for (let k = 0; k < n; k++) { const a = r() * 6.3, q = Math.sqrt(r()) * wide, { x, z } = spot(along + Math.cos(a) * q * 1.4, right + Math.sin(a) * q), big = 0.02 + r() * r() * 0.10; lump(x, high(x, z) + (1 - q / wide) * wide * 0.38 * r() + big * 0.2, z, big, r() < 0.7 ? CEMENT : BRICK); }
  };
  const lay = (part: string, along: number, right: number, big: number, turn = r() * 6) => { const { x, z } = spot(along, right); s.part(part, frame(x, z, 0, high(x, z)), 0, 0, 0, WHITE, { sx: big, sy: big, sz: big, turn }); };
  rubble(12.9, 2.1, 0.55, 90); rubble(0.6, -1.7, 0.42, 70); lay('heap_trash', 20.6, -1.7, 0.5); lay('heap_sand', 24.5, 2.0, 0.5); lay('blocks', 13.6, -1.75, 0.5, 0.2); lay('crates', 5.0, 2.35, 0.7, 1.5);
  lay('neem_a', 26.6, -1.6, 0.8); lay('neem_b', -7.5, 2.4, 0.7);
  // Wrappers, leaves and chips of brick, most along the walls
  for (let k = 0; k < 230; k++) {
    const side = r() < 0.5 ? -1 : 1, { x, z } = spot(-6 + r() * 33, r() < 0.8 ? (side < 0 ? -1.95 + r() * r() * 1.3 : 2.3 - r() * r() * 1.5) : -1.6 + r() * 3.4), f = frame(x, z, r() * 6.3, high(x, z)), a = 0.015 + r() * r() * 0.075, b = a * (0.5 + r());
    if (k % 3 === 0) lump(x, high(x, z), z, 0.008 + r() * r() * 0.03, r() < 0.7 ? CEMENT : BRICK);
    else { const u = 0.006 + r() * 0.03; s.quad(f, [-a, 0.006, b, a, u, b, a, 0.008, -b, -a, u, -b], SCRAPS[Math.floor(r() * SCRAPS.length)]); }
  }
  const d = s.done(), e = scene.getEngine(), m = new Mesh('dress', scene), n = d.pos.length / 3;
  m.setVerticesBuffer(new VertexBuffer(e, d.pos, VertexBuffer.PositionKind, false));
  m.setVerticesBuffer(new VertexBuffer(e, d.nor, VertexBuffer.NormalKind, false, false, 4, false, 0, 3, VertexBuffer.BYTE, true, true));
  m.setVerticesBuffer(new VertexBuffer(e, d.uv, VertexBuffer.UVKind, false));
  m.setVerticesBuffer(new VertexBuffer(e, d.col, VertexBuffer.ColorKind, false, false, 4, false, 0, 4, VertexBuffer.UNSIGNED_BYTE, true, true));
  m.setIndices(d.idx, n);
  m.hasVertexAlpha = false; m.material = skin; m.subMeshes = [];
  new SubMesh(0, 0, n, 0, d.leaves, m); if (d.idx.length > d.leaves) new SubMesh(1, 0, n, d.leaves, d.idx.length - d.leaves, m);
  m.receiveShadows = m.alwaysSelectAsActiveMesh = true; m.isPickable = false; m.freezeWorldMatrix();
  return m;
}
