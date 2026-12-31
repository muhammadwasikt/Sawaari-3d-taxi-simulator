import { readableName } from '../data/streetNames';
import type {
  CityGeographyData,
  DrivingSide,
  RoadNode,
  RoadSegment,
  SurfaceType,
  TurnInstruction,
  TurnManeuver,
} from '../types';
import { getCityDefinition } from '../data/cities';
import { junctionRadius, laneOffset, lanePath, RoadPath, turnPath, type PathPose } from './roadPath';

export interface DirectedEdge {
  fromNodeId: string;
  toNodeId: string;
  segment: RoadSegment;
  distance: number;
  /** Centreline in the direction of travel. */
  path: RoadPath;
  /** Against a one-way street: only for sirens. */
  against?: boolean;
}

export interface RoadGraph {
  nodesById: Map<string, RoadNode>;
  adjacency: Map<string, DirectedEdge[]>;
  segments: RoadSegment[];
  /** Centreline of each segment, from `from` to `to`. */
  paths: Map<string, RoadPath>;
  drivingSide: DrivingSide;
}

export interface RouteGuideArrow {
  x: number;
  z: number;
  yawRad: number;
}

export function buildRoadGraph(map: CityGeographyData): RoadGraph {
  // Copies: a downloaded city is stored and checked as it came
  const geo = {
    ...map,
    nodes: map.nodes.map((n) => ({ ...n, label: n.label && readableName(n.label) })),
    segments: map.segments.map((s) => ({ ...s, name: s.name && readableName(s.name) })),
  };
  const nodesById = new Map<string, RoadNode>();
  const adjacency = new Map<string, DirectedEdge[]>();
  const paths = new Map<string, RoadPath>();

  for (const node of geo.nodes) {
    nodesById.set(node.id, node);
    adjacency.set(node.id, []);
  }

  for (const seg of geo.segments) {
    const a = nodesById.get(seg.from);
    const b = nodesById.get(seg.to);
    if (!a || !b) continue;
    const path = RoadPath.forSegment(seg, a, b);
    paths.set(seg.id, path);
    adjacency
      .get(a.id)
      ?.push({ fromNodeId: a.id, toNodeId: b.id, segment: seg, distance: path.length, path });
    if (!seg.oneWay) {
      adjacency.get(b.id)?.push({
        fromNodeId: b.id,
        toNodeId: a.id,
        segment: seg,
        distance: path.length,
        path: path.reversed(),
      });
    }
  }

  return {
    nodesById,
    adjacency,
    segments: geo.segments,
    paths,
    drivingSide: getCityDefinition(geo.cityId).drivingSide,
  };
}

function normalizeAngleDiff(angleRad: number): number {
  let a = angleRad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * A* shortest path on the road graph respecting one-way streets and discouraging unnecessary U-turns.
 */
export function findShortestRoute(
  graph: RoadGraph,
  startNodeId: string,
  goalNodeId: string,
  initialPrevNodeId?: string
): { nodeIds: string[]; totalDistance: number } | null {
  if (startNodeId === goalNodeId) {
    return { nodeIds: [startNodeId], totalDistance: 0 };
  }
  const goalNode = graph.nodesById.get(goalNodeId);
  const startNode = graph.nodesById.get(startNodeId);
  if (!goalNode || !startNode) return null;

  const openSet = new Set<string>([startNodeId]);
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>([[startNodeId, 0]]);
  const fScore = new Map<string, number>([
    [startNodeId, Math.hypot(goalNode.x - startNode.x, goalNode.z - startNode.z)],
  ]);

  while (openSet.size > 0) {
    let current = '';
    let bestF = Infinity;
    for (const id of openSet) {
      const f = fScore.get(id) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        current = id;
      }
    }

    if (current === goalNodeId) {
      const path: string[] = [current];
      while (cameFrom.has(current)) {
        current = cameFrom.get(current)!;
        path.unshift(current);
      }
      return {
        nodeIds: path,
        totalDistance: gScore.get(goalNodeId) ?? 0,
      };
    }

    openSet.delete(current);
    const prevId = cameFrom.get(current) ?? (current === startNodeId ? initialPrevNodeId : undefined);
    const edges = graph.adjacency.get(current) ?? [];
    for (const edge of edges) {
      // Discourage immediate backtrack along the exact segment we just came from unless forced
      const backtrackPenalty = prevId && edge.toNodeId === prevId ? 210 : 0;
      const tentativeG = (gScore.get(current) ?? Infinity) + edge.distance + backtrackPenalty;
      if (tentativeG < (gScore.get(edge.toNodeId) ?? Infinity)) {
        cameFrom.set(edge.toNodeId, current);
        gScore.set(edge.toNodeId, tentativeG);
        const neighbor = graph.nodesById.get(edge.toNodeId)!;
        const h = Math.hypot(goalNode.x - neighbor.x, goalNode.z - neighbor.z);
        fScore.set(edge.toNodeId, tentativeG + h);
        openSet.add(edge.toNodeId);
      }
    }
  }

  return null;
}

