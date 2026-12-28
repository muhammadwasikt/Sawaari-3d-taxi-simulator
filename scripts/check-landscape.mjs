#!/usr/bin/env node
/**
 * The picture lies on its side on every phone, all the time; the game never turns the window; and
 * nothing in it leads away. Goes through the links and menus on imitated phones that behave like
 * Chrome on Android: full screen needs a tap, a lock needs full screen, the first back gesture only
 * ends full screen, and with it the lock is gone. Looks at every animation frame on the way.
 *
 * Usage: node scripts/check-landscape.mjs <url of a running build> [folder for pictures] [phones, for example 1,4]
 * Needs playwright. This does not replace a real phone.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, shots, only] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0;
const browser = await chromium.launch();
const PAGES = { guide: 'your first ride', 'how-to-play': 'hatchback', cities: 'one-way', vehicles: 'credits', 'earn-more': 'formula', 'traffic-rules': 'fine', controls: 'thumb', faq: 'free', about: 'Urdu', contact: 'e-mail', privacy: 'Vercel', terms: 'Credits' };

/** How the phone is held, whether it turns the window by itself, and what the browser allows. */
const PHONES = [
  { name: 'upright, auto-rotate on', hold: 'upright', auto: true },
  { name: 'upright, auto-rotate off', hold: 'upright', auto: false },
  { name: 'sideways, auto-rotate on', hold: 'sideways', auto: true },
  { name: 'sideways, auto-rotate off', hold: 'sideways', auto: false },
  { name: 'upright, full screen refused', hold: 'upright', auto: true, refused: true },
  { name: 'installed app', hold: 'sideways', auto: false, installed: true },
];

