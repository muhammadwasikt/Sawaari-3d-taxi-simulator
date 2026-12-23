import assert from 'node:assert/strict';
import test from 'node:test';
import type { DirectedEdge } from '../game/navigation';
import type { RoadPath } from '../game/roadPath';
import { aheadOnRoute, waysCross, type OnRoute } from './junction';

const line = (x0: number, z0: number, x1: number, z1: number) => {
  const length = Math.hypot(x1 - x0, z1 - z0);
  return { length, poseAt: (d: number) => ({ x: x0 + ((x1 - x0) * d) / length, z: z0 + ((z1 - z0) * d) / length, dirX: (x1 - x0) / length, dirZ: (z1 - z0) / length }) } as unknown as RoadPath;
};
const road = (name: string) => ({ name }) as unknown as DirectedEdge;
const [south, west, north, east] = ['south', 'west', 'north', 'east'].map(road);
const at = (index: number, edge: DirectedEdge, nextEdge: DirectedEdge, inTurn: boolean, along: number): OnRoute => ({ index, edge, nextEdge, inTurn, along, lane: line(0, -50, 0, 0), turn: line(0, 0, 0, 12) });

test('the one in front leads on a lane, and only one of two follows', () => {
  const a = at(0, south, north, false, 10);
  const b = at(1, south, east, false, 25);
  assert.equal(aheadOnRoute(a, b), 15);
  assert.equal(aheadOnRoute(b, a), null);
});

test('a vehicle on the next road is ahead by lane, curve and road together', () => {
  assert.equal(aheadOnRoute(at(0, south, north, false, 40), at(1, north, east, false, 5)), 10 + 12 + 5);
});

test('two that turn into the same road line up by who gets there first', () => {
  const a = at(0, south, north, true, 3);
  const b = at(1, west, north, true, 8);
  assert.equal(aheadOnRoute(a, b), 5);
  assert.equal(aheadOnRoute(b, a), null);
  // At the same distance the order in the list decides, so they never both wait or both go
  const c = at(2, west, north, true, 3);
  assert.equal([aheadOnRoute(a, c), aheadOnRoute(c, a)].filter((v) => v !== null).length, 1);
});

test('ways through a junction that cross are told from those that do not', () => {
  assert.equal(waysCross(line(0, -8, 0, 8), line(-8, 0, 8, 0), 2.2), true);
  assert.equal(waysCross(line(0, -8, 0, 8), line(4, 8, 4, -8), 2.2), false);
});
