import * as THREE from 'three';
import type { TextureBundle } from '../3d/textures';
import { seatPeople } from '../3d/riders';
import { aheadOnRoute, waysCross } from './junction';
import {
  applyVehicleDamageVisuals,
  buildVehicleModelFromCached,
  loadAndBuildVehicleModel,
  setVehicleDetail,
  pedal,
  skipHiddenParts,
  updateVehicleLights,
  type VehicleModelInstance,
} from '../3d/vehicleBuilder';
import type { TrafficLightVisual } from '../3d/worldBuilder';
import { PRISTINE_DAMAGE, TRAFFIC_VEHICLE_SPECS } from '../constants';
import type { DirectedEdge, RoadGraph } from '../game/navigation';
import { lanePath, turnPath, type RoadPath } from '../game/roadPath';
import type { PhysicsSimulation } from '../physics/vehiclePhysics';
import type { CityDefinition, DamageState, RoadNode, VehicleSpec } from '../types';
import { BodyMotion } from '../3d/vehicles/bodyMotion';
import { runsAlong, SignalClock } from './signals';
import { gapBetween, type Box } from './scenes/ground';
import { approachSpeed } from './speedControl';

interface TrafficAgent {
  index: number;
  model: VehicleModelInstance | null;
  spec: VehicleSpec;
  paintHex: string;
  plateText: string;
  isTaxi: boolean;
  edge: DirectedEdge;
  lane: RoadPath;
  nextEdge: DirectedEdge;
  nextLane: RoadPath;
  /** Curve through the junction between `lane` and `nextLane`. */
  turn: RoadPath;
  turnSignal: 'left' | 'right' | null;
  inTurn: boolean;
  /** Metres travelled along the lane or the turn. */
  along: number;
  speedMs: number;
  targetSpeedMs: number;
  x: number;
  z: number;
  headingRad: number;
  leanRad: number;
  braking: boolean;
  damagedTimer: number;
  /** Seconds before another knock can stop this car again. */
  shockCooldown: number;
  /** Seconds spent stationary without a red light. */
  stuckSec: number;
  /** Consecutive jams without moving on; a car that stays jammed is moved elsewhere. */
  jams: number;
  /** While positive, crossing traffic is ignored so a jam can clear. */
  pushThroughSec: number;
  damage: DamageState;
  wheelSpin: number;
  pedalled: number;
  /** Metres moved over to the kerb. */
  aside: number;
  /** Has its turn at the next junction: the others wait. */
  entering: boolean;
  waitsAtLight: boolean;
  /** Front wheel angle, for show. */
  steer: number;
  /** Close enough for the full model. */
  near: boolean;
  motion: BodyMotion;
  /** Taken off the road to spare a weak device. */
  resting: boolean;
  speedProfileFactor: number;
  followDistM: number;
}

/** Mostly white, silver, grey and black, as on real streets, with a few muted colours. */
const TRAFFIC_COLORS = [
  '#e9eaea',
  '#b4b8bc',
  '#17191c',
  '#7d8a94',
  '#e9eaea',
  '#6e1a1e',
  '#c9cccf',
  '#2b2e33',
  '#24406b',
  '#e9eaea',
  '#8d9296',
];
const MOTORCYCLE_COLORS = ['#a3121a', '#15171b', '#a3121a'];
const RICKSHAW_COLORS = ['#dc9a14', '#141517'];

/**
 * What drives past, most common first; the list repeats for busier streets. Rickshaws and
 * painted trucks belong to Cairo, cyclists to the other cities.
 */
const EVERYWHERE = ['classic_sedan', 'compact_hatch', 'modern_taxi', 'street_motorcycle', 'urban_suv', 'city_van', 'city_coach_bus', 'utility_pickup', 'metro_police_cruiser', 'gt_sport_coupe', 'city_scooter'];
const LOCAL: Record<string, string[]> = {
  cairo_nile: ['city_tuk_tuk', 'motorcycle_rickshaw', 'street_motorcycle', 'city_tuk_tuk', 'decorated_truck'],
  metro_central: ['mountain_bicycle', 'modern_taxi', 'city_ambulance', 'sport_motorcycle', 'city_refuse_truck'],
  tokyo_shibuya: ['mountain_bicycle', 'city_scooter', 'sport_motorcycle', 'city_van', 'city_ambulance'],
  london_thames: ['city_coach_bus', 'mountain_bicycle', 'sport_motorcycle', 'city_ambulance', 'city_fire_engine'],
};

/** New York's ambulances carry a square box on a pickup cab; elsewhere they are vans. */
export function citySpec(spec: VehicleSpec, cityId: string): VehicleSpec {
  return spec.vehicleClass === 'ambulance' && cityId === 'metro_central' ? { ...spec, model: 'ambulance_box' } : spec;
}

