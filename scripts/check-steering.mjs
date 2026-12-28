#!/usr/bin/env node
/**
 * Drives the running game with real multi-touch in every steering mode and from both cameras.
 *
 * Usage: node scripts/check-steering.mjs <url of a running build> [folder for pictures] [car]
 * Needs playwright. The motion sensor is imitated; how it feels in the hand needs a real phone.
 */
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, pictures = '', car = 'compact_hatch'] = process.argv;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` (${detail})`}`);
};
const round = (v) => Math.round(v * 100) / 100;

async function open(mode, camera, { sensor = true, w = 844, h = 390 } = {}) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  const page = await context.newPage();
  page.on('pageerror', (e) => check('no page error', false, e.message));
  await page.addInitScript(([mode, camera, sensor]) => {
    localStorage.setItem('sawari_first_ride_done_v1', '1');
    localStorage.setItem('sawari_settings_v1', JSON.stringify({ steeringMode: mode, cameraMode: camera, graphicsQuality: camera === 'inside' ? 'medium' : 'lowest', trafficDensity: 0.1, pedestrianDensity: 0.1 }));
    if (sensor) DeviceOrientationEvent.requestPermission = () => Promise.resolve('granted');
    // The phone in the hand: 55 degrees from level, turned like a wheel by `window.__turn`
    window.__turn = 0;
    // From parts of the stage to the window: the stage may be turned in it, one way or the other
    window.__glass = (x, y) => {
      const { a, b } = new DOMMatrixReadOnly(getComputedStyle(document.getElementById('stage')).transform);
      if (b > 0.5) return { x: (1 - y) * innerWidth, y: x * innerHeight };
      if (b < -0.5) return { x: y * innerWidth, y: (1 - x) * innerHeight };
      return a < 0 ? { x: (1 - x) * innerWidth, y: (1 - y) * innerHeight } : { x: x * innerWidth, y: y * innerHeight };
    };
    if (sensor) setInterval(() => {
      const [s, a] = [(55 * Math.PI) / 180, (window.__turn * Math.PI) / 180];
      const [r, t, o] = [-Math.sin(s) * Math.sin(a), Math.sin(s) * Math.cos(a), Math.cos(s)];
      const turned = ((screen.orientation.angle + (innerHeight > innerWidth ? 90 : 0) + (window.__flip ? 180 : 0)) * Math.PI) / 180;
      const x = r * Math.cos(turned) + t * Math.sin(turned);
      const y = -r * Math.sin(turned) + t * Math.cos(turned);
      const event = new DeviceOrientationEvent('deviceorientation', { alpha: 0, gamma: (Math.atan(-x / o) * 180) / Math.PI, beta: (Math.atan2(y, o / Math.cos(Math.atan(-x / o))) * 180) / Math.PI });
      window.dispatchEvent(event);
    }, 33);
  }, [mode, camera, sensor]);
  await page.goto(`${url}?debug=1&autostart=1&city=metro_central`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 90000 });
  await page.evaluate((car) => {
    const e = window.__sawariEngine;
    const s = e.saveData;
    if (s.selectedVehicleId !== car) {
      s.ownedVehicles[car] ??= { ...s.ownedVehicles.compact_hatch, vehicleId: car };
      const n = { ...s, selectedVehicleId: car };
      window.__sawariUi.onSaveUpdated(n);
      e.refreshPlayerAppearance(n);
    }
  }, car);
  if (camera === 'inside') await page.waitForFunction((tuk) => { const { cockpit, playerModel } = window.__sawariEngine; return document.body.dataset.view === 'inside' && cockpit?.shown && cockpit.model === playerModel && cockpit.isTuk === tuk; }, car === 'city_tuk_tuk', { timeout: 30000 });
  await page.waitForTimeout(1200);
  const cdp = await context.newCDPSession(page);
  const fingers = new Map();
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...fingers].map(([id, p]) => ({ id, x: p.x, y: p.y })) });
  return {
    page,
    context,
    shot: (name) => pictures && page.screenshot({ path: `${pictures}/steer_${name}.png` }),
    down: async (id, p) => (fingers.set(id, p), send('touchStart')),
    move: async (id, p) => (fingers.set(id, p), send('touchMove')),
    up: async (id) => {
      const p = fingers.get(id);
      fingers.delete(id);
      return cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: p ? [{ id, x: p.x, y: p.y }] : [] });
    },
    state: () => page.evaluate(() => {
      const e = window.__sawariEngine;
      const c = window.__sawariUi.controls;
      const i = e.gatherControlInput(0.016);
      const u = e.cockpit;
      return { hand: e.analogSteer, steer: i.steer, gas: i.throttle, brake: i.brake, park: i.handbrake, horn: e.hornHeld, angle: (c.wheel.angle * 180) / Math.PI, held: c.wheel.held, drawn: u?.shown ? (u.wheel.rotation.z * 180) / Math.PI || (-u.wheel.rotation.y * 180) / Math.PI : null, hands: u?.shown ? u.hands.some((h) => h.arm.visible) : null, heading: e.getPlayerHeadingRad(), speed: e.speedKmh };
    }),
    middle: (selector) => page.evaluate((s) => {
      const r = [...document.querySelectorAll(s)].find((x) => x.getBoundingClientRect().width > 0).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: Math.min(r.width, r.height) / 2 };
    }, selector),
  };
}

/** How far the finger has to move for a turn, as points on the screen. */
const flatRim = (m, deg, r = 0.84) => ({ x: m.x + Math.cos((deg * Math.PI) / 180) * m.r * r, y: m.y + Math.sin((deg * Math.PI) / 180) * m.r * r });

/** The player turns the phone the other way round while the game is paused. */
async function otherWay(page) {
  await page.evaluate(() => { window.__sawariEngine.setGameState('paused'); window.__flip = true; });
  await page.waitForFunction(() => document.documentElement.classList.contains('other-way'), null, { timeout: 6000 });
  await page.evaluate(() => window.__sawariEngine.setGameState('playing'));
  await page.waitForTimeout(900);
}

async function wheel(camera, size, flip = false) {
  const g = await open('wheel', camera, size);
  if (flip) await otherWay(g.page);
  const { page } = g;
  const inside = camera === 'inside';
  const tag = `wheel ${camera}${size ? ' upright phone' : ''}${flip ? ', other way round' : ''}`;
  // Points on the rim of the wheel that the player sees
  const rim = inside
    ? (deg, r = 1) => page.evaluate(([deg, r]) => {
        const e = window.__sawariEngine;
        const u = e.cockpit;
        const a = (deg * Math.PI) / 180;
        if (u.isTuk) {
          // Along the bar, in the car's own upright picture; __glass turns it to the phone's glass
          const [m, end] = [0, 0.26].map((x) => u.wheel.parent.localToWorld(e.camera.position.clone().set(-x, 0, 0)).project(e.camera));
          const [wide, high] = e.camera.aspect > 1 && innerWidth < innerHeight ? [innerHeight, innerWidth] : [innerWidth, innerHeight];
          const w = ((end.x - m.x) / 2) * wide;
          return window.__glass(0.5 + m.x / 2 + (Math.cos(a) * w * r) / wide, 0.5 - m.y / 2 + (Math.sin(a) * w * r) / high);
        }
        const p = e.camera.position.clone().set(-Math.cos(a) * 0.185 * r, -Math.sin(a) * 0.185 * r, 0);
        u.wheel.parent.localToWorld(p).project(e.camera);
        return window.__glass(0.5 + p.x / 2, 0.5 - p.y / 2);
      }, [deg, r])
    : async (deg, r = 1) => flatRim(await g.middle('.touch-wheel'), deg, 0.85 * r);
  const bar = inside && (await page.evaluate(() => window.__sawariEngine.cockpit.isTuk));
  const from = bar ? 0 : 180;
  const turn = bar ? 20 : 60;
  if (!inside) {
    const m = await g.middle('.touch-wheel');
    check(`${tag}: at least 150 px`, m.r * 2 >= 150, round(m.r * 2));
  } else {
    check(`${tag}: no second wheel`, await page.evaluate(() => document.querySelector('.touch-steer').getBoundingClientRect().width === 0));
    check(`${tag}: no hands on it`, (await g.state()).hands === false);
  }
  await g.shot(`${camera}_wheel`);

  await g.down(1, await g.middle('.gas'));
  await page.waitForTimeout(900);
  await g.down(2, await rim(from));
  await page.waitForTimeout(80);
  const straight = (await g.state()).heading;
  check(`${tag}: no jump at touch`, Math.abs((await g.state()).angle) < 1.5, round((await g.state()).angle));
  for (let d = 0; d <= turn; d += turn / 10) await g.move(2, await rim(from + d));
  await page.waitForTimeout(400);
  let s = await g.state();
  // The car leans as it turns, which moves the rim a little below the finger
  check(`${tag}: turns as far as the finger`, Math.abs(s.angle - turn) < 5, `${round(s.angle)} of ${turn}`);
  if (inside) check(`${tag}: the car's own wheel follows`, Math.abs(s.drawn - s.angle) < 2, `${round(s.drawn)}`);
  check(`${tag}: gas and wheel together, right is right`, s.gas === 1 && s.steer < -0.05, `gas ${s.gas} steer ${round(s.steer)}`);
  const before = s;
  await page.evaluate(() => { window.__sawariUi.render(); window.__sawariUi.render(); });
  await page.waitForTimeout(80);
  s = await g.state();
  check(`${tag}: a redraw takes nothing away`, s.held && s.gas === 1 && Math.abs(s.angle - before.angle) < 4, `${round(s.angle)}`);
  for (let d = turn; d <= turn * 1.5; d += turn / 10) await g.move(2, await rim(from + d, bar ? 1 : 1.3));
  await page.waitForTimeout(80);
  s = await g.state();
  check(`${tag}: and it still follows, outside the rim too`, Math.abs(s.angle - turn * 1.5) < 6, `${round(s.angle)} of ${turn * 1.5}`);
  await g.shot(`${camera}_turned`);
  await page.waitForTimeout(500);
  const later = await g.state();
  check(`${tag}: the car turns right`, Math.sin(later.heading - straight) < -0.01, `${round(((later.heading - straight) * 180) / Math.PI)} deg at ${round(later.speed)} km/h`);
  await g.up(2);
  const path = [];
  for (let i = 0; i < 12; i++) {
    path.push(round((await g.state()).angle));
    await page.waitForTimeout(60);
  }
  check(`${tag}: comes back smoothly`, path[0] > 5 && path.every((v, i) => i === 0 || v <= path[i - 1]) && path.at(-1) < path[0] * 0.75, path.join(' '));
  await page.waitForTimeout(1800);
  check(`${tag}: to straight ahead, gas still held`, (await g.state()).angle === 0 && (await g.state()).gas === 1);

  const hub = inside
    ? await page.evaluate(() => {
        const e = window.__sawariEngine;
        const p = e.camera.position.clone();
        e.cockpit.hub.getWorldPosition(p).project(e.camera);
        return window.__glass(0.5 + p.x / 2, 0.5 - p.y / 2);
      })
    : await g.middle('.touch-wheel');
  await g.down(3, hub);
  await page.waitForTimeout(150);
  const pressed = await g.state();
  for (let i = 1; i <= 8; i++) await g.move(3, { x: hub.x + i * 8, y: hub.y - i * 5 });
  await page.waitForTimeout(80);
  s = await g.state();
  check(`${tag}: horn in the middle, held, never steers`, pressed.horn && s.horn && s.angle === 0);
  await g.up(3);
  check(`${tag}: horn ends`, !(await g.state()).horn);

  await g.down(4, await rim(from));
  await g.move(4, await rim(from + turn / 2));
  await page.evaluate(() => window.__sawariEngine.setGameState('paused'));
  await page.evaluate(() => window.__sawariEngine.setGameState('playing'));
  s = await g.state();
  check(`${tag}: a pause lets everything go`, s.gas === 0 && s.steer === 0 && !s.held);
  await g.up(4);
  await g.up(1);
  await g.context.close();
}

