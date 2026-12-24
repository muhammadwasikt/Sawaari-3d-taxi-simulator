#!/usr/bin/env node
/**
 * Opens every screen of the game at many screen sizes and reports controls that
 * overlap, leave the screen, are cut off, scroll or are too small, and any letter that is not English.
 *
 * Usage: node scripts/check-layout.mjs <url of a running build> [picture-dir] [WxH,WxH]
 * Needs playwright. Exits with 1 when something is wrong.
 */
import path from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, pictures = '', only = ''] = process.argv;
const ALL = '568x320 640x360 667x375 740x360 800x360 844x390 915x412 568x300 1024x768 1280x720 1920x1080 2560x1080';
/** width, height, touch, notch, turned (the phone is held upright) */
const views = (only || ALL.split(' ').join(',')).split(',').flatMap((s) => {
  const [w, h] = s.split('x').map(Number);
  const phone = h < 600;
  return phone ? [{ w, h, touch: true }, { w, h, touch: true, turned: true }, ...(w >= 740 ? [{ w, h, touch: true, notch: 47 }] : [])] : [{ w, h, touch: w === 1024 }];
});

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

/** Runs in the page: brings one screen up. */
function show(name) {
  const e = window.__sawariEngine;
  const ui = window.__sawariUi;
  const street = 'Boulevard of the New Constitution / Upper Saint Martins Lane';
  const far = 'Inokashira-dori Street';
  ui.settings.steeringMode = /wheel$/.test(name) ? 'wheel' : /tilt$/.test(name) ? 'tilt' : 'buttons';
  document.querySelector('.hint')?.remove();
  ui.firstRide.el = null;
  ui.offers = null;
  const [screen, page] = name.split(':');
  const tab = page?.replace(/-(wheel|tilt)$/, '');
  const save = ui.saveData;
  save.wallet = 98650;
  save.totalRidesCompleted = 128;
  save.totalDistanceM = 1284500;
  save.dailyEarnings = 720;
  const fare = {
    baseFare: 820, timeBonus: 0, tipBonus: 164, damagePenalty: 45, platformFee: 82, driverShare: 857, xpEarned: 120, satisfaction: 96,
    passengerName: 'Maximiliano', pickupLabel: street, dropoffLabel: far, distanceM: 2400, durationSec: 184, id: 'x', completedAt: Date.now(),
  };
  save.rideHistory = Array.from({ length: 8 }, () => fare);
  const driving = ['drive', 'offer', 'trip', 'police', 'wheel', 'tilt', 'toast', 'hint', 'inside', 'insidewheel'].includes(screen);
  document.body.dataset.view = screen.startsWith('inside') ? 'inside' : 'outside';
  // With a tank to fill there is one more entry in the pause menu
  e.fuelPercent = page === 'refuel' ? 40 : 100;
  const state = driving ? 'playing' : screen.startsWith('pause') ? 'paused' : screen === 'result' ? 'ride_summary' : 'title';
  document.body.classList.remove('stage-busy');
  ui.activeModal = 'none';
  ui.result = screen === 'result' ? { fare, xpBefore: save.xp > 400 ? 0 : save.xp, missions: ['first_fare', 'five_rides'] } : null;
  if (screen === 'result') save.xp = 5200;
  ui.toastMessage = screen === 'toast' ? 'Accident! Pedestrian hit.' : '';
  e.gameState = state;
  document.body.dataset.state = state;
  ui.gameState = state;
  if (screen === 'garage') {
    const [kind, page] = tab.split('-');
    const cars = [...document.querySelectorAll('x')];
    ui.activeModal = 'garage';
    ui.garage.close();
    ui.render();
    const owned = save.ownedVehicles[save.selectedVehicleId];
    owned.damage = { front: 40, rear: 22, left: 8, right: 0, windshield: 35, overallCondition: 72 };
    void cars;
    if (kind !== 'own') ui.garage.step(kind === 'buy' ? 1 : 4);
    if (page && page !== 'ask') ui.garage.tab = page;
    if (page === 'ask') ui.garage.asking = true;
    ui.garage.render();
  } else {
    if (['cities', 'career', 'settings', 'more', 'credits', 'feedback', 'install'].includes(screen)) ui.activeModal = screen;
    if (screen === 'career') ui.careerTab = tab;
    if (screen === 'settings') ui.settingsTab = tab;
    ui.render();
  }
  if (driving) {
    const job = { id: 'j' + Math.random(), passengerName: 'Maximiliano', baseFare: 96, vipMultiplier: 1.5, pickupLabel: street, dropoffLabel: far, satisfaction: 88, pickedUpAtMs: 1, estimatedDistanceM: 1840, state: 'EN_ROUTE_DROPOFF', routeNodeIds: [], pickupX: 0, pickupZ: 0, dropoffX: 200, dropoffZ: 0 };
    const active = ['trip', 'police', 'wheel', 'tilt', 'hint', 'inside', 'insidewheel'].includes(screen);
    if (screen === 'hint' || screen === 'offer') {
      ui.firstRide.start = ui.firstRide.start.bind(ui.firstRide);
      localStorage.removeItem('sawari_first_ride_done_v1');
      ui.firstRide.start(document.getElementById('ui-root'), 0);
    }
    const t = {
      speedKmh: 128, gear: '5', rpmNormalized: 0.8, surfaceType: 'shoulder', conditionPercent: 48, damage: {}, playerX: 0, playerZ: 0, playerHeadingRad: 0, fuelPercent: 20,
      activeJob: active ? job : null, activeRouteNodeIds: [], pendingDispatchOffer: screen === 'offer' || screen === 'toast' ? { job, secondsRemaining: 24, progressRatio: 0.8 } : null,
      navInstruction: active ? { maneuver: 'slight_left', streetName: street, distanceToTurnM: 1250, remainingDistanceM: 1840, wrongWay: screen === 'wheel', recalculated: true } : null,
      nearestDistToTargetM: 300, driverPriority: 87, availableJobs: [], fpsEstimate: 60, scene: screen === 'police',
      emergencyStatus: screen === 'police' ? { policeActive: true, policeStopActive: true, policeStopCaption: 'sayGreet', policeDistanceM: 40, fineAmount: 250, ambulanceActive: true, ambulanceState: 'en_route', ambulanceDistanceM: 320 } : undefined,
    };
    ui.hud.update(t);
    ui.firstRide.update(t, true);
    ui.firstRide.setVisible(true);
  }
}

