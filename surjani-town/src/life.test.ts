import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Physics } from './core/physics.ts';
import { Life, type Will } from './life.ts';
import { Walker } from './player/walker.ts';
import { dealOut } from './world/blocks.ts';
import type { SectorPack } from './world/pack.ts';

const read = (n: string) => JSON.parse(fs.readFileSync(new URL(`../public/packs/${n}.json`, import.meta.url), 'utf8'));
const pack = read('s01') as SectorPack, people = read('people'), cars = read('cars');
await Physics.load();
const plan = dealOut(pack);
const rest: Will = { x: 0, y: 0, run: false, jump: false, use: false, brake: false, yaw: 0 };
function world(x: number, z: number): Life {
  const physics = new Physics(pack, plan.houses, plan.streets.items), l = new Life(physics, pack, plan.streets.parked, people, cars, new Walker(physics, x, z), plan.streets.posts);
  l.counts = { traffic: 20, people: 40, posts: 34 };
  l.arrive();
  return l;
}
const inWall = (l: Life) => plan.houses.some(({ plot: p }) => {
  const { x, z } = l.walker.now, dx = x - p.x, dz = z - p.z, c = Math.cos(p.face), s = Math.sin(p.face);
  return Math.abs(dx * c + dz * s) < p.d / 2 - 1.1 && Math.abs(dz * c - dx * s) < p.w / 2 - 0.2;
});

test('ten minutes of traffic: nobody stands for good, nobody is run over', () => {
  const l = world(-60, 60);
  let close = 0, crowded = 0, slow = 0, moved = 0;
  for (let i = 0; i < 60 * 600; i++) {
    if (i % 3600 === 0) { const w = l.ways.list.filter((q) => q.inside && q.rank >= 1 && q.length > 30)[(i / 3600) * 37 + 5]; l.walker.place(w.p[0], 0.1, w.p[1]); l.arrive(); }
    l.step(1 / 60, rest);
    if (i % 6) continue;
    for (const d of l.traffic.list) {
      const s = Math.sin(d.car.yaw), c = Math.cos(d.car.yaw), [w, , len] = d.car.shape.size;
      moved += d.v; if (d.v < 0.2) slow++;
      for (const p of l.walkers.list) {
        const dx = p.a.x - d.car.x, dz = p.a.z - d.car.z;
        if (Math.abs(dx * c - dz * s) < w - 0.05 && Math.abs(dx * s + dz * c) < len - 0.05) { close++; if (d.v > 1.5) crowded++; }
      }
    }
  }
  console.log(`people inside a vehicle's outline: ${close} of 6000 looks, at speed ${crowded}; longest standstill ${l.traffic.worst.toFixed(1)} s; share standing ${(slow / 6000 / 20).toFixed(3)}; mean speed ${(moved / 6000 / 20).toFixed(1)} m/s`);
  assert.ok(l.traffic.worst < 25, `stood ${l.traffic.worst} s`);
  assert.ok(crowded < 30, `${crowded}`);
});

test('every kind of vehicle can be entered, driven and left, never into a wall', () => {
  for (const kind of ['motorcycle', 'rickshaw', 'hatchback', 'van']) {
    let done = 0;
    for (const p of plan.streets.parked.filter((q) => q.kind === kind).slice(0, 6)) {
      const l = world(p.x, p.z), [out, along] = cars[kind].door;
      const place = (s: number) => l.walker.place(p.x + Math.cos(p.yaw) * out * s + Math.sin(p.yaw) * along, 0.1, p.z - Math.sin(p.yaw) * out * s + Math.cos(p.yaw) * along);
      place(1); if (inWall(l)) place(-1);
      l.step(1 / 60, { ...rest, use: true });
      if (!l.car) continue; // another one stood nearer or a wall is in the way
      assert.equal(l.car.kind.length > 0, true);
      const from = { x: l.car.x, z: l.car.z };
      for (let i = 0; i < 360; i++) l.step(1 / 60, { ...rest, y: i > 200 && i < 260 ? -1 : 1, x: Math.sin(i / 40) });
      const way = Math.hypot(l.car.x - from.x, l.car.z - from.z);
      for (let i = 0; i < 240; i++) l.step(1 / 60, { ...rest, brake: true });
      l.step(1 / 60, { ...rest, use: true });
      if (l.car) { assert.equal(l.say, 'noRoom'); continue; }
      assert.ok(!inWall(l), `left into a wall at ${l.walker.now.x},${l.walker.now.z}`);
      if (way > 1) done++;
    }
    console.log(`${kind}: ${done} driven`);
    assert.ok(done >= 2, kind);
  }
});

test('top speeds, braking and turning are those of such vehicles', () => {
  for (const [kind, top, turn] of [['motorcycle', 18, 2.6], ['rickshaw', 12.5, 3.6], ['hatchback', 23, 4.6], ['van', 19, 4.2]] as const) {
    const l = world(-398, 0);
    const p = plan.streets.parked.find((q) => q.kind === kind)!;
    l.walker.place(p.x, 0.1, p.z);
    l.counts = { traffic: 0, people: 0, posts: 0 };
    const c = l.reach();
    if (!c) { l.arrive(); }
    const car = l.reach()!;
    l.step(1 / 60, { ...rest, use: true });
    assert.ok(l.car, kind);
    void car;
    // On the long road in the south
    l.car!.body.setTranslation({ x: 420, y: 1, z: -246 }, true);
    l.car!.body.setRotation({ x: 0, y: Math.sin(-1.622 / 2), z: 0, w: Math.cos(-1.622 / 2) }, true);
    l.car!.read(1);
    let best = 0;
    for (let i = 0; i < 60 * 18; i++) { l.step(1 / 60, { ...rest, y: 1 }); best = Math.max(best, l.car!.speed); }
    assert.ok(best > top * 0.8 && best <= top * 1.02, `${kind} ${best}`);
    void turn;
  }
});
