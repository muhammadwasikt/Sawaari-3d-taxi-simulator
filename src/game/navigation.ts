import type {
  CityGeographyData,
  DrivingSide,
  RoadNode,
  RoadSegment,
  SurfaceType,
  TurnInstruction,
  TurnManeuver,
} from '../types';

export interface DirectedEdge {
  toNodeId: string;
  segment: RoadSegment;
  distance: number;
}

export interface RoadGraph {
  nodesById: Map<string, RoadNode>;
  adjacency: Map<string, DirectedEdge[]>;
  segments: RoadSegment[];
}

export interface RouteGuideArrow {
  x: number;
  z: number;
  yawRad: number;
}

export function buildRoadGraph(geo: CityGeographyData): RoadGraph {
  const nodesById = new Map<string, RoadNode>();
  const adjacency = new Map<string, DirectedEdge[]>();

  for (const node of geo.nodes) {
    nodesById.set(node.id, node);
    adjacency.set(node.id, []);
  }

  for (const seg of geo.segments) {
    const a = nodesById.get(seg.from);
    const b = nodesById.get(seg.to);
    if (!a || !b) continue;
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    adjacency.get(a.id)?.push({ toNodeId: b.id, segment: seg, distance: dist });
    if (!seg.oneWay) {
      adjacency.get(b.id)?.push({ toNodeId: a.id, segment: seg, distance: dist });
    }
  }

  return { nodesById, adjacency, segments: geo.segments };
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
    const d = pointToSegmentDistance(playerX, playerZ, a.x, a.z, b.x, b.z);
    if (d <= seg.width * 0.9 + 4) {
      // On one-way street (a -> b), legal forward exit is b; only allow a if player is right at a
      const distB = Math.hypot(b.x - playerX, b.z - playerZ);
      const distA = Math.hypot(a.x - playerX, a.z - playerZ);
      const segDx = b.x - a.x;
      const segDz = b.z - a.z;
      const segLen = Math.hypot(segDx, segDz) || 1;
      const segDotFwd = (segDx * fwdX + segDz * fwdZ) / segLen;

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
    const a = graph.nodesById.get(seg.from);
    const b = graph.nodesById.get(seg.to);
    if (!a || !b) continue;
    const dist = pointToSegmentDistance(playerX, playerZ, a.x, a.z, b.x, b.z);
    if (dist <= seg.width * 0.52) {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const dot = (dx * fwdX + dz * fwdZ) / len;
      if (dot < -0.45) {
        return true;
      }
    }
  }
  return false;
}

export function pointToSegmentDistance(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 0.0001) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  const projX = ax + vx * t;
  const projZ = az + vz * t;
  return Math.hypot(px - projX, pz - projZ);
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
    const r = node.isRoundabout ? 13.5 : 8.6;
    if (Math.hypot(x - node.x, z - node.z) <= r) {
      return isRaining ? 'wet' : 'asphalt';
    }
  }
  for (const seg of graph.segments) {
    const a = graph.nodesById.get(seg.from);
    const b = graph.nodesById.get(seg.to);
    if (!a || !b) continue;
    const d = pointToSegmentDistance(x, z, a.x, a.z, b.x, b.z);
    if (d <= seg.width * 0.55) {
      return isRaining ? 'wet' : 'asphalt';
    }
  }
  return 'shoulder';
}

/**
 * Computes live turn-by-turn instruction & dynamic off-route A* recalculation.
 */
