// Every screen on every size: nothing cut off, nothing overlapping, buttons big enough. Then two thumbs at once.
import fs from 'node:fs';
import { launch, open, OUT, play, serve } from './browser.mjs';

const SIZES = [[320, 568], [360, 800], [390, 844], [844, 390], [768, 1024], [1366, 768], [1920, 1080], [3840, 2160]];
fs.mkdirSync(OUT, { recursive: true });
const s = await serve(), browser = await launch();
const bad = [];

const faults = (page) => page.evaluate(() => {
  const out = [], w = innerWidth, h = innerHeight;
  const list = [...document.querySelectorAll('#ui button, #ui input, #ui h1, #ui h2, .where b, .where span, .hint, .money, .goal b, .goal span, .line, .says, .deal, .sum')].filter((e) => { // what is rolled out of a list is not on the screen
    if (!e.checkVisibility() || !e.getClientRects().length) return false;
    const box = e.closest('.scroll')?.getBoundingClientRect(), r = e.getBoundingClientRect();
    return !box || (r.top >= box.top - 1 && r.bottom <= box.bottom + 1);
  });
  const boxes = list.map((e) => ({ e, r: e.getBoundingClientRect(), n: `${e.tagName}.${e.className}:${e.textContent.slice(0, 16)}` }));
  for (const { e, r, n } of boxes) {
    const roll = e.closest('.scroll');
    const scrolls = roll && roll.scrollHeight > roll.clientHeight;
    if (r.left < -0.5 || r.right > w + 0.5 || (!scrolls && (r.top < -0.5 || r.bottom > h + 0.5))) out.push(`cut off ${n}`);
    if (e.scrollWidth > e.clientWidth + 1 && e.tagName === 'BUTTON' && !e.className.includes('mini')) out.push(`text too wide ${n}`);
    if ((e.tagName === 'BUTTON') && (r.width < 43.5 || r.height < 43.5)) out.push(`small ${n} ${r.width.toFixed()}x${r.height.toFixed()}`);
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (x > 2 && y > 2) out.push(`overlap ${a.n} / ${b.n}`);
  }
  return out;
});

async function size([width, height]) {
  const touch = Math.min(width, height) < 800 && width !== 1366;
  {
    const { page, errors, context } = await open(browser, s.url, { width, height, touch, level: 'low', query: '' });
    // The picture behind does not matter here and costs time
    await page.evaluate(() => { const g = globalThis.surjani; g.engine.setHardwareScalingLevel(innerWidth / 160); g.resize = () => {}; });
    const see = async (name) => {
      for (const f of await faults(page)) bad.push(`${width}x${height} ${name}: ${f}`);
      await page.screenshot({ path: `${OUT}/ui-${width}x${height}-${name}.jpg`, type: 'jpeg', quality: 80 });
    };
    await page.waitForTimeout(250);
    const press = (t) => page.evaluate((t) => [...document.querySelectorAll('.menu button, .panel button')].find((b) => b.textContent.startsWith(t)).click(), t);
    await see('title');
    await page.evaluate(() => document.querySelector('.title').click()); await page.waitForSelector('.menu'); await see('menu');
    await press('Settings'); await page.waitForSelector('.panel'); await see('settings'); await press('Back');
    await press('Install'); await page.waitForSelector('.panel'); await see('install'); await press('Back');
    await press('Credits'); await page.waitForSelector('.panel'); await see('credits'); await press('Back');
    await press('New Game'); await page.waitForSelector('.hud'); await page.waitForTimeout(400);
    await page.evaluate(() => { const g = globalThis.surjani, { giver } = g.missions.plans[0]; g.walker.place(giver.x + Math.sin(giver.heading) * 1.5, 0.1, giver.z + Math.cos(giver.heading) * 1.5); g.deal(giver); });
    await page.waitForSelector('.talk'); await page.waitForTimeout(450); await see('talk'); await press('Go on'); await press('Go on'); await page.waitForTimeout(450); await see('deal'); await press("I'll do it"); await page.waitForSelector('.hud'); await page.waitForTimeout(600); await see('play');
    await page.evaluate(() => { const g = globalThis.surjani, { job } = g.missions.plans[0]; g.missions.drop(); g.news({ is: 'end', result: { job, ok: true, pay: 300, tip: 150, seconds: 125, best: true } }); });
    await page.waitForSelector('.won'); await page.waitForTimeout(2300); await see('reward'); await page.evaluate(() => document.querySelector('.won button').click()); await page.waitForSelector('.hud');
    await page.evaluate(() => document.querySelector('.stop').click()); await page.waitForSelector('.menu'); await see('pause');
    await press('Map'); await page.waitForSelector('.big'); await see('map');
    if (errors.length) bad.push(`${width}x${height} console: ${errors.join(' | ')}`);
    await context.close();
  }
}

