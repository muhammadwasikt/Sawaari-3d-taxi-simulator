import test from 'node:test';
import assert from 'node:assert/strict';
import { BodyMotion } from './bodyMotion';

const drive = (fps: number, seconds: number, speedAt: (t: number) => number, headingAt = (_: number) => 0) => {
  const m = new BodyMotion();
  for (let t = 0; t < seconds; t += 1 / fps) m.update(1 / fps, speedAt(t), headingAt(t));
  return m;
};

test('the nose dips under braking and lifts under power, then the body settles', () => {
  for (const fps of [15, 30, 60, 144]) {
    // Positive pitch turns +Z (the nose) down
    assert.ok(drive(fps, 1.2, (t) => 20 - 6 * t).pitch > 0.008, `dips at ${fps} fps`);
    assert.ok(drive(fps, 1.2, (t) => 4 * t).pitch < -0.005, `lifts at ${fps} fps`);
    const settled = drive(fps, 6, (t) => Math.min(12, 4 * t));
    assert.ok(Math.abs(settled.pitch) < 0.001 && Math.abs(settled.heave) < 0.001, `settles at ${fps} fps`);
  }
});

test('the body leans out of a bend and never beyond its limits', () => {
  const left = drive(60, 2, () => 12, (t) => t * 0.4);
  const right = drive(60, 2, () => 12, (t) => -t * 0.4);
  assert.ok(left.roll > 0.01 && right.roll < -0.01);
  const crash = new BodyMotion();
  crash.update(0.016, 30, 0);
  for (let i = 0; i < 60; i++) {
    crash.update(0.016, i % 2 ? 30 : -30, i);
    assert.ok(Math.abs(crash.pitch) <= 0.026 && Math.abs(crash.roll) <= 0.032 && Math.abs(crash.heave) <= 0.03);
  }
});