export function findNearestRoadNode(graph: RoadGraph, x: number, z: number): RoadNode | null {
  let best: RoadNode | null = null;
  let bestDistSq = Infinity;
  for (const node of graph.nodesById.values()) {
    const dx = node.x - x;
    const dz = node.z - z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = node;
    }
  }
  return best;
}

export function findSegmentForEdge(
  graph: RoadGraph,
  fromNodeId: string,
  toNodeId: string
): RoadSegment | null {
  const edges = graph.adjacency.get(fromNodeId);
  if (edges) {
    const direct = edges.find((e) => e.toNodeId === toNodeId);
    if (direct) return direct.segment;
  }
  for (const seg of graph.segments) {
    if (
      (seg.from === fromNodeId && seg.to === toNodeId) ||
      (seg.from === toNodeId && seg.to === fromNodeId)
    ) {
      return seg;
    }
  }
  return null;
}

/**
 * Finds a legal, traffic-compliant route starting from the player's current position and heading.
 * Prefers continuing forward down the current road / legal one-way direction instead of routing
 * backwards to a node behind the vehicle.
 */
export function findLegalRouteFromPose(
  graph: RoadGraph,
  playerX: number,
  playerZ: number,
  playerHeadingRad: number,
  goalNodeId: string
): { nodeIds: string[]; totalDistance: number } | null {
  const fwdX = Math.sin(playerHeadingRad);
  const fwdZ = Math.cos(playerHeadingRad);

  // Collect candidate starting nodes (nodes connected to current road segment + 3 nearest nodes)
  const candidateCosts = new Map<string, number>();
  const candidatePrevNode = new Map<string, string>();

  for (const seg of graph.segments) {
    const a = graph.nodesById.get(seg.from);
    const b = graph.nodesById.get(seg.to);
    if (!a || !b) continue;
    const path = graph.paths.get(seg.id)!;
    const hit = path.project(playerX, playerZ, seg.width * 0.9 + 4);
    if (hit) {
      // On one-way street (a -> b), legal forward exit is b; only allow a if player is right at a
      const distB = Math.hypot(path.length - hit.along, hit.distance);
      const distA = Math.hypot(hit.along, hit.distance);
      const here = path.poseAt(hit.along);
      const segDotFwd = here.dirX * fwdX + here.dirZ * fwdZ;

      if (seg.oneWay) {
        if (distB < (candidateCosts.get(b.id) ?? Infinity)) {
          candidateCosts.set(b.id, distB);
          if (segDotFwd > 0.15) candidatePrevNode.set(b.id, a.id);
        }
        if (distA < 10 && distA < (candidateCosts.get(a.id) ?? Infinity)) {
          candidateCosts.set(a.id, distA);
        }
      } else {
        if (distB < (candidateCosts.get(b.id) ?? Infinity)) {
          candidateCosts.set(b.id, distB);
          if (segDotFwd > 0.15) candidatePrevNode.set(b.id, a.id);
        }
        if (distA < (candidateCosts.get(a.id) ?? Infinity)) {
          candidateCosts.set(a.id, distA);
          if (segDotFwd < -0.15) candidatePrevNode.set(a.id, b.id);
        }
      }
    }
  }

  // Fallback to 3 nearest nodes so off-road / intersections always have valid candidates
  const rankedNodes = Array.from(graph.nodesById.values())
    .map((n) => ({ node: n, dist: Math.hypot(n.x - playerX, n.z - playerZ) }))
    .sort((u, v) => u.dist - v.dist)
    .slice(0, 3);
  for (const item of rankedNodes) {
    if (!candidateCosts.has(item.node.id)) {
      candidateCosts.set(item.node.id, item.dist + 18);
    }
  }

  let bestRoute: { nodeIds: string[]; totalDistance: number } | null = null;
  let bestScore = Infinity;

  for (const [startId, entryDist] of candidateCosts.entries()) {
    const route = findShortestRoute(graph, startId, goalNodeId, candidatePrevNode.get(startId));
    if (!route) continue;
    const startNode = graph.nodesById.get(startId)!;
    const dx = startNode.x - playerX;
    const dz = startNode.z - playerZ;
    const dist = Math.hypot(dx, dz);

    let headingPenalty = 0;
    if (dist > 5) {
      const dot = (dx * fwdX + dz * fwdZ) / dist;
      // Strongly follow forward traffic direction; avoid mid-block reverse routing unless no forward path exists
      if (dot < -0.15) headingPenalty = 220;
      else if (dot < 0.35) headingPenalty = 45;
    } else if (route.nodeIds.length >= 2) {
      const nextNode = graph.nodesById.get(route.nodeIds[1]);
      if (nextNode) {
        const ndx = nextNode.x - startNode.x;
        const ndz = nextNode.z - startNode.z;
        const nLen = Math.hypot(ndx, ndz) || 1;
        const dot = (ndx * fwdX + ndz * fwdZ) / nLen;
        if (dot < -0.25) headingPenalty = 190;
      }
    }

    // Avoid trivial immediate U-turn loop (start -> second -> back) when a forward path exists
    const totalScore = entryDist + route.totalDistance + headingPenalty;
    if (totalScore < bestScore) {
      bestScore = totalScore;
      bestRoute = route;
    }
  }

  if (bestRoute) return bestRoute;
  const nearest = findNearestRoadNode(graph, playerX, playerZ);
  return nearest ? findShortestRoute(graph, nearest.id, goalNodeId) : null;
}

