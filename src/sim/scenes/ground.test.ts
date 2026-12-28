import assert from 'node:assert/strict';
import test from 'node:test';
import type { DirectedEdge, RoadGraph } from '../../game/navigation';
import { RoadPath } from '../../game/roadPath';
import { follow, placesNear, poseOn } from './drive';
import { atOnce, footpath, gapBetween, Ground, nearestRoom, pathLength, type Box } from './ground';
import { lying, rearRoom, rescuePlans , nextPlan } from './rescuePlace';
import { pickShot, sees, shareSeen } from './shot';

/** A street 9 m wide along Z with houses 3 m behind the kerbs. */
const street = (posts: { x: number; z: number; radius: number }[] = []) => new Ground({ isRoad: (x) => Math.abs(x) < 4.5, isSolid: (x) => Math.abs(x) > 7.5, posts });
const car = (x: number, z: number, headingRad = 0): Box => ({ x, z, headingRad, halfW: 0.9, halfL: 2.2, height: 1.5 });
const size = { halfW: 1, halfL: 2.8 };
const edge = (from: string, to: string, points: number[]): DirectedEdge => {
  const path = new RoadPath(points);
  return { fromNodeId: from, toNodeId: to, distance: path.length, path, segment: { id: from + to, from, to, roadClass: 'primary', lanes: 2, width: 9, speedLimitKmh: 40, oneWay: false, name: 'Test' } as unknown as DirectedEdge['segment'] };
};
const node = (id: string, z: number) => ({ id, x: 0, z, radius: 2 }) as never;
const graph = {
  nodesById: new Map([['a', node('a', -80)], ['b', node('b', 80)]]),
  adjacency: new Map([['a', [edge('a', 'b', [0, -80, 0, 80])]], ['b', [edge('b', 'a', [0, 80, 0, -80])]]]),
  segments: [], paths: new Map(), drivingSide: 'right',
} as unknown as RoadGraph;

test('the space between two cars is measured from side to side, also when one is turned', () => {
  assert.ok(Math.abs(gapBetween(car(0, 0), car(3, 0)) - 1.2) < 1e-6);
  assert.equal(gapBetween(car(0, 0), car(1, 1, 0.7)), 0);
  assert.ok(Math.abs(gapBetween(car(0, 0), car(0, 6, Math.PI / 2)) - 2.9) < 1e-6);
});

test('a car does not fit into a wall or over a post, and the nearest room is found', () => {
  const g = street([{ x: 2, z: 0, radius: 0.2 }]);
  assert.ok(!g.fits(car(7, 0)));
  assert.ok(!g.fits(car(2, 1)));
  const room = nearestRoom(g, car(2, 1), [], 0.3)!;
  assert.ok(g.fits({ ...car(2, 1), ...room }));
});

test('a drive swings out round a car in the lane and comes back', () => {
  const g = street();
  const path = new RoadPath([-2.2, -40, -2.2, 40]);
  const parked = car(-2.2, 0);
  const drive = follow(g, path, 0, 80, size, [parked], { start: 0, end: 0 })!;
  for (const p of drive.poses) assert.ok(gapBetween({ ...p, ...size }, parked) > 0.3);
  assert.ok(Math.abs(poseOn(drive, drive.length).x + 2.2) < 0.01);
  // Two cars side by side leave no way through
  assert.equal(follow(g, path, 0, 80, size, [parked, car(1.2, 0), car(4.4, 0), car(-5.4, 0)], { start: 0, end: 0 }), null);
});

test('an ambulance stands on the road, clear of the taxi, with a way for the stretcher', () => {
  const g = street();
  const taxi = car(-2.2, 0);
  const patient = lying(-1.5, 6, 0.4);
  const plan = atOnce(nextPlan(rescuePlans({ graph, ground: g }, patient, size, [taxi])))!;
  assert.ok(plan);
  assert.ok(gapBetween(plan.place.box, taxi) >= 1.5);
  assert.ok(g.fits(rearRoom(plan.place.box), 0));
  assert.ok(pathLength(plan.way) <= 17);
  assert.equal(gapBetween(plan.place.box, patient) > 0, true);
});

test('places keep their distance and stay on the carriageway', () => {
  const g = street();
  const places = placesNear(graph, g, { x: 0, z: 0 }, 15, size, [car(-2.2, 0)]);
  assert.ok(places.length > 10);
  for (const p of places) assert.ok(g.offRoad(p.box) <= 0.14 && gapBetween(p.box, car(-2.2, 0)) >= 1.5);
});

test('people walk round a car, not through it', () => {
  const way = footpath(street(), { x: -2.2, z: -4 }, { x: -2.2, z: 4 }, [car(-2.2, 0)])!;
  assert.ok(pathLength(way) > 8 && pathLength(way) < 11);
  assert.equal(footpath(new Ground({ isRoad: () => true, isSolid: (_x, z) => Math.abs(z) < 1, posts: [] }), { x: 0, z: -4 }, { x: 0, z: 4 }, []), null);
});

test('the camera sees everybody past a car and a wall', () => {
  const world = { ground: street(), boxes: [car(-2.2, 0)] };
  const people = [{ x: -3.9, z: 0, head: 1.6, body: 1 }, { x: -3.9, z: -1, head: 1.6, body: 1 }];
  assert.ok(!sees({ x: 2, y: 1.2, z: 0 }, { x: -3.9, y: 1, z: 0 }, world));
  const shot = pickShot(people, 2, world);
  assert.ok(shot.seen > 0.95);
  assert.ok(Math.abs(shot.eye.x) < 7.5);
  assert.ok(shareSeen(shot, people, 2, world) > 0.95);
});
