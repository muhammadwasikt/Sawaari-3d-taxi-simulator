import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { read } from '../core/save.ts';
import { Physics } from '../core/physics.ts';
import { Life, type Will } from '../life.ts';
import { RUN, WALK, Walker } from '../player/walker.ts';
import { dealOut } from '../world/blocks.ts';
import type { SectorPack } from '../world/pack.ts';
import type { ChaseAct, FareAct, Me, SeekAct } from './acts.ts';
import { JOBS } from './jobs.ts';
import { Missions, type News } from './run.ts';

const file = (n: string) => JSON.parse(fs.readFileSync(new URL(`../../public/packs/${n}.json`, import.meta.url), 'utf8'));
const pack = file('s01') as SectorPack, { houses, streets } = dealOut(pack);
await Physics.load();
type Spot = { x: number; z: number };
const REST: Will = { x: 0, y: 0, run: false, jump: false, use: false, brake: false, yaw: 0 };

/** A body on foot that finds its way as anybody would, and the jobs of the sector */
function world() {
  const news: News[] = [], m = new Missions(pack, houses, streets, (n) => news.push(n), () => undefined);
  const w = new Walker(new Physics(pack, houses, streets.items), pack.start[0], pack.start[1]);
  const me = (): Me => ({ ...w.now, speed: w.speed, car: null });
  let stuck = 0, side = 1, last = { ...w.now }, n = 0;
  const step = (to: Spot, speed: number, jump = false) => {
    const dx = to.x - w.now.x, dz = to.z - w.now.z, v = speed / (Math.hypot(dx, dz) || 1), q = stuck > 0 ? side : 0; // round a barrow
    if (jump) w.jump();
    w.step(1 / 60, dx * v * (q ? 0.3 : 1) + dz * v * q, dz * v * (q ? 0.3 : 1) - dx * v * q); w['physics'].step();
    m.step(1 / 60, me()); stuck -= 1 / 60;
    if (++n % 30 === 0) { if (speed && Math.hypot(w.now.x - last.x, w.now.z - last.z) < speed * 0.1 && stuck <= 0) { stuck = 0.7; side = -side; } last = { ...w.now }; }
  };
  /** Along the streets to a place that may move; gives the seconds, or -1 when `stop` says so */
  const go = (to: () => Spot, speed: (away: number) => number, near: number, stop: () => boolean = () => false, jump: () => boolean = () => false): number => {
    let way = m.router.find(w.now, to())!.p, k = 2, t = 0;
    for (; Math.hypot(w.now.x - to().x, w.now.z - to().z) > near; t += 1 / 60) {
      if (stop()) return -1;
      const d = Math.hypot(w.now.x - to().x, w.now.z - to().z);
      if (Math.round(t * 60) % 60 === 59) { way = m.router.find(w.now, to())!.p; k = 2; }
      while (k + 2 < way.length && Math.hypot(way[k] - w.now.x, way[k + 1] - w.now.z) < 1) k += 2;
      step(d < 6 ? to() : { x: way[k], z: way[k + 1] }, speed(d), jump());
      assert.ok(t < 400, `stuck at ${w.now.x.toFixed(1)},${w.now.z.toFixed(1)} on the way to ${to().x.toFixed(1)},${to().z.toFixed(1)}`);
    }
    return t;
  };
  const start = (id: string) => {
    const plan = m.plans.find((p) => p.job.id === id)!, t = go(() => plan.giver, () => RUN, 1.6);
    assert.equal(m.offer(me()), 'talk'); assert.equal(m.asks(me()), plan);
    m.begin(plan);
    return { plan, t };
  };
  const end = () => { const e = news.at(-1); assert.ok(e?.is === 'end', `no end but ${JSON.stringify(e)}`); return e.result; };
  return { news, m, w, me, go, start, end, step };
}

test('every job finds its places, apart from each other', () => {
  const { m } = world();
  assert.deepEqual(m.plans.map((p) => p.job.id), JOBS.map((j) => j.id));
  for (const a of m.plans) for (const b of m.plans) if (a !== b) assert.ok(Math.hypot(a.giver.x - b.giver.x, a.giver.z - b.giver.z) > 15);
});

