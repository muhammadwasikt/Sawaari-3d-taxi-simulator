import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { read, tally } from '../core/save.ts';
import { Physics } from '../core/physics.ts';
import { Life, type Will } from '../life.ts';
import { RUN, WALK, Walker } from '../player/walker.ts';
import { dealOut } from '../world/blocks.ts';
import type { SectorPack } from '../world/pack.ts';
import type { ChaseAct, EscortAct, FareAct, HoldAct, Me, SeekAct } from './acts.ts';
import { findPlaces } from './finds.ts';
import { FIND_STAR, FOR_A_STAR, JOBS, worded } from './jobs.ts';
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
  for (const a of m.plans) for (const b of m.plans) if (a !== b) assert.ok(Math.hypot(a.giver.x - b.giver.x, a.giver.z - b.giver.z) > 12, `${a.job.id} and ${b.job.id}`);
  assert.equal(JOBS.filter((j) => !j.side).length, FOR_A_STAR);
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
  go(() => act.kite, () => RUN, 0, () => !m.now, () => act.end < 2.85 && Math.hypot(act.kite.x - w.now.x, act.kite.z - w.now.z) < 1.8);
  const r = end();
  console.log(`kite: ${plan.length.toFixed(0)} m of flight, caught after ${r.seconds} s, tip ${r.tip}`);
  assert.ok(r.ok && r.seconds > 20, `caught ${r.ok} after ${r.seconds} s`);
  m.begin(plan); act = m.now!.act as ChaseAct;
  const still: Me = { ...plan.giver, y: 0, speed: 0, car: null };
  for (let i = 0; i < 60 * 200 && m.now; i++) m.step(1 / 60, still);
  assert.ok(!end().ok);
});

test('kite: it never comes near a cable', () => {
  const { m } = world(), plan = m.plans.find((p) => p.job.id === 'kite')!;
  m.begin(plan);
  const kite = (m.now!.act as ChaseAct).kite, still: Me = { ...plan.giver, y: 0, speed: 0, car: null };
  let least = Infinity;
  for (let i = 0; i < 60 * 200 && m.now; i++) {
    m.step(1 / 60, { ...still, x: kite.x + 5, z: kite.z });
    if (i % 6) continue;
    for (const w of streets.wires) for (let k = 0; k <= 8; k++) {
      const t = k / 8, x = w.a[0] + (w.b[0] - w.a[0]) * t, z = w.a[2] + (w.b[2] - w.a[2]) * t, y = w.a[1] + (w.b[1] - w.a[1]) * t - w.sag * 4 * t * (1 - t);
      if (Math.abs(x - kite.x) < 6 && Math.abs(z - kite.z) < 6) least = Math.min(least, Math.hypot(x - kite.x, z - kite.z, y - kite.y));
    }
  }
  console.log(`kite: nearest cable ${least.toFixed(1)} m`);
  assert.ok(least > 1.5, `cable at ${least} m`);
});

test('ladder: whoever pushes back brings the light, whoever lets go does not; nobody touches a live wire', () => {
  const out: string[] = [];
  for (const hand of ['good', 'slow', 'none']) {
    const { m, me, go, start, end, news, step, w } = world(), { plan } = start('light');
    const act = m.now!.act as HoldAct;
    assert.equal(act.power, false); assert.equal(act.held, null, 'no ladder before the switch');
    go(() => act.target!, () => WALK, 1.5);
    assert.equal(m.offer(me()), 'pull'); m.use(me());
    const held = act.held as { x: number; z: number } | null;
    assert.ok(held);
    w.place(held.x, 0.1, held.z);
    let push = 0;
    for (let i = 0; i < 60 * 120 && m.now && act.held; i++) {
      if (hand === 'good' ? i % 6 === 0 : i % 30 === 0) push = hand === 'none' ? 0 : Math.max(-1, Math.min(1, -(act['lean'] * 2.4 + act['v'] * 1.3)));
      act.hand(push); step(w.now, 0);
    }
    if (m.now) { w.place(act.target!.x, 0.1, act.target!.z); m.use(me()); }
    const r = end();
    out.push(`${hand}: ${r.ok ? `${r.seconds} s, tip ${r.tip}` : `sent home after ${r.seconds} s`}, ${act['slips']} slips`);
    if (hand === 'good') assert.ok(r.ok && r.tip === 200);
    if (hand === 'none') assert.ok(!r.ok);
    assert.ok(news.length && plan.job.id === 'light');
  }
  console.log(`ladder: ${out.join('; ')}`);
});