export function computeTurnByTurnGuidance(params: {
  graph: RoadGraph;
  routeNodeIds: string[];
  targetNodeId: string;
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
    const a = graph.nodesById.get(route[i]);
    const b = graph.nodesById.get(route[i + 1]);
    if (!a || !b) continue;
    const d = pointToSegmentDistance(playerX, playerZ, a.x, a.z, b.x, b.z);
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

  // Off-route or illegal-hop trigger -> recalculate traffic-legal route from pose
  if (hasIllegalHop || route.length < 2 || minRouteDist > 24) {
    const fresh = findLegalRouteFromPose(
      graph,
      playerX,
      playerZ,
      playerHeadingRad,
      targetNodeId
    );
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

  // Compute remaining distance along route to target
  let remainingDistanceM = 0;
  if (route.length >= 2) {
    const n0 = graph.nodesById.get(route[0]);
    const n1 = graph.nodesById.get(route[1]);
    if (n0 && n1) {
      const segDx = n1.x - n0.x;
      const segDz = n1.z - n0.z;
      const segLen = Math.hypot(segDx, segDz) || 1;
      const projT = Math.max(
        0,
        Math.min(1, ((playerX - n0.x) * segDx + (playerZ - n0.z) * segDz) / (segLen * segLen))
      );
      remainingDistanceM += (1 - projT) * segLen;
    }
    for (let i = 1; i < route.length - 1; i++) {
      const a = graph.nodesById.get(route[i]);
      const b = graph.nodesById.get(route[i + 1]);
      if (a && b) remainingDistanceM += Math.hypot(b.x - a.x, b.z - a.z);
    }
  } else {
    remainingDistanceM = Math.hypot(targetX - playerX, targetZ - playerZ);
  }

  const distDirect = Math.hypot(targetX - playerX, targetZ - playerZ);
  if (distDirect < 28 || route.length <= 1) {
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

  const currNode = graph.nodesById.get(route[0])!;
  const nextNode = graph.nodesById.get(route[1])!;
  const distToNextNode = Math.hypot(nextNode.x - playerX, nextNode.z - playerZ);

  const edge1 = (graph.adjacency.get(currNode.id) ?? []).find((e) => e.toNodeId === nextNode.id);
  const currentStreet = edge1?.segment.name ?? 'Main Avenue';

  // If player is approaching route[0] from an incoming street (>14m before route[0]), guide the turn AT route[0]
  const distToCurrNode = Math.hypot(currNode.x - playerX, currNode.z - playerZ);
  if (distToCurrNode > 14) {
    let bestPrev: RoadNode | null = null;
    let bestSegDist = 14;
    for (const seg of graph.segments) {
      const a = graph.nodesById.get(seg.from);
      const b = graph.nodesById.get(seg.to);
      if (!a || !b) continue;
      let candidatePrev: RoadNode | null = null;
      if (b.id === currNode.id) candidatePrev = a;
      else if (!seg.oneWay && a.id === currNode.id) candidatePrev = b;
      if (!candidatePrev) continue;
      const d = pointToSegmentDistance(playerX, playerZ, candidatePrev.x, candidatePrev.z, currNode.x, currNode.z);
      if (d < bestSegDist) {
        bestSegDist = d;
        bestPrev = candidatePrev;
      }
    }
    if (bestPrev) {
      const hIn = Math.atan2(currNode.x - bestPrev.x, currNode.z - bestPrev.z);
      const hOut = Math.atan2(nextNode.x - currNode.x, nextNode.z - currNode.z);
      const diffIn = Math.abs(normalizeAngleDiff(hIn - playerHeadingRad));
      if (diffIn < (95 * Math.PI) / 180) {
        const turnAngle = normalizeAngleDiff(hOut - hIn);
        const turnDeg = (turnAngle * 180) / Math.PI;
        let approachManeuver: TurnManeuver = 'straight';
        if (currNode.isRoundabout) approachManeuver = 'roundabout';
        else if (Math.abs(turnDeg) > 140) approachManeuver = 'uturn';
        else if (turnDeg >= 40) approachManeuver = 'left';
        else if (turnDeg >= 16) approachManeuver = 'slight_left';
        else if (turnDeg <= -40) approachManeuver = 'right';
        else if (turnDeg <= -16) approachManeuver = 'slight_right';

        const roundedDist = Math.max(5, Math.round(distToCurrNode));
        const rbSideNote = drivingSide === 'right' ? 'keep right' : 'keep left';
        const approachLabels: Record<TurnManeuver, string> = {
          straight: `Continue straight on ${currentStreet} (${roundedDist} m)`,
          left: `Turn left onto ${currentStreet} in ${roundedDist} m`,
          slight_left: `Bear left onto ${currentStreet} in ${roundedDist} m`,
          right: `Turn right onto ${currentStreet} in ${roundedDist} m`,
          slight_right: `Bear right onto ${currentStreet} in ${roundedDist} m`,
          uturn: `Make a U-turn onto ${currentStreet} in ${roundedDist} m`,
          roundabout: `Enter roundabout (${rbSideNote}) onto ${currentStreet} in ${roundedDist} m`,
          arrive: `Arrive in ${roundedDist} m`,
        };
        return {
          routeNodeIds: route,
          instruction: {
            maneuver: wrongWay ? 'uturn' : approachManeuver,
            instructionText: wrongWay
              ? `Wrong way! Turn around · ${approachLabels[approachManeuver]}`
              : approachLabels[approachManeuver],
            streetName: currentStreet,
            distanceToTurnM: roundedDist,
            remainingDistanceM: Math.round(remainingDistanceM + distToCurrNode),
            recalculated,
            wrongWay,
          },
        };
      }
    }
  }

  const toTargetAngle = Math.atan2(nextNode.x - playerX, nextNode.z - playerZ);
  const playerToNextDiff = normalizeAngleDiff(toTargetAngle - playerHeadingRad);
  const facingOppositeWay = Math.abs(playerToNextDiff) > (130 * Math.PI) / 180 && distToNextNode > 12;

  if (route.length === 2 || facingOppositeWay) {
    const absDeg = (Math.abs(playerToNextDiff) * 180) / Math.PI;
    const maneuver: TurnManeuver =
      wrongWay || facingOppositeWay
        ? 'uturn'
        : absDeg > 135
          ? 'uturn'
          : absDeg > 45
            ? playerToNextDiff > 0
              ? 'left'
              : 'right'
            : 'straight';
    const text = wrongWay
      ? `Wrong way on one-way! Turn around onto ${currentStreet}`
      : maneuver === 'uturn'
        ? `Make a legal U-turn onto ${currentStreet}`
        : maneuver === 'left'
          ? `Turn left onto ${currentStreet}`
          : maneuver === 'right'
            ? `Turn right onto ${currentStreet}`
            : `Continue on ${currentStreet} (${Math.round(distToNextNode)} m)`;
    return {
      routeNodeIds: route,
      instruction: {
        maneuver,
        instructionText: text,
        streetName: currentStreet,
        distanceToTurnM: Math.round(distToNextNode),
        remainingDistanceM: Math.round(remainingDistanceM),
        recalculated,
        wrongWay,
      },
    };
  }

  const afterNode = graph.nodesById.get(route[2])!;
  const edge2 = (graph.adjacency.get(nextNode.id) ?? []).find((e) => e.toNodeId === afterNode.id);
  const nextStreet = edge2?.segment.name ?? currentStreet;

  const h1 = Math.atan2(nextNode.x - currNode.x, nextNode.z - currNode.z);
  const h2 = Math.atan2(afterNode.x - nextNode.x, afterNode.z - nextNode.z);
  const turnAngle = normalizeAngleDiff(h2 - h1);
  const turnDeg = (turnAngle * 180) / Math.PI;

  let maneuver: TurnManeuver = 'straight';
  if (nextNode.isRoundabout) {
    maneuver = 'roundabout';
  } else if (Math.abs(turnDeg) > 140) {
    maneuver = 'uturn';
  } else if (turnDeg >= 40) {
    maneuver = 'left';
  } else if (turnDeg >= 16) {
    maneuver = 'slight_left';
  } else if (turnDeg <= -40) {
    maneuver = 'right';
  } else if (turnDeg <= -16) {
    maneuver = 'slight_right';
  }

  const roundedTurnDist = Math.max(5, Math.round(distToNextNode));
  const rbSideNote = drivingSide === 'right' ? 'keep right' : 'keep left';
  const labelMap: Record<TurnManeuver, string> = {
    straight: `Continue straight on ${nextStreet} (${roundedTurnDist} m)`,
    left: `Turn left onto ${nextStreet} in ${roundedTurnDist} m`,
    slight_left: `Bear left onto ${nextStreet} in ${roundedTurnDist} m`,
    right: `Turn right onto ${nextStreet} in ${roundedTurnDist} m`,
    slight_right: `Bear right onto ${nextStreet} in ${roundedTurnDist} m`,
    uturn: `Make a U-turn onto ${nextStreet} in ${roundedTurnDist} m`,
    roundabout: `Enter roundabout (${rbSideNote}) onto ${nextStreet} in ${roundedTurnDist} m`,
    arrive: `Arrive in ${roundedTurnDist} m`,
  };

  return {
    routeNodeIds: route,
    instruction: {
      maneuver: wrongWay ? 'uturn' : maneuver,
      instructionText: wrongWay
        ? `Wrong way! Turn around · ${labelMap[maneuver]}`
        : labelMap[maneuver],
      streetName: nextStreet,
      distanceToTurnM: roundedTurnDist,
      remainingDistanceM: Math.round(remainingDistanceM),
      recalculated,
      wrongWay,
    },
  };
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

  if (routeNodeIds.length < 2) return [];
  const arrows: RouteGuideArrow[] = [];
  const phase = ((flowPhaseM % spacingM) + spacingM) % spacingM;

  // If player is approaching routeNodeIds[0] along an incoming street, emit lead-in arrows right ahead of the car
  const startNode = graph.nodesById.get(routeNodeIds[0]);
  if (startNode && Math.hypot(startNode.x - playerX, startNode.z - playerZ) > 13) {
    let bestSeg: RoadSegment | null = null;
    let bestFrom: RoadNode | null = null;
    let bestDist = 14;
    for (const seg of graph.segments) {
      const a = graph.nodesById.get(seg.from);
      const b = graph.nodesById.get(seg.to);
      if (!a || !b) continue;
      let prevN: RoadNode | null = null;
      if (b.id === startNode.id) prevN = a;
      else if (!seg.oneWay && a.id === startNode.id) prevN = b;
      if (!prevN) continue;
      const d = pointToSegmentDistance(playerX, playerZ, prevN.x, prevN.z, startNode.x, startNode.z);
      if (d < bestDist) {
        bestDist = d;
        bestSeg = seg;
        bestFrom = prevN;
      }
    }
    if (bestFrom && bestSeg) {
      const dx = startNode.x - bestFrom.x;
      const dz = startNode.z - bestFrom.z;
      const len = Math.hypot(dx, dz) || 1;
      const lane = computeLaneCenterOffset(dx, dz, bestSeg.width, drivingSide, bestSeg.oneWay);
      const yawRad = Math.atan2(dx, dz);
      const projDist = ((playerX - bestFrom.x) * dx + (playerZ - bestFrom.z) * dz) / len;
      const minD = Math.max(7.5, projDist + 5.5);
      const maxD = len - (startNode.isRoundabout ? 13.8 : 7.5);
      let d = Math.floor(minD / spacingM) * spacingM + phase;
      while (d < minD) d += spacingM;
      for (; d <= maxD && arrows.length < maxArrows; d += spacingM) {
        const t = d / len;
        arrows.push({
          x: bestFrom.x + dx * t + lane.offsetX,
          z: bestFrom.z + dz * t + lane.offsetZ,
          yawRad,
        });
      }
    }
  }

  for (let i = 0; i < routeNodeIds.length - 1 && arrows.length < maxArrows; i++) {
    const a = graph.nodesById.get(routeNodeIds[i]);
    const b = graph.nodesById.get(routeNodeIds[i + 1]);
    if (!a || !b) continue;

    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;

    const seg = findSegmentForEdge(graph, a.id, b.id);
    const roadWidth = seg?.width ?? 12;
    const oneWay = seg?.oneWay ?? false;
    const lane = computeLaneCenterOffset(dx, dz, roadWidth, drivingSide, oneWay);
    const yawRad = Math.atan2(dx, dz);

    const trimStart = a.isRoundabout ? 13.8 : 7.5;
    const trimEnd = b.isRoundabout ? 13.8 : 7.5;

    let minDist = trimStart;
    if (i === 0) {
      // Only show arrows AHEAD of the player on the active segment
      const projDist = ((playerX - a.x) * dx + (playerZ - a.z) * dz) / len;
      minDist = Math.max(trimStart, projDist + 4.5);
    }

    const maxDist = len - trimEnd;
    if (maxDist > minDist) {
      const phase = ((flowPhaseM % spacingM) + spacingM) % spacingM;
      // Align moving arrows forward with stable phase relative to segment start
      let d = Math.floor(minDist / spacingM) * spacingM + phase;
      while (d < minDist) d += spacingM;

      for (; d <= maxDist && arrows.length < maxArrows; d += spacingM) {
        const t = d / len;
        arrows.push({
          x: a.x + dx * t + lane.offsetX,
          z: a.z + dz * t + lane.offsetZ,
          yawRad,
        });
      }
    }

    // If b is a roundabout and route continues to c, curve arrows around the ring in the legal traffic direction
    if (b.isRoundabout && i + 2 < routeNodeIds.length && arrows.length < maxArrows) {
      const c = graph.nodesById.get(routeNodeIds[i + 2]);
      if (c) {
        const ringR = 8.9;
        const outDx = c.x - b.x;
        const outDz = c.z - b.z;
        const outSeg = findSegmentForEdge(graph, b.id, c.id);
        const outLane = computeLaneCenterOffset(
          outDx,
          outDz,
          outSeg?.width ?? 12,
          drivingSide,
          outSeg?.oneWay ?? false
        );

        const entryX = b.x - (dx / len) * 13.5 + lane.offsetX;
        const entryZ = b.z - (dz / len) * 13.5 + lane.offsetZ;
        const outLen = Math.hypot(outDx, outDz) || 1;
        const exitX = b.x + (outDx / outLen) * 13.5 + outLane.offsetX;
        const exitZ = b.z + (outDz / outLen) * 13.5 + outLane.offsetZ;

        const entryTheta = Math.atan2(entryX - b.x, entryZ - b.z);
        const exitTheta = Math.atan2(exitX - b.x, exitZ - b.z);

        // Right-side traffic circles counter-clockwise (+theta in XZ); left-side traffic circles clockwise (-theta)
        const dirSign = drivingSide === 'right' ? 1 : -1;
        let sweep = exitTheta - entryTheta;
        if (dirSign > 0) {
          while (sweep <= 0.1) sweep += Math.PI * 2;
        } else {
          while (sweep >= -0.1) sweep -= Math.PI * 2;
        }

        const arcLen = Math.abs(sweep) * ringR;
        const steps = Math.max(2, Math.min(6, Math.round(arcLen / 7.5)));
        for (let s = 1; s <= steps && arrows.length < maxArrows; s++) {
          const frac = s / (steps + 1);
          const theta = entryTheta + sweep * frac;
          // Tangent along circle (ringR * sin(theta), ringR * cos(theta)) in direction dirSign
          const tx = dirSign * Math.cos(theta);
          const tz = -dirSign * Math.sin(theta);
          arrows.push({
            x: b.x + Math.sin(theta) * ringR,
            z: b.z + Math.cos(theta) * ringR,
            yawRad: Math.atan2(tx, tz),
          });
        }
      }
    }
  }

  return arrows;
}
