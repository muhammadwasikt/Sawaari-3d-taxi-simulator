#!/usr/bin/env node
/**
 * Runs the build for CrazyGames (PORTAL_NAME=crazygames npm run build:portal) in a frame of a page on another origin
 * and holds it against that portal's rules: no link or request out of the game, no full screen of its own, everything
 * to be read at the sizes the portal shows, the page around it never moves, and touch controls only for fingers.
 *
 * Usage: node scripts/check-crazygames.mjs [folder for screenshots]
 * ONLY=buttons leaves out the nine sizes, ONLY=sdk (or events, ad, save) runs only the portal's SDK, ALL=1 names every button it presses.
 * The SDK is a stand-in written here from what is known of its functions; the real one is tried in the portal's own QA tool.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { autodrive } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2];
const root = path.resolve('dist-crazygames');
const SIZES = [[800, 450], [821, 462], [907, 510], [1077, 606], [1216, 684], [1280, 720], [1366, 768], [1536, 864], [1920, 1080]];
/** Where the map and its licences come from; nothing else may be linked. */
const CREDITS = /^https:\/\/((www\.)?openstreetmap\.org\/copyright|overturemaps\.org\/?|doi\.org\/|opendatacommons\.org\/)/;
const LEAST_PX = 11;

let bad = 0;
const check = (name, ok, detail = '') => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', name, detail);
};

// ---- The folder ------------------------------------------------------------------
const files = fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
const size = files.reduce((s, f) => s + fs.statSync(f).size, 0);
check('at most 1,500 files and 20 MB, index.html at the top', files.length <= 1500 && size <= 20e6 && fs.existsSync(path.join(root, 'index.html')), `${files.length} files, ${(size / 1e6).toFixed(1)} MB`);

// ---- A portal --------------------------------------------------------------------
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp' };
const listen = (handler) => new Promise((done) => { const s = http.createServer(handler).listen(0, () => done(s)); });
const missing = [];
const game = await listen((q, r) => {
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace('/sawari/9/', '/'));
  if (!q.url.startsWith('/sawari/9/') || !fs.existsSync(f)) return missing.push(q.url), r.writeHead(404).end();
  r.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
});
const inside = `http://127.0.0.1:${game.address().port}/sawari/9/index.html?debug=1`;
// Higher than the window, so that it could scroll
const portal = await listen((_, r) => r.writeHead(200, { 'content-type': 'text/html' }).end(`<body style="margin:0;height:4000px"><iframe id="game" style="border:0;display:block;width:100vw;height:100vh" allow="autoplay; fullscreen; gamepad; gyroscope; accelerometer" src="${inside}"></iframe>`));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--site-per-process'] });

/** Counts what is not allowed, before the game's first line runs. */
const listenIn = () => {
  window.__asked = [];
  const note = (owner, name) => {
    if (!owner?.[name]) return;
    owner[name] = function () { window.__asked.push(name); return Promise.reject(new Error('not here')); };
  };
  note(Element.prototype, 'requestFullscreen');
  note(Element.prototype, 'webkitRequestFullscreen');
  note(globalThis.ScreenOrientation?.prototype, 'lock');
  note(navigator.serviceWorker && ServiceWorkerContainer.prototype, 'register');
  const { open } = window;
  window.open = function (...a) { window.__asked.push(`open ${a[0]}`); return open.apply(this, a); };
};

/** The one address outside the folder that may be asked for. */
const SDK = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
/** Stands in for the SDK and writes down what it is told. `way`: works, rejects (init fails), silent (init never answers). */
const sdkStandIn = (way) => `(() => {
  const said = window.__said = [];
  const listeners = [];
  const settings = { muteAudio: false, disableChat: false };
  let ready = false;
  const say = (name) => function () { if (!ready) throw new Error('before init'); if (this !== game) throw new Error('lost this'); said.push(name); return Promise.resolve(); };
  const game = { settings, addSettingsChangeListener: (l) => listeners.push(l) };
  for (const name of ['loadingStart', 'loadingStop', 'gameplayStart', 'gameplayStop', 'happytime']) game[name] = say(name);
  window.__portalMute = (on) => { settings.muteAudio = on; listeners.forEach((l) => l(settings)); };
  // window.__ad: how the portal answers when it is asked for an advertisement
  const ad = { requestAd(kind, c) {
    if (this !== ad) throw new Error('lost this');
    const g = window.__sawariEngine;
    said.push('ad:' + kind);
    window.__atAd = { state: document.body.dataset.state, keys: g.keysHeld.size };
    window.__adCalls = c;
    if (window.__ad === 'error') setTimeout(() => c.adError({ code: 'unfilled', message: '' }), 50);
    return Promise.resolve();
  } };
  const data = { getItem: (k) => (window.__data ??= {})[k] ?? null, setItem: (k, v) => { (window.__data ??= {})[k] = String(v); } };
  window.CrazyGames = { SDK: { environment: 'crazygames', game, ad, data, init: () => { said.push('init'); return ${way === 'rejects' ? "Promise.reject(new Error('no'))" : way === 'silent' ? 'new Promise(() => {})' : 'new Promise((r) => setTimeout(() => { ready = true; r(); }, 50))'}; } } };
})();`;

