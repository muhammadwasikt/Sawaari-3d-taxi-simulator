#!/usr/bin/env node
/**
 * Everything that must stand still or be tidied away when the player pauses, leaves, restarts
 * or comes back: offers, the bill, sound, fuel, settings and the sums of the day.
 *
 * Usage: node scripts/check-states.mjs <url of a running build>. Needs playwright.
 */
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2];
let bad = 0;
const check = (what, ok, detail = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ` ${detail}`}`);
};
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
async function open(settings = {}, storage = {}) {
  const context = await browser.newContext({ viewport: { width: 740, height: 360 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.on('pageerror', (e) => check('no page error', false, e.message));
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await page.addInitScript(pretendGpu, { graphicsQuality: 'lowest', trafficDensity: 0.2, ...settings });
  await page.addInitScript((s) => Object.entries(s).forEach(([k, v]) => { if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }), storage);
  await page.goto(`${url}?debug=1&autostart=1&city=metro_central`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 110000 });
  await page.waitForTimeout(1500);
  return page;
}
const jobs = [
  async () => {
    const page = await open();
    const left = () => page.evaluate(() => window.__sawariEngine.jobs.getPendingOfferView(window.__sawariEngine.playMs)?.secondsRemaining ?? null);
    await page.waitForFunction(() => window.__sawariEngine.jobs.pendingDispatchOffer, null, { timeout: 30000 });
    const priority = await page.evaluate(() => window.__sawariEngine.saveData.driverPriority);
    for (const state of ['paused', 'title', 'ride_summary']) {
      await page.evaluate((s) => window.__sawariEngine.setGameState(s), state);
      const before = await left();
      await page.waitForTimeout(3500);
      check(`the offer waits: ${state}`, before !== null && (await left()) === before, `${before} -> ${await left()}`);
      await page.evaluate(() => window.__sawariEngine.setGameState('playing'));
    }
    check('no priority lost meanwhile', priority === (await page.evaluate(() => window.__sawariEngine.saveData.driverPriority)));
    await page.close();
  },
  async () => {
    const page = await open();
    await page.evaluate(autodrive);
    const r = await page.evaluate(() => {
      const e = window.__sawariEngine;
      window.__run(1);
      e.acceptDispatchOffer();
      window.__sawariTestWarp();
      window.__run(20, 0, () => e.jobs.activeJob?.state === 'EN_ROUTE_DROPOFF');
      const time0 = e.playMs;
      e.setGameState('paused');
      window.__run(4);
      const held = e.playMs === time0;
      e.setGameState('playing');
      window.__sawariTestWarp();
      window.__run(25, 0, () => e.farewell);
      const saying = Boolean(e.farewell);
      e.setGameState('paused');
      return { held, saying };
    });
    check('the time of a ride stands still in the pause', r.held);
    await page.evaluate(() => { performance.now = () => Date.now(); });
    await page.click('[data-action=restart-shift]');
    await page.waitForTimeout(2500);
    const after = await page.evaluate(() => {
      const e = window.__sawariEngine;
      e.setGameState('playing');
      window.__run(5);
      return { state: document.body.dataset.state, passenger: Boolean(e.pedestrians.passenger?.rig.root.visible && !e.jobs.activeJob), farewell: e.farewell };
    });
    check('a restart during the goodbye leaves no bill and no passenger', r.saying && after.state === 'playing' && !after.passenger && !after.farewell, JSON.stringify({ ...r, ...after }));
    await page.close();
  },
  async () => {
    const page = await open();
    await page.mouse.click(370, 100);
    await page.evaluate(() => { window.__sawariEngine.sound.unlock(); window.__sawariEngine.setHorn(true); });
    await page.waitForTimeout(500);
    const hide = (hidden) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
    const seen = () => page.evaluate(() => ({ state: document.body.dataset.state, sound: window.__sawariEngine.sound.ctx?.state, horn: window.__sawariEngine.hornHeld }));
    const first = await seen();
    await hide(true);
    await page.waitForTimeout(500);
    const gone = await seen();
    await hide(false);
    await page.waitForTimeout(500);
    const back = await seen();
    check('hidden: the game pauses, sound and horn stop', first.sound === 'running' && first.horn && gone.state === 'paused' && gone.sound === 'suspended' && !gone.horn, JSON.stringify([first, gone]));
    check('back again: the pause menu, and sound can play', back.state === 'paused' && back.sound === 'running', JSON.stringify(back));
    await page.evaluate(() => window.__sawariEngine.sound.setMuted(true));
    await page.reload();
    await page.waitForFunction(() => window.__sawariEngine, null, { timeout: 60000 });
    check('sound off is remembered', await page.evaluate(() => window.__sawariEngine.sound.isMuted()));
    await page.close();
  },
  async () => {
    const page = await open();
    await page.evaluate(autodrive);
    const r = await page.evaluate(() => {
      const e = window.__sawariEngine;
      e.jobs.pendingDispatchOffer = null;
      e.fuelPercent = 15.01;
      e.acceptDispatchOffer();
      window.__run(1);
      e.acceptDispatchOffer();
      window.__run(4, 14);
      const warned = e.fuelWarned;
      e.fuelPercent = 1;
      let top = 0;
      window.__run(3, 20);
      for (let i = 0; i < 240; i++) { window.__step(false, 20); top = Math.max(top, e.speedKmh); }
      performance.now = () => Date.now();
      e.setGameState('paused');
      return { warned, top, wallet: window.__sawariUi.saveData.wallet };
    });
    check('low fuel is announced', r.warned);
    check('an empty tank limps but moves', r.top > 8 && r.top < 36, `${r.top}`);
    await page.click('[data-action=refuel]');
    const full = await page.evaluate(() => ({ fuel: window.__sawariEngine.fuel, wallet: window.__sawariUi.saveData.wallet }));
    check('filling up costs a little', full.fuel > 95 && full.wallet < r.wallet && full.wallet > r.wallet - 60, JSON.stringify([r.wallet, full]));
    await page.evaluate(() => {
      const e = window.__sawariEngine;
      e.fuelPercent = 1;
      window.__sawariUi.onSaveUpdated({ ...e.saveData, wallet: 0 });
      e.setGameState('playing');
      e.setGameState('paused');
    });
    await page.click('[data-action=refuel]');
    check('without money there is enough to go on', await page.evaluate(() => window.__sawariEngine.fuel >= 20 && window.__sawariUi.saveData.wallet === 0));
    await page.close();
  },
  async () => {
    const page = await open({ language: 'xx', graphicsQuality: 'best', steeringMode: 7, cameraMode: 'moon', timeOfDay: null, weather: 'snow', masterVolume: 'loud', trafficDensity: 1e9, keyBindings: { brake: 3 } });
    await page.evaluate(() => window.__sawariEngine.setGameState('paused'));
    await page.click('[data-open-modal=settings]');
    await page.waitForTimeout(400);
    const s = await page.evaluate(() => ({ tabs: document.querySelectorAll('[data-settings-tab]').length, language: window.__sawariUi.settings.language, traffic: window.__sawariUi.settings.trafficDensity }));
    check('unknown settings fall back and the settings open', s.tabs > 2 && s.language === 'en' && s.traffic <= 2, JSON.stringify(s));
    await page.evaluate(() => {
      const ui = window.__sawariUi;
      ui.onSaveUpdated({ ...window.__sawariEngine.saveData, dailyEarnings: 777, dailyDateKey: '2020-01-01' });
      ui.closeModal();
    });
    await page.click('[data-open-modal=career]');
    await page.waitForTimeout(300);
    check("yesterday's earnings are not today's", !(await page.locator('.goal b').innerText()).includes('777'));
    await page.close();
  },
];
await Promise.all([0, 1, 2].map(async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await job().catch((e) => check('check ran through', false, e.message.split('\n')[0]));
}));
await browser.close();
console.log(bad ? `${bad} FAILED` : 'All states are tidy.');
process.exit(bad ? 1 : 0);
