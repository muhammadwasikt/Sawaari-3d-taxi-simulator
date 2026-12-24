import test from 'node:test';
import assert from 'node:assert/strict';
import { chasePlace, NEAREST_M, type ChaseWish } from './chase';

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
