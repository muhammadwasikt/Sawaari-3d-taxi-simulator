import test from 'node:test';
import assert from 'node:assert/strict';
import { approachSpeed } from './speedControl';

test('stopped cars and lorries pull away again at every frame rate', () => {
  for (const fps of [15, 30, 60, 120, 240]) {
    for (const acceleration of [1.3, 2.4]) {
      let speed = 0;
      for (let i = 0; i < fps * 3; i++) speed = approachSpeed(speed, 9, acceleration, 1 / fps);
      assert.ok(Math.abs(speed - acceleration * 3) < 0.1, `${fps} fps gave ${speed} m/s`);
    }
  }
});

test('braking cars come to a complete stop', () => {
  let speed = 10;
  for (let i = 0; i < 120; i++) speed = approachSpeed(speed, 0, 2.4, 1 / 60);
  assert.equal(speed, 0);
});