async function thumbs() {
  const { page, context } = await open(browser, s.url, { width: 844, height: 390, touch: true, level: 'low', query: '' });
  await play(page);
  const cdp = await context.newCDPSession(page);
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const state = () => page.evaluate(() => { const g = globalThis.surjani; return { x: g.walker.now.x, z: g.walker.now.z, y: g.walker.now.y, yaw: g.follow.yaw }; });
  const a = await state();
  await send('touchStart', [{ x: 150, y: 260, id: 1 }]);
  await send('touchMove', [{ x: 150, y: 200, id: 1 }]);
  await send('touchStart', [{ x: 150, y: 200, id: 1 }, { x: 560, y: 150, id: 2 }]);
  for (let i = 1; i <= 8; i++) { await send('touchMove', [{ x: 150, y: 200, id: 1 }, { x: 560 + i * 12, y: 150, id: 2 }]); await page.waitForTimeout(60); }
  const b = await state();
  if (Math.hypot(b.x - a.x, b.z - a.z) < 0.4) bad.push('thumbs: did not walk'); 
  if (Math.abs(b.yaw - a.yaw) < 0.3) bad.push('thumbs: did not turn');
  await send('touchEnd', [{ x: 150, y: 200, id: 1 }]);
  const p = await page.locator('.pad-jump').boundingBox();
  await send('touchStart', [{ x: 150, y: 200, id: 1 }, { x: p.x + p.width / 2, y: p.y + p.height / 2, id: 3 }]);
  let top = 0;
  for (let i = 0; i < 12; i++) { await page.waitForTimeout(40); top = Math.max(top, (await state()).y); }
  if (top < 0.3) bad.push(`thumbs: no jump while walking (${top})`);
  await send('touchEnd', []);
  const c = await state(); await page.waitForTimeout(500); const d = await state(); await page.waitForTimeout(400); const e = await state();
  if (Math.hypot(d.x - e.x, d.z - e.z) > 0.1) bad.push('thumbs: still walking after letting go');
  console.log('thumbs: walked', Math.hypot(b.x - a.x, b.z - a.z).toFixed(1), 'm, turned', (b.yaw - a.yaw).toFixed(2), ', jumped', top.toFixed(2), 'm', c.x.toFixed());
  // Rotation while playing
  await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await page.waitForTimeout(200);
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300);
  for (const f of await faults(page)) bad.push(`turned: ${f}`);
  await context.close();
}

/** The whole way through the menus with keys alone, then with a gamepad alone */
async function hands() {
  const { page, context } = await open(browser, s.url, { width: 1366, height: 768, level: 'low', query: '' });
  const at = () => page.evaluate(() => (document.querySelector('.hud') ? 'play' : document.querySelector('.panel h2, .menu h1')?.textContent ?? 'title'));
  const need = async (what, how) => { await page.waitForTimeout(350); const now = await at(); if (now !== what) bad.push(`${how}: at ${now}, wanted ${what}`); };
  const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(80); };
  await key('Enter'); await need('Surjani Town', 'keys'); await key('ArrowDown'); await key('Enter'); await need('Settings', 'keys');
  const level = () => page.evaluate(() => JSON.parse(localStorage.getItem('surjani-settings')).level), before = await level();
  await key('ArrowRight'); if ((await level()) === before) bad.push('keys: right does not change a setting');
  await key('Escape'); await need('Surjani Town', 'keys'); await key('Enter'); await need('play', 'keys');
  await key('KeyM'); await need('Map', 'keys'); await key('Escape'); await need('play', 'keys');
  await page.evaluate(() => { globalThis.pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) }; navigator.getGamepads = () => [globalThis.pad]; });
  const push = async (n) => { await page.evaluate((n) => { globalThis.pad.buttons[n].pressed = true; }, n); await page.waitForTimeout(160); await page.evaluate((n) => { globalThis.pad.buttons[n].pressed = false; }, n); await page.waitForTimeout(160); };
  await push(9); await need('Paused', 'pad'); await push(13); await push(0); await need('Map', 'pad'); await push(1); await need('Paused', 'pad'); await push(0); await need('play', 'pad');
  console.log('keys and gamepad: whole way through the menus');
  await context.close();
}

const jobs = [thumbs, hands, ...SIZES.map((z) => () => size(z))];
await Promise.all([0, 1, 2, 3].map(async () => { for (let j; (j = jobs.shift());) await j(); }));
await browser.close(); s.stop();
console.log(bad.length ? bad.join('\n') : 'all screens right');
process.exit(bad.length ? 1 : 0);
