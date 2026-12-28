import test from 'node:test';
import assert from 'node:assert/strict';
import type { RoadGraph, DirectedEdge } from '../game/navigation';
import { RoadPath } from '../game/roadPath';
import type { RoadNode, RoadSegment } from '../types';
import { TurnGuide } from './turnGuide';
import { steerFor } from './steering';

/** A crossing at 0, 0 with a street to every side but the west. */
function crossing(): RoadGraph {
  const nodes: RoadNode[] = [['c', 0, 0], ['s', 0, -80], ['n', 0, 80], ['e', -80, 0]].map(([id, x, z]) => ({ id, x, z, elevation: 0, hasTrafficLight: false }) as RoadNode);
  const nodesById = new Map(nodes.map((n) => [n.id, n]));
  const adjacency = new Map<string, DirectedEdge[]>(nodes.map((n) => [n.id, []]));
  const segments: RoadSegment[] = [];
  const paths = new Map<string, RoadPath>();
  for (const id of ['s', 'n', 'e']) {
    const far = nodesById.get(id)!;
    const segment = { id, from: 'c', to: id, width: 10, speedLimitKmh: 50 } as RoadSegment;
    const path = new RoadPath([0, 0, far.x, far.z]);
    segments.push(segment);
    paths.set(id, path);
    adjacency.get('c')!.push({ fromNodeId: 'c', toNodeId: id, segment, distance: 80, path });
    adjacency.get(id)!.push({ fromNodeId: id, toNodeId: 'c', segment, distance: 80, path: new RoadPath([far.x, far.z, 0, 0]) });
  }
  return { nodesById, adjacency, segments, paths, drivingSide: 'right' };
}

/** Rolls a point with a heading through the crossing, the gas always held. Right is -x. */
function drive(wanted: (heading: number) => number, dt: number, speed = 11) {
  const graph = crossing();
  const guide = new TurnGuide();
  const car = { x: -2.5, z: -26, h: 0, v: speed };
  let slowest = speed;
  for (let t = 0; t < 6; t += dt) {
    const out = guide.step({ dt, wanted: car.z > -21 ? wanted(car.h) : 0, x: car.x, z: car.z, headingRad: car.h, speedMs: car.v, route: [] }, graph);
    for (let s = 0; s < dt - 1e-6; s += 0.01) {
      car.v += (out.mostMs !== null && car.v > out.mostMs ? -9 : 3) * 0.01;
      car.v = Math.min(car.v, 14);
      car.h += (out.bend ?? 0) * car.v * 0.01;
      car.x += Math.sin(car.h) * car.v * 0.01;
      car.z += Math.cos(car.h) * car.v * 0.01;
    }
    slowest = Math.min(slowest, car.v);
  }
  return { ...car, slowest };
}

test('steering held before a corner takes the car round with the gas held, at any picture rate', () => {
  for (const dt of [0.016, 0.033, 0.13]) for (const speed of [8, 11, 16]) {
    const car = drive((h) => (h > -1.3 ? -1 : 0), dt, speed);
    assert.ok(Math.abs(car.h + Math.PI / 2) < 0.15, `heading ${car.h} at ${dt} ${speed}`);
    assert.ok(car.x < -15 && Math.abs(car.z) < 5.5, `ends at ${car.x} ${car.z}`);
    assert.ok(car.slowest < 7.6 && car.slowest > 3.5, `slowest ${car.slowest}`);
    assert.ok(car.v > car.slowest + 1, 'quick again afterwards');
  }
});

test('without a street on that side, or without steering, it keeps out of it', () => {
  for (const wanted of [0, 0.2, 1]) {
    const car = drive(() => wanted, 0.033);
    assert.ok(Math.abs(car.h) < 1e-9 && car.slowest >= 11);
  }
});

test('let go at once the car goes straight on', () => {
  const guide = new TurnGuide();
  const graph = crossing();
  const at = { dt: 0.033, x: -2.5, z: -18, headingRad: 0, speedMs: 10, route: [] };
  // A tap is no turn yet
  assert.equal(guide.step({ ...at, wanted: -1 }, graph).bend, null);
  guide.step({ ...at, wanted: -1 }, graph);
  assert.notEqual(guide.step({ ...at, wanted: -1 }, graph).bend, null);
  assert.equal(guide.step({ ...at, wanted: 0 }, graph).bend, null);
});

test('the steering for a bend is its counterpart in the physics', () => {
  assert.equal(steerFor(0, 8, 0.55, 2.6), 0);
  assert.ok(steerFor(0.12, 6, 0.55, 2.6) > 0.3 && steerFor(-0.12, 6, 0.55, 2.6) < -0.3);
  assert.equal(steerFor(5, 6, 0.55, 2.6), 1);
});