function trafficMix(cityId: string): VehicleSpec[] {
  const local = LOCAL[cityId] ?? [];
  // Two of everywhere, then one of the city's own
  const ids = EVERYWHERE.flatMap((id, i) => (i % 2 === 1 && local[(i - 1) / 2] ? [id, local[(i - 1) / 2]] : [id]));
  return ids.map((id) => citySpec(TRAFFIC_VEHICLE_SPECS.find((s) => s.id === id)!, cityId));
}

/** Cars are drawn up to this distance from the taxi. */
const DRAW_RANGE_M = 190;
/** Lorries and buses keep to roads at least this wide. */
const HEAVY_MIN_ROAD_M = 6.5;
const COMFORT_BRAKE = 3.4;
const TURN_SPEED_MS = 5.6;

function isHeavyVehicle(spec: VehicleSpec): boolean {
  return ['bus', 'firetruck', 'garbage_truck', 'art_truck'].includes(spec.vehicleClass);
}

/** Highest speed from which a car can still slow to `endSpeed` within `distance`. */
function brakingSpeed(distance: number, endSpeed = 0): number {
  return Math.sqrt(endSpeed * endSpeed + 2 * COMFORT_BRAKE * Math.max(0, distance));
}

const FIXED_PAINT_CLASSES = new Set<VehicleSpec['vehicleClass']>([
  'police_sedan',
  'ambulance',
  'firetruck',
  'garbage_truck',
  'taxi_modern',
  'scooter',
  'art_truck',
  'moto_rickshaw',
]);

function getCategoryBehavior(spec: VehicleSpec): {
  speedFactor: number;
  followDist: number;
} {
  switch (spec.vehicleClass) {
    case 'bus':
    case 'firetruck':
    case 'garbage_truck':
    case 'art_truck':
      return { speedFactor: 0.48, followDist: 14.0 };
    case 'ambulance':
      return { speedFactor: 0.84, followDist: 9.8 };
    case 'police_sedan':
      return { speedFactor: 0.88, followDist: 8.6 };
    case 'sport_coupe':
      return { speedFactor: 0.92, followDist: 8.4 };
    case 'jeep_4x4':
    case 'van':
    case 'pickup':
      return { speedFactor: 0.68, followDist: 9.5 };
    case 'bicycle':
      return { speedFactor: 0.34, followDist: 4.5 };
    case 'moto_rickshaw':
      return { speedFactor: 0.5, followDist: 6.8 };
    case 'tuk_tuk':
      return { speedFactor: 0.62, followDist: 6.8 };
    case 'motorcycle':
    case 'scooter':
      return { speedFactor: 0.86, followDist: 6.2 };
    case 'taxi_modern':
      return { speedFactor: 0.78, followDist: 8.0 };
    default:
      return { speedFactor: 0.74, followDist: 8.2 };
  }
}

export class TrafficManager {
  readonly group = new THREE.Group();
  private agents: TrafficAgent[] = [];
  /** Beyond this distance cars use their light version. */
  detailRangeM = 36;
  /** Cars above this number leave the road once they are far away. */
  maxActive = 99;
  readonly signals = new SignalClock();
  private edges: DirectedEdge[] = [];
  private respawnSeed = 7;
  private buildEpoch = 0;
  private colliderScratch: {
    x: number;
    z: number;
    headingRad: number;
    halfWidth: number;
    halfLength: number;
    speedMs: number;
  }[] = [];

