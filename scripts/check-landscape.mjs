#!/usr/bin/env node
/**
 * The game lies on its side on every phone, all the time, and nothing in it leads away. Goes through
 * the links and menus with a phone upright and sideways, with a screen lock that works as on Android
 * (only in full screen), and with full screen refused. Looks at every animation frame on the way.
 *
 * Usage: node scripts/check-landscape.mjs <url of a running build> [folder for pictures]
 * Needs playwright. The phone, its lock and its keyboard are imitated: this does not replace a real one.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, shots] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0;
const browser = await chromium.launch();
const PAGES = { about: 'Shibuya', 'how-to-play': 'Brake', features: 'taxi', faq: 'free', gameplay: 'Captions', privacy: 'data', terms: 'game' };

async function phone(lock, upright) {
  const name = `${upright ? 'upright' : 'sideways'}, lock ${lock ? 'works' : 'refused'}`;
  const check = (what, ok, detail = '') => {
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${what} ${ok ? '' : JSON.stringify(detail)}`);
  };
  const tall = { width: 390, height: 844 };
  const wide = { width: 844, height: 390 };
  const context = await browser.newContext({ viewport: upright ? tall : wide, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  // Other people's sites are not visited
  await context.route((to) => to.origin !== new URL(url).origin, (r) => r.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => page.url() !== 'about:blank' && errors.push(e.message));
  let documents = 0;
  page.on('request', (r) => r.isNavigationRequest() && r.frame() === page.mainFrame() && documents++);
  await page.exposeFunction('__rotate', (locked) => page.setViewportSize(locked || !upright ? wide : tall));
  await page.addInitScript((works) => {
    localStorage.setItem('sawari_first_ride_done_v1', '1');
    localStorage.setItem('sawari_settings_v1', JSON.stringify({ graphicsQuality: 'lowest' }));
    let full = null;
    window.__locks = 0;
    const tell = () => document.dispatchEvent(new Event('fullscreenchange'));
    Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => works });
    Object.defineProperty(Document.prototype, 'fullscreenElement', { get: () => full });
    Element.prototype.requestFullscreen = async function () {
      if (!works) throw new TypeError('refused');
      full = this;
      tell();
    };
    window.__leave = () => {
      full = null;
      tell();
      return window.__rotate(false);
    };
    Object.defineProperty(ScreenOrientation.prototype, 'lock', {
      value: async () => {
        window.__locks++;
        if (!works || !full) throw new DOMException('Only in full screen', 'SecurityError');
        setTimeout(() => window.__rotate(true), 120);
      },
    });
    // Every frame: the stage is wider than high, stands right for this window, and its contents fit it
    const w = (window.__wrong = { frames: 0, faults: {} });
    const look = () => {
      requestAnimationFrame(look);
      const stage = document.getElementById('stage');
      if (!stage) return;
      w.frames++;
      const fault = (what) => (w.faults[what] = (w.faults[what] ?? 0) + 1);
      const { offsetWidth: a, offsetHeight: b } = stage;
      const turned = getComputedStyle(stage).transform !== 'none';
      if (a <= b) fault('stage is higher than wide');
      if (turned !== (window.__keyboard || innerHeight > innerWidth)) fault('turned the wrong way');
      const canvas = document.querySelector('#canvas-mount canvas');
      if (canvas && window.__sawariEngine?.camera && document.body.dataset.state !== 'loading' && Math.abs(canvas.offsetWidth - a) + Math.abs(canvas.offsetHeight - b) > 2) fault('picture does not fit the stage');
      const fit = document.getElementById('ui-fit');
      if (fit.style.width && Math.abs(parseFloat(fit.style.width) * Number(fit.style.getPropertyValue('--fit')) - a) > 2) fault('menus do not fit the stage');
    };
    requestAnimationFrame(look);
  }, lock);
  const open = () => page.evaluate(() => window.sawariShell.isOpen());
  const state = () => page.evaluate(() => `${document.body.dataset.state}:${window.__sawariUi?.activeModal ?? ''}`);
  const back = async () => {
    await page.evaluate(() => history.back());
    await page.waitForTimeout(250);
  };
  const snap = (what) => shots && page.screenshot({ path: `${shots}/${upright ? 'up' : 'side'}-${lock ? 'lock' : 'free'}-${what}.png` });
  /** Taps a link and looks at the page that opens in the game. */
  const read = async (selector, key) => {
    await page.locator(selector).first().tap();
    await page.waitForFunction(() => document.querySelector('.page-body')?.children.length > 1, null, { timeout: 8000 }).catch(() => {});
    return page.evaluate((word) => {
      const body = document.querySelector('.page-body');
      return Boolean(body?.textContent.includes(word)) && body.scrollWidth <= body.clientWidth + 1 && document.querySelector('.page-top h2').textContent.length > 4;
    }, PAGES[key]);
  };

  // While loading: once with models that never arrive, so that there is time for every link
  const early = {};
  const hold = () => {};
  await context.route(/\.glb/, hold);
  await page.goto(`${url}?debug=1`, { waitUntil: 'commit' });
  await page.waitForSelector('.ld-foot a');
  for (const key of Object.keys(PAGES)) {
    early[key] = await read(`.ld-foot a[href="/${key}.html"]`, key);
    if (key === 'about') await snap('loading-about');
    if (key === 'about') await back();
    else await page.locator('.page-top button').tap();
    if (await open()) early[key] = false;
  }
  check('all links on the loading screen', Object.keys(early).length === 7 && Object.values(early).every(Boolean), early);
  await context.unroute(/\.glb/, hold);
  await page.evaluate(() => window.__leave());
  await page.goto('about:blank');
  documents = 0;
  await page.goto(`${url}?debug=1`, { waitUntil: 'commit' });
  await page.waitForSelector('.ld-foot a');
  await read('.ld-foot a[href="/about.html"]', 'about');
  await page.waitForFunction(() => document.getElementById('loader').hidden, null, { timeout: 90000 });
  check('loading goes on behind an open page', await open());
  await back();
  await page.waitForFunction(() => document.body.dataset.state === 'title' && document.getElementById('loader').hidden, null, { timeout: 90000 });

  // Title, its menus and its pages
  await page.waitForTimeout(400);
  for (const key of ['about', 'privacy', 'terms']) {
    const ok = await read(`.title-foot a[href="/${key}.html"]`, key);
    await back();
    check(`title, ${key}`, ok && !(await open()) && (await state()) === 'title:none', await state());
  }
  for (const modal of ['garage', 'cities', 'career', 'settings', 'more']) {
    await page.locator(`.title [data-open-modal="${modal}"]`).first().tap();
    await page.waitForTimeout(300);
    const there = await state();
    await snap(modal);
    await back();
    check(`title, ${modal} and back`, there === `title:${modal}` && (await state()) === 'title:none', [there, await state()]);
  }
  await page.locator('.title [data-open-modal="more"]').first().tap();
  const guide = await read('.more a[href="/about.html"]', 'about');
  const next = await read('.page-body a[href="/how-to-play.html"]', 'how-to-play');
  await snap('how-to-play');
  await back();
  const first = await page.evaluate(() => document.querySelector('.page-body')?.textContent.includes('Shibuya'));
  await back();
  check('from page to page and back to "More"', guide && next && !(await open()) && (await state()) === 'title:more', [guide, next, first, await state()]);
  await page.locator('[data-open-modal="credits"]').tap();
  await page.waitForTimeout(200);
  const [popup] = await Promise.all([context.waitForEvent('page', { timeout: 5000 }).catch(() => null), page.locator('.prose a[href^="https"]').first().tap()]);
  check('a link to another site opens a new tab', popup !== null && (await state()) === 'title:credits', await state());
  await popup?.close();
  await back();

  // Typing
  await page.waitForTimeout(300);
  await page.locator('[data-open-modal="feedback"]').tap();
  await page.locator('textarea').tap();
  const isTall = await page.evaluate(() => innerHeight > innerWidth);
  if (isTall) {
    await page.evaluate(() => (window.__keyboard = true));
    await page.setViewportSize({ width: 390, height: 370 });
    await page.waitForTimeout(400);
    await page.keyboard.type('The keyboard is open');
    await snap('keyboard');
    const typed = await page.locator('textarea').inputValue();
    const seen = await page.evaluate(() => {
      const r = document.querySelector('textarea').getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && r.width > 80;
    });
    await page.setViewportSize(tall);
    await page.waitForTimeout(100);
    await page.evaluate(() => {
      window.__keyboard = false;
      document.activeElement.blur();
    });
    const freed = await page.waitForFunction(() => !document.documentElement.classList.contains('held'), null, { timeout: 5000 }).then(() => true, () => false);
    check('typing: the stage stays and the text is in sight', typed === 'The keyboard is open' && seen && freed, [typed, seen, freed]);
  }
  await back();
  await back();
  check('back out of "More"', (await state()) === 'title:none', await state());

  // Driving, pause, another app
  await page.locator('[data-start]').tap();
  await page.waitForTimeout(900);
  await snap('drive');
  await back();
  check('back pauses the ride', (await state()) === 'paused:none', await state());
  await snap('pause');
  for (const modal of await page.evaluate(() => [...new Set([...document.querySelectorAll('.pause [data-open-modal]')].map((e) => e.dataset.openModal))])) {
    await page.locator(`.pause [data-open-modal="${modal}"]`).first().tap();
    await page.waitForTimeout(300);
    const there = await state();
    await back();
    check(`pause, ${modal} and back`, there === `paused:${modal}` && (await state()) === 'paused:none', [there, await state()]);
  }
  await page.locator('[data-action="resume-game"]').tap();
  await page.waitForTimeout(300);
  const locks = await page.evaluate(async () => {
    const set = (hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    set(true);
    await new Promise((r) => setTimeout(r, 100));
    const before = window.__locks;
    set(false);
    await new Promise((r) => setTimeout(r, 300));
    return window.__locks - before;
  });
  check('another app: paused, and the lock is asked for again without a tap', locks > 0 && (await state()) === 'paused:none', [locks, await state()]);
  if (lock) {
    await page.evaluate(() => window.__leave());
    await page.waitForTimeout(500);
    await page.locator('.pause [data-open-modal="settings"]').first().tap();
    await page.waitForTimeout(500);
    const again = await page.evaluate(() => document.fullscreenElement !== null && innerWidth > innerHeight);
    await page.evaluate(() => window.__leave());
    await page.waitForTimeout(700);
    check('full screen comes back with the next tap, and leaving it means "back"', again && (await state()) === 'paused:none', [again, await state()]);
  }

  // The result of a ride
  await page.evaluate(() => {
    const ui = window.__sawariUi;
    const fare = {
      baseFare: 820, timeBonus: 0, tipBonus: 164, damagePenalty: 45, platformFee: 82, driverShare: 857, xpEarned: 120, satisfaction: 96,
      passengerName: 'Sofia', pickupLabel: 'Broadway', dropoffLabel: '5th Avenue', distanceM: 2400, durationSec: 184, id: 'x', completedAt: Date.now(),
    };
    window.__sawariEngine.setGameState('ride_summary');
    ui.showRideResult({ fare, xpBefore: 0, missions: [] });
  }).catch((e) => errors.push(e.message));
  await page.waitForTimeout(600);
  await snap('result');
  const links = await page.evaluate(() => [...document.querySelectorAll('#ui-root a[href]')].map((a) => a.getAttribute('href')));
  check('nothing on the result leads away', links.length === 0, links);

  const w = await page.evaluate(() => window.__wrong);
  check(`${w.frames} frames, all the right way round`, w.frames > 100 && Object.keys(w.faults).length === 0, w.faults);
  check('one document from start to end, no errors', documents === 1 && errors.length === 0, [documents, errors]);

  // Leaving takes two
  await back();
  const stayed = page.url() !== 'about:blank';
  const toast = await page.evaluate(() => document.querySelector('#hud-toast')?.textContent);
  await page.evaluate(() => history.back()).catch(() => {});
  await page.waitForTimeout(600);
  check('leaving takes a second "back"', stayed && toast.length > 5 && page.url() === 'about:blank', [stayed, toast, page.url()]);
  await context.close();
}