async function arrows(camera) {
  const g = await open('buttons', camera);
  await g.down(1, await g.middle('.gas'));
  await g.down(2, await g.middle('[data-hold=left]'));
  await g.page.waitForTimeout(700);
  let s = await g.state();
  check(`arrows ${camera}: gas and left together`, s.gas === 1 && s.steer > 0.2, `steer ${round(s.steer)} at ${round(s.speed)} km/h`);
  if (camera === 'inside') check('arrows inside: hands on the wheel', s.hands === true);
  await g.page.evaluate(() => window.__sawariUi.render());
  s = await g.state();
  check(`arrows ${camera}: held through a redraw`, s.gas === 1 && s.steer > 0.15);
  await g.down(3, await g.middle('.brake'));
  s = await g.state();
  check(`arrows ${camera}: three fingers`, s.gas === 1 && s.steer > 0.1 && s.brake === 1);
  await g.shot(`${camera}_arrows`);
  for (const id of [1, 2, 3]) await g.up(id);
  // Back to the middle within a moment, and then at most the gentle help along the road
  await g.page.waitForTimeout(400);
  s = await g.state();
  check(`arrows ${camera}: all let go`, s.gas === 0 && Math.abs(s.steer) < 0.12 && s.brake === 0, round(s.steer));
  // Down and up in one go: on a slow machine each would wait for a picture, and a long tap is a handbrake
  const p = await g.middle('.park');
  await Promise.all([g.down(1, p), g.up(1)]);
  await new Promise((done) => setTimeout(done, 150));
  check(`arrows ${camera}: a tap on P parks`, (await g.state()).park);
  await g.shot(`${camera}_parked`);
  await g.down(1, await g.middle('.gas'));
  check(`arrows ${camera}: the gas lets the car go again`, !(await g.state()).park);
  // A second finger on a button of the display, which makes no click of its own
  await g.down(2, await g.middle('[data-action=pause-game]'));
  await g.up(2);
  await g.page.waitForTimeout(600);
  check(`arrows ${camera}: pause works while the gas is held`, (await g.page.evaluate(() => document.body.dataset.state)) === 'paused');
  await g.context.close();
}

