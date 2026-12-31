// Plays the jobs in the browser, each in a page of its own, two at a time: talk, task, reward; with a reload in the middle and a late one.
// node tools/check-job.mjs [phone] [tea|eggs|goat|kite|light|wedding|side|finds ...]
import assert from 'node:assert';
import fs from 'node:fs';
import { launch, open, OUT, serve } from './browser.mjs';

const args = process.argv.slice(2), phone = args[0] === 'phone', only = phone ? args.slice(1) : args;
const size = phone ? { width: 844, height: 390, touch: true } : { width: 960, height: 540 };
fs.mkdirSync(OUT, { recursive: true });
const s = await serve(), browser = await launch();

async function hand(id) {
  const { page, context, errors } = await open(browser, s.url, { ...size, level: 'medium', query: '' });
  const h = {
    page, errors,
    shot: (n) => page.screenshot({ path: `${OUT}/job-${phone ? 'phone-' : ''}${id}-${n}.jpg`, type: 'jpeg', quality: 85 }),
    press: (t) => page.evaluate((t) => { const b = [...document.querySelectorAll('.menu button, .won button, .panel button')].find((q) => q.textContent.startsWith(t)); if (!b) throw new Error(`no button ${t}`); b.click(); }, t),
    freeze: () => page.evaluate(() => globalThis.surjani.engine.stopRenderLoop()),
    frames: (n, dt = 0.05) => page.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) globalThis.surjani.frame(dt); }, [n, dt]),
    /** Sets the player down some steps before a place, looking at it, and lets the squares there be built */
    goTo: (what, back) => page.evaluate(async ([what, back, id]) => {
      const g = globalThis.surjani, t = what === 'target' ? g.missions.now.act.target : g.missions.plans.find((p) => p.job.id === id).giver, h = t.heading ?? 0, x = t.x + Math.sin(h) * back, z = t.z + Math.cos(h) * back;
      g.walker.place(x, 0.1, z); g.follow.yaw = g.life.heading = h + Math.PI; await g.settle(); g.life.eye = { x, z, yaw: h + Math.PI }; g.life.arrive();
    }, [what, back, id]),
    use: () => page.evaluate(() => { const g = globalThis.surjani; g.will.use = false; g.life.desk.use(g.life.self); }),
    goal: () => page.textContent('.goal'),
    menu: async () => { await page.waitForSelector('.title'); await h.freeze(); /* a running title eats this machine */ await page.evaluate(() => document.querySelector('.title').click()); await page.waitForSelector('.menu'); },
    take: async () => {
      await h.goTo('giver', 1.6); await h.frames(4); await h.use(); await page.waitForSelector('.talk'); await h.frames(8); await page.waitForTimeout(300); await h.shot('1-talk');
      while (await page.evaluate(() => [...document.querySelectorAll('.talk button')].some((b) => b.textContent === 'Go on'))) { await h.press('Go on'); await page.waitForTimeout(60); }
      await page.waitForTimeout(300); await h.shot('2-deal'); await h.press("I'll do it"); await page.waitForSelector('.hud'); await h.frames(6);
    },
    won: async (word = '.won:not(.lost)') => { await page.waitForSelector(word); await page.waitForTimeout(1900); await h.frames(4); await h.shot('9-end'); await h.press('Back to the street'); await page.waitForSelector('.hud'); await h.frames(3); },
  };
  await h.menu();
  assert.ok(!(await page.textContent('.menu nav')).includes('Continue'), 'nothing to continue yet');
  await h.freeze(); await h.press('New Game'); await page.waitForSelector('.hud'); await h.frames(8);
  return { h, done: async () => { assert.deepEqual(errors, []); await context.close(); } };
}

