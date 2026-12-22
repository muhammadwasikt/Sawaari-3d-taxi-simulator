import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCityGeography, GLOBAL_CITIES } from '../data/cities';
import {
  buildRoadGraph,
  computeLaneCenterOffset,
  computeTurnByTurnGuidance,
  detectSurfaceType,
  detectWrongWayOnOneWay,
  findLegalRouteFromPose,
  findNearestLanePose,
  findShortestRoute,
  sampleRouteGuidancePoints,
} from './navigation';
import { migrateAndValidateSaveData, verifyCityGeography } from './saveManager';

test('all global cities generate valid verified road graphs and A* finds routes', () => {
  for (const city of GLOBAL_CITIES) {
    const geo = buildCityGeography(city.id);
    assert.equal(verifyCityGeography(geo), true, `${city.id} geography checksum must verify`);
    const graph = buildRoadGraph(geo);
    const route = findShortestRoute(graph, 'n_0_0', 'n_4_4');
    assert.ok(route && route.nodeIds.length >= 5, `${city.id} should route across city`);
    assert.ok(route.totalDistance > 200);
  }
});

test('driving side lane offset flips properly between right-side and left-side traffic cities', () => {
  const rightOffset = computeLaneCenterOffset(0, -1, 12, 'right', false);
  const leftOffset = computeLaneCenterOffset(0, -1, 12, 'left', false);
  assert.ok(rightOffset.offsetX > 0, 'Moving North in right-side traffic offsets +X (east lane)');
  assert.ok(leftOffset.offsetX < 0, 'Moving North in left-side traffic offsets -X (west lane)');

  const oneWayOffset = computeLaneCenterOffset(1, 0, 12, 'right', true);
  assert.equal(oneWayOffset.offsetX, 0);
  assert.equal(oneWayOffset.offsetZ, 0);
});

test('detectSurfaceType distinguishes asphalt, wet roads, and off-road shoulder', () => {
  const geo = buildCityGeography('metro_central');
  const graph = buildRoadGraph(geo);
  const center = graph.nodesById.get('n_2_2')!;
  assert.equal(detectSurfaceType(graph, center.x, center.z, false), 'asphalt');
  assert.equal(detectSurfaceType(graph, center.x, center.z, true), 'wet');
  assert.equal(detectSurfaceType(graph, center.x + 28, center.z + 28, false), 'shoulder');
});

test('computeTurnByTurnGuidance detects maneuvers and dynamically recalculates off-route', () => {
  const geo = buildCityGeography('metro_central');
  const graph = buildRoadGraph(geo);
  const goal = graph.nodesById.get('n_4_4')!;
  const offRouteNode = graph.nodesById.get('n_0_4')!;

  const onRoute = computeTurnByTurnGuidance({
    graph,
    routeNodeIds: ['n_0_0', 'n_1_0', 'n_2_0', 'n_2_1', 'n_2_2', 'n_4_4'],
    targetNodeId: goal.id,
    targetX: goal.x,
    targetZ: goal.z,
    playerX: graph.nodesById.get('n_0_0')!.x,
    playerZ: graph.nodesById.get('n_0_0')!.z,
    playerHeadingRad: Math.PI / 2,
  });
  assert.equal(onRoute.instruction.recalculated, false);
  assert.ok(onRoute.instruction.remainingDistanceM > 100);

  // Move player far off the initial route -> triggers A* recalculation
  const rerouted = computeTurnByTurnGuidance({
    graph,
    routeNodeIds: ['n_0_0', 'n_1_0', 'n_2_0'],
    targetNodeId: goal.id,
    targetX: goal.x,
    targetZ: goal.z,
    playerX: offRouteNode.x,
    playerZ: offRouteNode.z,
    playerHeadingRad: Math.PI / 2,
  });
  assert.equal(rerouted.instruction.recalculated, true);
  assert.equal(rerouted.routeNodeIds[0], 'n_0_4');
  assert.equal(rerouted.routeNodeIds[rerouted.routeNodeIds.length - 1], 'n_4_4');
});

test('sampleRouteGuidancePoints places arrows ahead in legal lane and curves around roundabout', () => {
  const geo = buildCityGeography('metro_central');
  const graph = buildRoadGraph(geo);
  const n22 = graph.nodesById.get('n_2_2')!;
  const n21 = graph.nodesById.get('n_2_1')!;
  const n11 = graph.nodesById.get('n_1_1')!;
  assert.equal(n21.isRoundabout, true);

  // Route West from n_2_2 -> roundabout n_2_1 -> North to n_1_1
  const arrowsRhd = sampleRouteGuidancePoints({
    graph,
    routeNodeIds: [n22.id, n21.id, n11.id],
    drivingSide: 'right',
    playerX: n22.x - 10,
    playerZ: n22.z,
  });
  assert.ok(arrowsRhd.length >= 6);
  // First segment moves West (-X), so the right-side lane is North (-Z)
  assert.ok(arrowsRhd[0].z < n22.z, 'Westbound RHD lane arrow should sit on north (-Z) half');
  assert.ok(arrowsRhd[0].x < n22.x - 12, 'Arrows should spawn ahead of player');
  // Every arrow near roundabout stays outside the 4.9m central island
  for (const arr of arrowsRhd) {
    assert.ok(Math.hypot(arr.x - n21.x, arr.z - n21.z) > 6.5, 'Arrows must not cut through island');
  }

  // In left-side traffic (Tokyo), Westbound (-X) keeps left (+Z south half)
  const geoTokyo = buildCityGeography('tokyo_shibuya');
  const graphTokyo = buildRoadGraph(geoTokyo);
  const tn22 = graphTokyo.nodesById.get('n_2_2')!;
  const tn21 = graphTokyo.nodesById.get('n_2_1')!;
  const tn11 = graphTokyo.nodesById.get('n_1_1')!;
  const arrowsLhd = sampleRouteGuidancePoints({
    graph: graphTokyo,
    routeNodeIds: [tn22.id, tn21.id, tn11.id],
    drivingSide: 'left',
    playerX: tn22.x - 10,
    playerZ: tn22.z,
  });
  assert.ok(arrowsLhd[0].z > tn22.z, 'Westbound LHD lane arrow should sit on south (+Z) half');
});