/**
 * Checks whether the player is driving the wrong way on a one-way street.
 */
export function detectWrongWayOnOneWay(
  graph: RoadGraph,
  playerX: number,
  playerZ: number,
  playerHeadingRad: number
): boolean {
  const fwdX = Math.sin(playerHeadingRad);
  const fwdZ = Math.cos(playerHeadingRad);

  for (const seg of graph.segments) {
    if (!seg.oneWay) continue;
    const path = graph.paths.get(seg.id);
    const hit = path?.project(playerX, playerZ, seg.width * 0.52);
    if (!path || !hit) continue;
    // Junction areas belong to every street that meets there
    const from = graph.nodesById.get(seg.from)!;
    const to = graph.nodesById.get(seg.to)!;
    if (hit.along < junctionRadius(from) || hit.along > path.length - junctionRadius(to)) continue;
    const here = path.poseAt(hit.along);
    if (here.dirX * fwdX + here.dirZ * fwdZ < -0.45) return true;
  }
  return false;
}

/**
 * Checks whether world coordinate (x, z) lies on paved road asphalt vs sidewalk/shoulder.
 */
export function detectSurfaceType(
  graph: RoadGraph,
  x: number,
  z: number,
  isRaining: boolean
): SurfaceType {
  for (const node of graph.nodesById.values()) {
    const r = junctionRadius(node);
    if (Math.hypot(x - node.x, z - node.z) <= r) {
      return isRaining ? 'wet' : 'asphalt';
    }
  }
  for (const seg of graph.segments) {
    if (graph.paths.get(seg.id)?.project(x, z, seg.width * 0.55)) {
      return isRaining ? 'wet' : 'asphalt';
    }
  }
  return 'shoulder';
}

export interface RoadStop {
  nodeId: string;
  viaNodeId?: string;
  x: number;
  z: number;
}