/** Runs in the page: lists what is wrong with the screen that is showing. */
function inspect({ driving, turned }) {
  const W = turned ? innerHeight : innerWidth;
  const H = turned ? innerWidth : innerHeight;
  const fit = document.getElementById('ui-fit');
  const scale = Number(getComputedStyle(fit).getPropertyValue('--fit')) || 1;
  const rect = (el) => {
    const r = el.getBoundingClientRect();
    return turned ? { l: r.top, t: innerWidth - r.right, r: r.bottom, b: innerWidth - r.left } : { l: r.left, t: r.top, r: r.right, b: r.bottom };
  };
  const seen = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const label = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}${el.textContent.trim() ? `"${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 22)}"` : ''}`;
  const out = [];
  const inStrip = (el) => el.closest('.gar-strip') && !el.matches('.gar-strip');
  const asking = document.querySelector('.gar-ask');
  const all = [...fit.querySelectorAll('*')].filter((el) => seen(el) && !(asking && !asking.contains(el)));

  const items = all.filter((el) => el.matches('button, a, input, select, textarea, h1, h2, h3, h4, p, .trip, .offer, .hint, .dash, .gauges, #hud-minimap, .purse, .caption, .toast, .gar-side, .gar-name, .g-chip, .lvl, .logo, .set > span, .facts > div, .surface, .gar-stat, .gar-facts > div, .status, .sum, .stars, .steer, .touch-wheel, .steer-gauge, .try-wheel, .set-note, .city, .missions li, .rides li, .earned, .xp, .news, .keys > div') && !inStrip(el));
  for (let i = 0; i < items.length; i++) {
    const a = rect(items[i]);
    if (a.l < -1 || a.t < -1 || a.r > W + 1 || a.b > H + 1) out.push(`OUTSIDE ${label(items[i])} ${[a.l, a.t, a.r, a.b].map(Math.round)}`);
    for (let j = i + 1; j < items.length; j++) {
      if (items[i].contains(items[j]) || items[j].contains(items[i])) continue;
      const b = rect(items[j]);
      // Links that wrap within a sentence share a box without touching
      if (items[i].matches('p a') && items[j].matches('p a')) continue;
      const x = Math.min(a.r, b.r) - Math.max(a.l, b.l);
      const y = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      if (x > 1.5 && y > 1.5) out.push(`OVERLAP ${label(items[i])} x ${label(items[j])} ${Math.round(x)}x${Math.round(y)}`);
    }
  }
  for (const el of all) {
    const s = getComputedStyle(el);
    const hidden = /hidden|clip|auto|scroll/;
    if (el.matches('.gar-strip, textarea, .load-bar, .gar-bar, .offer-bar, svg, svg *, input, img, canvas') || inStrip(el)) continue;
    if (/auto|scroll/.test(s.overflowY + s.overflowX)) out.push(`SCROLLS ${label(el)}`);
    if ((hidden.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1) || (hidden.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1)) out.push(`CUT ${label(el)}`);
    if (el.matches('.sheet-body, .gar-panel, .gar-side, .result-card, .g-btn, .g-chip, .city-in, .tabs button, .seg button') && (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2)) out.push(`TOO FULL ${label(el)} ${el.scrollWidth - el.clientWidth},${el.scrollHeight - el.clientHeight}`);
    if (el.matches('button, input, select')) {
      const r = rect(el);
      const w = el.matches('.switch, [type=range]') ? 99 : r.r - r.l;
      if (w < 43.5 || r.b - r.t < (el.matches('.switch') ? 33 : 43.5)) out.push(`SMALL ${label(el)} ${Math.round(r.r - r.l)}x${Math.round(r.b - r.t)}`);
    }
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (own && parseFloat(s.fontSize) * scale < 11.95) out.push(`TINY TEXT ${label(el)} ${(parseFloat(s.fontSize) * scale).toFixed(1)}`);
  }
  if (driving) {
    // The road ahead and the taxi stay free
    const zone = { l: W * 0.41, r: W * 0.59, t: H * 0.45, b: H * 0.86 };
    for (const el of all.filter((x) => x.matches('button, .trip, .offer, .hint, .dash, .gauges, #hud-minimap, .purse, .toast, .surface, .alerts p'))) {
      const a = rect(el);
      if (Math.min(a.r, zone.r) - Math.max(a.l, zone.l) > 1 && Math.min(a.b, zone.b) - Math.max(a.t, zone.t) > 1) out.push(`COVERS ROAD ${label(el)}`);
    }
  }
  for (const el of all) {
    const words = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).concat(['aria-label', 'title', 'placeholder', 'alt'].map((a) => el.getAttribute(a) ?? '')).join(' ');
    const odd = words.match(/(?!\p{ASCII})[\p{L}\p{Nd}]/gu);
    if (odd) out.push(`NOT ENGLISH ${label(el)} ${[...new Set(odd)].join('')}`);
  }
  return [...new Set(out)];
}

const SCREENS = [
  'title', 'cities', 'career:progress', 'career:missions', 'career:rides', 'settings:game', 'settings:controls', 'settings:controls-wheel', 'settings:controls-tilt', 'settings:camera', 'settings:sound', 'settings:graphics',
  'more', 'credits', 'feedback', 'install', 'pause', 'pause:refuel', 'garage:own-stats', 'garage:own-upgrades', 'garage:own-paint', 'garage:own-repair', 'garage:buy-stats', 'garage:buy-ask',
  'garage:locked-stats', 'drive', 'offer', 'trip', 'hint', 'police', 'wheel', 'tilt', 'toast', 'inside', 'insidewheel', 'result',
];
let bad = 0;
let checked = 0;
for (const touch of [true, false]) {
  const mine = views.filter((v) => Boolean(v.touch) === touch);
  if (!mine.length) continue;
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  const page = await context.newPage();
  // A motion sensor that answers, so that the tilt screens stay as they are
  await page.addInitScript(() => {
    DeviceOrientationEvent.requestPermission = () => Promise.resolve('granted');
    setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 0, gamma: -50 })), 100);
  });
  const cdp = await context.newCDPSession(page);
  await page.goto(`${url}?debug=1`);
  await page.waitForFunction(() => window.__sawariUi && document.body.dataset.state === 'title', null, { timeout: 60000 });
  await page.addStyleTag({ content: '*, *::before { animation: none !important; transition: none !important }' });
  await page.evaluate(() => {
    const e = window.__sawariEngine;
    e.renderer.setAnimationLoop(null);
    e.stopSoftwareGlLoop?.();
  });
  for (const v of mine) {
    await page.setViewportSize(v.turned ? { width: v.h, height: v.w } : { width: v.w, height: v.h });
    // A landscape phone has its notch on one side; browsers report the same room on both
    const n = v.notch ?? 0;
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: n, leftMax: n, right: n, rightMax: n, bottom: n ? 21 : 0, bottomMax: n ? 21 : 0, top: 0, topMax: 0 } }).catch(() => {});
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    const name = `${v.w}x${v.h}${v.turned ? ' turned' : ''}${v.notch ? ' notch' : ''}`;
    for (const screen of SCREENS) {
      await page.evaluate(show, screen);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
      const found = await page.evaluate(inspect, { driving: ['drive', 'offer', 'trip', 'hint', 'wheel', 'tilt', 'toast', 'inside', 'insidewheel'].includes(screen), turned: Boolean(v.turned) });
      checked++;
      for (const f of found) console.log(`${name} ${screen}: ${f}`);
      bad += found.length;
      if (pictures) await page.screenshot({ path: path.join(pictures, `${name.replace(/ /g, '_')}_${screen.replace(':', '-')}.png`) });
  }
}
  await context.close();
}
console.log(`${checked} screens checked, ${bad} problems`);
await browser.close();
process.exit(bad ? 1 : 0);