  build(
    city: CityDefinition,
    graph: RoadGraph,
    textures: TextureBundle,
    physics: PhysicsSimulation,
    densityScale: number,
    isSoftwareGl: boolean,
    prepare: (root: THREE.Object3D) => Promise<unknown>
  ): void {
    this.dispose();
    const epoch = ++this.buildEpoch;
    const targetCount = Math.max(12, Math.round(20 * densityScale));

    this.edges = [...graph.adjacency.values()].flat().filter((e) => e.distance > 24);
    const edges = this.edges;
    if (edges.length === 0) return;

    const colliderSpecs: { width: number; height: number; length: number }[] = [];

    const mix = trafficMix(city.id);
    let rickshaws = 0;

    for (let i = 0; i < targetCount; i++) {
      const spec = mix[i % mix.length];
      const isTaxi = spec.vehicleClass === 'taxi_modern';
      const paintHex = isTaxi
        ? '#f59e0b'
        : FIXED_PAINT_CLASSES.has(spec.vehicleClass)
          ? spec.defaultPaintHex
          : spec.vehicleClass === 'tuk_tuk'
            ? RICKSHAW_COLORS[rickshaws++ % 2]
            : spec.vehicleClass === 'motorcycle'
              ? spec.model ? '#12307a' : MOTORCYCLE_COLORS[i % 3]
              : TRAFFIC_COLORS[(i * 3) % TRAFFIC_COLORS.length];
      const plateText = `${city.taxiPlatePrefix}-${100 + i * 7}`;

      const heavy = isHeavyVehicle(spec);
      const usable = heavy ? edges.filter((e) => e.segment.width >= HEAVY_MIN_ROAD_M) : edges;
      const pool = usable.length > 0 ? usable : edges;
      const edge = pool[(i * 5) % pool.length];
      const route = this.planRoute(graph, edge, i, heavy);
      const along = route.lane.length * (0.15 + ((i * 19) % 60) / 100);
      const pose = route.lane.poseAt(along);
      const { x, z } = pose;
      const headingRad = Math.atan2(pose.dirX, pose.dirZ);

      const behavior = getCategoryBehavior(spec);
      colliderSpecs.push({
        width: spec.chassisWidth,
        height: spec.chassisHeight,
        length: spec.chassisLength,
      });

      const agent: TrafficAgent = {
        index: i,
        model: null,
        spec,
        paintHex,
        plateText,
        isTaxi,
        ...route,
        inTurn: false,
        along,
        speedMs: 7.0,
        targetSpeedMs: (edge.segment.speedLimitKmh / 3.6) * Math.min(1, behavior.speedFactor),
        x,
        z,
        headingRad,
        leanRad: 0,
        braking: false,
        damagedTimer: 0,
        shockCooldown: 0,
        stuckSec: 0,
        jams: 0,
        pushThroughSec: 0,
        damage: { ...PRISTINE_DAMAGE },
        wheelSpin: 0,
        pedalled: i,
        aside: 0,
        entering: false,
        waitsAtLight: false,
        steer: 0,
        near: true,
        resting: false,
        motion: new BodyMotion(),
        speedProfileFactor: behavior.speedFactor,
        followDistM: behavior.followDist,
      };
      this.agents.push(agent);

    }

    // Models join one by one, so the drive can start at once
    void this.attachModels(textures, isSoftwareGl, prepare, epoch);


    physics.registerTrafficColliders(colliderSpecs);
    for (const a of this.agents) {
      physics.syncTrafficBody(a.index, a.x, 0, a.z, a.headingRad);
    }
  }

  private async attachModels(
    textures: TextureBundle,
    isSoftwareGl: boolean,
    prepare: (root: THREE.Object3D) => Promise<unknown>,
    epoch: number
  ): Promise<void> {
    for (const agent of [...this.agents]) {
      const { spec, paintHex, isTaxi, plateText } = agent;
      const options = { paintHex, isTaxi, plateText, textures, isSoftwareGl, ambient: true };
      const model = buildVehicleModelFromCached(spec, options) ?? (await loadAndBuildVehicleModel(spec, options));
      if (this.buildEpoch === epoch) await prepare(model.root);
      if (this.buildEpoch !== epoch) {
        model.dispose();
        return;
      }
      agent.model = model;
      model.root.position.set(agent.x, 0, agent.z);
      model.root.rotation.y = agent.headingRad;
      model.root.visible = false;
      skipHiddenParts(model);
      if (agent.damage.overallCondition < 100) applyVehicleDamageVisuals(model, agent.damage, spec);
      this.group.add(model.root);
      void seatPeople(model, agent.index, textures);
    }
  }

  /** Picks the road after `edge` and prepares the lane and turn curves for both. */
  private planRoute(
    graph: RoadGraph,
    edge: DirectedEdge,
    seed: number,
    heavy: boolean
  ): Pick<TrafficAgent, 'edge' | 'lane' | 'nextEdge' | 'nextLane' | 'turn' | 'turnSignal'> {
    const node = graph.nodesById.get(edge.toNodeId)!;
    const onward = (graph.adjacency.get(node.id) ?? []).filter((e) => e.toNodeId !== edge.fromNodeId);
    const wide = heavy ? onward.filter((e) => e.segment.width >= HEAVY_MIN_ROAD_M) : onward;
    const choices =
      wide.length > 0 ? wide : onward.length > 0 ? onward : (graph.adjacency.get(node.id) ?? []);
    const nextEdge = choices[(seed * 7 + 3) % choices.length];
    const lane = this.laneFor(graph, edge);
    const nextLane = this.laneFor(graph, nextEdge);
    const turn = turnPath(node, lane, nextLane, graph.drivingSide);
    const a = lane.poseAt(lane.length);
    const b = nextLane.poseAt(0);
    const cross = a.dirX * b.dirZ - a.dirZ * b.dirX;
    const turnSignal = Math.abs(cross) < 0.4 ? null : cross > 0 ? 'right' : 'left';
    return { edge, lane, nextEdge, nextLane, turn, turnSignal };
  }

