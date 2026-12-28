import test from 'node:test';
import assert from 'node:assert/strict';
import { follow } from './chase';
import { Orbit, type OrbitWish } from './orbit';

const wish = (more: Partial<OrbitWish> = {}): OrbitWish => ({
  car: { x: 0, y: 0, z: 0 }, headingRad: 0, reach: 7.6, rise: 0.24, speedMs: 0, rate: 1, dt: 1 / 30, cut: true, roof: 2, isWall: () => false, boxes: [], posts: [], crowns: [], ...more,
});
/** From the middle of the taxi to the lens. */
const reachOf = (o: Orbit, car: { x: number; y: number; z: number }) => Math.hypot(o.eye.x - car.x, o.eye.y - car.y - 1.2, o.eye.z - car.z);

test('on an open street the camera stands straight behind and looks ahead', () => {
  const o = new Orbit();
  o.update(wish());
  assert.ok(Math.abs(o.eye.x) < 1e-9 && o.eye.z < -7 && o.eye.y > 2.5 && o.eye.y < 3.5);
  assert.ok(o.aim.z > 5);
});

test('its distance is the same whatever the taxi does and however the pictures come', () => {
  for (const ms of [16, 33, 150]) {
    const o = new Orbit();
    const car = { x: 0, y: 0, z: 0 };
    let [h, v] = [0, 0];
    for (let i = 0; i < 300; i++) {
      const dt = ms / 1000;
      v = Math.max(0, v + (i % 60 < 35 ? 5 : -9) * dt);
      h += Math.sin(i / 9) * v * 0.03 * dt;
      car.x += Math.sin(h) * v * dt;
      car.z += Math.cos(h) * v * dt;
      o.update(wish({ car, headingRad: h, speedMs: v, dt, cut: i === 0 }));
      assert.ok(Math.abs(reachOf(o, car) - 7.6) < 0.01);
    }
  }
});

test('beside and before walls it goes round or up, never through and never near', () => {
  for (const gap of [1.3, 2.4, 3, 4, 6]) {
    for (const isWall of [(_x: number, z: number) => z < -gap - 1.2, (x: number, z: number) => z < -gap - 1.2 || x > gap || x < -gap]) {
      const o = new Orbit();
      for (let i = 0; i < 60; i++) {
        o.update(wish({ isWall, cut: i === 0 }));
        assert.ok(!isWall(o.eye.x, o.eye.z), `${gap}`);
        assert.ok(reachOf(o, { x: 0, y: 0, z: 0 }) > 5.1);
      }
    }
  }
});

test('behind a bus it looks over it, and comes down only after a while', () => {
  const o = new Orbit();
  const bus = { x: 0, z: -9, headingRad: 0, halfW: 1.3, halfL: 5, height: 3.2 };
  o.update(wish({ boxes: [bus] }));
  const away = Math.hypot(o.eye.x, o.eye.z);
  assert.ok(o.eye.y > 3.4 || Math.abs(o.eye.x) > 1.6, `${away}`);
  const was = { ...o.eye };
  for (let i = 0; i < 30; i++) o.update(wish({ cut: false }));
  assert.ok(Math.hypot(o.eye.x - was.x, o.eye.y - was.y, o.eye.z - was.z) < 0.3);
  for (let i = 0; i < 200; i++) o.update(wish({ cut: false }));
  assert.ok(Math.abs(o.eye.x) < 0.1 && o.eye.y < 3.2);
});

test('the camera trails a steady car by the same distance however unevenly the pictures come', () => {
  const [v, rate] = [15, 8.5];
  let [at, was, t] = [0, 0, 0];
  const trails: number[] = [];
  for (let i = 0; i < 140; i++) {
    const dt = [0.045, 0.08, 0.05, 0.066, 0.04, 0.085, 0.06][i % 7];
    t += dt;
    at = follow(at, was, v * t, rate, dt);
    was = v * t;
    if (i > 60) trails.push(v * t - at);
  }
  assert.ok(Math.max(...trails) - Math.min(...trails) < 0.001);
  assert.ok(Math.abs(trails[0] - v / rate) < 0.001);
});
