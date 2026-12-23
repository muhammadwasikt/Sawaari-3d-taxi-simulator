import assert from 'node:assert/strict';
import test from 'node:test';
import { cityEdge } from './cityEdge';

const road = (ax: number, az: number, bx: number, bz: number) => ({
  length: Math.hypot(bx - ax, bz - az),
  poseAt(d: number) {
    const k = d / Math.hypot(bx - ax, bz - az);
    return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, headingRad: 0 };
  },
});

test('the fence closes the streets in and leaves the middle of a block open', () => {
  const square = [road(-100, -100, 100, -100), road(100, -100, 100, 100), road(100, 100, -100, 100), road(-100, 100, -100, -100)];
  const { runs, beyond } = cityEdge(square as never, 200);
  const crossings = (z: number) => runs.filter(([ax, az, bx, bz]) => ax === bx && Math.min(az, bz) <= z && Math.max(az, bz) > z).map((r) => r[0]);
  assert.ok(beyond(150, 0) && !beyond(0, 0) && !beyond(100, 0) && beyond(9999, 0));
  // Across the middle there are exactly two fences, one on each side, near the streets
  const cuts = crossings(1).sort((a, b) => a - b);
  assert.equal(cuts.length, 2);
  assert.ok(cuts[0] > -132 && cuts[0] < -122 && cuts[1] < 132 && cuts[1] > 122);
});