const JOBS = {
  async tea({ page, goTo, frames, use, shot, press, menu, freeze, take, won, goal }) {
    assert.match(await goal(), /Rafiq has work for you/);
    await goTo('giver', 5); await frames(10); await shot('0-marker');
    await goTo('giver', 1.6); await frames(6); assert.equal(await page.evaluate(() => globalThis.surjani.life.say), 'talk');
    await take(); await frames(8); await shot('3-carry');
    for (let i = 0; i < 3; i++) {
      if (i === 2) { // the page is closed in the middle of the job
        await page.evaluate(() => globalThis.surjani.save()); await page.waitForTimeout(300); await page.reload(); await menu();
        await press('Continue'); await page.waitForSelector('.hud'); await freeze(); await frames(6); assert.match(await goal(), /Tea for Uncle Hameed/);
      }
      await goTo('target', 1.5); await frames(6); assert.equal(await page.evaluate(() => globalThis.surjani.life.say), 'give');
      await use(); await frames(14); if (i === 1) { await page.waitForTimeout(300); await shot('4-given'); }
    }
    await goTo('target', 1.5); await frames(4); await use(); await page.waitForSelector('.won'); await page.waitForTimeout(2300); assert.equal(await page.textContent('.sum'), 'Rs 450'); await won();
    await page.waitForTimeout(300); await page.reload(); await menu(); await press('Continue'); await page.waitForSelector('.hud'); await freeze(); await frames(4); assert.match(await page.textContent('.money'), /Rs 450/);
    await take(); await page.evaluate(() => { globalThis.surjani.missions.now.act.left = 0.02; }); await frames(3); await won('.lost');
  },
  async eggs({ page, take, frames, shot, goal, won }) {
    await take();
    await page.evaluate(async () => {
      const g = globalThis.surjani, l = g.life, t = g.missions.now.act.target, { giver } = g.missions.now.plan; g.walker.place(t.x + 1.7, 0.1, t.z); await g.settle(); l.arrive();
      const c = l.parked.filter((q) => q.kind === 'rickshaw').sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z))[0];
      l.enter(c); for (let i = 0; i < 40; i++) l.step(1 / 60, { ...g.will });
      const h = giver.heading + Math.PI / 2; l.car.body.setTranslation({ x: giver.x + Math.sin(giver.heading) * 3.2, y: 1, z: giver.z + Math.cos(giver.heading) * 3.2 }, true); l.car.body.setRotation({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) }, true); l.car.read(1); g.inCar = null; await g.settle(); l.arrive();
    });
    await frames(26); assert.match(await goal(), /baker/); assert.ok(await page.evaluate(() => !!globalThis.surjani.life.guest)); await shot('3-ride');
    // The eye must be behind the roof or above it, never in the passenger room
    const eye = await page.evaluate(() => { const g = globalThis.surjani, c = g.life.car, p = g.camera.position; return { back: Math.hypot(p.x - c.x, p.z - c.z), y: p.y }; }); assert.ok(eye.back > 2 || eye.y > 2.3, `the eye sits in the rickshaw: ${JSON.stringify(eye)}`);
    await page.evaluate(async () => { const g = globalThis.surjani, t = g.missions.now.act.target, h = t.heading + Math.PI / 2, c = g.life.car; c.body.setTranslation({ x: t.x + Math.sin(t.heading) * 2.6, y: 1, z: t.z + Math.cos(t.heading) * 2.6 }, true); c.body.setRotation({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) }, true); c.read(1); await g.settle(); });
    await frames(4); await won();
  },
  async goat({ page, take, frames, shot, use, won }) {
    await take(); await shot('3-listen');
    const goat = (back) => page.evaluate(async (back) => { const g = globalThis.surjani, q = g.missions.now.act.goat, h = q.heading; g.walker.place(q.x + Math.sin(h) * back, 0.1, q.z + Math.cos(h) * back); g.follow.yaw = g.life.heading = h + Math.PI; await g.settle(); g.life.arrive(); }, back);
    await goat(4); await frames(4); await shot('4-found'); await goat(1.5); await frames(3); assert.equal(await page.evaluate(() => globalThis.surjani.life.say), 'take'); await use(); await frames(2);
    await page.evaluate(async () => { const g = globalThis.surjani, a = g.missions.now.act, t = a.target; g.walker.place(t.x + 0.6, 0.1, t.z); a.goat.x = t.x + 1; a.goat.z = t.z + 1; await g.settle(); }); await frames(2); await won();
  },
  async kite({ page, take, frames, shot, won }) {
    await take(); await frames(20);
    await page.evaluate(async () => { const g = globalThis.surjani, a = g.missions.now.act; a.s = a.long * 0.3; for (let i = 0; i < 60; i++) g.missions.step(1 / 60, g.life.self); const k = a.kite, h = k.heading; g.walker.place(k.x - Math.sin(h) * 5, 0.1, k.z - Math.cos(h) * 5); g.follow.yaw = g.life.heading = h; g.follow.pitch = 0; await g.settle(); g.life.arrive(); });
    await frames(3); await shot('3-chase');
    await page.evaluate(() => { const a = globalThis.surjani.missions.now.act; a.s = a.long * 0.8; }); await frames(20);
    for (let i = 0; i < 60 && await page.evaluate(() => !!globalThis.surjani.missions.now); i++) { await page.evaluate(() => { const g = globalThis.surjani, k = g.missions.now.act.kite; g.walker.place(k.x, 0.7, k.z); }); await frames(1); }
    await won();
  },
  async light({ page, take, frames, shot, goTo, use, won }) {
    await take(); await page.waitForTimeout(500); await frames(4);
    assert.equal(await page.evaluate(() => globalThis.surjani.missions.now.act.power), false);
    await goTo('target', 1); await page.evaluate(() => { const g = globalThis.surjani, p = g.missions.now.plan.spots[0]; g.follow.yaw = p.heading + Math.PI; }); await frames(6); await shot('3-dark');
    await use(); await frames(50); await page.waitForTimeout(200); await shot('4-ladder');
    await page.evaluate(() => { const g = globalThis.surjani, a = g.missions.now.act; for (let i = 0; i < 60 * 60 && a.state === 1; i++) { a.hand(Math.max(-1, Math.min(1, -(a.lean * 2.4 + a.v * 1.3)))); g.missions.step(1 / 60, g.life.self); } }); await frames(4);
    await goTo('target', 1); await page.evaluate(() => { const g = globalThis.surjani, p = g.missions.now.plan.spots[0]; g.follow.yaw = p.heading + 2.2; }); await frames(3); await use(); await frames(30); await won(); await frames(10); await shot('9-light');
  },
  async wedding({ page, take, frames, shot, won }) {
    await take();
    await page.evaluate(async () => { const g = globalThis.surjani, a = g.missions.now.act, q = a.at(a.s + 8, 0.6); g.walker.place(q.x, 0.1, q.z); g.follow.yaw = g.life.heading = q.heading + Math.PI; await g.settle(); g.life.arrive(); g.walker.place(q.x, 0.1, q.z); });
    await frames(40); await shot('3-guests');
    await page.evaluate(() => { const g = globalThis.surjani, a = g.missions.now.act; for (let i = 0; i < 60 * 30 && !a.riders.some((r) => r.state === 0 && Math.hypot(r.x - a.people[2].at.x, r.z - a.people[2].at.z) < 17); i++) g.missions.step(1 / 60, { ...g.life.self, x: a.people[2].at.x + 1, z: a.people[2].at.z }); const r = a.riders.find((q) => q.state === 0), f = a.people[r.way === 1 ? 6 : 0].at, k = r.way === 1 ? -1 : 1; g.walker.place(f.x + Math.sin(f.heading) * 4 * k, 0.1, f.z + Math.cos(f.heading) * 4 * k); g.follow.yaw = g.life.heading = r.yaw + Math.PI; });
    await frames(5); await shot('4-rider');
    await page.evaluate(() => { const g = globalThis.surjani, a = g.missions.now.act; a.s = a.long - 0.4; const f = a.people[2].at; a.place(); g.walker.place(f.x + 1.2, 0.1, f.z); a.riders.length = 0; }); await frames(12); await won();
  },
  async side({ page, take, frames, shot, goTo, use, won, goal }) { // the one with three shops, and the numbers of the star
    await take();
    for (let i = 0; i < 4; i++) { await goTo('target', 1.5); await frames(4); if (i === 1) await shot('3-bag'); await use(); await frames(4); }
    await page.waitForSelector('.won'); assert.match(await page.textContent('.steps'), /1 of 8/); await won(); assert.match(await goal(), /Rafiq/);
  },
  async finds({ page, frames, shot, press }) {
    for (let i = 0; i < 10; i++) {
      await page.evaluate(async (i) => { const g = globalThis.surjani, f = g.finds[i], r = g.missions.router.foot(f); const d = Math.hypot(r.x - f.x, r.z - f.z), k = d > f.near - 2 ? (d - f.near + 2) / d : 0; g.walker.place(r.x + (f.x - r.x) * k, 0.1, r.z + (f.z - r.z) * k); g.follow.yaw = Math.atan2(f.x - r.x || 0.1, f.z - r.z); await g.settle(); g.life.arrive(); }, i);
      await frames(6); await page.waitForSelector('.found'); if (i === 9) assert.match(await page.textContent('.found'), /A star!.*10 of 10/);
      if (i === 7 || i === 9) { await page.waitForTimeout(600); await shot(`${i}`); }
    }
    await page.evaluate(() => document.querySelector('.stop').click()); await page.waitForSelector('.menu'); await press('Sector 1'); await page.waitForSelector('.stars'); await frames(2); await page.waitForTimeout(300); await shot('stars'); assert.equal(await page.locator('.star.on').count(), 1);
    await press('Back'); await press('Map'); await page.waitForSelector('.big'); await page.waitForTimeout(400); await shot('map');
  },
};
const list = Object.keys(JOBS).filter((j) => !only.length || only.includes(j)), bad = [];
await Promise.all([0, 1].map(async () => {
  for (let j; (j = list.shift());) {
    const t = performance.now();
    try { const { h, done } = await hand(j === 'side' ? 'shopping' : j); await JOBS[j](h); await done(); console.log(`${j}: right, ${((performance.now() - t) / 1000).toFixed(0)} s`); } catch (e) { bad.push(j); console.log(`${j}: ${String(e.stack).slice(0, 700)}`); }
  }
}));
await browser.close(); s.stop();
console.log(bad.length ? `FAULTS: ${bad.join(', ')}` : `jobs right${phone ? ' (phone)' : ''}`);
process.exit(bad.length ? 1 : 0);