/** Legal route that ends by driving along the stop's own road, so the taxi passes the stop. */
export function findRouteToStop(
  graph: RoadGraph,
  x: number,
  z: number,
  headingRad: number,
  stop: RoadStop
): { nodeIds: string[]; totalDistance: number } | null {
  const edge = stop.viaNodeId
    ? graph.adjacency.get(stop.viaNodeId)?.find((e) => e.toNodeId === stop.nodeId)
    : undefined;
  if (!edge) return findLegalRouteFromPose(graph, x, z, headingRad, stop.nodeId);

  const here = edge.path.project(x, z, edge.segment.width / 2 + 3);
  const target = edge.path.project(stop.x, stop.z)!;
  if (here && here.along < target.along + 4) {
    const pose = edge.path.poseAt(here.along);
    if (pose.dirX * Math.sin(headingRad) + pose.dirZ * Math.cos(headingRad) > -0.2) {
      return { nodeIds: [edge.fromNodeId, edge.toNodeId], totalDistance: target.along - here.along };
    }
  }
  const route = findLegalRouteFromPose(graph, x, z, headingRad, edge.fromNodeId);
  return route && { nodeIds: [...route.nodeIds, edge.toNodeId], totalDistance: route.totalDistance + target.along };
}

/** Path between two consecutive route nodes, or a straight line if no road joins them. */
function hopPath(graph: RoadGraph, fromId: string, toId: string): RoadPath {
  const edge = graph.adjacency.get(fromId)?.find((e) => e.toNodeId === toId);
  if (edge) return edge.path;
  const back = graph.adjacency.get(toId)?.find((e) => e.toNodeId === fromId);
  if (back) return back.path.reversed();
  const a = graph.nodesById.get(fromId)!;
  const b = graph.nodesById.get(toId)!;
  return new RoadPath([a.x, a.z, b.x, b.z]);
}

/** The street the player is driving along towards the first route node, if any. */
function findLeadIn(
  graph: RoadGraph,
  route: string[],
  x: number,
  z: number,
  headingRad: number | null
): { edge: DirectedEdge; distance: number } | null {
  const target = graph.nodesById.get(route[0]);
  if (!target || Math.hypot(target.x - x, target.z - z) <= 13) return null;
  let best: { edge: DirectedEdge; distance: number } | null = null;
  for (const seg of graph.segments) {
    if (seg.from !== target.id && seg.to !== target.id) continue;
    const otherId = seg.from === target.id ? seg.to : seg.from;
    if (otherId === route[1]) continue;
    const edge = graph.adjacency.get(otherId)?.find((e) => e.segment === seg);
    const hit = edge?.path.project(x, z, 14);
    if (!edge || !hit || (best && hit.distance >= best.distance)) continue;
    if (headingRad !== null) {
      const here = edge.path.poseAt(hit.along);
      if (here.dirX * Math.sin(headingRad) + here.dirZ * Math.cos(headingRad) < -0.1) continue;
    }
    best = { edge, distance: hit.distance };
  }
  return best;
}

function maneuverForTurn(turnDeg: number): TurnManeuver {
  if (Math.abs(turnDeg) > 140) return 'uturn';
  if (turnDeg >= 40) return 'left';
  if (turnDeg >= 16) return 'slight_left';
  if (turnDeg <= -40) return 'right';
  if (turnDeg <= -16) return 'slight_right';
  return 'straight';
}

/**
 * Computes live turn-by-turn instruction & dynamic off-route A* recalculation.
 */
