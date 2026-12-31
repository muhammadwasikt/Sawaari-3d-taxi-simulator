// Plays the first job in the browser as a player would: talk, carry, hand over, reward; then reload and go on. node tools/check-job.mjs [phone]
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
const goTo = (what, back) => page.evaluate(async ([what, back]) => {
  const g = globalThis.surjani, t = what === 'target' ? g.missions.target : g.missions.plans[0].giver, h = t.heading, x = t.x + Math.sin(h) * back, z = t.z + Math.cos(h) * back;
  g.walker.place(x, 0.1, z); g.follow.yaw = g.life.heading = h + Math.PI; await g.settle(); g.life.eye = { x, z, yaw: h + Math.PI }; g.life.arrive();
}, [what, back]);
const use = async () => { await page.evaluate(() => { const g = globalThis.surjani; g.will.use = false; g.life.desk.use(g.life.at); }); };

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
await page.evaluate(() => { globalThis.surjani.missions.now.left = 0.02; }); await frames(3); await page.waitForSelector('.lost'); await page.waitForTimeout(1500); await shot('9-late');
assert.deepEqual(errors, []);
await context.close(); await browser.close(); s.stop();
console.log(`job right: talk, three doors, reward, saved over a reload, too late${phone ? ' (phone)' : ''}`);