async function start(options = {}, before = null, sdk = 'works') {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, ...options });
  const outside = [];
  const asked = { sdk: 0 };
  await context.route((u) => !['localhost', '127.0.0.1'].includes(u.hostname), (r) => {
    if (r.request().url() !== SDK) { outside.push(r.request().url()); return r.abort(); }
    asked.sdk++;
    if (sdk === 'blocked') return r.abort('blockedbyclient');
    // Never an answer
    if (sdk === 'hangs') return undefined;
    return r.fulfill({ contentType: 'text/javascript', body: sdkStandIn(sdk) });
  });
  await context.addInitScript(listenIn);
  if (before) await context.addInitScript(before);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (process.env.ALL) page.on('console', (m) => m.text().startsWith('press') && console.log(m.text()));
  await page.goto(`http://localhost:${portal.address().port}/`);
  const frame = await (await page.waitForSelector('#game')).contentFrame();
  return { context, page, frame, outside, errors, asked };
}
const playing = (frame) => frame.waitForFunction(() => document.body.dataset.state === 'playing' && document.getElementById('loader').hidden, null, { timeout: 90000 });
const linksOf = (frame) => frame.evaluate(() => [...document.querySelectorAll('a')].map((a) => a.href));

/** Text that is too small, and what does not fit into the frame; sizes as they are drawn, after the interface has been scaled. */
const reads = (least) => {
  const small = [], out = [], hidden = [];
  const [w, h] = [innerWidth, innerHeight];
  const scrolls = (el) => { for (let p = el; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY + getComputedStyle(p).overflowX) && (p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1)) return true; return false; };
  const walk = document.createTreeWalker(document.getElementById('stage'), NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!n.textContent.trim() || el.closest('script, style, template, [hidden], option') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    let zoom = 1;
    for (let p = el; p; p = p.parentElement) { const s = getComputedStyle(p); const m = new DOMMatrixReadOnly(s.transform === 'none' ? '' : s.transform); zoom *= Math.hypot(m.a, m.b) * (Number(s.zoom) || 1) * (s.scale === 'none' ? 1 : parseFloat(s.scale)); }
    const px = parseFloat(getComputedStyle(el).fontSize) * zoom;
    const what = `${n.textContent.trim().slice(0, 24)} (${el.className || el.tagName})`;
    if (px < least - 0.05) small.push(`${what} ${px.toFixed(1)} px`);
    if (!scrolls(el) && (r.left < -1 || r.top < -1 || r.right > w + 1 || r.bottom > h + 1)) out.push(what);
  }
  // Every button can be hit in its middle
  for (const b of document.querySelectorAll('#stage button, #stage a, #stage input')) {
    if (!b.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || b.disabled || scrolls(b)) continue;
    // A link that runs over two lines has its middle in neither
    const r = b.getClientRects()[0];
    if (!r || r.width < 1) continue;
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!at || !(b.contains(at) || at.contains(b) || b.closest('label')?.contains(at))) hidden.push(`${(b.textContent.trim() || b.getAttribute('aria-label') || b.className).slice(0, 24)} under ${at?.className || at?.tagName || 'nothing'}`);
  }
  return { small: [...new Set(small)], out: [...new Set(out)], hidden: [...new Set(hidden)] };
};

