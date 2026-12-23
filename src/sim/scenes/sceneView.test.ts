import assert from 'node:assert/strict';
import test from 'node:test';
import { hiddenFrom, pickSpot, sideSpots, type Surroundings } from './sceneView';

const car = { halfW: 0.9, halfL: 2, height: 1.45 };
const open: Surroundings = { toWorld: (x, z) => ({ x, z }), inBuilding: () => false, posts: [], car };
const targets = [{ x: -1.2, y: 1, z: -0.7 }, { x: -1.3, y: 1.4, z: -0.9 }];

test('an open street gives the finest view, and always from the passenger side', () => {
  const { spot, hidden } = pickSpot(sideSpots(-1, 0.9, -0.3), targets, open);
  assert.equal(hidden, 0);
  assert.deepEqual(spot, sideSpots(-1, 0.9, -0.3)[0]);
  for (const s of sideSpots(-1, 0.9, 0)) assert.ok(s.x < -0.9);
});

test('the far side of the car counts as hidden', () => {
  assert.ok(hiddenFrom({ x: 4, y: 1.6, z: 0 }, targets, open) >= 300);
});

test('walls and trees move the camera to a free place', () => {
  // A shop front 1.6 m from the kerb and a tree behind the car
  const narrow: Surroundings = { ...open, inBuilding: (x) => x < -3.1, posts: [{ x: -2, z: -2.6 }] };
  const { spot, hidden } = pickSpot(sideSpots(-1, 0.9, -0.3), targets, narrow);
  assert.equal(hidden, 0);
  assert.ok(spot.x > -3.1 && spot.x < -0.9);
});
