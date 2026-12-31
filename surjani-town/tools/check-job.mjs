// Plays the jobs in the browser: talk, hand over, reward, reload in the middle, too late; eggs, goat and kite in short. node tools/check-job.mjs [phone]
import assert from 'node:assert';
import fs from 'node:fs';
import { launch, open, OUT, serve } from './browser.mjs';

const phone = process.argv[2] === 'phone', s = await serve(), browser = await launch(), size = phone ? { width: 844, height: 390, touch: true } : { width: 1366, height: 768 };
fs.mkdirSync(OUT, { recursive: true });
const { page, context, errors } = await open(browser, s.url, { ...size, level: 'medium', query: '' });
const shot = (n) => page.screenshot({ path: `${OUT}/job-${phone ? 'phone-' : ''}${n}.jpg`, type: 'jpeg', quality: 85 });
const press = (t) => page.evaluate((t) => { const b = [...document.querySelectorAll('.menu button, .won button')].find((q) => q.textContent.startsWith(t)); if (!b) throw new Error(`no button ${t}`); b.click(); }, t);
const freeze = () => page.evaluate(() => globalThis.surjani.engine.stopRenderLoop());
const frames = (n, dt = 0.05) => page.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) globalThis.surjani.frame(dt); }, [n, dt]);
// Sets the player down some steps before a place, looking at it, and lets the squares there be built
const goTo = (what, back, id = 'tea') => page.evaluate(async ([what, back, id]) => {
  const g = globalThis.surjani, t = what === 'target' ? g.missions.now.act.target : g.missions.plans.find((p) => p.job.id === id).giver, h = t.heading ?? 0, x = t.x + Math.sin(h) * back, z = t.z + Math.cos(h) * back;
  g.walker.place(x, 0.1, z); g.follow.yaw = g.life.heading = h + Math.PI; await g.settle(); g.life.eye = { x, z, yaw: h + Math.PI }; g.life.arrive();
}, [what, back, id]);
const use = async () => { await page.evaluate(() => { const g = globalThis.surjani; g.will.use = false; g.life.desk.use(g.life.self); }); };
const take = async (id) => { await goTo('giver', 1.6, id); await frames(4); await use(); await page.waitForSelector('.talk'); await frames(6); await shot(`${id}-1-talk`); await press('Go on'); await press('Go on'); await press("I'll do it"); await page.waitForSelector('.hud'); await frames(6); };
const won = async (id, word = '.won:not(.lost)') => { await page.waitForSelector(word); await page.waitForTimeout(1700); await frames(4); await shot(`${id}-9-end`); await press('Back to the street'); await page.waitForSelector('.hud'); };

