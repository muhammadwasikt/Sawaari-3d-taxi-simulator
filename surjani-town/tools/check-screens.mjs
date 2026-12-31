// Every screen on every size: nothing cut off, nothing overlapping, buttons big enough. Then two thumbs at once.
import fs from 'node:fs';
import { launch, open, OUT, play, serve } from './browser.mjs';

const SIZES = [[320, 568], [360, 800], [390, 844], [844, 390], [768, 1024], [1366, 768], [1920, 1080], [3840, 2160]];
fs.mkdirSync(OUT, { recursive: true });
const s = await serve(), browser = await launch();
const bad = [];

const faults = (page) => page.evaluate(() => {
  const out = [], w = innerWidth, h = innerHeight;
  const list = [...document.querySelectorAll('#ui button, #ui input, #ui h1, #ui h2, .where b, .where span, .tag, .hint')].filter((e) => e.checkVisibility() && e.getClientRects().length);
  const boxes = list.map((e) => ({ e, r: e.getBoundingClientRect(), n: `${e.tagName}.${e.className}:${e.textContent.slice(0, 16)}` }));
  for (const { e, r, n } of boxes) {
    const roll = e.closest('.cover, .sheet section');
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
  for (const language of ['roman', 'urdu']) {
    const { page, errors, context } = await open(browser, s.url, { width, height, touch, level: 'low', language, query: '' });
    // The picture behind does not matter here and costs time
    await page.evaluate(() => { const g = globalThis.surjani; g.engine.setHardwareScalingLevel(innerWidth / 160); g.resize = () => {}; });
    const see = async (name) => {
      for (const f of await faults(page)) bad.push(`${width}x${height} ${language} ${name}: ${f}`);
      if (language === 'urdu' || width < 900) await page.screenshot({ path: `${OUT}/ui-${width}x${height}-${language}-${name}.jpg`, type: 'jpeg', quality: 80 });
    };
    await page.waitForTimeout(250);
    await see('start');
    await page.click('.row button >> nth=0'); await see('settings');
    await page.click('.sheet header button');
    await page.click('.row button >> nth=1'); await see('credits');
    await page.click('.sheet header button');
    await play(page); await see('play');
    await page.evaluate(() => document.querySelector('.stop').click()); await page.waitForSelector('.menu'); await see('pause');
    await page.click('.row button >> nth=0'); await page.waitForSelector('.big'); await see('map');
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
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300);
  for (const f of await faults(page)) bad.push(`turned: ${f}`);
  await context.close();
}

const jobs = [thumbs, ...SIZES.map((z) => () => size(z))];
await Promise.all([0, 1, 2, 3].map(async () => { for (let j; (j = jobs.shift());) await j(); }));
await browser.close(); s.stop();
console.log(bad.length ? bad.join('\n') : 'all screens right');
process.exit(bad.length ? 1 : 0);