await Promise.all([phone(false, true), phone(true, true), phone(true, false)]);

// The pages by themselves, as they open from a search
const context = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
await context.route(/googletagmanager/, (r) => r.abort());
const page = await context.newPage();
for (const file of [...Object.keys(PAGES), '404']) {
  await page.goto(new URL(`/${file}.html`, url).href);
  const [inner, wide, play] = await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth, document.querySelector('a.cta[href="/"]') !== null]);
  const ok = inner === 360 && wide <= 360 && play;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${file}.html alone on a phone ${ok ? '' : [inner, wide, play]}`);
}
await context.close();

// Without a connection the pages still open in the game
const stored = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
await stored.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
const game = await stored.newPage();
await game.goto(url);
await game.evaluate(() => navigator.serviceWorker.ready);
await game.waitForFunction(async () => {
  for (const name of await caches.keys()) if ((await (await caches.open(name)).keys()).some((r) => r.url.includes('/terms.html'))) return true;
  return false;
}, null, { timeout: 60000, polling: 500 });
await stored.setOffline(true);
await game.reload();
await game.waitForFunction(() => document.body.dataset.state === 'title' && document.getElementById('loader').hidden, null, { timeout: 60000 });
const offline = {};
for (const key of ['about', 'privacy', 'terms']) {
  await game.locator(`.title-foot a[href="/${key}.html"]`).tap();
  offline[key] = await game.waitForFunction((word) => document.querySelector('.page-body')?.textContent.includes(word), PAGES[key], { timeout: 5000 }).then(() => true, () => false);
  await game.locator('.page-top button').tap();
}
if (!Object.values(offline).every(Boolean)) bad++;
console.log(`${Object.values(offline).every(Boolean) ? 'ok  ' : 'FAIL'} pages without a connection ${JSON.stringify(offline)}`);
await browser.close();
console.log(bad ? `${bad} FAILED` : 'Always landscape, and never led away.');
process.exit(bad ? 1 : 0);