export function computeTurnByTurnGuidance(params: {
  graph: RoadGraph;
  routeNodeIds: string[];
  targetNodeId: string;
  /** Junction the taxi must come from, because the stop is on the road between the two. */
  targetViaNodeId?: string;
  targetX: number;
  targetZ: number;
  playerX: number;
  playerZ: number;
  playerHeadingRad: number;
  drivingSide?: DrivingSide;
}): {
  routeNodeIds: string[];
  instruction: TurnInstruction;
} {
  const {
    graph,
    targetNodeId,
    targetViaNodeId,
    targetX,
    targetZ,
    playerX,
    playerZ,
    playerHeadingRad,
    drivingSide = 'right',
  } = params;
  let route = [...params.routeNodeIds];
  let recalculated = false;

  // Verify consecutive hops do not go backwards down a one-way street
  let hasIllegalHop = false;
  for (let i = 0; i < route.length - 1; i++) {
    const fwdEdges = graph.adjacency.get(route[i]) ?? [];
    const revEdges = graph.adjacency.get(route[i + 1]) ?? [];
    if (
      !fwdEdges.some((e) => e.toNodeId === route[i + 1]) &&
      revEdges.some((e) => e.toNodeId === route[i])
    ) {
      hasIllegalHop = true;
      break;
    }
  }

  // Check distance to closest segment along current route
  let minRouteDist = Infinity;
  let closestSegIdx = 0;
  for (let i = 0; i < route.length - 1; i++) {
    if (!graph.nodesById.has(route[i]) || !graph.nodesById.has(route[i + 1])) continue;
    const d = hopPath(graph, route[i], route[i + 1]).project(playerX, playerZ)!.distance;
    if (d < minRouteDist) {
      minRouteDist = d;
      closestSegIdx = i;
    }
  }

  // Also check distance to single final node if route length <= 1
  if (route.length <= 1) {
    const single = graph.nodesById.get(route[0] ?? targetNodeId);
    if (single) minRouteDist = Math.hypot(playerX - single.x, playerZ - single.z);
  }

  // Driving up to the first route node along a connecting street also counts as on route
  const approaching = findLeadIn(graph, route, playerX, playerZ, playerHeadingRad);
  if (approaching && approaching.distance < minRouteDist) {
    minRouteDist = approaching.distance;
    closestSegIdx = 0;
  }

  // Off-route or illegal-hop trigger -> recalculate traffic-legal route from pose
  if (hasIllegalHop || (route.length < 2 && !approaching) || minRouteDist > 24) {
    const fresh = findRouteToStop(graph, playerX, playerZ, playerHeadingRad, {
      nodeId: targetNodeId,
      viaNodeId: targetViaNodeId,
      x: targetX,
      z: targetZ,
    });
    if (fresh && fresh.nodeIds.length >= 1) {
      route = fresh.nodeIds;
      closestSegIdx = 0;
      recalculated = true;
    }
  } else {
    if (closestSegIdx > 0) {
      route = route.slice(closestSegIdx);
    }
    // If player has effectively entered/passed route[0] and is close to route[1] (or already past route[0] moving toward route[1]), trim cleanly
    while (route.length >= 3) {
      const n0 = graph.nodesById.get(route[0]);
      const n1 = graph.nodesById.get(route[1]);
      if (!n0 || !n1) break;
      const d1 = Math.hypot(n1.x - playerX, n1.z - playerZ);
      if (d1 < 9.5) {
        route = route.slice(1);
      } else {
        break;
      }
    }
  }

  const wrongWay = detectWrongWayOnOneWay(graph, playerX, playerZ, playerHeadingRad);

  const leadIn = findLeadIn(graph, route, playerX, playerZ, playerHeadingRad);
  const hops: RoadPath[] = leadIn ? [leadIn.edge.path] : [];
  for (let i = 0; i < route.length - 1; i++) hops.push(hopPath(graph, route[i], route[i + 1]));

  // Remaining distance along the road to the stop
  const current = hops[0]?.project(playerX, playerZ);
  let remainingDistanceM =
    hops.reduce((sum, hop) => sum + hop.length, 0) - (current ? current.along : 0);
  if (targetViaNodeId && hops.length > 0) {
    // The stop is short of the last junction
    const last = hops[hops.length - 1];
    const stop = last.project(targetX, targetZ, 20);
    if (stop) remainingDistanceM = Math.max(0, remainingDistanceM - (last.length - stop.along));
  }
  if (hops.length === 0) remainingDistanceM = Math.hypot(targetX - playerX, targetZ - playerZ);

  const distDirect = Math.hypot(targetX - playerX, targetZ - playerZ);
  if (distDirect < 28 || hops.length === 0) {
    return {
      routeNodeIds: route,
      instruction: {
        maneuver: 'arrive',
        instructionText: wrongWay
          ? `Wrong way! Turn around · Stop in ${Math.round(distDirect)} m`
          : `Arrive at stop in ${Math.round(distDirect)} m`,
        streetName: graph.nodesById.get(targetNodeId)?.label ?? 'Destination',
        distanceToTurnM: Math.round(distDirect),
        remainingDistanceM: Math.round(Math.max(distDirect, remainingDistanceM)),
        recalculated,
        wrongWay,
      },
    };
  }

  const nodeIds = leadIn ? [leadIn.edge.fromNodeId, ...route] : route;
  const streetOf = (hop: number): string =>
    findSegmentForEdge(graph, nodeIds[hop], nodeIds[hop + 1])?.name ?? 'Main Avenue';
  const here = hops[0].poseAt(current!.along);
  const facing = here.dirX * Math.sin(playerHeadingRad) + here.dirZ * Math.cos(playerHeadingRad);
  const respond = (maneuver: TurnManeuver, text: string, street: string, distance: number) => ({
    routeNodeIds: route,
    instruction: {
      maneuver: wrongWay ? ('uturn' as const) : maneuver,
      instructionText: wrongWay ? `Wrong way! Turn around · ${text}` : text,
      streetName: street,
      distanceToTurnM: distance,
      remainingDistanceM: Math.round(remainingDistanceM),
      recalculated,
      wrongWay,
    },
  });

  const toFirstNode = hops[0].length - current!.along;
  if (facing < -0.64 && toFirstNode > 12) {
    return respond('uturn', `Make a legal U-turn onto ${streetOf(0)}`, streetOf(0), Math.round(toFirstNode));
  }

  // Look past junctions that are driven straight through and announce the next real turn
  let distance = toFirstNode;
  for (let hop = 1; hop < hops.length; hop++) {
    const node = graph.nodesById.get(nodeIds[hop])!;
    const before = hops[hop - 1].poseAt(hops[hop - 1].length - Math.min(8, hops[hop - 1].length / 2));
    const after = hops[hop].poseAt(Math.min(8, hops[hop].length / 2));
    const turnRad = normalizeAngleDiff(
      Math.atan2(after.dirX, after.dirZ) - Math.atan2(before.dirX, before.dirZ)
    );
    const maneuver = node.isRoundabout ? 'roundabout' : maneuverForTurn((turnRad * 180) / Math.PI);
    if (maneuver === 'straight') {
      distance += hops[hop].length;
      continue;
    }
    const street = streetOf(hop);
    const metres = Math.max(5, Math.round(distance));
    const text: Record<Exclude<TurnManeuver, 'straight' | 'arrive'>, string> = {
      left: `Turn left onto ${street} in ${metres} m`,
      slight_left: `Bear left onto ${street} in ${metres} m`,
      right: `Turn right onto ${street} in ${metres} m`,
      slight_right: `Bear right onto ${street} in ${metres} m`,
      uturn: `Make a U-turn onto ${street} in ${metres} m`,
      roundabout: `Enter roundabout (keep ${drivingSide}) onto ${street} in ${metres} m`,
    };
    return respond(maneuver, text[maneuver as keyof typeof text], street, metres);
  }
  const street = streetOf(hops.length - 1);
  return respond('straight', `Continue on ${street} (${Math.round(distance)} m)`, street, Math.round(distance));
}

