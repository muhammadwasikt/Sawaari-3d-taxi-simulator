import test from 'node:test';
import assert from 'node:assert/strict';
import { ASIDE_M, belowCrowns, chasePlace, follow, giveWay, NEAREST_M, type ChaseWish } from './chase';

const wish = (isWall: ChaseWish['isWall'], more: Partial<ChaseWish> = {}): ChaseWish => ({ car: { x: 0, z: 0 }, headingRad: 0, back: 7, height: 2.95, lastSide: 0, isWall, ...more });
const away = (p: { x: number; y: number; z: number }) => Math.hypot(p.x, p.y, p.z);

test('on an open street it stands straight behind', () => {
  const p = chasePlace(wish(() => false));
  assert.deepEqual([p.side, Math.round(p.x * 100) / 100, p.z, p.y], [0, 0, -7, 2.95]);
});

test('with a wall behind the car it slides round, and never comes closer than allowed', () => {
  for (const gap of [2.4, 3, 4, 5, 6]) {
    const wall = (_x: number, z: number) => z < -gap;
    const p = chasePlace(wish(wall));
    assert.ok(!wall(p.x, p.z) && away(p) >= NEAREST_M - 0.01, `${gap}: ${JSON.stringify(p)}`);
  }
});

test('in a corner with walls on three sides it looks from above', () => {
  const p = chasePlace(wish((x, z) => z < -2.6 || Math.abs(x) > 1.6));
  assert.ok(p.y > 3.5 && away(p) >= NEAREST_M - 0.01, JSON.stringify(p));
});

test('it does not jump between two equal sides, and stays out of a bus', () => {
  const wall = (_x: number, z: number) => z < -3;
  const first = chasePlace(wish(wall));
  const other = chasePlace(wish(wall, { lastSide: -first.side }));
  assert.equal(other.side, -first.side);
  const bus = { x: 0, z: -8, headingRad: 0, halfW: 1.25, halfL: 5, height: 3.1 };
  const p = chasePlace(wish(() => false, { tall: [bus] }));
  assert.ok(p.y > 3.5 || Math.abs(p.x) > 1.5 || p.z > -3, JSON.stringify(p));
});

const line = { eye: { x: 0, z: -7 }, car: { x: 0, z: 0 }, velocity: { x: 0, z: 0 }, last: 0, isWall: () => false };

test('the camera stays where it is when nothing stands between', () => {
  assert.equal(giveWay({ ...line, posts: [] }), 0);
  assert.equal(giveWay({ ...line, posts: [{ x: 4, z: -3, radius: 0.3 }, { x: 0, z: 6, radius: 0.3 }] }), 0);
});

test('for a trunk it goes aside, away from it and never far', () => {
  const o = giveWay({ ...line, posts: [{ x: 0.2, z: -5, radius: 0.25 }] });
  // To the right of a line towards +z is -x
  assert.ok(o > 0.5 && o <= ASIDE_M + 0.01, String(o));
  assert.ok(giveWay({ ...line, posts: [{ x: -0.2, z: -5, radius: 0.25 }] }) < -0.5);
});

test('it begins before the trunk is there', () => {
  assert.ok(Math.abs(giveWay({ ...line, velocity: { x: 0, z: 10 }, posts: [{ x: 0.1, z: 1, radius: 0.25 }] })) > 0.2);
});

test('it does not go aside into a wall', () => {
  const o = giveWay({ ...line, isWall: (x) => x < -0.5, posts: [{ x: 0.1, z: -5, radius: 0.25 }] });
  assert.ok(o < 0, String(o));
});

test('under the leaves of a tree the camera goes down, elsewhere it keeps its height', () => {
  const eye = { x: 0, y: 4.4, z: -10 };
  const crown = { x: 1, z: -9, radius: 2.2, from: 2.75 };
  const y = belowCrowns(eye, { x: 0, z: 0 }, [crown]);
  assert.ok(y <= 2.5 && y >= 1.9, String(y));
  assert.equal(belowCrowns(eye, { x: 0, z: 0 }, [{ ...crown, x: 9 }]), 4.4);
  // High palms leave room
  assert.equal(belowCrowns(eye, { x: 0, z: 0 }, [{ ...crown, from: 5.1 }]), 4.4);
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
