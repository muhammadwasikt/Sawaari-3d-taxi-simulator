import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Physics } from '../core/physics.ts';
import { WALK, RUN, Walker } from '../player/walker.ts';
import { insidePolygon, readPlot, type SectorPack } from './pack.ts';

const pack = JSON.parse(fs.readFileSync(new URL('../../public/packs/s01.json', import.meta.url), 'utf8')) as SectorPack;
await Physics.load();

let world: Physics;
const start = () => (world = new Physics(pack));
const go = (w: Walker, dx: number, dz: number) => { w.step(1 / 60, dx, dz); world.step(); };

test('no house stands on a road or in another house', () => {
  const near = (x: number, z: number) => pack.plots.map(readPlot).filter((p) => Math.hypot(p.x - x, p.z - z) < 25);
  let samples = 0;
  for (const road of pack.roads) {
    if (!road.in) continue;
    for (let i = 0; i + 3 < road.p.length; i += 2) {
      const [x0, y0, x1, y1] = road.p.slice(i, i + 4);
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      samples++;
      for (const h of near(mx, my)) {
        const dx = mx - h.x, dz = my - h.z, c = Math.cos(h.face), s = Math.sin(h.face);
        const u = Math.abs(dx * c + dz * s) - h.d / 2, v = Math.abs(dz * c - dx * s) - h.w / 2;
        assert.ok(Math.max(u, v) > road.w / 2 - 0.3, `house ${h.x},${h.z} on road at ${mx},${my}`);
      }
    }
  }
  assert.ok(samples > 500);
});

test('the edge of the sector is closed all round', () => {
  const physics = start();
  const w = new Walker(physics, 0, 0);
  const out: string[] = [];
  for (const road of pack.roads) {
    const p = road.p, a = [p[0], p[1]], b = [p.at(-2)!, p.at(-1)!];
    const ia = insidePolygon(pack.play, a[0], a[1]), ib = insidePolygon(pack.play, b[0], b[1]);
    if (ia === ib) continue;
    const [from, to] = ia ? [a, b] : [b, a];
    w.place(from[0], 0.1, from[1]);
    const dx = to[0] - from[0], dz = to[1] - from[1], d = Math.hypot(dx, dz);
    for (let i = 0; i < Math.min(1500, (d / RUN) * 60 + 60); i++) go(w, (dx / d) * RUN, (dz / d) * RUN);
    if (!insidePolygon(pack.play, w.now.x, w.now.z)) out.push(`${w.now.x.toFixed(0)},${w.now.z.toFixed(0)}`);
  }
  assert.deepEqual(out, []);
});

test('jumping lands again, walking keeps its speed', () => {
  const w = new Walker(start(), pack.start[0], pack.start[1]);
  for (let i = 0; i < 30; i++) go(w, 0, 0);
  assert.ok(w.grounded);
  w.jump();
  let top = 0;
  for (let i = 0; i < 90; i++) { go(w, 0, 0); top = Math.max(top, w.now.y); }
  assert.ok(top > 0.6 && top < 1.1, `jump ${top}`);
  assert.ok(w.grounded);
  for (let i = 0; i < 60; i++) go(w, -WALK, 0);
  assert.ok(Math.abs(w.speed - WALK) < 0.1, `speed ${w.speed}`);
});