/** Waits until the steering stands still: software rendering makes this machine slow. */
async function settled(page) {
  await page.waitForTimeout(700);
  await page.evaluate(async () => {
    const { tilt } = window.__sawariUi.controls;
    for (let last = NaN, same = 0; same < 4; same = Math.abs(tilt.value - last) < 0.002 ? same + 1 : 0) {
      last = tilt.value;
      await new Promise((r) => setTimeout(r, 80));
    }
  });
}

// What the hand asks for; how much of it the tyres hold depends on the speed
async function tilt(camera, size, flip = false) {
  const g = await open('tilt', camera, size);
  if (flip) await otherWay(g.page);
  const tag = `tilt ${camera}${size ? ' upright phone' : ''}${flip ? ', other way round' : ''}`;
  const { page } = g;
  let s = await g.state();
  check(`${tag}: works from the start, straight`, s.hand === 0 && (await page.evaluate(() => window.__sawariUi.controls.tilt.hasData)));
  await g.down(1, await g.middle('.gas'));
  await page.evaluate(() => (window.__turn = 20));
  await settled(page);
  s = await g.state();
  check(`${tag}: turned right steers right`, s.hand < -0.2 && s.gas === 1, round(s.hand));
  await g.shot(`${camera}_tilt${size ? '_upright' : ''}`);
  const right = s.hand;
  await page.evaluate(() => (window.__turn = -20));
  await settled(page);
  s = await g.state();
  check(`${tag}: left is the same the other way`, Math.abs(s.hand + right) < 0.05, round(s.hand));
  await g.down(2, await g.middle('.tilt-centre'));
  await g.up(2);
  await page.waitForTimeout(700);
  check(`${tag}: Centre makes this straight ahead`, (await g.state()).hand === 0);
  await page.evaluate(() => (window.__turn = 0));
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.__sawariEngine.setGameState('paused'); window.__turn = 10; });
  await page.waitForTimeout(200);
  await page.evaluate(() => window.__sawariEngine.setGameState('playing'));
  await page.waitForTimeout(900);
  check(`${tag}: centred again after a pause`, (await g.state()).hand === 0);
  await g.context.close();
}