async function phone({ name, hold, auto, refused = false, installed = false }) {
  const upright = !installed && (hold === 'upright' || !auto);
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
  let rotations = 0;
  let lies = !upright;
  await page.exposeFunction('__window', (lying) => {
    if (lying === lies) return undefined;
    lies = lying;
    rotations++;
    return page.setViewportSize(lying ? wide : tall);
  });
  await page.addInitScript(({ refused, installed, natural }) => {
    localStorage.setItem('sawari_first_ride_done_v1', '1');
    localStorage.setItem('sawari_settings_v1', JSON.stringify({ graphicsQuality: 'lowest' }));
    let full = null;
    const tell = () => document.dispatchEvent(new Event('fullscreenchange'));
    Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => !refused });
    Object.defineProperty(Document.prototype, 'fullscreenElement', { get: () => full });
    window.__asked = 0;
    Element.prototype.requestFullscreen = async function () {
      window.__asked++;
      if (refused || !navigator.userActivation.isActive) throw new TypeError('refused');
      full = this;
      tell();
    };
    Object.defineProperty(ScreenOrientation.prototype, 'lock', {
      value: async (to) => {
        if (!full && !installed) throw new DOMException('Only in full screen', 'SecurityError');
        await window.__window(to === 'any' ? natural : to.startsWith('landscape'));
      },
    });
    /** The gesture of the phone: out of full screen first, and only then back. */
    window.__back = () => {
      if (!full) return void history.back();
      full = null;
      tell();
      window.__window(natural);
    };
    const media = window.matchMedia.bind(window);
    window.matchMedia = (query) => (installed && query.includes('display-mode') ? { matches: true, addEventListener() {} } : media(query));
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
      if (turned !== (window.__keyboard || innerHeight > innerWidth || document.documentElement.classList.contains('other-way'))) fault('turned the wrong way');
      const canvas = document.querySelector('#canvas-mount canvas');
      if (canvas && window.__sawariEngine?.camera && document.body.dataset.state !== 'loading' && Math.abs(canvas.offsetWidth - a) + Math.abs(canvas.offsetHeight - b) > 2) fault('picture does not fit the stage');
      const fit = document.getElementById('ui-fit');
      if (fit.style.width && Math.abs(parseFloat(fit.style.width) * Number(fit.style.getPropertyValue('--fit')) - a) > 2) fault('menus do not fit the stage');
    };
    requestAnimationFrame(look);
  }, { refused, installed, natural: !upright });
  const open = () => page.evaluate(() => window.sawariShell.isOpen());
  const state = () => page.evaluate(() => `${document.body.dataset.state}:${window.__sawariUi?.activeModal ?? ''}`);
  const back = async () => {
    await page.evaluate(() => window.__back());
    await page.waitForTimeout(450);
  };
  const isFull = () => page.evaluate(() => document.fullscreenElement !== null);
  const cdp = await context.newCDPSession(page);
  /** A finger that moves over the stage as the player sees it, given in parts of its width and height. */
  const swipe = async (from, to) => {
    const at = ([x, y]) => page.evaluate(([x, y]) => {
      const m = new DOMMatrixReadOnly(getComputedStyle(document.getElementById('stage')).transform);
      const [W, H] = [innerWidth, innerHeight];
      if (m.b > 0.5) return { x: W - y * W, y: x * H };
      if (m.b < -0.5) return { x: y * W, y: H - x * H };
      return m.a < 0 ? { x: W - x * W, y: H - y * H } : { x: x * W, y: y * H };
    }, [x, y]);
    const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
    await touch('touchStart', await at(from));
    for (let i = 1; i <= 8; i++) {
      await touch('touchMove', await at([from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8]));
      await page.waitForTimeout(25);
    }
    await touch('touchEnd');
    await page.waitForTimeout(250);
  };
  /** The middle of an element, in parts of the stage. */
  const middle = (selector, along = 0.5) => page.evaluate(([s, along]) => {
    const r = document.querySelector(s).getBoundingClientRect();
    const m = new DOMMatrixReadOnly(getComputedStyle(document.getElementById('stage')).transform);
    const [W, H] = [innerWidth, innerHeight];
    if (m.b > 0.5) return [(r.top + r.height * along) / H, 1 - (r.left + r.width / 2) / W];
    if (m.b < -0.5) return [1 - (r.bottom - r.height * along) / H, (r.left + r.width / 2) / W];
    return [(r.left + r.width * along) / W, (r.top + r.height / 2) / H];
  }, [selector, along]);
  const snap = (what) => shots && page.screenshot({ path: `${shots}/${name.replaceAll(/[ ,]+/g, '-')}-${what}.png` });
  /** Taps a link and looks at the page that opens in the game. */
  const read = async (selector, key) => {
    await page.locator(selector).first().tap();
    await page.waitForFunction(() => document.querySelector('.page-body')?.children.length > 1, null, { timeout: 8000 }).catch(() => {});
    return page.evaluate((word) => {
      const body = document.querySelector('.page-body');
      return Boolean(body?.textContent.includes(word)) && body.scrollWidth <= body.clientWidth + 1 && document.querySelector('.page-top h2').textContent.length > 4;
    }, PAGES[key]);
  };

  /** The pages stand under More in the menu. */
  const more = async (key) => {
    if (!(await page.locator('.more').count())) await page.locator('.title-menu [data-open-modal="more"], .menu-item[data-open-modal="more"]').first().tap();
    return read(`.more a[href="/${key}.html"]`, key);
  };

  // While loading: once with the menu's code never arriving, so that there is time for every link
  const early = {};
  const never = () => {};
  await context.route(/assets\/index-[^/]*\.js/, never);
  await page.goto(`${url}?debug=1`, { waitUntil: 'commit' });
  await page.waitForSelector('.ld-foot a');
  for (const key of Object.keys(PAGES)) {
    early[key] = await read(`.ld-foot a[href="/${key}.html"]`, key);
    if (key === 'guide') await snap('loading-guide');
    if (key === 'guide') await back();
    else await page.locator('.page-top button').tap();
    if (await open()) early[key] = false;
  }
  check('all links on the loading screen', Object.keys(early).length === Object.keys(PAGES).length && Object.values(early).every(Boolean), early);
  await context.unroute(/assets\/index-[^/]*\.js/, never);
  await page.goto('about:blank');
  documents = 0;
  await page.goto(`${url}?debug=1`, { waitUntil: 'commit' });
  await page.waitForSelector('[data-open-modal="more"]');
  await more('guide');
  await page.waitForFunction(() => document.getElementById('loader').hidden, null, { timeout: 90000 });
  check('loading goes on behind an open page', await open());
  await back();
  await page.waitForFunction(() => document.body.dataset.state === 'title' && document.getElementById('loader').hidden, null, { timeout: 90000 });

  // Title, its menus and its pages
  await page.waitForTimeout(400);
  for (const key of ['guide', 'privacy', 'terms']) {
    const ok = await more(key);
    await back();
    const under = await state();
    await back();
    check(`title, ${key}`, ok && !(await open()) && under === 'title:more' && (await state()) === 'title:none', [under, await state()]);
  }
  for (const modal of ['garage', 'cities', 'career', 'settings', 'more']) {
    await page.locator(`.title [data-open-modal="${modal}"]`).first().tap();
    await page.waitForTimeout(300);
    const there = await state();
    await snap(modal);
    if (modal === 'garage') {
      await page.waitForFunction(() => window.__sawariEngine.getShowroom(), null, { timeout: 8000 });
      const pose = () => page.evaluate(() => { const { yaw, pitch } = window.__sawariEngine.getShowroom().wanted; return [yaw, pitch]; });
      await page.evaluate(() => (window.__sawariEngine.getShowroom().idle = -99));
      const [yaw, pitch] = await pose();
      await swipe([0.25, 0.45], [0.45, 0.45]);
      const now = await pose();
      const [sx, sy] = await middle('.gar-strip');
      const strip = () => page.evaluate(() => document.querySelector('.gar-strip').scrollLeft);
      const before = await strip();
      await swipe([sx + 0.2, sy], [sx - 0.2, sy]);
      check('garage: the row of cars moves with the finger', Math.abs((await strip()) - before) > 40, [before, await strip()]);
      check('garage: the finger turns the car', Math.abs(now[0] - yaw) > 0.2 && Math.abs(now[1] - pitch) < 0.05, [yaw, pitch, now]);
    }
    if (modal === 'settings') {
      await page.locator('[data-settings-tab="sound"], [data-tab="sound"]').first().tap();
      const value = () => page.locator('input[type=range]').first().evaluate((e) => (e.dataset.mine = '1') && Number(e.value));
      await value();
      const [x0, y] = await middle('input[type=range]', 0.2);
      const [x1] = await middle('input[type=range]', 0.8);
      await swipe([x0, y], [x0 + 0.01, y]);
      const low = await value();
      await swipe([x0, y], [x1, y]);
      check('settings: a slider follows the finger', (await value()) > low + 0.3, [low, await value()]);
    }
    await back();
    check(`title, ${modal} and back`, there === `title:${modal}` && (await state()) === 'title:none', [there, await state()]);
  }
  await page.locator('.title [data-open-modal="more"]').first().tap();
  const guide = await read('.more a[href="/guide.html"]', 'guide');
  const next = await read('.page-body a[href="/how-to-play.html"]', 'how-to-play');
  await snap('how-to-play');
  await swipe([0.5, 0.85], [0.5, 0.35]);
  const scrolled = await page.evaluate(() => document.querySelector('.page-body').scrollTop);
  check('a page scrolls with the finger', scrolled > 60, scrolled);
  await back();
  const first = await page.evaluate(() => document.querySelector('.page-body')?.textContent.includes('your first ride'));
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
  await page.locator('[data-feedback-category="bug"]').tap();
  check('feedback: the subject is chosen with buttons', (await page.locator('[data-feedback-category="bug"]').getAttribute('aria-pressed')) === 'true' && (await page.locator('select').count()) === 0);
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
  check('menus never ask for full screen', (await page.evaluate(() => window.__asked)) === 0, await page.evaluate(() => window.__asked));
  await page.locator('[data-start]').tap();
  await page.waitForTimeout(900);
  check('Drive fills the screen where that is possible', (await isFull()) === (!refused && !installed), await isFull());
  await snap('drive');
  await page.evaluate(() => { window.__sawariEngine.settings.cameraMode = 'inside'; });
  await page.waitForFunction(() => window.__sawariEngine.cockpit?.shown, null, { timeout: 15000 }).catch(() => {});
  const look = () => page.evaluate(() => { const { yaw, pitch } = window.__sawariEngine.look; return [yaw, pitch]; });
  const seen = [];
  const watch = setInterval(async () => seen.push(await look().catch(() => [0, 0])), 40);
  await swipe([0.4, 0.42], [0.62, 0.42]);
  clearInterval(watch);
  const far = seen.reduce((m, [yaw, pitch]) => [Math.max(m[0], Math.abs(yaw)), Math.max(m[1], Math.abs(pitch))], [0, 0]);
  check('inside: the finger turns the head sideways', far[0] > 0.2 && far[1] < 0.08, far);
  await page.evaluate(() => { window.__sawariEngine.settings.cameraMode = 'chase'; });
  await back();
  check('back pauses the ride', (await state()) === 'paused:none' && !(await isFull()), await state());
  await snap('pause');
  for (const modal of await page.evaluate(() => [...new Set([...document.querySelectorAll('.pause [data-open-modal]')].map((e) => e.dataset.openModal))])) {
    await page.locator(`.pause [data-open-modal="${modal}"]`).first().tap();
    await page.waitForTimeout(300);
    const there = await state();
    await back();
    check(`pause, ${modal} and back`, there === `paused:${modal}` && (await state()) === 'paused:none', [there, await state()]);
  }
  await page.locator('[data-action="resume-game"]').tap();
  // A busy machine gives the full screen late, and what follows counts on it
  if (!refused && !installed) await page.waitForFunction(() => document.fullscreenElement, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(400);
  const resumed = await state();
  await page.evaluate(async () => {
    const set = (hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    set(true);
    await new Promise((r) => setTimeout(r, 200));
    set(false);
    await new Promise((r) => setTimeout(r, 300));
  });
  check('Resume, then another app and back: paused', resumed === 'playing:none' && (await state()) === 'paused:none', [resumed, await state()]);
  await page.locator('.pause [data-open-modal="settings"]').first().tap();
  await page.waitForTimeout(300);
  await back();
  check('leaving full screen means "back"', (await state()) === 'paused:none' && !(await isFull()), await state());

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

  await page.locator('[data-action="continue-after-fare"]').tap();
  await page.waitForTimeout(400);
  await back();
  await page.locator('[data-action="back-to-title"]').tap();
  await page.waitForTimeout(400);
  await more('guide');
  await back();
  await back();
  check('from the result back to the title and its pages', (await state()) === 'title:none', await state());

  // Held the other way round: top and bottom of the phone, or of the lying window, change places
  const pose = (up) => page.evaluate(async (up) => {
    const own = screen.orientation.angle;
    // Straight up on the glass of the phone, 60 degrees from level, for a picture whose top is at `up`
    const a = ((up + own) * Math.PI) / 180;
    const [s, o] = [Math.sin(Math.PI / 3), Math.cos(Math.PI / 3)];
    const [x, y] = [s * Math.sin(a), s * Math.cos(a)];
    const gamma = (Math.atan2(-x, o) * 180) / Math.PI;
    const beta = (Math.asin(y) * 180) / Math.PI;
    const start = performance.now();
    while (performance.now() - start < 1300) {
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta, gamma }));
      await new Promise((r) => setTimeout(r, 40));
    }
    const m = new DOMMatrixReadOnly(getComputedStyle(document.getElementById('stage')).transform);
    return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI);
  }, up);
  const [usual, other] = upright ? [90, -90] : [0, 180];
  const turns = [await pose(usual), await pose(other)];
  await snap('other-way');
  const works = await more('privacy');
  await swipe([0.5, 0.85], [0.5, 0.35]);
  const moved = await page.evaluate(() => document.querySelector('.page-body').scrollTop);
  await back();
  await back();
  turns.push(await pose(usual));
  check('held the other way round the picture follows, and back', turns[0] === usual && Math.abs(turns[1]) === Math.abs(other) && (upright ? turns[1] === other : true) && turns[2] === usual && works && moved > 60, [turns, works, moved]);

  check('the window was never turned', rotations === 0, rotations);
  const w = await page.evaluate(() => window.__wrong);
  check(`${w.frames} frames, all the right way round`, w.frames > 100 && Object.keys(w.faults).length === 0, w.faults);
  check('one document from start to end, no errors', documents === 1 && errors.length === 0, [documents, errors]);

  // Leaving takes two
  await back();
  const stayed = page.url() !== 'about:blank';
  const toast = await page.evaluate(() => document.querySelector('#hud-toast')?.textContent);
  await page.evaluate(() => window.__back()).catch(() => {});
  await page.waitForTimeout(600);
  check('leaving takes a second "back"', stayed && toast.length > 5 && page.url() === 'about:blank', [stayed, toast, page.url()]);
  await context.close();
}

