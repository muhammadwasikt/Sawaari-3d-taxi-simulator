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

test('no part of a house hangs in the air, and what carries it stands clear of the streets', () => {
  type P = [number, number];
  const ringOf = (flat: number[]): P[] => Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2] / 10, flat[i * 2 + 1] / 10]);
  const inside = (r: P[], x: number, z: number) => r.reduce((c, [ax, az], i) => {
    const [bx, bz] = r[(i + r.length - 1) % r.length];
    return az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax ? !c : c;
  }, false);
  for (const id of ['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile']) {
    const file = JSON.parse(fs.readFileSync(`public/assets/cities/${id}.json`, 'utf8')) as { half: number; buildings: [number, number, number, number, number, number[]][]; roads: [number, number, number, number, number, number, number, number[]][] };
    const houses = file.buildings.map(([kind, seed, height, low, , flat]) => ({ kind, seed, height: height / 10, low: low / 10, ring: ringOf(flat) }));
    const legs = file.roads.flatMap((r) => ringOf(r[7]).slice(1).map((b, i) => ({ a: ringOf(r[7])[i], b, w: r[3] / 10 })));
    const toRoad = (x: number, z: number) => Math.min(...legs.map(({ a, b, w }) => {
      const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) - w / 2;
    }));
    for (const h of houses) {
      const [x0, x1, z0, z1] = [Math.min(...h.ring.map((p) => p[0])), Math.max(...h.ring.map((p) => p[0])), Math.min(...h.ring.map((p) => p[1])), Math.max(...h.ring.map((p) => p[1]))];
      if (Math.max(Math.abs(x0 + x1), Math.abs(z0 + z1)) / 2 > file.half) continue;
      if (h.kind === 6) {
        for (const [x, z] of h.ring) assert.ok(toRoad(x, z) > 3, `${id}: a column at ${x}, ${z} stands on the pavement or the street`);
        continue;
      }
      if (h.low <= 1 || h.low >= 16 || (x1 - x0) * (z1 - z0) < 60) continue;
      const below = houses.filter((o) => o !== h && o.low < h.low - 0.3 && o.height >= h.low - 1);
      let carried = below.some((o) => o.ring.some(([x, z]) => inside(h.ring, x, z)));
      for (let x = x0 + 0.5; x < x1 && !carried; x += 1) for (let z = z0 + 0.5; z < z1 && !carried; z += 1) carried = inside(h.ring, x, z) && below.some((o) => inside(o.ring, x, z));
      // A canopy or an oriel hangs on the wall beside it
      for (const o of carried ? [] : below) {
        o.ring.forEach((p, i) => {
          const q = o.ring[(i + 1) % o.ring.length];
          const [dx, dz] = [q[0] - p[0], q[1] - p[1]];
          carried ||= h.ring.some(([x, z]) => {
            const k = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz || 1)));
            return Math.hypot(x - p[0] - dx * k, z - p[1] - dz * k) < 0.7;
          });
        });
      }
      assert.ok(carried, `${id}: house ${h.seed} begins at ${h.low} m over nothing, at ${x0}, ${z0}`);
    }
  }
});