test('wedding: a guard keeps it together, an onlooker does not', () => {
  for (const guard of [true, false]) {
    const { m, w, start, end, step } = world(), { plan } = start('wedding');
    const act = m.now!.act as EscortAct;
    let met = 0, seen = 0;
    for (let i = 0; i < 60 * 400 && m.now; i++) {
      const near = act.riders.filter((q) => q.state === 0).sort((a, b) => Math.hypot(a.x - act.people[2].at.x, a.z - act.people[2].at.z) - Math.hypot(b.x - act.people[2].at.x, b.z - act.people[2].at.z)).at(0) as EscortAct['riders'][number] | undefined;
      if (act.riders.length > seen) met++; seen = act.riders.length;
      const front = act.people[near && near.way === 1 ? 6 : 0].at, k = near?.way === 1 ? -1 : 1, post = guard ? { x: front.x + Math.sin(front.heading) * 3.5 * k, z: front.z + Math.cos(front.heading) * 3.5 * k } : { x: front.x + Math.cos(front.heading) * 6, z: front.z - Math.sin(front.heading) * 6 };
      const d = Math.hypot(post.x - w.now.x, post.z - w.now.z);
      step(post, d < 0.4 ? 0 : guard ? Math.min(RUN, 1.5 + d) : WALK);
    }
    const r = end();
    console.log(`wedding, ${guard ? 'guarded' : 'left alone'}: ${plan.length.toFixed(0)} m in ${r.seconds} s, ${met} riders, ${act.torn} rode through, ${r.ok ? `tip ${r.tip}` : 'torn apart'}`);
    assert.equal(r.ok, guard);
  }
});

test('side jobs find other doors every time', () => {
  const { m } = world();
  for (const p of m.plans.filter((q) => q.job.side)) {
    const seen = new Set<string>();
    for (let t = 0; t < 8; t++) { m.begin(p, undefined, t); const s = m.now!.plan.spots.at(-1)!; seen.add(`${s.x.toFixed(0)},${s.z.toFixed(0)}`); m.drop(); }
    console.log(`${p.job.id}: ${seen.size} different ends in 8 turns`);
    assert.ok(seen.size >= 3, p.job.id);
  }
});

test('ten places are there, and each can be walked to', () => {
  const finds = findPlaces(pack, houses, streets), { go, m } = world();
  console.log(finds.map((f) => `${f.id} ${f.x.toFixed(0)},${f.z.toFixed(0)} (${m.router.find({ x: pack.start[0], z: pack.start[1] }, f)?.length.toFixed(0)} m)`).join(', '));
  assert.equal(finds.length, FIND_STAR);
  for (const f of finds) go(() => f, () => RUN, f.near - 0.5);
});

test('stars: six story jobs, eight side jobs, ten places', () => {
  const base = { version: 1 as const, money: 0, at: null, job: null, hour: 9, saved: 0 }, need: [number, number, number] = [6, 8, 10];
  const story = Object.fromEntries(JOBS.filter((j) => !j.side).map((j) => [j.id, { n: 1, best: 1 }]));
  assert.deepEqual(tally({ ...base, found: [], jobs: story }, JOBS, need).stars, [true, false, false]);
  assert.deepEqual(tally({ ...base, found: [], jobs: { ride: { n: 5, best: 1 }, medicine: { n: 3, best: 1 } } }, JOBS, need).stars, [false, true, false]);
  assert.deepEqual(tally({ ...base, found: Array.from({ length: 10 }, (_, i) => `p${i}`), jobs: { tea: { n: 99, best: 1 } } }, JOBS, need).stars, [false, false, true]);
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
  const good = { version: 1, money: 450, found: ['neem'], jobs: { tea: { n: 1, best: 88 } }, at: { x: 1, z: 2, yaw: 3 }, hour: 10.5, saved: 5, job: null };
  assert.deepEqual(read(good), good);
  for (const bad of [null, 'x', {}, { ...good, version: 2 }, { ...good, money: -1 }, { ...good, money: NaN }, { ...good, jobs: { '__proto__x!': { n: 1, best: 1 } } }, { ...good, jobs: { tea: { n: 'a', best: 1 } } }]) assert.equal(read(bad), null);
  assert.equal(read({ ...good, job: { id: 'tea', used: 1, v: [NaN] } })!.job, null);
  assert.equal(read({ ...good, at: { x: 1e9, z: 0, yaw: 0 } })!.at, null);
});

test('side jobs speak in other words the next times, and come round again', () => {
  for (const j of JOBS.filter((q) => q.side)) {
    const said = [0, 1, 2, 3].map((n) => worded(j, n));
    for (const k of ['yes', 'done'] as const) assert.equal(new Set(said.map((q) => q[k])).size, 4);
    assert.equal(new Set(said.map((q) => q.asks.join())).size, 4);
    assert.equal(worded(j, 4), j);
    assert.ok(said.every((q) => q.giver === j.giver && q.pay === j.pay));
  }
});