/**
 * Computes lateral lane offset from road centerline given travel direction (dx, dz),
 * road width, and city driving side ('right' or 'left').
 */
export function computeLaneCenterOffset(
  dirX: number,
  dirZ: number,
  roadWidth: number,
  drivingSide: DrivingSide,
  oneWay = false
): { offsetX: number; offsetZ: number } {
  if (oneWay) {
    return { offsetX: 0, offsetZ: 0 };
  }
  const len = Math.hypot(dirX, dirZ) || 1;
  const nx = dirX / len;
  const nz = dirZ / len;
  const rightX = -nz;
  const rightZ = nx;
  const laneDist = roadWidth * 0.24;
  const sign = drivingSide === 'right' ? 1 : -1;
  return {
    offsetX: rightX * laneDist * sign,
    offsetZ: rightZ * laneDist * sign,
  };
}

/**
 * Generates ordered, lane-aligned, traffic-rule-compliant 3D route guidance arrow poses
 * starting ahead of the player and curving properly around roundabout islands.
 */
export function sampleRouteGuidancePoints(params: {
  graph: RoadGraph;
  routeNodeIds: string[];
  drivingSide: DrivingSide;
  playerX: number;
  playerZ: number;
  flowPhaseM?: number;
  spacingM?: number;
  maxArrows?: number;
}): RouteGuideArrow[] {
  const {
    graph,
    routeNodeIds,
    drivingSide,
    playerX,
    playerZ,
    flowPhaseM = 0,
    spacingM = 12,
    maxArrows = 48,
  } = params;

  const lane = routeLanePath(graph, routeNodeIds, drivingSide, playerX, playerZ);
  if (!lane) return [];
  const start = (lane.project(playerX, playerZ)?.along ?? 0) + 4.5;
  const phase = ((flowPhaseM % spacingM) + spacingM) % spacingM;
  const arrows: RouteGuideArrow[] = [];
  let d = Math.floor(start / spacingM) * spacingM + phase;
  if (d < start) d += spacingM;
  for (; d <= lane.length && arrows.length < maxArrows; d += spacingM) {
    const pose = lane.poseAt(d);
    arrows.push({ x: pose.x, z: pose.z, yawRad: Math.atan2(pose.dirX, pose.dirZ) });
  }
  return arrows;
}