/** Presses every button of every menu, each from the same start, and wants to see that something comes of it. */
async function everyButton(frame, state, modals) {
  const r = await frame.evaluate(async ([state, modals, slow]) => {
    const [ui, e] = [window.__sawariUi, window.__sawariEngine];
    const wait = (ms) => new Promise((go) => setTimeout(go, ms));
    const [save, settings] = [structuredClone(ui.saveData), structuredClone(ui.settings)];
    const open = async (modal, tab) => {
      for (let k = 0; k < 600 && document.body.dataset.state === 'loading'; k++) await wait(100);
      if (document.body.dataset.state !== state) { e.setGameState(state); await wait(300); }
      ui.garage.close();
      ui.saveData = structuredClone(save);
      ui.onSaveUpdated(ui.saveData);
      ui.activeModal = 'none';
      ui.render();
      if (modal !== 'none') {
        // By the entry of the menu, as a player does, or straight where it lies one deeper
        const entry = document.querySelector(`[data-open-modal="${modal}"]`);
        if (entry) entry.click();
        else { ui.activeModal = modal; ui.render(); }
        await wait(modal === 'garage' ? 500 : 60);
      }
      if (tab !== null) { buttons()[tab]?.click(); await wait(60); }
    };
    const buttons = () => [...document.querySelectorAll('#ui-fit button')].filter((b) => !b.disabled && b.checkVisibility({ visibilityProperty: true }) && !b.closest('.hud, .touch-layer, .hint, [inert]'));
    const tabs = () => buttons().flatMap((b, i) => (b.getAttribute('role') === 'tab' && b.getAttribute('aria-selected') !== 'true' ? [i] : []));
    const now = () => [document.body.dataset.state, ui.activeModal, JSON.stringify(ui.saveData), JSON.stringify(ui.settings), document.getElementById('ui-fit').innerHTML, ...[...document.querySelectorAll('#ui-fit *')].filter((el) => el.scrollLeft).map((el) => el.scrollLeft)].join('|');
    const name = (b) => (b.textContent.trim() || b.getAttribute('aria-label') || b.className).replace(/\s+/g, ' ').slice(0, 40);
    let pressed = 0;
    const dead = [];
    for (const modal of modals) {
      await open(modal, null);
      // What stands on every tab is pressed once
      const done = new Set();
      for (const tab of [null, ...tabs()]) {
        await open(modal, tab);
        let stale = false;
        const many = buttons().length;
        if (!many) dead.push(`${modal}: no buttons`);
        for (let i = 0; i < many; i++) {
          if (i === 0 || stale) await open(modal, tab);
          stale = false;
          const b = buttons()[i];
          // What is chosen already changes nothing; the wheel and the pads for trying are held, not pressed
          if (!b || b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-selected') === 'true' || b.getAttribute('aria-current') || b.matches('.on, [data-try]')) continue;
          const which = `${b.dataset.openModal ?? b.dataset.action ?? ''} ${name(b)}`;
          if (done.has(which)) continue;
          done.add(which);
          const before = now();
          pressed++;
          if (slow) console.log('press', modal, tab, which, Math.round(performance.now()));
          stale = true;
          b.click();
          for (let k = 0; k < 12 && now() === before; k++) await wait(50);
          if (now() === before) dead.push(`${modal}: ${name(b)}`);
          // A screen whose own buttons nobody has pressed
          if (!modals.includes(ui.activeModal)) dead.push(`${modal}: ${name(b)} leads to ${ui.activeModal}, which is not looked at`);
          if (JSON.stringify(ui.settings) !== JSON.stringify(settings)) { ui.settings = structuredClone(settings); e.updateSettings(ui.settings); }
        }
      }
    }
    await open('none', null);
    return { pressed, dead: [...new Set(dead)] };
  }, [state, modals, Boolean(process.env.ALL)]);
  check(`${state}: something comes of every button of every menu`, r.pressed > 10 && !r.dead.length, r.dead.join('; ') || `${r.pressed} pressed`);
  if (r.dead.length || process.env.ALL) console.log('    ', r.pressed, 'pressed');
}

// ---- The SDK of the portal ------------------------------------------------------------
/** Every start has its stop, nothing twice, never driving while loading. */
const paired = (said) => {
  let [loading, driving] = [false, false];
  for (const s of said.filter((x) => x !== 'init')) {
    if (s === 'loadingStart' && !loading && !driving) loading = true;
    else if (s === 'loadingStop' && loading) loading = false;
    else if (s === 'gameplayStart' && !driving && !loading) driving = true;
    else if (s === 'gameplayStop' && driving) driving = false;
    else return false;
  }
  return true;
};
const { ONLY = '' } = process.env;
/** `ONLY=sdk` runs all three of these, `events`, `ad` or `save` one, so that they can run beside each other. */
const part = (name) => !ONLY || ONLY === 'sdk' || ONLY === name;
if (part('events')) {
  const { context, page, frame, outside, errors, asked } = await start();
  const said = () => frame.evaluate(() => window.__said.join(' '));
  await frame.waitForSelector('.title-play');
  await frame.waitForFunction(() => document.getElementById('loader').hidden, null, { timeout: 90000 });
  check('SDK: loading is told once, nobody drives in the menu', (await said()) === 'init loadingStart loadingStop', await said());
  await frame.click('.title-play');
  await playing(frame);
  const wants = async (name, more) => {
    const was = await said();
    await more();
    await page.waitForTimeout(500);
    const now = await said();
    return [name, now.slice(was.length).trim()];
  };
  check('SDK: driving begins with Drive', (await said()).endsWith('loadingStop gameplayStart'), await said());
  const got = [
    await wants('pause', () => page.keyboard.press('KeyP')),
    await wants('garage', async () => { await frame.click('[data-open-modal=garage]'); await page.waitForTimeout(1500); await page.keyboard.press('Escape'); }),
    await wants('on', async () => { await frame.evaluate(() => { const ui = window.__sawariUi; ui.garage.close(); ui.activeModal = 'none'; window.__sawariEngine.setGameState('playing'); }); }),
    await wants('focus lost', () => frame.evaluate(() => { window.dispatchEvent(new Event('blur')); })),
    await wants('police', async () => { await frame.evaluate(() => { const m = window.__sawariEngine.emergency; Object.defineProperty(m, 'isStopSequenceActive', { configurable: true, value: () => true }); }); await page.waitForTimeout(1500); }),
    await wants('let go', async () => { await frame.evaluate(() => { delete window.__sawariEngine.emergency.isStopSequenceActive; }); await page.waitForTimeout(1500); }),
  ];
  const [pause, garage, on, blur, police, free] = got.map(([, what]) => what);
  check('SDK: pause, garage and police stop it, losing the focus does not', pause === 'gameplayStop' && garage === '' && on === 'gameplayStart' && blur === '' && police === 'gameplayStop' && free === 'gameplayStart', JSON.stringify(got));
  const sound = () => frame.evaluate(() => { const s = window.__sawariEngine.sound; return { level: s.masterGain.gain.value, own: s.isMuted(), stored: localStorage.getItem('sawari_muted_v1') }; });
  const loud = await sound();
  await frame.evaluate(() => window.__portalMute(true));
  await page.waitForTimeout(800);
  const quiet = await sound();
  await frame.evaluate(() => window.__portalMute(false));
  await page.waitForTimeout(800);
  const again = await sound();
  check('SDK: the portal switches the sound off and on, the player\'s own switch stays', loud.level > 0.1 && quiet.level < 0.01 && again.level > 0.1 && !quiet.own && quiet.stored === loud.stored, JSON.stringify([loud, quiet, again]));
  // Another city: loading once more, and driving only after it
  const city = await wants('city', async () => {
    await page.keyboard.press('KeyP');
    await frame.evaluate(() => { void window.__sawariUi.handleSelectCity('london', true); });
    await frame.waitForFunction(() => !document.getElementById('loader').hidden);
    await frame.waitForFunction(() => document.getElementById('loader').hidden, null, { timeout: 90000 });
  });
  await frame.evaluate(() => window.__sawariEngine.setGameState('playing'));
  await page.waitForTimeout(300);
  check('SDK: another city is loading again', city[1].startsWith('gameplayStop loadingStart loadingStop'), city[1]);
  await frame.evaluate(autodrive);
  await frame.evaluate(() => {
    window.__run(1);
    const e = window.__sawariEngine;
    for (let k = 0; k < 3000 && !e.jobs.pendingDispatchOffer; k++) window.__step(false, 0, 1 / 30);
    e.acceptDispatchOffer();
    const to = (done) => { window.__sawariTestWarp(); window.__run(25, 0, done); };
    to(() => e.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF');
    to(() => document.body.dataset.state === 'ride_summary');
  });
  const all = await said();
  check('SDK: the bill stops it, and every start has its stop', (await frame.evaluate(() => document.body.dataset.state)) === 'ride_summary' && all.endsWith('gameplayStop') && paired(all.split(' ')), all);
  check('SDK: asked for once, nothing else outside, no errors', asked.sdk === 1 && !outside.length && !errors.length, [...outside, ...errors].join(' '));
  await context.close();
}
for (const way of part('events') ? ['blocked', 'hangs', 'rejects', 'silent'] : []) {
  const { context, page, frame, outside, errors, asked } = await start({}, null, way);
  await frame.waitForSelector('.title-play');
  await frame.click('.title-play');
  await playing(frame);
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(600);
  const r = await frame.evaluate(() => ({ state: document.body.dataset.state, said: (window.__said ?? []).join(' '), toast: document.querySelector('#hud-toast:not([hidden])')?.textContent.trim() ?? '' }));
  check(`SDK ${way}: the game drives and pauses, no error and no word of it`, r.state === 'paused' && asked.sdk === 1 && /^(init)?$/.test(r.said) && !outside.length && !errors.length && !/sdk|crazy|portal|error/i.test(r.toast), JSON.stringify({ ...r, outside, errors }));
  await context.close();
}
if (part('ad')) {
  // Rides are driven as they come; between them the portal is asked, but not after the first
  const { context, page, frame, errors } = await start();
  await frame.waitForSelector('.title-play');
  await frame.click('.title-play');
  await playing(frame);
  const ride = async () => {
    await frame.evaluate(() => {
      const e = window.__sawariEngine;
      e.callbacks.onRideCompleted({ ...window.__fare });
      e.setGameState('ride_summary');
    });
    await page.waitForTimeout(300);
    return frame.evaluate(() => window.__said.filter((s) => s.startsWith('ad:')).length);
  };
  await frame.evaluate(() => { window.__fare = { jobId: 'r', durationSec: 60, grossFare: 100, passengerName: 'A', pickupLabel: 'x', dropoffLabel: 'y', baseFare: 100, tipBonus: 0, cleanBonus: 0, damagePenalty: 0, platformFee: 10, driverShare: 90, xpEarned: 40, satisfaction: 100, distanceM: 900, timestamp: 1 }; });
  const go = () => frame.click('[data-action="continue-after-fare"]');
  const now = () => frame.evaluate(() => ({ state: document.body.dataset.state, level: window.__sawariEngine.sound.masterGain.gain.value, ads: window.__said.filter((s) => s.startsWith('ad:')).length, at: window.__atAd, said: window.__said }));
  await ride(); await go(); await page.waitForTimeout(300);
  const first = await now();
  check('ad: none after the first ride', first.ads === 0 && first.state === 'playing', JSON.stringify(first));
  await ride();
  await go();
  await page.waitForTimeout(500);
  const asking = await now();
  const blocked = await frame.evaluate(() => { const b = document.querySelector('[data-action="continue-after-fare"]'); return b.disabled && b.getAttribute('aria-busy') === 'true' && getComputedStyle(b).animationName === 'g-wait'; });
  await frame.evaluate(() => window.__adCalls.adStarted());
  await page.waitForTimeout(11000);
  const during = await now();
  await frame.evaluate(() => window.__adCalls.adFinished());
  await page.waitForTimeout(800);
  const after = await now();
  check('ad: while it is asked for the button is blocked and the sound stays', asking.level > 0.1 && asking.state === 'ride_summary' && blocked, JSON.stringify([asking, blocked]));
  check('ad: silent and standing while it runs, then on the road with sound', during.ads === 1 && during.state === 'ride_summary' && during.level < 0.01 && during.at.keys === 0 && after.state === 'playing' && after.level > 0.1, JSON.stringify([during, after]));
  check('ad: starts and stops of driving still in pairs, none during it', paired(after.said.filter((s) => !s.startsWith('ad:'))) && after.said.at(-2) === 'ad:midgame' && after.said.at(-1) === 'gameplayStart', after.said.join(' '));
  check('ad: no errors', !errors.length, errors.join(' '));
  await context.close();
}
for (const way of part('ad') ? ['never', 'error'] : []) {
  const { context, page, frame, errors } = await start({}, `window.__ad = '${way}'`);
  await frame.waitForSelector('.title-play');
  await frame.click('.title-play');
  await playing(frame);
  await frame.evaluate(() => {
    const e = window.__sawariEngine;
    const fare = { jobId: 'r', durationSec: 60, grossFare: 100, passengerName: 'A', pickupLabel: 'x', dropoffLabel: 'y', baseFare: 100, tipBonus: 0, cleanBonus: 0, damagePenalty: 0, platformFee: 10, driverShare: 90, xpEarned: 40, satisfaction: 100, distanceM: 900, timestamp: 1 };
    for (let i = 0; i < 2; i++) { e.callbacks.onRideCompleted({ ...fare }); e.setGameState('ride_summary'); }
  });
  await frame.click('[data-action="continue-after-fare"]');
  const from = Date.now();
  await frame.waitForFunction(() => document.body.dataset.state === 'playing', null, { timeout: 15000 }).catch(() => {});
  const took = Date.now() - from;
  await page.waitForTimeout(800);
  const r = await frame.evaluate(() => ({ state: document.body.dataset.state, level: window.__sawariEngine.sound.masterGain.gain.value, asked: window.__said.includes('ad:midgame') }));
  check(`ad ${way}: the game goes on by itself with sound`, r.state === 'playing' && r.asked && r.level > 0.1 && took < (way === 'never' ? 13000 : 2500) && !errors.length, JSON.stringify({ ...r, took, errors }));
  await context.close();
}

// ---- The career with the portal ---------------------------------------------------------
if (part('save')) {
  const KEY = 'sawari_save_v1';
  const career = (at, xp, cars = []) => ({ schemaVersion: 1, playerName: 'P', wallet: 1000 + xp, xp, level: 3, driverPriority: 60, totalRidesCompleted: 9, totalDistanceM: 9000, averageSatisfaction: 95, selectedCityId: 'london', selectedVehicleId: 'compact_hatch', ownedVehicles: Object.fromEntries(['compact_hatch', ...cars].map((id) => [id, { id }])), unlockedAchievements: [], rideHistory: [], transactions: [], lastSavedAt: at });
  const look = (frame) => frame.evaluate((key) => ({ xp: window.__sawariUi.saveData.xp, cars: Object.keys(window.__sawariUi.saveData.ownedVehicles).length, city: window.__sawariUi.saveData.selectedCityId, cloud: JSON.parse(window.__data?.[key] ?? 'null')?.save }), KEY);
  const run = async (name, { local, cloud, sdk = 'works', broken = false }, ok) => {
    const before = `
      ${local ? `if (!localStorage.getItem('sawari_save_backup_v1')) localStorage.setItem('sawari_save_backup_v1', ${JSON.stringify(JSON.stringify(local))});` : ''}
      window.__data = ${cloud ? JSON.stringify({ [KEY]: JSON.stringify({ career: 'A', save: cloud }) }) : '{}'};
      ${broken ? "Object.defineProperty(window, '__data', { get() { throw { code: 'dataModuleDisabled', message: '' }; } });" : ''}`;
    const { context, page, frame, errors } = await start({}, before, sdk);
    await frame.waitForSelector('.title-play');
    await page.waitForTimeout(3500);
    const r = broken ? await frame.evaluate(() => ({ xp: window.__sawariUi.saveData.xp })) : await look(frame);
    check(`save: ${name}`, ok(r) && !errors.length, JSON.stringify({ xp: r.xp, cars: r.cars, city: r.city, cloud: r.cloud?.xp, errors }));
    await context.close();
  };
  await run('a new device finds the career of the portal, in its city', { cloud: career(5, 700, ['classic_sedan']) }, (r) => r.xp === 700 && r.cars === 2 && r.city === 'london');
  await run('a career that was only here goes to the portal', { local: career(5, 700) }, (r) => r.xp === 700 && r.cloud?.xp === 700);
  await run('an older one with the portal takes nothing away here', { local: career(50, 900), cloud: career(5, 700, ['classic_sedan']) }, (r) => r.xp === 900 && r.cars === 2 && r.cloud?.xp === 900);
  await run('an empty one with the portal takes nothing away here', { local: career(5, 900), cloud: { ...career(50, 0), totalRidesCompleted: 0 } }, (r) => r.xp === 900 && r.cloud?.xp === 900);
  await run('without the SDK as before', { local: career(5, 900), sdk: 'blocked' }, (r) => r.xp === 900);
  await run('a store that is switched off (dataModuleDisabled) does no harm', { local: career(5, 900), broken: true }, (r) => r.xp === 900);
}
if (['sdk', 'events', 'ad', 'save'].includes(ONLY)) {
  await browser.close();
  console.log(bad ? `${bad} rules broken.` : 'Fit for the portal.');
  process.exit(bad ? 1 : 0);
}

// ---- A computer: every screen at every size, and a whole ride ------------------------
{
  const { context, page, frame, outside, errors } = await start();
  // The loading screen is gone too soon to be asked
  const links = new Set([...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<a [^>]*href="([^"]*)"/g)].map(([, to]) => new URL(to, inside).href));
  await frame.waitForSelector('.title-play');
  const atSizes = async (screen) => {
    if (process.env.ONLY === 'buttons') return;
    const faults = [];
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      // The interface has taken the new size, however long this computer draws at it
      await frame.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h && Math.abs(document.getElementById('ui-fit').getBoundingClientRect().width - w) < 2, [width, height]);
      await page.waitForTimeout(250);
      const r = await frame.evaluate(reads, LEAST_PX);
      for (const [kind, list] of Object.entries(r)) if (list.length) faults.push(`${width}x${height} ${kind}: ${list.slice(0, 4).join(', ')}`);
      if (shots && (width === 800 || width === 1366)) await page.screenshot({ path: `${shots}/crazy-${screen}-${width}.png` });
    }
    for (const l of await linksOf(frame)) links.add(l);
    check(`${screen}: to be read and used at every size`, !faults.length, faults.length ? `\n     ${faults.join('\n     ')}` : '');
  };
  await atSizes('title');
  for (const name of ['garage', 'cities', 'career', 'settings', 'more', 'credits', 'privacy', 'terms']) {
    if (['credits', 'privacy', 'terms'].includes(name)) await frame.click('[data-open-modal=more]');
    await frame.click(`[data-open-modal=${name}]`);
    await page.waitForTimeout(name === 'garage' ? 3000 : 300);
    await atSizes(name);
    for (let i = 0; i < 3 && await frame.evaluate(() => !document.querySelector('.title-play')?.checkVisibility()); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
  }
  await everyButton(frame, 'title', ['none', 'cities', 'career', 'settings', 'more', 'credits', 'privacy', 'terms', 'garage']);
  // Nothing moves the page around the game
  for (const key of ['ArrowDown', 'ArrowDown', 'Space', 'PageDown', 'End']) if (key !== 'Space') await page.keyboard.press(key);
  await page.mouse.move(700, 300);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(400);
  const inMenu = await page.evaluate(() => scrollY);
  await page.setViewportSize({ width: 1280, height: 720 });
  await frame.click('.title-play');
  await playing(frame);
  for (const key of ['ArrowDown', 'ArrowUp', 'Space', 'PageDown']) await page.keyboard.press(key);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(400);
  const driving = await page.evaluate(() => scrollY);
  check('keys and wheel never move the page around it', inMenu === 0 && driving === 0, `${inMenu} ${driving}`);
  await page.keyboard.press('KeyP');
  await frame.waitForFunction(() => document.body.dataset.state === 'paused');
  check('P pauses, for Escape belongs to the browser in full screen', true);
  await atSizes('pause');
  await everyButton(frame, 'paused', ['none', 'cities', 'career', 'settings', 'garage']);
  await frame.evaluate(() => { const ui = window.__sawariUi; ui.garage.close(); ui.activeModal = 'none'; window.__sawariEngine.setGameState('paused'); ui.render(); });
  await page.keyboard.press('KeyP');
  await playing(frame);
  await frame.evaluate(autodrive);
  await frame.evaluate(() => { window.__run(1); const e = window.__sawariEngine; for (let k = 0; k < 3000 && !e.jobs.pendingDispatchOffer; k++) window.__step(false, 0, 1 / 30); for (let k = 0; k < 20; k++) window.__step(true, 0, 1 / 30); });
  await atSizes('offer');
  await frame.evaluate(() => { window.__sawariEngine.acceptDispatchOffer(); window.__run(5, 11); window.__step(true, 0, 1 / 30); });
  await atSizes('drive');
  const bill = await frame.evaluate(() => {
    const e = window.__sawariEngine;
    const to = (done) => { window.__sawariTestWarp(); window.__run(25, 0, done); };
    to(() => e.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF');
    to(() => document.body.dataset.state === 'ride_summary');
    return document.body.dataset.state === 'ride_summary' && Boolean(e.currentGeo.map);
  });
  await page.waitForTimeout(1500);
  check('a whole ride, to the bill', bill);
  await atSizes('bill');
  for (const l of await linksOf(frame)) links.add(l);
  const own = `http://127.0.0.1:${game.address().port}/`;
  const wrong = [...links].filter((l) => l && !CREDITS.test(l) && !(l.startsWith(own) && /\.(txt|html)(\?.*)?$/.test(l)));
  check('links lead only to the credits of the map and to licences in the folder', (links.size > 3 || process.env.ONLY === 'buttons') && !wrong.length, wrong.join(' ') || `${links.size} links`);
  check('not one request to anybody but the SDK of the portal, from loading to the bill', !outside.length, outside.join(' '));
  check('no full screen, no turning, no worker, no window of its own', !(await frame.evaluate(() => window.__asked.length)), (await frame.evaluate(() => window.__asked)).join(' '));
  check('no errors', !errors.length, errors.join('; '));
  await context.close();
}

// ---- A laptop whose screen can be touched ------------------------------------------
{
  // This browser calls every device with a touch screen a phone; on a real laptop the mouse is the main pointer
  const { context, page, frame } = await start({ hasTouch: true }, () => {
    const { matchMedia } = window;
    window.matchMedia = (q) => (/pointer: coarse/.test(q) ? matchMedia('(max-width: 1px)') : matchMedia(q));
  });
  await frame.waitForSelector('.title-play');
  await frame.click('.title-play');
  await playing(frame);
  await page.waitForTimeout(600);
  const buttons = () => frame.evaluate(() => [...document.querySelectorAll('.touch-layer')].some((el) => el.checkVisibility() && el.childElementCount > 0));
  const [touch, coarse] = await frame.evaluate(() => [navigator.maxTouchPoints, matchMedia('(pointer: coarse)').matches]);
  const before = await buttons();
  await page.touchscreen.tap(640, 300);
  await page.waitForTimeout(600);
  const after = await buttons();
  check('a laptop with a touch screen: buttons only once it is touched', touch > 0 && !coarse && !before && after, JSON.stringify({ touch, coarse, before, after }));
  await context.close();
}

// ---- A phone -----------------------------------------------------------------------
{
  const { context, page, frame, outside, errors } = await start({ hasTouch: true, isMobile: true, viewport: { width: 780, height: 360 }, deviceScaleFactor: 2 });
  await frame.waitForSelector('.title-play');
  await frame.tap('.title-play');
  await playing(frame);
  await page.waitForTimeout(600);
  const r = await frame.evaluate(() => ({ buttons: [...document.querySelectorAll('.touch-layer')].some((el) => el.checkVisibility() && el.childElementCount > 0), asked: window.__asked }));
  check('a phone: buttons from the start, no full screen of its own', r.buttons && !r.asked.length, r.asked.join(' '));
  check('a phone: no request, no errors', !outside.length && !errors.length, [...outside, ...errors].join(' '));
  if (shots) await page.screenshot({ path: `${shots}/crazy-phone.png` });
  await context.close();
}

// ---- Storage refused; and a browser without 3D ----------------------------------------
{
  const { context, frame, errors } = await start({}, () => {
    const no = () => { throw new DOMException('Access is denied for this document.', 'SecurityError'); };
    for (const what of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) Object.defineProperty(window, what, { get: no });
  });
  await frame.waitForSelector('.title-play');
  await frame.click('.title-play');
  await playing(frame);
  check('drives where nothing may be stored', !errors.length, errors.join('; '));
  await context.close();
}
{
  const { context, frame, outside } = await start({}, () => { HTMLCanvasElement.prototype.getContext = () => null; });
  await frame.waitForSelector('#plain-why');
  const links = await linksOf(frame);
  check('without 3D: a word and a button, no way out', links.length === 1 && links[0].includes('index.html') && !outside.length, links.join(' '));
  await context.close();
}
check('no file is asked for that is not there', !missing.filter((u) => u !== '/favicon.ico').length, missing.join(' '));
await browser.close();
game.close();
portal.close();
console.log(bad ? `${bad} rules broken.` : 'Fit for the portal.');
process.exit(bad ? 1 : 0);