  private laneFor(graph: RoadGraph, edge: DirectedEdge): RoadPath {
    return lanePath(
      edge.path,
      edge.segment,
      graph.nodesById.get(edge.fromNodeId)!,
      graph.nodesById.get(edge.toNodeId)!,
      graph.drivingSide
    );
  }

  /** Moves a car that is far out of sight to a road nearer the player, never into view at close range. */
  private relocate(a: TrafficAgent, graph: RoadGraph, playerPos: THREE.Vector3): boolean {
    for (let attempt = 0; attempt < 12; attempt++) {
      this.respawnSeed = (this.respawnSeed * 16807 + 11) % 2147483647;
      const edge = this.edges[this.respawnSeed % this.edges.length];
      if (isHeavyVehicle(a.spec) && edge.segment.width < HEAVY_MIN_ROAD_M) continue;
      const mid = edge.path.poseAt(edge.distance / 2);
      const d = Math.hypot(mid.x - playerPos.x, mid.z - playerPos.z);
      if (d < DRAW_RANGE_M + 5 || d > DRAW_RANGE_M + 95) continue;
      if (this.agents.some((o) => o !== a && Math.hypot(o.x - mid.x, o.z - mid.z) < 16)) continue;
      Object.assign(a, this.planRoute(graph, edge, this.respawnSeed, isHeavyVehicle(a.spec)));
      a.inTurn = false;
      a.entering = false;
      a.along = a.lane.length / 2;
      a.targetSpeedMs = (edge.segment.speedLimitKmh / 3.6) * Math.min(1, a.speedProfileFactor);
      a.speedMs = a.targetSpeedMs * 0.6;
      const pose = a.lane.poseAt(a.along);
      a.headingRad = Math.atan2(pose.dirX, pose.dirZ);
      return true;
    }
    return false;
  }

  private isResting(a: TrafficAgent, graph: RoadGraph, physics: PhysicsSimulation, playerPos: THREE.Vector3): boolean {
    if (a.index < this.maxActive) {
      if (a.resting && this.relocate(a, graph, playerPos)) a.resting = false;
    } else if (!a.resting && Math.hypot(playerPos.x - a.x, playerPos.z - a.z) > DRAW_RANGE_M * 0.6) {
      a.resting = true;
      a.damagedTimer = 0;
      a.x = a.z = 1e5;
      if (a.model) a.model.root.visible = false;
      physics.syncTrafficBody(a.index, a.x, 0, a.z, a.headingRad);
    }
    return a.resting;
  }

  /** Whether a vehicle that is turning passes over the place where `a` would wait at its line. */
  private sweptOver(a: TrafficAgent): boolean {
    for (const b of this.agents) {
      if (b === a || b.resting || !(b.inTurn || b.entering) || b.edge === a.edge || b.edge.toNodeId !== a.edge.toNodeId) continue;
      const clear = (a.spec.chassisWidth + b.spec.chassisWidth) / 2 + 0.35;
      for (let back = 0.8; back < 5; back += 1.4) {
        const w = a.lane.poseAt(Math.max(0, a.lane.length - back));
        for (let k = 0; k <= 1; k += 0.125) {
          const p = b.turn.poseAt(b.turn.length * k);
          if (Math.hypot(p.x - w.x, p.z - w.z) < clear) return true;
        }
      }
    }
    return false;
  }

  private mayEnter(a: TrafficAgent): boolean {
    for (const b of this.agents) {
      if (b === a || b.resting) continue;
      const clear = (a.spec.chassisWidth + b.spec.chassisWidth) / 2 + 0.35;
      if ((b.inTurn || b.entering) && b.edge.toNodeId === a.edge.toNodeId && b.edge !== a.edge) {
        if (b.nextEdge !== a.nextEdge && waysCross(a.turn, b.turn, clear)) return false;
        // Into the same road, but far ahead already
        if (b.nextEdge === a.nextEdge && (!b.inTurn || b.turn.length - b.along > 2)) return false;
      }
      // On a tight corner the curve can pass over somebody who waits at the line of another road.
      // Where neither has a signal to wait for, one of the two still goes first
      if (!b.inTurn && !b.entering && b.speedMs < 0.3 && b.edge.toNodeId === a.edge.toNodeId && b.edge !== a.edge && (b.waitsAtLight || b.index < a.index)) {
        for (let k = 0; k <= 1; k += 0.125) {
          const p = a.turn.poseAt(a.turn.length * k);
          for (const s of [-0.5, 0, 0.5]) {
            const [bx, bz] = [b.x + Math.sin(b.headingRad) * b.spec.chassisLength * s, b.z + Math.cos(b.headingRad) * b.spec.chassisLength * s];
            if (Math.hypot(p.x - bx, p.z - bz) < clear) return false;
          }
        }
      }
      // The tail of a queue must not reach back into the junction
      if (!b.inTurn && b.edge === a.nextEdge && b.speedMs < 2 && b.along - b.spec.chassisLength / 2 < a.spec.chassisLength + 1.5) return false;
      // A long vehicle that has left the curve may still have its tail in it
      if (!b.inTurn && b.edge.fromNodeId === a.edge.toNodeId && b.edge !== a.nextEdge && b.along < b.spec.chassisLength / 2 + 1) {
        const tail = b.lane.poseAt(Math.max(0, b.along - b.spec.chassisLength / 2));
        for (let k = 0; k <= 1; k += 0.125) {
          const p = a.turn.poseAt(a.turn.length * k);
          if (Math.hypot(p.x - tail.x, p.z - tail.z) < clear) return false;
        }
      }
    }
    return true;
  }