test('findLegalRouteFromPose continues forward and detects wrong-way on one-way street', () => {
  const geo = buildCityGeography('tokyo_shibuya');
  const graph = buildRoadGraph(geo);
  const oneWaySeg = geo.segments.find((s) => s.oneWay)!;
  const fromN = graph.nodesById.get(oneWaySeg.from)!;
  const toN = graph.nodesById.get(oneWaySeg.to)!;
  const midX = (fromN.x + toN.x) * 0.5;
  const midZ = (fromN.z + toN.z) * 0.5;
  const legalYaw = Math.atan2(toN.x - fromN.x, toN.z - fromN.z);
  const reverseYaw = Math.atan2(fromN.x - toN.x, fromN.z - toN.z);

  assert.equal(detectWrongWayOnOneWay(graph, midX, midZ, legalYaw), false);
  assert.equal(detectWrongWayOnOneWay(graph, midX, midZ, reverseYaw), true);

  // Heading forward toward n_3_2 picks n_3_2 ahead instead of n_2_2 behind
  const c = graph.nodesById.get('n_2_2')!;
  const s = graph.nodesById.get('n_3_2')!;
  const forwardPoseYaw = Math.atan2(s.x - c.x, s.z - c.z);
  const route = findLegalRouteFromPose(
    graph,
    c.x + (s.x - c.x) * 0.35,
    c.z + (s.z - c.z) * 0.35,
    forwardPoseYaw,
    'n_4_4'
  );
  assert.ok(route && route.nodeIds[0] === s.id, 'Route must start ahead at n_3_2 instead of behind');
});

test('findLegalRouteFromPose routes around the block instead of making an immediate U-turn backtrack', () => {
  const geo = buildCityGeography('metro_central');
  const graph = buildRoadGraph(geo);
  const route = findLegalRouteFromPose(graph, -3.6, 20.5, 0, 'n_1_3');
  assert.ok(route, 'Route should exist');
  assert.equal(route.nodeIds[0], 'n_3_2');
  assert.notEqual(route.nodeIds[1], 'n_2_2', 'Should not U-turn straight back up n_2_2');
  assert.deepEqual(route.nodeIds, ['n_3_2', 'n_3_3', 'n_2_3', 'n_1_3']);

  const goal = graph.nodesById.get('n_1_3')!;
  const guidance = computeTurnByTurnGuidance({
    graph,
    routeNodeIds: route.nodeIds,
    targetNodeId: goal.id,
    targetX: goal.x,
    targetZ: goal.z,
    playerX: -3.6,
    playerZ: 20.5,
    playerHeadingRad: 0,
    drivingSide: 'right',
  });
  assert.equal(guidance.instruction.maneuver, 'left');
  assert.ok(guidance.instruction.instructionText.startsWith('Turn left'));
});

test('save schema migration recovers gracefully from corrupted data', () => {
  const migrated = migrateAndValidateSaveData({
    wallet: -999,
    ownedVehicles: { invalid_car: { paintHex: '#000' } },
    selectedVehicleId: 'invalid_car',
  });
  assert.equal(migrated.wallet, 0);
  assert.equal(migrated.selectedVehicleId, 'compact_hatch');
  assert.ok(migrated.ownedVehicles['compact_hatch']);
});

test('findNearestLanePose puts a stuck taxi in the lane that leads along the route', () => {
  const graph = buildRoadGraph(buildCityGeography('metro_central'));
  const edge = [...graph.adjacency.values()].flat().find((e) => !e.segment.oneWay && e.distance > 60)!;
  const mid = edge.path.poseAt(edge.distance / 2);
  const along = Math.atan2(mid.dirX, mid.dirZ);
  const facesAlong = (pose: { headingRad: number } | null) => Math.cos(pose!.headingRad - along) > 0.9;

  assert.ok(facesAlong(findNearestLanePose(graph, mid.x, mid.z, along)), 'without a route it keeps the heading');
  // Facing the wrong way, but the route continues at the far end
  assert.ok(facesAlong(findNearestLanePose(graph, mid.x, mid.z, along + Math.PI, edge.toNodeId)));
});
