import assert from 'node:assert/strict';
import test from 'node:test';
import { Timeline } from './timeline';
import { walkRound, type Point } from './walkRound';

const STEPS = ['walk', 'open', 'sit', 'pay', 'leave'] as const;

test('every step is entered once and in order at any frame rate', () => {
  for (const dt of [1 / 120, 1 / 30, 0.125, 3]) {
    const seen: string[] = [];
    const t = new Timeline(STEPS.map((name) => ({ name, seconds: 0.4 })), (n) => seen.push(n));
    for (let i = 0; i < 2000 && !t.done; i++) t.update(dt);
    assert.deepEqual(seen, [...STEPS]);
    assert.ok(t.done);
  }
});

test('skipping at any step still reaches every later step exactly once', () => {
  for (let at = 0; at <= STEPS.length; at++) {
    const seen: string[] = [];
    const t = new Timeline(STEPS.map((name) => ({ name, seconds: 1 })), (n) => seen.push(n));
    for (let i = 0; i < at; i++) t.update(i === 0 ? 0.5 : 1);
    t.skip();
    t.skip();
    t.update(1);
    assert.deepEqual(seen, [...STEPS]);
    assert.ok(t.done);
  }
});

test('a step that ends by itself also has a longest time', () => {
  let arrived = false;
  const t = new Timeline([{ name: 'walk', seconds: 6, until: () => arrived }, { name: 'sit', seconds: 1 }]);
  t.update(2);
  assert.equal(t.step, 'walk');
  arrived = true;
  t.update(0.01);
  assert.equal(t.step, 'sit');
  const stuck = new Timeline([{ name: 'walk', seconds: 6, until: () => false }, { name: 'sit', seconds: 1 }]);
  for (let i = 0; i < 70; i++) stuck.update(0.1);
  assert.equal(stuck.step, 'sit');
});

test('people walk round the car, never through it', () => {
  const inside = ([x, z]: Point) => Math.abs(x) < 1.19 && Math.abs(z) < 2.59;
  const door: Point = [-1.2, -0.8];
  for (const from of [[4, 0], [3, 5], [0, 6], [0.2, -4], [-3, 0], [2, -2.7]] as Point[]) {
    const path = [from, ...walkRound(from, door, 1.2, 2.6)];
    assert.deepEqual(path.at(-1), door);
    for (let i = 1; i < path.length; i++) {
      for (let k = 0; k <= 50; k++) {
        const p: Point = [0, 1].map((c) => path[i - 1][c] + ((path[i][c] - path[i - 1][c]) * k) / 50) as unknown as Point;
        assert.ok(!inside(p), `${from} passes ${p}`);
      }
    }
  }
  assert.equal(walkRound([-3, 0], door, 1.2, 2.6).length, 1);
});
