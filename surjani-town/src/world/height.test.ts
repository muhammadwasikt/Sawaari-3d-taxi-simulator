import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Physics } from '../core/physics.ts';
import { Walker } from '../player/walker.ts';
import { Heights } from './height.ts';
import type { SectorPack } from './pack.ts';

const pack = JSON.parse(fs.readFileSync(new URL('../../public/packs/s01.json', import.meta.url), 'utf8')) as SectorPack;
await Physics.load();

test('drawn ground and trodden ground are the same', () => {
  const heights = new Heights(pack);
  const v = pack.ground.v;
  for (let i = 0; i < v.length; i += 3) assert.ok(Math.abs(heights.at(v[i], v[i + 1]) - v[i + 2]) < 0.12, `${v[i]},${v[i + 1]}`);
});

test('a body dropped into a strip rests on its bottom', () => {
  const physics = new Physics(pack);
  const w = new Walker(physics, 0, 0);
  let tried = 0;
  for (const s of pack.strips.filter((s) => s.sunk && s.w > 3)) {
    // middle between the two nearest points is no safe choice in bent strips: search a grid
    const x0 = Math.min(...s.p.filter((_, i) => !(i % 2))), z0 = Math.min(...s.p.filter((_, i) => i % 2));
    for (let i = 0; i < 400; i++) {
      const x = x0 + (i % 20) * 1.3, z = z0 + Math.floor(i / 20) * 1.3;
      if (physics.heights.at(x, z) > -0.17) continue;
      w.place(x, 0.4, z);
      for (let k = 0; k < 60; k++) { w.step(1 / 60, 0, 0); physics.step(); }
      assert.ok(Math.abs(w.now.y - physics.heights.at(w.now.x, w.now.z)) < 0.12, `${x},${z}: ${w.now.y}`);
      tried++;
      break;
    }
  }
  assert.ok(tried > 3, `${tried} strips`);
});
