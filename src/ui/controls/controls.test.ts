import assert from 'node:assert/strict';
import test from 'node:test';
import { TiltSteering, flatness, turnOf, upOnScreen } from './tilt';
import { WheelTurn, wheelLock } from './wheel';

const RAD = Math.PI / 180;

/**
 * Pose of a phone as the browser reports it. The screen stands `stand` degrees from level
 * (90 is upright, more leans towards the player) and is turned to the right by `turn`
 * degrees about its own middle like a wheel, then tipped by `tip` with its right edge down.
 */
function pose(stand: number, turn: number, screenAngle: number, tip = 0) {
  // World up on the screen's axes, then on the phone's own
  let [r, t, o] = [0, Math.sin(stand * RAD), Math.cos(stand * RAD)];
  [r, t] = [r * Math.cos(turn * RAD) - t * Math.sin(turn * RAD), r * Math.sin(turn * RAD) + t * Math.cos(turn * RAD)];
  [r, o] = [r * Math.cos(tip * RAD) - o * Math.sin(tip * RAD), r * Math.sin(tip * RAD) + o * Math.cos(tip * RAD)];
  const s = screenAngle * RAD;
  const x = r * Math.cos(s) + t * Math.sin(s);
  const y = -r * Math.sin(s) + t * Math.cos(s);
  // beta from -180 to 180 and gamma from -90 to 90, as in the standard
  const sign = o < 0 ? -1 : 1;
  const gamma = Math.atan2(-x * sign, Math.abs(o)) / RAD;
  const beta = Math.atan2(y, sign * Math.hypot(x, o)) / RAD;
  return { beta, gamma };
}

const settle = (tilt: TiltSteering, p: { beta: number; gamma: number }, angle: number, seconds = 0.6, hz = 60) => {
  const every = Math.round(60 / hz);
  for (let i = 0; i < seconds * 60; i++) {
    if (i % every === 0) tilt.sample(p.beta, p.gamma, angle);
    tilt.tick(1 / 60);
  }
  return tilt.value;
};

test('a phone turned like a wheel reports its true angle, however it leans', () => {
  for (const screen of [0, 90, 180, 270]) {
    for (const stand of [32, 45, 60, 80, 89, 90, 91, 100, 115]) {
      for (const turn of [-40, -30, -10, 0, 10, 30, 40]) {
        const p = pose(stand, turn, screen);
        const up = upOnScreen(p.beta, p.gamma, screen);
        const got = turnOf(up, flatness(upOnScreen(pose(stand, 0, screen).beta, pose(stand, 0, screen).gamma, screen)));
        assert.ok(Math.abs(got - turn) < 3.2, `screen ${screen} stand ${stand} turn ${turn}: ${got.toFixed(1)}`);
      }
    }
  }
});

test('a phone lying in the hand steers by tipping it', () => {
  const p = pose(4, 0, 90, 20);
  assert.ok(Math.abs(turnOf(upOnScreen(p.beta, p.gamma, 90), 1) - 20) < 2);
});

test('passing upright changes nothing', () => {
  let last = 0;
  for (let stand = 60; stand <= 120; stand += 0.5) {
    const p = pose(stand, 15, 90);
    const got = turnOf(upOnScreen(p.beta, p.gamma, 90), 0);
    if (stand > 60) assert.ok(Math.abs(got - last) < 0.5, `jump at ${stand}: ${last} to ${got}`);
    last = got;
  }
});

test('right is right and left is left in both landscapes, from any centre', () => {
  for (const screen of [90, 270]) {
    for (const stand of [5, 25, 50, 90, 105]) {
      const tilt = new TiltSteering();
      settle(tilt, pose(stand, 0, screen), screen);
      assert.equal(tilt.value, 0);
      const flat = stand < 20;
      const right = settle(tilt, pose(stand, flat ? 0 : 20, screen, flat ? 20 : 0), screen);
      const left = settle(tilt, pose(stand, flat ? 0 : -20, screen, flat ? -20 : 0), screen);
      assert.ok(right > 0.2, `right ${right} at ${stand}`);
      assert.ok(Math.abs(right + left) < 0.03, `${right} and ${left} at ${stand}`);
    }
  }
});