  /** Whether this car stops for the signal ahead: at red always, at amber when it still can without a shock. */
  private stopsFor(a: TrafficAgent, node: RoadNode, toLine: number, lane = a.lane): boolean {
    const end = lane.poseAt(lane.length);
    const along = runsAlong(node.signalAxisRad, end.dirX, end.dirZ);
    const colour = this.signals.colour(along);
    if (colour === 'green') return false;
    // Whoever is still creeping up to the line has time to stop, also a little past it
    if (a.speedMs < 3) return toLine > -3;
    if (colour === 'red') return toLine > -3;
    // At amber: on only if the line is reached before the red
    const eta = toLine / Math.min(a.speedMs, a.turnSignal ? TURN_SPEED_MS + 1 : Infinity);
    return eta > this.signals.amberLeft(along) - 0.15;
  }

  /** A turn across the other half of the street waits for everybody who comes straight on. */
  private letsOncomingPass(a: TrafficAgent, graph: RoadGraph): boolean {
    if (a.turnSignal !== (graph.drivingSide === 'right' ? 'left' : 'right')) return false;
    const mine = a.lane.poseAt(a.lane.length);
    for (const b of this.agents) {
      if (b === a || b.resting || b.edge === a.edge || b.edge.toNodeId !== a.edge.toNodeId || b.turnSignal === a.turnSignal) continue;
      const theirs = b.lane.poseAt(b.lane.length);
      if (mine.dirX * theirs.dirX + mine.dirZ * theirs.dirZ > -0.7) continue;
      const away = b.inTurn ? 0 : b.lane.length - b.along;
      if (b.speedMs > 1.5 && away / b.speedMs < 3.2 && !b.waitsAtLight) return true;
    }
    return false;
  }

  handleTrafficCollision(index: number, impactSpeed: number): void {
    const agent = this.agents[index];
    if (!agent) return;
    if (agent.shockCooldown <= 0) {
      agent.damagedTimer = 4.5;
      agent.shockCooldown = 14;
      agent.speedMs = 0;
    }
    const dmg = Math.min(60, Math.round(impactSpeed * 4));
    agent.damage = {
      ...agent.damage,
      front: Math.min(100, agent.damage.front + dmg),
      rear: Math.min(100, agent.damage.rear + Math.round(dmg * 0.5)),
      overallCondition: Math.max(10, agent.damage.overallCondition - Math.round(dmg * 0.6)),
    };
    if (agent.model) {
      applyVehicleDamageVisuals(agent.model, agent.damage, agent.spec);
    }
  }