test('tea: a runner is in time with a good tip, a walker is not', () => {
  const { m, me, go, start, end, news } = world(), { plan, t } = start('tea');
  for (const s of [...plan.spots, plan.giver]) { go(() => s, () => RUN, 1.6); assert.equal(m.offer(me()), 'give'); m.use(me()); }
  const r = end();
  console.log(`tea: ${t.toFixed(0)} s to the giver, ${plan.length.toFixed(0)} m, ${plan.time} s given, run in ${r.seconds} s, tip ${r.tip}`);
  assert.ok(r.ok && news.filter((n) => n.is === 'says').length === 3);
  assert.ok(r.seconds < plan.time * 0.75 && r.seconds > plan.time * 0.55, 'about one and a half times what a runner needs');
  assert.ok(plan.length / WALK > plan.time);
});

test('goat: she flees from running feet, and follows whoever comes slowly', () => {
  const { m, w, me, go, start, end, step } = world(), { plan } = start('goat');
  const act = m.now!.act as SeekAct, before = { x: act.goat.x, z: act.goat.z };
  go(() => act.goat, () => RUN, 1, () => act['state'] === 1);
  assert.equal(act['state'], 1);
  for (let i = 0; i < 6000 && act['state'] === 1; i++) step(w.now, 0);
  const slow = (d: number) => (d < 13 ? WALK : RUN);
  go(() => act.goat, slow, 1.5);
  assert.ok(Math.hypot(before.x - act.goat.x, before.z - act.goat.z) > 20, 'she went somewhere else');
  assert.equal(m.offer(me()), 'take'); m.use(me());
  go(() => plan.giver, () => 3.4, 1.5);
  for (let i = 0; i < 600 && m.now; i++) m.step(1 / 60, me());
  const r = end();
  console.log(`goat: found after one scare and home in ${r.seconds} s of ${plan.time}, tip ${r.tip}`);
  assert.ok(r.ok);
});

test('kite: who runs and jumps gets it, who stands loses it', () => {
  const { m, w, go, start, end } = world(), { plan } = start('kite');
  let act = m.now!.act as ChaseAct;
  go(() => act.kite, () => RUN, 0, () => !m.now, () => act.end < 3.4 && Math.hypot(act.kite.x - w.now.x, act.kite.z - w.now.z) < 1.8);
  const r = end();
  console.log(`kite: ${plan.length.toFixed(0)} m of flight, caught after ${r.seconds} s, tip ${r.tip}`);
  assert.ok(r.ok && r.seconds > 20, `caught ${r.ok} after ${r.seconds} s`);
  m.begin(plan); act = m.now!.act as ChaseAct;
  const still: Me = { ...plan.giver, y: 0, speed: 0, car: null };
  for (let i = 0; i < 60 * 200 && m.now; i++) m.step(1 / 60, still);
  assert.ok(!end().ok);
});

