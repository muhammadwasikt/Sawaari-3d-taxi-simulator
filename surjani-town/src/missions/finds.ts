import type { House } from '../world/house.ts';
import { insidePolygon, type SectorPack } from '../world/pack.ts';
import type { Streets } from '../world/streets.ts';
import type { Spot } from './route.ts';

/** A place worth having seen. `near`: how close one has to come */
export interface Find extends Spot { id: string; name: string; says: string; near: number }

const ROADS: [name: string, id: string, says: string][] = [
  ['Shahrah-e-Usman', 'usman', 'The wide road in the south. Buses, dust, and somebody selling corn.'],
  ['Al-Amna Avenue', 'amna', 'In the west, where the wind comes from first.'],
  ['4k Chowrangi', 'chowrangi', 'Everybody here says: from the roundabout, then ask again.'],
  ['Khwaja Shamsuudin Azeemi Road', 'azeemi', 'A long name for a long road.'],
  ['Khawaja Ajmer Nagri Road', 'ajmer', 'The other end of the sector. Few come here on foot.'],
];

/** Ten places of the sector, taken from the map and from what stands in it. No list says where they are; that is the game. */
export function findPlaces(pack: SectorPack, houses: House[], streets: Streets): Find[] {
  const out: Find[] = [], inside = (s: Spot) => insidePolygon(pack.play, s.x, s.z), from = { x: pack.start[0], z: pack.start[1] };
  for (const [name, id, says] of ROADS) {
    const list = pack.roads.filter((r) => r.in && pack.names[r.n] === name).map((r) => { const k = (r.p.length >> 2) * 2; return { x: r.p[k], z: r.p[k + 1] }; }).filter(inside);
    if (list.length) out.push({ id, name, says, near: 13, ...list[list.length >> 1] });
  }
  const add = (id: string, name: string, says: string, near: number, s: Spot | undefined) => { if (s) out.push({ id, name, says, near, x: s.x, z: s.z }); };
  const far = (s: Spot) => Math.hypot(s.x - from.x, s.z - from.z), room = (s: Spot) => Math.min(...houses.map((h) => Math.hypot(h.plot.x - s.x, h.plot.z - s.z)));
  add('pylon', 'The humming giants', 'High voltage for half of Karachi. One looks up and walks on.', 16, pack.pylons.map(([x, z]) => ({ x, z })).filter(inside).sort((a, b) => far(a) - far(b))[0]);
  add('neem', 'The big neem', 'Shade for six, and for one who sleeps.', 7, streets.items.filter((i) => i.part.startsWith('neem') && far(i) > 120 && inside(i)).sort((a, b) => b.s - a.s)[0]);
  add('flats', 'The tall flats', 'From the top one sees the hills, says the watchman. He has never been up.', 24, houses.filter((h) => h.kind === 'flats' && h.plot.inside && far(h.plot) > 100).map((h) => h.plot).sort((a, b) => b.floors - a.floors || far(a) - far(b))[0]);
  const strip = pack.strips.filter((s) => s.sunk && !s.main).map((s) => { const k = (s.p.length >> 2) * 2; return { x: s.p[k], z: s.p[k + 1], w: s.w }; }).filter((s) => inside(s) && far(s) > 120).sort((a, b) => b.w - a.w)[0];
  add('strip', 'The green ditch', 'After rain a river, before rain a pasture. Rani knows it well.', 12, strip);
  // The widest open ground that is closed in by houses: the middle of the biggest gap
  let ground: Spot | undefined, best = 0;
  const [x0, z0, x1, z1] = pack.bounds;
  for (let x = x0; x < x1; x += 34) for (let z = z0; z < z1; z += 34) {
    const s = { x, z };
    if (!inside(s) || far(s) < 100 || pack.roads.some((r) => r.k !== 'residential' && r.p.some((v, i) => i % 2 === 0 && Math.hypot(v - x, r.p[i + 1] - z) < 60))) continue;
    const d = room(s);
    if (d > best) { best = d; ground = s; }
  }
  add('ground', 'The open ground', 'Cricket at five, kites on Friday, goats at any time. No wires.', 32, ground);
  return out;
}