  update(
    dt: number,
    graph: RoadGraph,
    physics: PhysicsSimulation,
    trafficLights: TrafficLightVisual[],
    playerPos: THREE.Vector3,
    headlightsOn: boolean,
    walkers: readonly { worldX: number; worldZ: number; headingRad?: number }[] = [],
    sirens: readonly { x: number; z: number; headingRad: number }[] = [],
    /** Vehicles and ground of an accident: nobody drives into them. */
    keepOut: readonly Box[] = []
  ): void {
    this.signals.update(dt);
    const [first, second] = [this.signals.colour(true), this.signals.colour(false)];
    for (const tl of trafficLights) {
      tl.nsGreenMat.color.setHex(first === 'green' ? 0x22e06a : 0x14331d);
      tl.nsAmberMat.color.setHex(first === 'amber' ? 0xffb020 : 0x3a2a10);
      tl.nsRedMat.color.setHex(first === 'red' ? 0xff3b30 : 0x3f1515);
      tl.ewGreenMat.color.setHex(second === 'green' ? 0x22e06a : 0x14331d);
      tl.ewAmberMat.color.setHex(second === 'amber' ? 0xffb020 : 0x3a2a10);
      tl.ewRedMat.color.setHex(second === 'red' ? 0xff3b30 : 0x3f1515);
    }

    const blinkPhase = Math.floor(performance.now() / 380) % 2 === 0;

    for (const a of this.agents) {
      if (this.isResting(a, graph, physics, playerPos)) continue;
      a.shockCooldown = Math.max(0, a.shockCooldown - dt);
      if (a.damagedTimer > 0) {
        a.damagedTimer -= dt;
        a.braking = true;
        if (a.model) {
          updateVehicleLights(a.model, {
            braking: true,
            reversing: false,
            headlightsOn,
            leftSignal: true,
            rightSignal: true,
            blinkPhase,
            damage: a.damage,
          });
        }
        physics.syncTrafficBody(a.index, a.x, 0, a.z, a.headingRad);
        continue;
      }

      const fwdX = Math.sin(a.headingRad);
      const fwdZ = Math.cos(a.headingRad);
      const nose = a.spec.chassisLength / 2;
      const pDist = Math.hypot(playerPos.x - a.x, playerPos.z - a.z);
      if (pDist > DRAW_RANGE_M + 110) this.relocate(a, graph, playerPos);

      let limit = a.targetSpeedMs;
      let waitingAtLight = false;

      // An ambulance or police car behind with its siren on: slow down and move to the kerb
      const makeRoom = !a.inTurn && sirens.some((s) => {
        const [dx, dz] = [a.x - s.x, a.z - s.z];
        const ahead = dx * Math.sin(s.headingRad) + dz * Math.cos(s.headingRad);
        return ahead > 0 && ahead < 45 && Math.hypot(dx, dz) < 48 && Math.sin(s.headingRad) * fwdX + Math.cos(s.headingRad) * fwdZ > 0.6;
      });
      if (makeRoom) limit = Math.min(limit, 2.5);

      // 1. Red lights and corner speed
      if (a.inTurn) {
        if (a.turnSignal) limit = Math.min(limit, TURN_SPEED_MS);
        // The next signal may stand so close that it has to be seen from here
        const next = graph.nodesById.get(a.nextEdge.toNodeId)!;
        const far = a.turn.length - a.along + a.nextLane.length - nose;
        if (next.hasTrafficLight && far < 40 && this.stopsFor(a, next, far, a.nextLane)) limit = Math.min(limit, brakingSpeed(far - 0.8));
      } else {
        const toLine = a.lane.length - a.along - nose;
        if (a.turnSignal) limit = Math.min(limit, brakingSpeed(toLine, TURN_SPEED_MS));
        // The next street may allow less
        const next = (a.nextEdge.segment.speedLimitKmh / 3.6) * Math.min(1, a.speedProfileFactor);
        if (next < a.targetSpeedMs) limit = Math.min(limit, brakingSpeed(a.lane.length + a.turn.length - a.along, next));
        const node = graph.nodesById.get(a.edge.toNodeId)!;
        if (node.hasTrafficLight && toLine > -3) {
          if (this.stopsFor(a, node, toLine)) {
            limit = Math.min(limit, brakingSpeed(toLine - 0.8));
            waitingAtLight = toLine < 6;
          }
        }
        // Nobody drives into a junction while somebody else is crossing the way through it
        if (toLine < 16 && !waitingAtLight && !a.entering) {
          if (this.mayEnter(a) && !(toLine < 10 && a.pushThroughSec <= 0 && this.letsOncomingPass(a, graph))) a.entering = toLine < 9;
          else if (toLine > -1.5) limit = Math.min(limit, brakingSpeed(toLine - 0.8));
        } else if (waitingAtLight) a.entering = false;
        // Somebody turns tightly past the line: stop short of it and leave room
        if (toLine < 22 && toLine > 1 && !a.entering && this.sweptOver(a)) limit = Math.min(limit, brakingSpeed(toLine - 5.5));
      }

      a.waitsAtLight = waitingAtLight;

      // 2. Keep a gap to whatever is ahead in the lane: player, traffic, people on foot
      const holdFor = (x: number, z: number, reach: number, halfWidth: number, speed: number) => {
        const dx = x - a.x;
        const dz = z - a.z;
        const ahead = dx * fwdX + dz * fwdZ;
        if (ahead <= 0 || ahead > 34) return;
        if (Math.abs(dx * fwdZ - dz * fwdX) > a.spec.chassisWidth / 2 + halfWidth) return;
        const gap = ahead - nose - reach - a.followDistM * 0.28;
        limit = Math.min(limit, brakingSpeed(gap, Math.max(0, speed)));
      };
      holdFor(playerPos.x, playerPos.z, 2.4, 1.15, 0);
      for (const other of this.agents) {
        if (other === a || other.resting) continue;
        const onRoute = aheadOnRoute(a, other);
        if (onRoute !== null) {
          if (onRoute < 40) limit = Math.min(limit, brakingSpeed(onRoute - nose - other.spec.chassisLength / 2 - a.followDistM * 0.28, Math.max(0, other.speedMs)));
          continue;
        }
        // Behind on the same way: that one keeps its distance, not this one
        if (aheadOnRoute(other, a) !== null) continue;
        const sameWay = Math.sin(other.headingRad) * fwdX + Math.cos(other.headingRad) * fwdZ;
        // Two crossing cars must not both wait: the later one in the list yields
        if (sameWay < 0.5 && (a.pushThroughSec > 0 || a.index < other.index)) continue;
        const reach = sameWay > 0.5 ? other.spec.chassisLength / 2 : 2;
        holdFor(other.x, other.z, reach, other.spec.chassisWidth / 2 + 0.2, sameWay > 0.5 ? other.speedMs : 0);
      }
      if (a.pushThroughSec <= 0) {
        for (const w of walkers) {
          holdFor(w.worldX, w.worldZ, 0.6, 0.35, 0);
          // Somebody at the kerb who is about to cross goes first
          if (w.headingRad !== undefined) holdFor(w.worldX + Math.sin(w.headingRad) * 1.8, w.worldZ + Math.cos(w.headingRad) * 1.8, 0.9, 0.2, 0);
        }
      }

      // An accident ahead: looked for along the way it will really take
      let held = false;
      for (const box of keepOut) {
        if (Math.hypot(box.x - a.x, box.z - a.z) > 32) continue;
        const size = { halfW: a.spec.chassisWidth / 2 + 0.2 + a.aside, halfL: nose };
        for (let d = 0.6; d < 24; d += 1.2) {
          const s = a.along + d;
          const over = s - (a.inTurn ? a.turn.length : a.lane.length);
          const [path, at] = over <= 0 ? [a.inTurn ? a.turn : a.lane, s] : a.inTurn ? [a.nextLane, over] : over <= a.turn.length ? [a.turn, over] : [a.nextLane, over - a.turn.length];
          const p = path.poseAt(at);
          if (gapBetween({ x: p.x, z: p.z, headingRad: Math.atan2(p.dirX, p.dirZ), ...size }, box) > 0.3) continue;
          limit = Math.min(limit, brakingSpeed(d - 2.2));
          held = true;
          break;
        }
      }

      a.pushThroughSec = Math.max(0, a.pushThroughSec - dt);
      if (a.speedMs > 3) a.jams = 0;
      a.stuckSec = a.speedMs < 0.3 && !waitingAtLight && !held ? a.stuckSec + dt : 0;
      if (a.stuckSec > 9) {
        a.stuckSec = 0;
        a.pushThroughSec = 4;
        if (++a.jams >= 3) {
          a.jams = 0;
          this.relocate(a, graph, playerPos);
        }
      }

      a.braking = limit < a.speedMs - 0.4 || limit < 0.3;
      const isHeavy = isHeavyVehicle(a.spec);
      a.speedMs = approachSpeed(a.speedMs, limit, isHeavy ? 1.3 : 2.4, dt);

      // 3. Advance along the lane, then the turn curve, then the next lane
      a.along += a.speedMs * dt;
      if (held) {
        // Whatever the brakes say: never into them
        const path = a.inTurn ? a.turn : a.lane;
        const size = { halfW: a.spec.chassisWidth / 2, halfL: nose };
        const p = path.poseAt(a.along);
        const next = { x: p.x, z: p.z, headingRad: Math.atan2(p.dirX, p.dirZ), ...size };
        const now = { x: a.x, z: a.z, headingRad: a.headingRad, ...size };
        if (keepOut.some((b) => !b.soft && Math.hypot(b.x - a.x, b.z - a.z) < 14 && gapBetween(next, b) < 0.25 && gapBetween(next, b) <= gapBetween(now, b))) {
          a.along -= a.speedMs * dt;
          a.speedMs = 0;
        }
      }
      if (!a.inTurn && a.along >= a.lane.length) {
        a.along -= a.lane.length;
        a.inTurn = true;
      }
      if (a.inTurn && a.along >= a.turn.length) {
        const carry = a.along - a.turn.length;
        const seed = a.index + Math.floor(a.speedMs * 100) + Math.floor(a.x + a.z + 4096);
        Object.assign(a, this.planRoute(graph, a.nextEdge, seed, isHeavy));
        a.inTurn = false;
        a.entering = false;
        a.along = carry;
        a.targetSpeedMs = (a.edge.segment.speedLimitKmh / 3.6) * Math.min(1, a.speedProfileFactor);
      }

      const path = a.inTurn ? a.turn : a.lane;
      const pose = path.poseAt(a.along);
      // Not back into the lane while an ambulance or police car stands beside it
      if (!held) a.aside += ((makeRoom ? 0.9 : 0) - a.aside) * Math.min(1, dt * 1.5);
      const kerbward = (graph.drivingSide === 'right' ? 1 : -1) * a.aside;
      a.x = pose.x - pose.dirZ * kerbward;
      a.z = pose.z + pose.dirX * kerbward;
      let angleDiff = Math.atan2(pose.dirX, pose.dirZ) - a.headingRad;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      // No vehicle spins on the spot: how fast it can turn depends on how fast it rolls
      const mostTurn = (a.speedMs / 2.4 + 0.2) * dt;
      a.headingRad += THREE.MathUtils.clamp(angleDiff * Math.min(1, dt * 9), -mostTurn, mostTurn);
      const signalling = a.inTurn || a.lane.length - a.along < 28 ? a.turnSignal : null;

      // Subtle lean into corners for motorcycles and scooters
      if (a.model?.isTwoWheeler) {
        const targetLean = THREE.MathUtils.clamp(-angleDiff * 0.45, -0.32, 0.32);
        a.leanRad = THREE.MathUtils.lerp(a.leanRad, targetLean, Math.min(1, dt * 8));
      }

      if (a.model) {
        a.model.root.visible = pDist < DRAW_RANGE_M;
        if (a.model.root.visible) {
          a.model.root.position.set(a.x, 0, a.z);
          a.model.root.rotation.set(0, a.headingRad, a.leanRad);
          // A margin between the two distances keeps a car from flickering between versions
          a.near = pDist < (a.near ? this.detailRangeM + 5 : this.detailRangeM);
          if (a.model.farModel) setVehicleDetail(a.model, a.near);
          else for (const w of a.model.wheels) w.steerPivot.visible = pDist < 80;
          if (a.near && !a.model.isTwoWheeler) {
            a.motion.update(dt, a.speedMs, a.headingRad);
            a.model.chassisGroup.rotation.set(a.motion.pitch, 0, a.motion.roll);
          }
          const steer = THREE.MathUtils.clamp(angleDiff * 4, -0.5, 0.5);
          a.steer += (steer - a.steer) * Math.min(1, dt * 6);

          if (pDist < 95) {
            a.wheelSpin += (a.speedMs / a.spec.wheelRadius) * dt;
            // Cyclists rest their legs when they roll to a stop
            if (a.near) pedal(a.model, (a.pedalled += a.speedMs * dt * 1.15));
            for (const w of a.model.wheels) {
              w.spinMesh.rotation.x = a.wheelSpin;
              if (w.isFront) w.steerPivot.rotation.y = a.steer;
            }
            updateVehicleLights(a.model, {
              braking: a.braking,
              reversing: false,
              headlightsOn,
              leftSignal: signalling === 'left',
              rightSignal: signalling === 'right',
              blinkPhase,
              damage: a.damage,
            });
          }
        }
      }

      physics.syncTrafficBody(a.index, a.x, 0, a.z, a.headingRad);
    }
  }

