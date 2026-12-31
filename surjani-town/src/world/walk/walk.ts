import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Physics } from '../../core/physics.ts';
import { RUN, Walker } from '../../player/walker.ts';
import { insidePolygon, type SectorPack } from '../pack.ts';

const pack = JSON.parse(fs.readFileSync(new URL('../../../public/packs/s01.json', import.meta.url), 'utf8')) as SectorPack;
await Physics.load();

/** Walks a share of the streets; the shares run beside each other as files of their own. */
export const walkStreets = (part: number, parts: number) => test(`every street can be walked, part ${part + 1} of ${parts}`, () => {
  const physics = new Physics(pack);
  const w = new Walker(physics, 0, 0);
  const stuck: string[] = [];
  let metres = 0;
  for (const [i, road] of pack.roads.entries()) {
    if (!road.in || i % parts !== part) continue;
    const p = road.p;
    if (!insidePolygon(pack.play, p[0], p[1]) || !insidePolygon(pack.play, p.at(-2)!, p.at(-1)!)) continue; // goes out over the edge
    w.place(p[0], 0.1, p[1]);
    for (let i = 2; i < p.length; i += 2) {
      const [tx, tz] = [p[i], p[i + 1]];
      const way = Math.hypot(tx - w.now.x, tz - w.now.z);
      metres += way;
      let steps = Math.ceil((way / RUN) * 60 * 1.6) + 90;
      while (steps-- > 0) {
        const dx = tx - w.now.x, dz = tz - w.now.z, d = Math.hypot(dx, dz);
        if (d < 0.6) break;
        w.step(1 / 60, (dx / d) * RUN, (dz / d) * RUN);
        physics.step();
      }
      if (steps < 0) { stuck.push(`${tx},${tz}`); break; }
    }
    if (Math.abs(w.now.y - physics.heights.at(w.now.x, w.now.z)) > 0.15) stuck.push(`height ${w.now.y} at ${w.now.x},${w.now.z}`);
  }
  console.log(`walked ${(metres / 1000).toFixed(1)} km`);
  assert.deepEqual(stuck, []);
  assert.ok(metres > 20000 / parts);
});

