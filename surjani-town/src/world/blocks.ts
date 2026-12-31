import { buildHouse } from './facade.ts';
import { planTown, type House } from './house.ts';
import type { Kit } from './kit.ts';
import { dye, L } from './layers.ts';
import type { SectorPack } from './pack.ts';
import { frame, Sink, type MeshData } from './sink.ts';
import { planStreets, type Item, type Streets, type Wire } from './streets.ts';

export const CHUNK = 48;
export interface Chunk { x: number; z: number; houses: House[]; items: Item[]; wires: Wire[]; walls: number[][] }

/** The whole sector planned and dealt out into squares. The same in the worker and beside it. */
export function dealOut(pack: SectorPack): { chunks: Chunk[]; houses: House[]; streets: Streets } {
  const houses = planTown(pack), streets = planStreets(pack, houses), cells = new Map<string, Chunk>();
  const at = (x: number, z: number) => {
    const i = Math.floor(x / CHUNK), j = Math.floor(z / CHUNK), k = `${i},${j}`;
    let c = cells.get(k);
    if (!c) cells.set(k, (c = { x: (i + 0.5) * CHUNK, z: (j + 0.5) * CHUNK, houses: [], items: [], wires: [], walls: [] }));
    return c;
  };
  for (const h of houses) at(h.plot.x, h.plot.z).houses.push(h);
  for (const i of streets.items) if (i.part) at(i.x, i.z).items.push(i);
  for (const w of streets.wires) at((w.a[0] + w.b[0]) / 2, (w.a[2] + w.b[2]) / 2).wires.push(w);
  for (const [x0, z0, x1, z1] of pack.walls) {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 24);
    for (let i = 0; i < n; i++) {
      const p = [x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, x0 + ((x1 - x0) * (i + 1)) / n, z0 + ((z1 - z0) * (i + 1)) / n];
      at((p[0] + p[2]) / 2, (p[1] + p[3]) / 2).walls.push(p);
    }
  }
  return { chunks: [...cells.values()], houses, streets };
}

const BLOCK = { layer: L.BLOCK, colour: dye('#ffffff') }, CAP = { layer: L.CEMENT, colour: dye('#d2cbbd') }, WIRE = { layer: L.PLAIN, colour: dye('#1c1c1e') };
/** What still shows from beyond the near circle */
const TALL = /^(neem|keekar|almond|cono|pylon|pole|lamp|transformer)/;

export function buildChunk(c: Chunk, lod: 0 | 1 | 2, kit: Kit): MeshData {
  const s = new Sink(kit);
  for (const h of c.houses) buildHouse(s, h, lod);
  for (const i of c.items) {
    if (lod === 2 && !TALL.test(i.part)) continue;
    const g = 0.86 + i.tint * 0.14;
    s.part(i.part + (lod ? '_1' : ''), frame(i.x, i.z, i.face, i.y), 0, 0, 0, [[g, g, g], [g, g, g], [g, g, g], [g, g, g]], { sx: i.s, sy: i.s, sz: i.s });
  }
  if (lod < 2) for (const w of c.wires) s.wire(w.a, w.b, w.sag, lod ? w.thick * 1.6 : w.thick, lod ? 3 : 7, WIRE);
  for (const [x0, z0, x1, z1] of c.walls) {
    const l = Math.hypot(x1 - x0, z1 - z0) / 2, f = frame((x0 + x1) / 2, (z0 + z1) / 2, Math.atan2(x1 - x0, -(z1 - z0)));
    s.box(f, -l, l, 0, 2.2, -0.1, 0.1, BLOCK, 'btlr', 0.65);
    s.box(f, -l, l, 2.2, 2.3, -0.13, 0.13, CAP, 'blr');
  }
  return s.done();
}
