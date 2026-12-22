import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildRoadGraph, findKerbStop, findRouteToStop, findSpawnPose } from '../game/navigation';
import { verifyCityGeography } from '../game/saveManager';
import type { CityMapFile } from '../types';
import { decodeCityMap } from './cityMap';

const DIR = 'public/assets/cities';
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));

for (const name of files) {
  const file = JSON.parse(fs.readFileSync(`${DIR}/${name}`, 'utf8')) as CityMapFile;
  const geo = decodeCityMap(file);
  const graph = buildRoadGraph(geo);

  test(`${name}: decodes to a valid city`, () => {
    assert.equal(`${geo.cityId}.json`, name);
    assert.ok(verifyCityGeography(geo));
    assert.ok(geo.nodes.every((n) => n.label && n.radius! > 0));
    assert.ok(file.buildings.length > 500);
    assert.equal(file.licence, 'ODbL-1.0');
  });

  test(`${name}: every junction can be reached from every other, respecting one-way streets`, () => {
    const reach = (next: (id: string) => string[]) => {
      const seen = new Set([geo.nodes[0].id]);
      const queue = [...seen];
      while (queue.length) for (const id of next(queue.pop()!)) if (!seen.has(id)) seen.add(id), queue.push(id);
      return seen.size;
    };
    const incoming = new Map<string, string[]>(geo.nodes.map((n) => [n.id, []]));
    for (const edges of graph.adjacency.values()) for (const e of edges) incoming.get(e.toNodeId)!.push(e.fromNodeId);
    assert.equal(reach((id) => graph.adjacency.get(id)!.map((e) => e.toNodeId)), geo.nodes.length);
    assert.equal(reach((id) => incoming.get(id)!), geo.nodes.length);
    const oneWay = geo.segments.filter((s) => s.oneWay);
    assert.ok(oneWay.length > 0);
    for (const s of oneWay) assert.ok(!graph.adjacency.get(s.to)!.some((e) => e.segment === s));
  });

  test(`${name}: every pickup point has a legal route from the start`, () => {
    const spawn = findSpawnPose(graph);
    for (const node of geo.nodes) {
      const stop = findKerbStop(graph, node.id);
      const route = findRouteToStop(graph, spawn.x, spawn.z, spawn.headingRad, { ...stop, nodeId: node.id });
      assert.ok(route, `no route to ${node.id}`);
      // The last leg must be a legal road that passes the passenger
      const last = graph.adjacency.get(route.nodeIds.at(-2)!)!.find((e) => e.toNodeId === route.nodeIds.at(-1));
      assert.ok(last, `illegal last leg to ${node.id}`);
      assert.ok(last.path.project(stop.x, stop.z)!.distance < last.segment.width / 2, `route misses the stop at ${node.id}`);
      const nearest = Math.min(
        ...geo.segments.map((s) => graph.paths.get(s.id)!.project(stop.x, stop.z)!.distance - s.width / 2)
      );
      assert.ok(nearest < 0, `pickup at ${node.id} is off the road`);
    }
  });
}
