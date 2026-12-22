import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCityGeography, GLOBAL_CITIES } from '../data/cities';
import { buildRoadGraph } from './navigation';
import { lanePath, RoadPath, turnPath } from './roadPath';

test('path measures, projects and offsets a bent road', () => {
  const path = new RoadPath([0, 0, 0, 10, 10, 10]);
  assert.equal(path.length, 20);
  assert.deepEqual(path.poseAt(15), { x: 5, z: 10, dirX: 1, dirZ: 0 });
  const hit = path.project(4, 13)!;
  assert.equal(hit.distance, 3);
  assert.equal(hit.along, 14);
  assert.equal(path.project(4, 13, 2), null);
  // Heading +Z, the right-hand side is -X
  const right = path.offset(2).poseAt(0);
  assert.equal(Math.round(right.x), -2);
  assert.equal(path.reversed().poseAt(0).x, 10);
});

test('every lane joins the next through each junction without a jump', () => {
  for (const city of GLOBAL_CITIES) {
    const graph = buildRoadGraph(buildCityGeography(city.id));
    const lane = (edge: ReturnType<typeof graph.adjacency.get> extends (infer E)[] | undefined ? E : never) =>
      lanePath(
        edge.path,
        edge.segment,
        graph.nodesById.get(edge.fromNodeId)!,
        graph.nodesById.get(edge.toNodeId)!,
        city.drivingSide
      );
    for (const edges of graph.adjacency.values()) {
      for (const edge of edges) {
        const node = graph.nodesById.get(edge.toNodeId)!;
        const a = lane(edge);
        for (const next of graph.adjacency.get(node.id)!) {
          const b = lane(next);
          const turn = turnPath(node, a, b, city.drivingSide);
          const end = a.poseAt(a.length);
          const start = b.poseAt(0);
          const t0 = turn.poseAt(0);
          const t1 = turn.poseAt(turn.length);
          assert.ok(Math.hypot(t0.x - end.x, t0.z - end.z) < 0.01);
          assert.ok(Math.hypot(t1.x - start.x, t1.z - start.z) < 0.01);
          if (node.isRoundabout && next.toNodeId !== edge.fromNodeId) {
            for (let d = 0; d <= turn.length; d += 0.5) {
              const p = turn.poseAt(d);
              assert.ok(Math.hypot(p.x - node.x, p.z - node.z) > 6, 'turn cuts across the roundabout island');
            }
          }
        }
      }
    }
  }
});