test('the feel does not depend on how often the phone reports', () => {
  const after = [10, 30, 60].map((hz) => {
    const tilt = new TiltSteering();
    settle(tilt, pose(50, 0, 90), 90, 0.6, hz);
    return settle(tilt, pose(50, 25, 90), 90, 0.25, hz);
  });
  assert.ok(Math.max(...after) - Math.min(...after) < 0.02, after.join(' '));
});

test('a crooked start is straight ahead, and small tremors do nothing', () => {
  const tilt = new TiltSteering();
  settle(tilt, pose(50, 12, 90), 90);
  assert.equal(settle(tilt, pose(50, 13.2, 90), 90), 0);
  assert.ok(settle(tilt, pose(50, 30, 90), 90) > 0.15);
  tilt.centre();
  assert.equal(settle(tilt, pose(50, 30, 90), 90), 0);
});

test('a phone that lies flat is noticed, one that is held is not', () => {
  for (const [stand, lying] of [[8, true], [35, false], [90, false]] as const) {
    const tilt = new TiltSteering();
    settle(tilt, pose(stand, 0, 90), 90);
    assert.equal(tilt.lying, lying, `${stand} degrees`);
  }
});

test('missing readings are ignored', () => {
  const tilt = new TiltSteering();
  tilt.sample(null, null, 90);
  assert.equal(tilt.hasData, false);
  assert.equal(tilt.tick(0.016), 0);
});

const around = (deg: number, r = 1) => ({ x: Math.cos(deg * RAD) * r, y: Math.sin(deg * RAD) * r });

test('the wheel turns exactly with the finger, also outside the rim and past half a turn', () => {
  const w = new WheelTurn();
  w.grab(1, around(170));
  assert.equal(w.angle, 0);
  for (let d = 170; d <= 260; d += 7.5) w.move(1, around(d, d > 200 ? 2.4 : 1));
  assert.ok(Math.abs(w.angle / RAD - 90) < 1e-6);
  for (let d = 260; d >= 80; d -= 9) w.move(1, around(d));
  assert.ok(Math.abs(w.angle / RAD + 90) < 1e-6);
});

test('at the stop the rim slips and turning back works at once', () => {
  const w = new WheelTurn();
  w.grab(1, around(0));
  for (let d = 0; d <= 300; d += 10) w.move(1, around(d));
  assert.equal(w.value, 1);
  w.move(1, around(280));
  assert.ok(Math.abs(w.angle / RAD - 160) < 1e-6);
});

test('crossing the middle does not spin the wheel', () => {
  const w = new WheelTurn();
  w.grab(1, around(180));
  for (let x = -1; x <= 1; x += 0.05) w.move(1, { x, y: 0.01 });
  // Only the few degrees that the finger really went round before and after the middle
  assert.ok(Math.abs(w.angle / RAD) < 6, String(w.angle));
});

test('let go, it comes back smoothly, and faster at speed', () => {
  const time = (kmh: number) => {
    const w = new WheelTurn();
    w.grab(1, around(0));
    w.move(1, around(90));
    w.release(1);
    let t = 0;
    let last = w.angle;
    while (w.angle > 0 && t < 5) {
      w.tick(1 / 60, kmh);
      assert.ok(w.angle <= last && last - w.angle < 0.3);
      last = w.angle;
      t += 1 / 60;
    }
    return t;
  };
  assert.ok(time(0) < 2);
  assert.ok(time(60) < time(0) * 0.6);
});

test('a second thumb takes over without a jump', () => {
  const w = new WheelTurn();
  w.grab(1, around(180));
  w.grab(2, around(0));
  w.move(1, around(200));
  w.move(2, around(20));
  assert.ok(Math.abs(w.angle / RAD - 20) < 1e-6);
  w.release(1);
  assert.ok(w.held);
  w.move(2, around(35));
  assert.ok(Math.abs(w.angle / RAD - 35) < 1e-6);
});

test('higher sensitivity needs less turning', () => {
  assert.equal(wheelLock(1), Math.PI);
  assert.ok(wheelLock(1.5) < Math.PI && wheelLock(0.7) > Math.PI);
});