const laneCache = new WeakMap<RoadGraph, { key: string; path: RoadPath | null }>();

/** One continuous lane-accurate line for the whole route, including every turn. */
function routeLanePath(
  graph: RoadGraph,
  routeNodeIds: string[],
  side: DrivingSide,
  playerX: number,
  playerZ: number
): RoadPath | null {
  const leadIn = findLeadIn(graph, routeNodeIds, playerX, playerZ, null);
  const ids = leadIn ? [leadIn.edge.fromNodeId, ...routeNodeIds] : routeNodeIds;
  const key = `${side}:${ids.join('>')}`;
  const cached = laneCache.get(graph);
  if (cached?.key === key) return cached.path;

  const points: number[] = [];
  let previous: { lane: RoadPath; nodeId: string } | null = null;
  for (let i = 0; i < ids.length - 1; i++) {
    const segment = findSegmentForEdge(graph, ids[i], ids[i + 1]);
    const from = graph.nodesById.get(ids[i]);
    const to = graph.nodesById.get(ids[i + 1]);
    if (!segment || !from || !to) continue;
    const lane = lanePath(hopPath(graph, from.id, to.id), segment, from, to, side);
    if (previous?.nodeId === from.id) {
      points.push(...turnPath(from, previous.lane, lane, side).points.slice(2));
      points.push(...lane.points.slice(2));
    } else {
      points.push(...lane.points);
    }
    previous = { lane, nodeId: to.id };
  }
  const path = points.length >= 4 ? new RoadPath(points) : null;
  laneCache.set(graph, { key, path });
  return path;
}

export interface KerbStop {
  x: number;
  z: number;
  headingRad: number;
  kerbX: number;
  kerbZ: number;
  viaNodeId?: string;
}

/** Kerbside point where a taxi can stop close to a junction without blocking it. */
export function findKerbStop(...args: Parameters<typeof kerbStopSteps>): KerbStop {
  const work = kerbStopSteps(...args);
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}

/** The same with a stop after every place that was looked at, so that it can be spread over several pictures. */
export function* kerbStopSteps(
  graph: RoadGraph,
  nodeId: string,
  /** Nothing stands there that would be in the way of a door or of somebody on foot. */
  isClear: (x: number, z: number) => boolean = () => true
): Generator<void, KerbStop> {
  const node = graph.nodesById.get(nodeId)!;
  const arriving: DirectedEdge[] = [];
  for (const seg of graph.segments) {
    if (seg.from !== nodeId && seg.to !== nodeId) continue;
    const otherId = seg.from === nodeId ? seg.to : seg.from;
    const edge = graph.adjacency.get(otherId)?.find((e) => e.segment === seg);
    if (edge) arriving.push(edge);
  }
  if (arriving.length === 0) {
    return { x: node.x, z: node.z, headingRad: 0, kerbX: node.x + 2, kerbZ: node.z + 2 };
  }
  arriving.sort((a, b) => b.distance - a.distance);
  const side = graph.drivingSide === 'right' ? 1 : -1;
  let best: { edge: DirectedEdge; pose: PathPose; out: number; cost: number } | null = null;
  // The nearest place where the passenger has room and the whole length of a car is free of trees and posts
  for (const [rank, edge] of arriving.entries()) {
    const { path, segment } = edge;
    const first = Math.min(path.length * 0.5, junctionRadius(node) + 9);
    for (let back = first; back < Math.min(path.length * 0.72, first + 45); back += 2) {
      const pose = path.poseAt(path.length - back);
      const at = (along: number, out: number) => {
        const q = (segment.width / 2 + out) * side;
        return isClear(pose.x + pose.dirX * along - pose.dirZ * q, pose.z + pose.dirZ * along + pose.dirX * q);
      };
      const out = [1, 1.3, 0.7, 1.7, 2.1, 2.6, 0.4].find((o) => at(0, o));
      let cost = (out === undefined ? 100 : 0) + rank * 3 + (back - first) * 0.05;
      for (let k = -3; k <= 3; k += 0.75) for (const o of [0.6, 1.2]) if (!at(k, o)) cost += 2;
      if (!best || cost < best.cost - 1e-6) best = { edge, pose, out: out ?? 0.7, cost };
      if (cost < rank * 3 + 2) break;
      yield;
    }
    if (best && best.cost < (rank + 1) * 3) break;
  }
  const { edge, pose, out } = best!;
  const { segment } = edge;
  const stop = (segment.width / 2 - 1.5) * side;
  const kerb = (segment.width / 2 + out) * side;
  return {
    x: pose.x - pose.dirZ * stop,
    z: pose.z + pose.dirX * stop,
    kerbX: pose.x - pose.dirZ * kerb,
    kerbZ: pose.z + pose.dirX * kerb,
    headingRad: Math.atan2(pose.dirX, pose.dirZ),
    viaNodeId: edge.fromNodeId,
  };
}