await page.evaluate(() => document.querySelector('.title').click()); await page.waitForSelector('.menu');
assert.ok(!(await page.textContent('.menu nav')).includes('Continue'), 'nothing to continue yet');
await freeze();
await press('New Game'); await page.waitForSelector('.hud'); await frames(8);
assert.match(await page.textContent('.goal'), /Rafiq has work for you/);
await goTo('giver', 5); await frames(10); await shot('1-marker');
await goTo('giver', 1.6); await frames(6);
assert.equal(await page.evaluate(() => globalThis.surjani.life.say), 'talk');
await page.evaluate(() => { const g = globalThis.surjani; g.life.step(1 / 60, { ...g.will, use: true }); });
await page.waitForSelector('.talk'); await frames(12); await page.waitForTimeout(400); await shot('2-talk');
await press('Go on'); await press('Go on').catch(() => {}); await page.waitForTimeout(400); await frames(4); await shot('3-deal');
await press("I'll do it"); await page.waitForSelector('.hud'); await frames(14); await shot('4-carry');
for (let i = 0; i < 3; i++) {
  if (i === 2) { // the page is closed in the middle of the job
    await page.evaluate(() => globalThis.surjani.save()); await page.waitForTimeout(300); await page.reload(); await page.waitForSelector('.title'); await page.evaluate(() => document.querySelector('.title').click()); await page.waitForSelector('.menu');
    await press('Continue'); await page.waitForSelector('.hud'); await freeze(); await frames(6); assert.match(await page.textContent('.goal'), /Tea for Uncle Hameed/);
  }
  await goTo('target', 1.5); await frames(6);
  if (i === 1) { await page.waitForTimeout(300); await shot('5-door'); }
  assert.equal(await page.evaluate(() => globalThis.surjani.life.say), 'give');
  await use(); await frames(8);
  if (i === 1) { await page.waitForTimeout(300); await shot('6-given'); }
}
await goTo('target', 1.5); await frames(4); await use();
await page.waitForSelector('.won'); await frames(8); await page.waitForTimeout(2300); await frames(2); await shot('7-reward');
const money = await page.evaluate(() => document.querySelector('.sum').textContent);
assert.equal(money, 'Rs 450');
await press('Back to the street'); await page.waitForSelector('.hud'); await frames(2);
await page.waitForTimeout(400);
await page.reload(); await page.waitForSelector('.title'); await page.evaluate(() => document.querySelector('.title').click()); await page.waitForSelector('.menu'); await page.waitForTimeout(500); await shot('8-menu');
await press('Continue'); await page.waitForSelector('.hud'); await freeze(); await frames(4);
assert.match(await page.textContent('.money'), /Rs 450/);
// Too late
await goTo('giver', 1.6); await frames(3); await use(); await page.waitForSelector('.talk'); await press('Go on'); await press('Go on').catch(() => {}); await press("I'll do it"); await page.waitForSelector('.hud');
await page.evaluate(() => { globalThis.surjani.missions.now.act.left = 0.02; }); await frames(3); await page.waitForSelector('.lost'); await page.waitForTimeout(1500); await shot('9-late'); await press('Back to the street'); await page.waitForSelector('.hud');
// ---- eggs: into a rickshaw, Nisar gets on, off to the baker
await take('eggs');
await page.evaluate(async () => {
  const g = globalThis.surjani, l = g.life, t = g.missions.now.act.target, plan = g.missions.now.plan; g.walker.place(t.x + 1.7, 0.1, t.z); await g.settle(); l.arrive();
  const c = l.parked.filter((q) => q.kind === 'rickshaw').sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z))[0];
  l.enter(c); for (let i = 0; i < 40; i++) l.step(1 / 60, { ...g.will });
  const r = g.missions.router.foot(plan.giver), h = plan.giver.heading + Math.PI / 2; g.yaw = h;
  l.car.body.setTranslation({ x: plan.giver.x + Math.sin(plan.giver.heading) * 2.2, y: 1, z: plan.giver.z + Math.cos(plan.giver.heading) * 2.2 }, true); l.car.body.setRotation({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) }, true); l.car.read(1);
  g.follow.yaw = h + 0.7; await g.settle(); l.arrive(); void r;
});
await frames(12); assert.match(await page.textContent('.goal'), /baker/); assert.ok(await page.evaluate(() => !!globalThis.surjani.life.guest)); await shot('eggs-2-ride');
await page.evaluate(() => { const g = globalThis.surjani, t = g.missions.now.act.target, h = t.heading + Math.PI / 2, c = g.life.car; c.body.setTranslation({ x: t.x + Math.sin(t.heading) * 2.4, y: 1, z: t.z + Math.cos(t.heading) * 2.4 }, true); c.body.setRotation({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) }, true); c.read(1); g.follow.yaw = h; });
await page.evaluate(() => globalThis.surjani.settle()); await frames(4); await won('eggs'); await page.evaluate(() => globalThis.surjani.life.setDown());
// ---- the goat: seen, scared, taken, led home
await take('goat');
const goat = (back) => page.evaluate(async (back) => { const g = globalThis.surjani, q = g.missions.now.act.goat, h = q.heading; g.walker.place(q.x + Math.sin(h) * back, 0.1, q.z + Math.cos(h) * back); g.follow.yaw = g.life.heading = h + Math.PI; g.follow.pitch = 0.2; await g.settle(); g.life.arrive(); }, back);
await shot('goat-2-listen'); await goat(4); await frames(4); await shot('goat-3-found'); await goat(1.5); await frames(3);
assert.equal(await page.evaluate(() => globalThis.surjani.life.say), 'take'); await use(); await frames(2);
await page.evaluate(() => { const g = globalThis.surjani, a = g.missions.now.act, t = a.target; g.walker.place(t.x + 0.6, 0.1, t.z); a.goat.x = t.x + 1; a.goat.z = t.z + 1; }); await page.evaluate(() => globalThis.surjani.settle()); await frames(2); await won('goat');
// ---- the kite
await take('kite'); await frames(30);
await page.evaluate(async () => { const g = globalThis.surjani, a = g.missions.now.act; a.s = a.long * 0.55; for (let i = 0; i < 60; i++) g.missions.step(1 / 60, g.life.self); const k = a.kite, h = k.heading; g.walker.place(k.x - Math.sin(h) * 6, 0.1, k.z - Math.cos(h) * 6); g.follow.yaw = g.life.heading = h; g.follow.pitch = -0.12; await g.settle(); g.life.arrive(); });
await frames(3); await shot('kite-2-chase');
await page.evaluate(() => { const g = globalThis.surjani, a = g.missions.now.act; a.s = a.long * 0.9; }); await frames(20);
for (let i = 0; i < 40 && await page.evaluate(() => !!globalThis.surjani.missions.now); i++) { await page.evaluate(() => { const g = globalThis.surjani, k = g.missions.now.act.kite; g.walker.place(k.x, 0.6, k.z); }); await frames(1); }
await won('kite');
assert.equal(await page.evaluate(() => document.querySelector('.goal')?.textContent ?? ''), '', 'all jobs done: nobody new waits');
assert.deepEqual(errors, []);
await context.close(); await browser.close(); s.stop();
console.log(`jobs right: tea with a reload in the middle, too late, eggs, goat, kite${phone ? ' (phone)' : ''}`);