async function noSensor() {
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('sawari_first_ride_done_v1', '1');
    localStorage.setItem('sawari_settings_v1', JSON.stringify({ steeringMode: 'tilt', graphicsQuality: 'lowest' }));
    DeviceOrientationEvent.requestPermission = () => Promise.resolve('granted');
  });
  await page.goto(`${url}?debug=1&autostart=1&city=metro_central`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 90000 });
  // Counted from the first driven picture, which takes long without a graphics card
  await page.waitForFunction(() => document.getElementById('loader').hidden, null, { timeout: 90000 });
  await page.waitForFunction(() => window.__sawariUi.settings.steeringMode === 'buttons' && document.querySelector('#hud-toast').textContent, null, { timeout: 15000, polling: 100 }).catch(() => {});
  const r = await page.evaluate(() => [window.__sawariUi.settings.steeringMode, document.querySelector('.steer') !== null, document.querySelector('#hud-toast').textContent]);
  check('no sensor: says so and shows the arrows', r[0] === 'buttons' && r[1] && r[2].length > 10, r.join(', '));
  await context.close();
}

await Promise.all([wheel('chase'), wheel('inside')]);
await Promise.all([arrows('chase'), arrows('inside'), noSensor()]);
await Promise.all([tilt('chase'), tilt('inside'), tilt('chase', { w: 390, h: 844 })]);
await Promise.all([wheel('chase', { w: 390, h: 844 }), wheel('inside', { w: 390, h: 844 }), tilt('chase', { w: 390, h: 844 }, true)]);
await Promise.all([wheel('inside', { w: 390, h: 844 }, true), tilt('chase', undefined, true)]);
await browser.close();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