const chosen = PHONES.filter((_, i) => !only || only.split(',').includes(String(i + 1)));
for (let i = 0; i < chosen.length; i += 3) await Promise.all(chosen.slice(i, i + 3).map(phone));

// The pages by themselves, as they open from a search
const context = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
await context.route(/googletagmanager/, (r) => r.abort());
const page = await context.newPage();
for (const file of [...Object.keys(PAGES), '404']) {
  await page.goto(new URL(`/${file}.html`, url).href);
  const [inner, wide, play] = await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth, document.querySelector('a.cta[href="/play"]') !== null]);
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
for (let i = 0; i < 90; i++) {
  await game.waitForTimeout(700);
  // Everything is there when nothing more is added
  const files = await game.evaluate(async () => (await (await caches.open('sawari-files-v3')).keys()).length);
  if (files > 60 && files === (game.files ?? 0)) break;
  game.files = files;
}
await stored.setOffline(true);
await game.reload();
await game.waitForFunction(() => document.body.dataset.state === 'title' && document.getElementById('loader').hidden, null, { timeout: 60000 });
const offline = {};
for (const key of ['guide', 'privacy', 'terms']) {
  if (!(await game.locator('.more').count())) await game.locator('[data-open-modal="more"]').first().tap();
  await game.locator(`.more a[href="/${key}.html"]`).tap();
  offline[key] = await game.waitForFunction((word) => document.querySelector('.page-body')?.textContent.includes(word), PAGES[key], { timeout: 5000 }).then(() => true, () => false);
  await game.locator('.page-top button').tap();
}
if (!Object.values(offline).every(Boolean)) bad++;
console.log(`${Object.values(offline).every(Boolean) ? 'ok  ' : 'FAIL'} pages without a connection ${JSON.stringify(offline)}`);
await browser.close();
console.log(bad ? `${bad} FAILED` : 'Always landscape, and never led away.');
process.exit(bad ? 1 : 0);
