import test from 'node:test';
import assert from 'node:assert/strict';
import { HandSteering, lockAt, type HandInput } from './steering';

const base: HandInput = { dt: 1 / 60, wanted: 0, speedMs: 11, sensitivity: 1, maxAngleRad: 0.55, wheelbase: 2.6, lane: null };
const run = (h: HandSteering, s: number, more: Partial<HandInput>) => {
  for (let t = 0; t < s; t += 1 / 60) h.step({ ...base, ...more });
  return h.steer;
};

test('full lock when parking, little of it at speed', () => {
  assert.equal(lockAt(1, 0.55, 2.6), 1);
  assert.ok(lockAt(7, 0.55, 2.6) > 0.3 && lockAt(7, 0.55, 2.6) < 0.5);
  assert.ok(lockAt(14, 0.55, 2.6) < 0.16 && lockAt(30, 0.55, 2.6) >= 0.07);
});

test('a tap is small, holding builds up, letting go comes back to the middle', () => {
  const h = new HandSteering();
  const tap = run(h, 0.1, { wanted: 1 });
  const held = run(h, 0.8, { wanted: 1 });
  assert.ok(tap > 0 && tap < held * 0.35, `${tap} ${held}`);
  assert.ok(Math.abs(run(h, 0.2, {})) < 0.001);
});

test('a long hold still turns the car round', () => {
  const h = new HandSteering();
  let heading = 0;
  for (let t = 0; t < 4; t += 1 / 60) heading += h.step({ ...base, speedMs: 7, wanted: 1, lane: { turn: -heading, off: 0 } }) * 1.6 / 60;
  assert.ok(heading > 0.9, String(heading));
});

test('hands off it follows the road, but never against a held key, nor across a road', () => {
  const h = new HandSteering();
  assert.ok(run(h, 1, { lane: { turn: 0.1, off: 0 } }) > 0.01);
  assert.ok(run(h, 1, { lane: { turn: 0, off: 1 } }) > 0.005, 'back to the left when it is too far right');
  assert.ok(run(h, 1, { wanted: -1, lane: { turn: 0.3, off: 2 } }) < -0.1);
  assert.ok(Math.abs(run(h, 1, { lane: { turn: 0.8, off: 0 } })) < 0.001);
  assert.ok(Math.abs(run(h, 1, { speedMs: 1, lane: { turn: 0.2, off: 1 } })) < 0.001);
});