/** Closest legal lane position to a point, facing the way the driver was already heading if possible. */
export function findNearestLanePose(
  graph: RoadGraph,
  x: number,
  z: number,
  headingRad: number,
  /** Next junction on the active route; the lane that leads there is preferred. */
  towardsNodeId?: string
): { x: number; z: number; headingRad: number } | null {
  let best: { edge: DirectedEdge; along: number; score: number } | null = null;
  for (const edges of graph.adjacency.values()) {
    for (const edge of edges) {
      const hit = edge.path.project(x, z, 80);
      if (!hit) continue;
      const pose = edge.path.poseAt(hit.along);
      const facing = pose.dirX * Math.sin(headingRad) + pose.dirZ * Math.cos(headingRad);
      const score = hit.distance - facing * 2 - (edge.toNodeId === towardsNodeId ? 5 : 0);
      if (!best || score < best.score) best = { edge, along: hit.along, score };
    }
  }
  if (!best) return null;
  const { edge } = best;
  const pose = edge.path.offset(laneOffset(edge.segment, graph.drivingSide)).poseAt(best.along);
  return { x: pose.x, z: pose.z, headingRad: Math.atan2(pose.dirX, pose.dirZ) };
}

/** Starting pose for a shift: a wide, reasonably long road as close to the city centre as possible. */
/** Share of the road ahead that has houses beside it, from 0 to 1. */
function builtUp(edge: DirectedEdge, isHouse: (x: number, z: number) => boolean): number {
  let seen = 0;
  let all = 0;
  for (let d = 4; d < Math.min(edge.distance, 90); d += 8) {
    const p = edge.path.poseAt(d);
    for (const side of [-1, 1]) {
      all++;
      for (const o of [3, 5, 7, 9, 12]) {
        const off = side * (edge.segment.width / 2 + o);
        if (!isHouse(p.x - p.dirZ * off, p.z + p.dirX * off)) continue;
        seen++;
        break;
      }
    }
  }
  return all ? seen / all : 0;
}

/** A street near the middle of the map; with `isHouse`, one with houses on both sides. */
export function findSpawnPose(graph: RoadGraph, isHouse?: (x: number, z: number) => boolean): { x: number; z: number; headingRad: number } {
  let best: { edge: DirectedEdge; score: number } | null = null;
  for (const edges of graph.adjacency.values()) {
    for (const edge of edges) {
      const mid = edge.path.poseAt(edge.distance / 2);
      const score =
        Math.hypot(mid.x, mid.z) - Math.min(edge.distance, 90) * 1.2 - Math.min(edge.segment.width, 15) * 8 - (isHouse ? builtUp(edge, isHouse) * 320 : 0);
      if (!best || score < best.score) best = { edge, score };
    }
  }
  if (!best) return { x: 0, z: 0, headingRad: 0 };
  const { edge } = best;
  const lane = lanePath(
    edge.path,
    edge.segment,
    graph.nodesById.get(edge.fromNodeId)!,
    graph.nodesById.get(edge.toNodeId)!,
    graph.drivingSide
  );
  const pose = lane.poseAt(lane.length * 0.15);
  return { x: pose.x, z: pose.z, headingRad: Math.atan2(pose.dirX, pose.dirZ) };
}
