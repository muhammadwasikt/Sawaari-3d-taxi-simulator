import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { read } from '../core/save.ts';
import { Physics } from '../core/physics.ts';
import { RUN, Walker } from '../player/walker.ts';
import { dealOut } from '../world/blocks.ts';
import type { SectorPack } from '../world/pack.ts';
import { JOBS } from './jobs.ts';
import { Missions, type News } from './run.ts';

const pack = JSON.parse(fs.readFileSync(new URL('../../public/packs/s01.json', import.meta.url), 'utf8')) as SectorPack, { houses, streets } = dealOut(pack);
await Physics.load();

test('every job finds its places, and a body can run it from start to pay within the time', () => {
  const news: News[] = [], m = new Missions(pack, houses, streets, (n) => news.push(n), () => undefined);
  assert.deepEqual(m.plans.map((p) => p.job.id), JOBS.map((j) => j.id));
  for (const plan of m.plans) {
    news.length = 0;
    const w = new Walker(new Physics(pack, houses, streets.items), pack.start[0], pack.start[1]);
    const go = (to: { x: number; z: number }, all: boolean): number => {
      const way = m.router.find(w.now, to)!;
      let k = 2, t = 0, stuck = 0, last = { ...w.now }, side = 1;
      while (Math.hypot(w.now.x - to.x, w.now.z - to.z) > 1.6) {
        const dx = way.p[k] - w.now.x, dz = way.p[k + 1] - w.now.z, d = Math.hypot(dx, dz);
        if (d < 1 && k + 2 < way.p.length) { k += 2; continue; }
        const v = RUN / (d || 1), q = stuck > 0 ? side : 0; // round a barrow, as anybody would
        w.step(1 / 60, dx * v * (q ? 0.3 : 1) + dz * v * q, dz * v * (q ? 0.3 : 1) - dx * v * q);
        w['physics'].step(); t += 1 / 60; stuck -= 1 / 60;
        if (all) m.step(1 / 60, w.now);
        if (Math.round(t * 60) % 30 === 0) { if (Math.hypot(w.now.x - last.x, w.now.z - last.z) < 0.5 && stuck <= 0) { stuck = 0.7; side = -side; } last = { ...w.now }; }
        assert.ok(t < 200, `stuck at ${w.now.x.toFixed(1)},${w.now.z.toFixed(1)} on the way to ${to.x.toFixed(1)},${to.z.toFixed(1)}`);
      }
      return t;
    };
    const first = go(plan.giver, false);
    assert.equal(m.offer(w.now), 'talk');
    m.begin(m.asks(w.now)!);
    for (const s of [...plan.stops, plan.giver]) { go(s, true); assert.equal(m.offer(w.now), 'give'); m.give(w.now); }
    const end = news.at(-1)!;
    assert.ok(end.is === 'end' && end.result.ok);
    assert.equal(news.length, plan.stops.length + 1);
    console.log(`${plan.job.id}: ${first.toFixed(0)} s to the giver, ${plan.length.toFixed(0)} m, ${plan.time} s given, run in ${end.result.seconds} s, tip ${end.result.tip}`);
    assert.ok(end.result.seconds < plan.time * 0.8, 'a runner must have room');
    assert.ok(plan.length / 2.1 > plan.time * 0.6, 'and it must not be won by strolling');
  }
});

test('too late: the job ends without pay and can be taken again', () => {
  const news: News[] = [], m = new Missions(pack, houses, streets, (n) => news.push(n), () => undefined), p = m.plans[0];
  m.begin(p); m.step(p.time + 1, p.giver);
  assert.ok(news[0].is === 'end' && !news[0].result.ok && news[0].result.pay === 0);
  assert.equal(m.offer(p.giver), 'talk');
});

test('a save file is taken only when it makes sense', () => {
  const good = { version: 1, money: 450, jobs: { tea: { n: 1, best: 88 } }, at: { x: 1, z: 2, yaw: 3 }, hour: 10.5, saved: 5 };
  assert.deepEqual(read(good), good);
  for (const bad of [null, 'x', {}, { ...good, version: 2 }, { ...good, money: -1 }, { ...good, money: NaN }, { ...good, jobs: { '__proto__x!': { n: 1, best: 1 } } }, { ...good, jobs: { tea: { n: 'a', best: 1 } } }]) assert.equal(read(bad), null);
  assert.equal(read({ ...good, at: { x: 1e9, z: 0, yaw: 0 } })!.at, null);
});