  /** Takes a car off the street that keeps an ambulance from getting through. */
  clearAway(box: { x: number; z: number }, graph: RoadGraph, playerPos: THREE.Vector3): void {
    for (const a of this.agents) if (!a.resting && Math.hypot(a.x - box.x, a.z - box.z) < 0.5) this.relocate(a, graph, playerPos);
  }

  boxesNear(x: number, z: number, reach: number): Box[] {
    return this.agents.filter((a) => !a.resting && Math.hypot(a.x - x, a.z - z) < reach).map((a) => ({
      x: a.x, z: a.z, headingRad: a.headingRad, halfW: a.spec.chassisWidth / 2, halfL: a.spec.chassisLength / 2, height: a.spec.chassisHeight,
    }));
  }

  getTrafficPositions(): { x: number; z: number }[] {
    return this.agents.map((a) => ({ x: a.x, z: a.z }));
  }

  getTrafficColliders(): {
    x: number;
    z: number;
    headingRad: number;
    halfWidth: number;
    halfLength: number;
    speedMs: number;
  }[] {
    const out = this.colliderScratch;
    out.length = this.agents.length;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const existing = out[i];
      if (existing) {
        existing.x = a.x;
        existing.z = a.z;
        existing.headingRad = a.headingRad;
        existing.halfWidth = a.spec.chassisWidth * 0.5;
        existing.halfLength = a.spec.chassisLength * 0.5;
        existing.speedMs = a.speedMs;
      } else {
        out[i] = {
          x: a.x,
          z: a.z,
          headingRad: a.headingRad,
          halfWidth: a.spec.chassisWidth * 0.5,
          halfLength: a.spec.chassisLength * 0.5,
          speedMs: a.speedMs,
        };
      }
    }
    return out;
  }

  dispose(): void {
    this.buildEpoch++;
    for (const a of this.agents) {
      if (a.model) {
        this.group.remove(a.model.root);
        a.model.dispose();
      }
    }
    this.agents = [];
  }
}