test('eggs: a gentle driver brings nearly all, a wild one does not', () => {
  const people = file('people'), cars = file('cars'), out: number[] = [];
  for (const wild of [false, true]) {
    const news: News[] = [], physics = new Physics(pack, houses, streets.items), walker = new Walker(physics, pack.start[0], pack.start[1]), l = new Life(physics, pack, streets.parked, people, cars, walker);
    const m = new Missions(pack, houses, streets, (n) => news.push(n), () => undefined), plan = m.plans.find((p) => p.job.id === 'eggs')!;
    l.counts = { traffic: 0, people: 0, posts: 0 };
    m.begin(plan);
    const near = m['voice'].vehicle('rickshaw', plan.giver)!;
    console.log(`eggs: nearest rickshaw ${Math.hypot(near.x - plan.giver.x, near.z - plan.giver.z).toFixed(0)} m from Nisar, ${plan.length.toFixed(0)} m to the baker`);
    walker.place(near.x + 1.6, 0.1, near.z); l.arrive();
    const car = l.parked.find((c) => c.kind === 'rickshaw' && Math.hypot(c.x - near.x, c.z - near.z) < 1)!;
    l['enter'](car);
    let t = 0, back = 0, last = { x: car.x, z: car.z }, far = 0;
    const drive = (to: Spot, top: number, near: number) => {
      let way = m.router.find(car, to)!.p, k = 2;
      for (;; t += 1 / 60) {
        if (!m.now || (to === plan.giver && m.now.act.guest)) return;
        const d = Math.hypot(car.x - to.x, car.z - to.z);
        if (d < near && Math.abs(car.speed) < 0.5) return;
        while (k + 2 < way.length && Math.hypot(way[k] - car.x, way[k + 1] - car.z) < 3.4) k += 2;
        const bend = Math.atan2(way[k] - car.x, way[k + 1] - car.z) - car.yaw, a = Math.atan2(Math.sin(bend), Math.cos(bend));
        const want = d < near ? 0 : Math.min(top, Math.max(1.6, top * (1 - Math.abs(a) * 1.1)), wild ? 99 : 1 + d * 0.35);
        const gas = back > 0 ? -0.8 : wild ? (car.speed < want ? 1 : -1) : Math.max(-0.45, Math.min(0.8, (want - car.speed) * 0.5));
        l.step(1 / 60, { ...REST, y: gas, x: back > 0 ? -Math.sign(a) : Math.max(-1, Math.min(1, a * 2.4)) });
        m.step(1 / 60, l.self);
        back -= 1 / 60;
        if (Math.round(t * 60) % 60 === 0) { const q = Math.hypot(car.x - last.x, car.z - last.z); far += q; if (q < 0.25 && back <= 0 && d > near) { back = 1.3; } last = { x: car.x, z: car.z }; if (back <= 0) { way = m.router.find(car, to)!.p; k = 2; } }
        assert.ok(t < 600, `the rickshaw hangs at ${car.x.toFixed(1)},${car.z.toFixed(1)}`);
      }
    };
    drive(plan.giver, 6, 4.8);
    for (let i = 0; i < 30; i++) { l.step(1 / 60, REST); m.step(1 / 60, l.self); }
    assert.ok(m.now, `over already: ${JSON.stringify(news)}`);
    assert.ok(m.now.act.guest, 'Nisar sits in the back');
    const act = m.now!.act as FareAct;
    drive(plan.spots[0], wild ? 12 : 6.5, 5.2);
    for (let i = 0; i < 60 && m.now; i++) { l.step(1 / 60, REST); m.step(1 / 60, l.self); }
    const e = news.at(-1); assert.ok(e?.is === 'end');
    out.push(act.whole);
    console.log(`eggs, ${wild ? 'wild' : 'gentle'}: ${Math.round(act.whole)} of 360 whole after ${far.toFixed(0)} m and ${t.toFixed(0)} s, ${e.result.ok ? `tip ${e.result.tip}` : 'sent away'}; he spoke ${news.filter((n) => n.is === 'says').length} times`);
  }
  assert.ok(out[0] > 280, 'gentle'); assert.ok(out[1] < out[0] - 60, 'wild');
});

test('too late: the job ends without pay and can be taken again; one under way goes on after a reload', () => {
  const news: News[] = [], m = new Missions(pack, houses, streets, (n) => news.push(n), () => undefined), p = m.plans[0], at: Me = { ...p.giver, y: 0, speed: 0, car: null };
  m.begin(p); m.step(p.time + 1, at);
  assert.ok(news[0].is === 'end' && !news[0].result.ok && news[0].result.pay === 0);
  assert.equal(m.offer(at), 'talk');
  m.begin(p); m.use({ ...at, ...p.spots[0] }); m.step(40, at);
  const kept = read({ version: 1, money: 0, jobs: {}, at: null, hour: 9, saved: 1, job: JSON.parse(JSON.stringify(m.keep())) })!.job!;
  const other = new Missions(pack, houses, streets, () => {}, () => undefined);
  assert.ok(other.resume(kept));
  assert.equal(other.now!.act.text, 'Tea for the tailor'); assert.ok(Math.abs(other.now!.act.left - (p.time - 40)) < 0.2);
});

test('a save file is taken only when it makes sense', () => {
  const good = { version: 1, money: 450, jobs: { tea: { n: 1, best: 88 } }, at: { x: 1, z: 2, yaw: 3 }, hour: 10.5, saved: 5, job: null };
  assert.deepEqual(read(good), good);
  for (const bad of [null, 'x', {}, { ...good, version: 2 }, { ...good, money: -1 }, { ...good, money: NaN }, { ...good, jobs: { '__proto__x!': { n: 1, best: 1 } } }, { ...good, jobs: { tea: { n: 'a', best: 1 } } }]) assert.equal(read(bad), null);
  assert.equal(read({ ...good, job: { id: 'tea', used: 1, v: [NaN] } })!.job, null);
  assert.equal(read({ ...good, at: { x: 1e9, z: 0, yaw: 0 } })!.at, null);
});
