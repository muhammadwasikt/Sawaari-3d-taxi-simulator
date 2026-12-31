import { isBeforeDriving } from '../3d/pace';
import * as THREE from 'three';
import type { TextureBundle } from '../3d/textures';
import { seatPeople } from '../3d/riders';
import { aheadOnRoute, waysCross } from './junction';
import {
  applyVehicleDamageVisuals,
  buildAmbientVehicle,
  farColour,
  loadFarShape,
  setVehicleDetail,
  pedal,
  skipHiddenParts,
  updateVehicleLights,
  type VehicleModelInstance,
} from '../3d/vehicleBuilder';
import type { ParkedCar, TrafficLightVisual } from '../3d/worldBuilder';
import { PRISTINE_DAMAGE, TRAFFIC_VEHICLE_SPECS, VEHICLE_CATALOG } from '../constants';
import type { DirectedEdge, RoadGraph } from '../game/navigation';
import { lanePath, turnPath, type RoadPath } from '../game/roadPath';
import type { PhysicsSimulation } from '../physics/vehiclePhysics';
import type { CityDefinition, DamageState, RoadNode, VehicleSpec } from '../types';
import { BodyMotion } from '../3d/vehicles/bodyMotion';
import { runsAlong, SignalClock } from './signals';
import type { TrafficColliderBox } from './pedestrianManager';
import { Stance } from '../3d/vehicles/stance';
import { crash, spinOf, type Rolling } from './knock';
import { gapBetween, type Box, type Ground } from './scenes/ground';
import { approachSpeed } from './speedControl';
import { bearing, chooseSpot, Dice, type Spot, type View } from './nearby';
import { FarFleet } from '../3d/farFleet';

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
  /** Seconds since it was put on its road. */
  placedSec: number;
  /** Out of the player's sight, as far as was last looked. */
  hidden: boolean;
  /** Time a distant car has not moved for yet. */
  owedSec: number;
  /** Its way through the junction, worked out in step `sweptAt`. */
  sweptAt: number;
  sweptWay: number[];
  speedProfileFactor: number;
  followDistM: number;
  /** Pushed by a crash: slides and turns by itself. */
  slide: { vx: number; vz: number; spin: number } | null;
  /** Two wheels, on its side; the sign tells on which. */
  fallen: number;
  /** Away from its lane, on the way back to it. */
  offX: number;
  offZ: number;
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
/** Colour of the frame and the front of the roof; the rest of a rickshaw is black. */
const RICKSHAW_COLORS = ['#ffc21a', '#ffbb0a', '#ffc21a', '#b3261e', '#ffc21a', '#f7b500', '#ffc21a', '#1f6f86'];

/**
 * What drives past in each city, in this order again and again. A colour after the name
 * replaces the usual ones.
 */
export const MIX: Record<string, string[]> = {
  cairo_nile: [
    'city_tuk_tuk', 'classic_sedan', 'street_motorcycle', 'modern_taxi', 'city_van #e6e4dc', 'city_tuk_tuk', 'motorcycle_rickshaw', 'compact_hatch', 'classic_sedan #7f96a3', 'street_motorcycle',
    'decorated_truck', 'city_tuk_tuk', 'modern_taxi', 'utility_pickup', 'motorcycle_rickshaw', 'classic_sedan #6b2a26', 'city_van #dfe3e6', 'city_scooter', 'city_tuk_tuk', 'city_coach_bus', 'classic_sedan #c9bd9c', 'metro_police_cruiser',
  ],
  metro_central: [
    'modern_taxi', 'city_van', 'urban_suv', 'modern_taxi', 'city_coach_bus', 'classic_sedan', 'modern_taxi', 'mountain_bicycle', 'city_van #e9eaea', 'modern_taxi', 'compact_hatch', 'metro_police_cruiser', 'modern_taxi',
    'city_refuse_truck', 'urban_suv', 'modern_taxi', 'sport_motorcycle', 'utility_pickup', 'modern_taxi', 'city_ambulance', 'gt_sport_coupe',
  ],
  london_thames: [
    'modern_taxi', 'double_decker', 'compact_hatch', 'modern_taxi', 'city_van #e9eaea', 'mountain_bicycle', 'classic_sedan', 'double_decker', 'modern_taxi', 'urban_suv', 'city_scooter', 'compact_hatch', 'modern_taxi',
    'double_decker', 'sport_motorcycle', 'compact_hatch', 'metro_police_cruiser', 'modern_taxi', 'city_ambulance', 'gt_sport_coupe', 'city_fire_engine',
  ],
  tokyo_shibuya: [
    'modern_taxi', 'compact_hatch', 'city_scooter', 'compact_hatch', 'city_van #e9eaea', 'modern_taxi', 'mountain_bicycle', 'compact_hatch', 'city_scooter', 'urban_suv', 'modern_taxi', 'compact_hatch', 'city_coach_bus',
    'sport_motorcycle', 'modern_taxi', 'city_van', 'compact_hatch', 'classic_sedan', 'mountain_bicycle', 'metro_police_cruiser', 'city_ambulance',
  ],
};
const TAXI_PAINT: Record<string, string> = { cairo_nile: '#e8e6df', metro_central: '#f2ab0c', london_thames: '#101215', tokyo_shibuya: '#1c2a4a' };
const BUS_PAINT: Record<string, string> = { cairo_nile: '#c8402b', metro_central: '#8fa3b3', london_thames: '#b3121b', tokyo_shibuya: '#2f7d5b' };

/** New York's ambulances carry a square box on a pickup cab; elsewhere they are vans. */
/** The vehicles that a city needs at once: its traffic, the nearest first, and those who come to an accident. */
export function firstBodies(cityId: string): string[] {
  const names = (MIX[cityId] ?? MIX.metro_central).slice(0, 20).map((entry) => entry.split(' ')[0]);
  return [...new Set([...names.map((name) => TRAFFIC_VEHICLE_SPECS.find((s) => s.id === name)!), ...TRAFFIC_VEHICLE_SPECS.filter((s) => /^(ambulance|police_sedan)$/.test(s.vehicleClass))].map((spec) => citySpec(spec, cityId)).map((spec) => spec.model ?? spec.vehicleClass))];
}

export function citySpec(spec: VehicleSpec, cityId: string): VehicleSpec {
  return spec.vehicleClass === 'ambulance' && cityId === 'metro_central' ? { ...spec, model: 'ambulance_box' } : spec;
}

/** Vehicles within `NEAR_M` of the player at normal traffic, before what the city adds. */
const WANTED_NEAR = 12.5;
const NEAR_M = 120;
const QUIET_M = 85;
/** In so many steps every car has been looked at once. */
const LOOK_EVERY = 8;
/** Of all vehicles about this share is near; the others wait round the corners. */
const SPARE = 1.6;

interface LaneSpot extends Spot {
  edge: DirectedEdge;
  along: number;
}

/** Cars are drawn up to this distance from the taxi. */
const DRAW_RANGE_M = 190;
/** Cars at the kerb are drawn up to here. */
const PARKED_RANGE_M = 125;
/** So many parked cars have their whole model, within this distance. */
const PARKED_CLOSE = 4;
const PARKED_CLOSE_M = 22;
const PARKED_AHEAD_M = 16;
/** Lorries and buses keep to roads at least this wide. */
const HEAVY_MIN_ROAD_M = 6.5;
const COMFORT_BRAKE = 3.4;
/** Junctions closer together than this belong to one crossing. */
const SAME_CROSSING_M = 14;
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
  /** From where the street is looked at: what is near to it is shown in full, also when that is not the player's car. */
  eye: { x: number; z: number } | null = null;
  /** Share of the usual traffic; automatic quality takes some away before the picture gets blurred. */
  crowd = 1;
  /** Cars stay as they look from afar; nothing more is loaded for them. */
  onlyFar = false;
  /** Where the player is and what he sees. Set before every update. */
  view: View | null = null;
  /** An accident: no new cars come near it, and those that nobody sees go elsewhere, so that help gets through. */
  quiet: { x: number; z: number } | null = null;
  private wantedNear = 0;
  private inSight = 0;
  /** In sight ahead within 60 m. */
  private closeBy = 0;
  private flowTimer = 0;
  private lastSeat = { x: 0, z: 0 };
  private spots: LaneSpot[] = [];
  private lanes = new Map<DirectedEdge, RoadPath>();
  /** Junctions so close together that they are one crossing: node → number of the crossing. */
  private crossings = new Map<string, number>();
  private dice = new Dice();
  private fleet: FarFleet | null = null;
  private isPlain = false;
  set plain(on: boolean) {
    this.isPlain = on;
    if (this.fleet) this.fleet.plain = on;
  }
  private tick = 0;
  readonly signals = new SignalClock();
  private edges: DirectedEdge[] = [];
  private buildEpoch = 0;
  private keepOut: readonly Box[] = [];
  private colliderScratch: TrafficColliderBox[] = [];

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
    this.wantedNear = WANTED_NEAR * densityScale;
    const targetCount = Math.round(this.wantedNear * SPARE);

    this.edges = [...graph.adjacency.values()].flat().filter((e) => e.distance > 24);
    const edges = this.edges;
    if (edges.length === 0) return;
    for (const edge of edges) {
      const lane = this.laneFor(graph, edge);
      for (let along = 7; along < lane.length - 12; along += 11) {
        const p = lane.poseAt(along);
        this.spots.push({ edge, along, x: p.x, z: p.z, dirX: p.dirX, dirZ: p.dirZ });
      }
    }
    this.joinCrossings(graph);
    this.fleet = new FarFleet(!isSoftwareGl);
    this.fleet.plain = this.isPlain;
    this.group.add(this.fleet.group);

    const colliderSpecs: VehicleSpec[] = [];

    const mix = MIX[city.id] ?? MIX.metro_central;
    let rickshaws = 0;

    for (let i = 0; i < targetCount; i++) {
      const [name, colour] = mix[i % mix.length].split(' ');
      const spec = citySpec(TRAFFIC_VEHICLE_SPECS.find((s) => s.id === name)!, city.id);
      const isTaxi = spec.vehicleClass === 'taxi_modern';
      const paintHex = isTaxi
        ? TAXI_PAINT[city.id] ?? '#f2ab0c'
        : colour
          ? colour
          : spec.vehicleClass === 'bus'
            ? BUS_PAINT[city.id] ?? spec.defaultPaintHex
        : FIXED_PAINT_CLASSES.has(spec.vehicleClass)
          ? spec.defaultPaintHex
          : spec.vehicleClass === 'tuk_tuk'
            ? RICKSHAW_COLORS[rickshaws++ % RICKSHAW_COLORS.length]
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
      colliderSpecs.push(spec);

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
        placedSec: 99,
        hidden: false,
        owedSec: 0,
        slide: null,
        fallen: 0,
        offX: 0,
        offZ: 0,
        sweptAt: -1,
        sweptWay: [],
        motion: new BodyMotion(),
        speedProfileFactor: behavior.speedFactor,
        followDistM: behavior.followDist,
      };
      this.agents.push(agent);
      // Round the start of the drive at once, wherever there is room
      this.settle(agent, graph, true);
    }

    // Models join one by one, so the drive can start at once
    this.ready = new Promise((done) => void this.attachModels(textures, isSoftwareGl, prepare, epoch, done).then(done, done));


    physics.registerTrafficColliders(colliderSpecs);
    for (const a of this.agents) {
      physics.syncTrafficBody(a.index, a.x, 0, a.z, a.headingRad);
    }
  }

  /** Cars at the kerb of this city; the nearest of them are shown. */
  parked: readonly ParkedCar[] = [];
  /** How many of them are shown at most. */
  parkedMost = 26;
  private parkedWay = { x: 0, z: 0 };
  private parkedAt = { x: 1e9, z: 1e9 };
  /** Whole models for the parked cars right beside the player; the simple shape is meant for a distance. */
  private closeUp = new Map<ParkedCar, VehicleModelInstance | null>();
  private closeBuilds = 0;
  private closeParts: { textures: TextureBundle; prepare: (root: THREE.Object3D) => Promise<unknown> } | null = null;

  /** Fetches the models of the nearest ones, one at a time, and lets go of those left behind. */
  /** `way`: where the taxi is going. Whoever stands ahead is made whole early, for it takes a moment and one drives on meanwhile. */
  private bringClose(all: { car: ParkedCar; d: number }[], at: { x: number; z: number }, way: { x: number; z: number }): void {
    const { closeParts: parts } = this;
    if (!parts) return;
    const near = all.map(({ car, d }) => ({ car, d: d - (PARKED_AHEAD_M * Math.max(0, (car.x - at.x) * way.x + (car.z - at.z) * way.z)) / Math.max(d, 1) })).sort((a, b) => a.d - b.d);
    const most = this.onlyFar || this.detailRangeM < 30 ? 0 : PARKED_CLOSE;
    const wanted = near.filter((c) => c.d < PARKED_CLOSE_M).slice(0, most).map((c) => c.car);
    for (const [car, model] of this.closeUp) {
      if (wanted.includes(car) || (model && near.some((c) => c.car === car && c.d < PARKED_CLOSE_M + 8) && most > 0)) continue;
      model?.root.removeFromParent();
      model?.dispose();
      this.closeUp.delete(car);
    }
    for (const car of wanted) {
      if (this.closeUp.has(car) || this.closeBuilds > 0 || this.closeUp.size >= PARKED_CLOSE + 2) continue;
      this.closeUp.set(car, null);
      this.closeBuilds++;
      const epoch = this.buildEpoch;
      const spec = VEHICLE_CATALOG.find((v) => v.id === car.id)!;
      void (async () => {
        const model = await buildAmbientVehicle(spec, { paintHex: car.paint, isTaxi: false, textures: parts.textures, ambient: true, noDriver: true });
        await parts.prepare(model.root);
        if (this.buildEpoch !== epoch || !this.closeUp.has(car)) return model.dispose();
        if (model.farModel) model.farModel.visible = false;
        model.root.position.set(car.x, car.lean ? 0.09 : 0.02, car.z);
        model.root.rotation.set(0, car.headingRad, car.lean ?? 0);
        skipHiddenParts(model);
        this.group.add(model.root);
        this.closeUp.set(car, model);
        this.parkedAt.x = 1e9;
      })().catch(() => this.closeUp.delete(car)).finally(() => this.closeBuilds--);
    }
  }

  private async learnParked(epoch: number, textures: TextureBundle): Promise<void> {
    for (const id of new Set(this.parked.map((c) => c.id))) {
      const spec = VEHICLE_CATALOG.find((v) => v.id === id)!;
      const far = await loadFarShape(spec).catch(() => null);
      if (this.buildEpoch !== epoch) return;
      if (far) this.fleet?.learn(id, far, [spec.chassisWidth * 1.38, spec.chassisLength * 1.24], textures.contactShadowMap);
    }
    this.parkedAt.x = 1e9;
  }

  private showParked(at: { x: number; z: number }): void {
    if (this.parked.length === 0 || Math.hypot(at.x - this.parkedAt.x, at.z - this.parkedAt.z) < 7) return;
    const gone = Math.hypot(at.x - this.parkedAt.x, at.z - this.parkedAt.z);
    if (gone < 60) this.parkedWay = { x: (at.x - this.parkedAt.x) / gone, z: (at.z - this.parkedAt.z) / gone };
    this.parkedAt = { x: at.x, z: at.z };
    const near = this.parked.map((car) => ({ car, d: Math.hypot(car.x - at.x, car.z - at.z) })).filter((c) => c.d < PARKED_RANGE_M).sort((a, b) => a.d - b.d);
    this.bringClose(near, at, this.parkedWay);
    this.fleet?.park(near.slice(0, this.parkedMost).map((c) => c.car).filter((car) => !this.closeUp.get(car)));
    // They stand there as well, in their own models
    for (const [car, model] of this.closeUp) if (model) this.fleet?.standing.push(car);
  }

  /** Done when every car has its whole model. */
  ready: Promise<void> = Promise.resolve();

  /**
   * The plainest step: only those who drive about get a whole model, and all of them before the first picture.
   * Building one while somebody drives takes such a phone longer than a picture may last.
   */
  sparse = false;

  private async attachModels(
    textures: TextureBundle,
    isSoftwareGl: boolean,
    prepare: (root: THREE.Object3D) => Promise<unknown>,
    epoch: number,
    settled: () => void
  ): Promise<void> {
    // The nearest first: the streets fill from the player outwards
    const waiting = [...this.agents];
    // Until its whole model is built each car is shown as it looks from afar
    const shapes = [...waiting].sort((a, b) => (this.view ? Math.hypot(a.x - this.view.x, a.z - this.view.z) - Math.hypot(b.x - this.view.x, b.z - this.view.z) : 0));
    const { fleet } = this;
    const stand = async (): Promise<void> => {
      for (let a = shapes.shift(); a; a = shapes.shift()) {
        const far = await loadFarShape(a.spec).catch(() => null);
        if (this.buildEpoch !== epoch || !far) continue;
        fleet?.add(a, far, farColour(a.spec, a.paintHex), [a.spec.chassisWidth * 1.38, a.spec.chassisLength * 1.24], textures.contactShadowMap);
      }
    };
    await Promise.all([stand(), stand(), stand()]);
    await this.learnParked(epoch, textures);
    if (this.buildEpoch === epoch) this.closeParts = { textures, prepare };
    const far = (a: TrafficAgent) => (this.view ? Math.hypot(a.x - this.view.x, a.z - this.view.z) : 0);
    while (waiting.length > 0) {
      while (this.onlyFar || (this.sparse && (!isBeforeDriving() || !waiting.some((a) => a.index < Math.round(this.wanted * SPARE))))) {
        settled();
        await new Promise((go) => setTimeout(go, 1000));
        if (this.buildEpoch !== epoch) return;
      }
      waiting.sort((a, b) => far(b) - far(a));
      let next = waiting.length - 1;
      if (this.sparse) while (next > 0 && waiting[next].index >= Math.round(this.wanted * SPARE)) next--;
      const [agent] = waiting.splice(next, 1);
      const { spec, paintHex, isTaxi, plateText } = agent;
      const options = { paintHex, isTaxi, plateText, textures, isSoftwareGl, ambient: true };
      const model = await buildAmbientVehicle(spec, options);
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
      if (model.farModel && this.fleet?.has(agent)) this.fleet.relieve(model.farModel);
      const seats = seatPeople(model, agent.index, textures);
      if (isBeforeDriving()) await seats;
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
    // Between two junctions close together a long vehicle would stand in both
    // Nobody turns round in a stub of a few metres while there is another way
    const through = onward.filter((e) => e.distance > 24 || (graph.adjacency.get(e.toNodeId) ?? []).some((o) => o.toNodeId !== e.fromNodeId));
    const wide = heavy ? onward.filter((e) => e.segment.width >= HEAVY_MIN_ROAD_M && e.distance > 22) : through;
    const choices =
      wide.length > 0 ? wide : onward.length > 0 ? onward : (graph.adjacency.get(node.id) ?? []);
    // Out of a crossing of several junctions by a road that has room
    const free = this.crossings.has(node.id) ? choices.filter((e) => !this.isLink(e) && this.queueOn(e, null) + 14 < e.distance) : choices;
    const open = free.length > 0 ? free : choices;
    // While the player sees too little, those who have a choice take the street that he looks into
    const { view } = this;
    const shown = view && this.inSight < this.wantedNear * 0.65 && Math.hypot(node.x - view.x, node.z - view.z) < NEAR_M
      ? open.filter((e) => {
          const p = e.path.poseAt(Math.min(28, e.distance / 2));
          return bearing(view, p.x, p.z) > 0.2 && view.seen(p.x, p.z);
        })
      : [];
    // Best the same way as he drives: those stay with him, the oncoming ones are soon past
    const along = shown.filter((e) => {
      const p = e.path.poseAt(Math.min(28, e.distance / 2));
      return p.dirX * Math.sin(view!.headingRad) + p.dirZ * Math.cos(view!.headingRad) > 0.5;
    });
    const from = along.length > 0 && seed % 4 !== 0 ? along : shown.length > 0 ? shown : open;
    const nextEdge = from[(seed * 7 + 3) % from.length];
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
    const known = this.lanes.get(edge);
    if (known) return known;
    const lane = lanePath(
      edge.path,
      edge.segment,
      graph.nodesById.get(edge.fromNodeId)!,
      graph.nodesById.get(edge.toNodeId)!,
      graph.drivingSide
    );
    this.lanes.set(edge, lane);
    return lane;
  }

  /** Whether any part of a vehicle standing there would be in the picture. */
  private inView(x: number, z: number, dirX: number, dirZ: number, half: number): boolean {
    const { view } = this;
    if (!view) return false;
    return [0, half + 1, -half - 1].some((d) => view.seen(x + dirX * d, z + dirZ * d, DRAW_RANGE_M));
  }

  private hides(a: TrafficAgent): boolean {
    return !this.inView(a.x, a.z, Math.sin(a.headingRad), Math.cos(a.headingRad), a.spec.chassisLength / 2);
  }

  /**
   * Puts a vehicle on a road near the player, where he cannot see it: round a corner, behind
   * him or far off. `anywhere` also allows places in the picture, for the moment before the
   * first one is drawn.
   */
  private settle(a: TrafficAgent, graph: RoadGraph, anywhere = false): boolean {
    const { view } = this;
    if (!view) return false;
    const heavy = isHeavyVehicle(a.spec);
    const half = a.spec.chassisLength / 2;
    const spot = chooseSpot(
      this.spots, view, anywhere ? 17 : 42, anywhere ? 165 : DRAW_RANGE_M + 5, this.dice,
      (s) => {
        if (heavy && s.edge.segment.width < HEAVY_MIN_ROAD_M) return false;
        if (this.keepOut.some((b) => Math.hypot(b.x - s.x, b.z - s.z) < 26)) return false;
        if (this.quiet && Math.hypot(this.quiet.x - s.x, this.quiet.z - s.z) < QUIET_M) return false;
        if (this.agents.some((o) => o !== a && !o.resting && Math.hypot(o.x - s.x, o.z - s.z) < 9 + half + o.spec.chassisLength / 2)) return false;
        return anywhere || !this.inView(s.x, s.z, s.dirX, s.dirZ, half);
      },
      (s) => {
        const crowd = this.agents.filter((o) => o !== a && !o.resting && Math.hypot(o.x - s.x, o.z - s.z) < 38).length;
        // Whoever soon reaches a junction that the player looks at will be seen there
        const end = graph.nodesById.get(s.edge.toNodeId)!;
        const d = Math.hypot(end.x - view.x, end.z - view.z);
        const meets = !anywhere && d > 25 && d < 135 && bearing(view, end.x, end.z) > 0.6 && view.seen(end.x, end.z) ? 2 - (s.edge.distance - s.along) / 50 : 0;
        // Best where they come out close to him
        const close = meets > 0 && d < 75 ? 0.9 : 0;
        return meets + close - crowd * (meets > 0 ? 0.12 : 0.3);
      },
      8
    );
    if (!spot) return false;
    Object.assign(a, this.planRoute(graph, spot.edge, Math.floor(this.dice.next() * 1e6), heavy));
    a.inTurn = false;
    a.entering = false;
    a.along = spot.along;
    a.x = spot.x;
    a.z = spot.z;
    a.aside = 0;
    a.slide = null;
    a.offX = a.offZ = 0;
    a.damagedTimer = 0;
    if (a.fallen) this.pickUp(a);
    a.stuckSec = 0;
    a.placedSec = 0;
    a.owedSec = 0;
    a.hidden = !anywhere;
    a.targetSpeedMs = (spot.edge.segment.speedLimitKmh / 3.6) * Math.min(1, a.speedProfileFactor);
    a.speedMs = a.targetSpeedMs * 0.6;
    a.headingRad = Math.atan2(spot.dirX, spot.dirZ);
    return true;
  }

  private joinCrossings(graph: RoadGraph): void {
    this.crossings.clear();
    let count = 0;
    for (const edge of [...graph.adjacency.values()].flat()) {
      if (this.laneFor(graph, edge).length >= SAME_CROSSING_M) continue;
      const [one, two] = [this.crossings.get(edge.fromNodeId), this.crossings.get(edge.toNodeId)];
      const id = one ?? two ?? ++count;
      if (two !== undefined && two !== id) for (const [node, c] of this.crossings) if (c === two) this.crossings.set(node, id);
      this.crossings.set(edge.fromNodeId, id);
      this.crossings.set(edge.toNodeId, id);
    }
  }

  /** On a road between two halves of one crossing. */
  private isLink(edge: DirectedEdge): boolean {
    const c = this.crossings.get(edge.fromNodeId);
    return c !== undefined && c === this.crossings.get(edge.toNodeId);
  }

  /** Somebody is in the crossing, about to be, or not quite out of it. */
  private inCrossing(b: TrafficAgent, crossing: number): boolean {
    if (this.isLink(b.edge)) return this.crossings.get(b.edge.toNodeId) === crossing;
    if (b.inTurn || b.entering) return this.crossings.get(b.edge.toNodeId) === crossing;
    return this.crossings.get(b.edge.fromNodeId) === crossing && b.along < b.spec.chassisLength / 2 + 1;
  }

  /** Metres that the queue on a road and those on their way to it take up. */
  private queueOn(edge: DirectedEdge, a: TrafficAgent | null): number {
    let filled = 0;
    for (const b of this.agents) {
      if (b === a || b.resting) continue;
      const there = b.edge === edge ? !b.inTurn : (b.inTurn || b.entering) && b.nextEdge === edge;
      if (there) filled += b.spec.chassisLength + 2.5;
    }
    return filled;
  }

  private get wanted(): number {
    return this.wantedNear * this.crowd;
  }

  /** A few times a second: who is left behind comes in again where the player is going. */
  private flow(dt: number, graph: RoadGraph): void {
    const { view } = this;
    if (!view) return;
    const jumped = Math.hypot(view.x - this.lastSeat.x, view.z - this.lastSeat.z) > 60;
    this.lastSeat = { x: view.x, z: view.z };
    if (jumped) {
      // The taxi was set down somewhere else, and the picture jumps with it
      for (const a of this.agents) if (!a.resting && (Math.hypot(a.x - view.x, a.z - view.z) > 130 || Math.hypot(a.x - view.x, a.z - view.z) < 14)) this.settle(a, graph, true);
      return;
    }
    // A few of them are looked at in every step, not all of them now and then
    for (let i = this.tick % LOOK_EVERY; i < this.agents.length; i += LOOK_EVERY) if (!this.agents[i].resting) this.agents[i].hidden = this.hides(this.agents[i]);
    this.flowTimer -= dt;
    if (this.flowTimer > 0) return;
    this.flowTimer = this.inSight < this.wanted * 0.4 ? 0.12 : 0.25;
    let near = 0;
    let sight = 0;
    let close = 0;
    let idle: TrafficAgent | null = null;
    let idleBy = 0;
    for (const a of this.agents) {
      if (a.resting) continue;
      const d = Math.hypot(a.x - view.x, a.z - view.z);
      const ahead = bearing(view, a.x, a.z);
      if (d < NEAR_M) {
        near++;
        if (ahead > 0 && !a.hidden) {
          sight++;
          if (d < 60) close++;
        }
      }
      if (!a.hidden || d < 40 || a.placedSec < 6 || a.damagedTimer > 0) continue;
      // Left behind, or on the way out of the player's quarter
      const leaves = (a.x - view.x) * Math.sin(a.headingRad) + (a.z - view.z) * Math.cos(a.headingRad) > 0;
      const by = this.quiet && Math.hypot(a.x - this.quiet.x, a.z - this.quiet.z) < QUIET_M ? 900 : d + (ahead < 0 ? 75 : 0) + (leaves ? 45 : 0);
      if (by > idleBy) [idle, idleBy] = [a, by];
    }
    this.inSight = sight;
    this.closeBy = close;
    const short = near < this.wanted || (sight < this.wanted * 0.5 && near < this.wanted * 1.4);
    if (idle && idleBy > (short ? 100 : 235) && (idle.hidden = this.hides(idle))) this.settle(idle, graph);
  }

  private isResting(a: TrafficAgent, graph: RoadGraph, physics: PhysicsSimulation): boolean {
    if (a.index < Math.round(this.wanted * SPARE)) {
      if (a.resting && this.settle(a, graph)) a.resting = false;
    } else if (!a.resting && a.hidden) {
      a.resting = true;
      a.damagedTimer = 0;
      a.x = a.z = 1e5;
      if (a.model) a.model.root.visible = false;
      this.fleet?.place(a, false);
      physics.syncTrafficBody(a.index, a.x, 0, a.z, a.headingRad);
    }
    return a.resting;
  }

  /** How far before its line `a` has to stop so that a vehicle that is turning does not pass over it; 0 when none does. */
  private sweptOver(a: TrafficAgent): number {
    let short = 0;
    for (const b of this.agents) {
      if (b === a || b.resting || !(b.inTurn || b.entering) || b.edge === a.edge || b.edge.toNodeId !== a.edge.toNodeId) continue;
      const way = this.swept(b);
      const clear = (a.spec.chassisWidth + b.spec.chassisWidth) / 2 + 0.3;
      for (let back = 9; back > short; back -= 1) {
        const w = a.lane.poseAt(Math.max(0, a.lane.length - back));
        let hit = false;
        for (let i = 0; i < way.length && !hit; i += 2) hit = Math.hypot(way[i] - w.x, way[i + 1] - w.z) < clear;
        if (hit) short = back + 0.8;
      }
    }
    return short;
  }

  /** Whether any part of `b`, where it is now, comes closer than `clear` to the way `path`. */
  private standsOn(path: RoadPath, b: TrafficAgent, clear: number): boolean {
    const [dx, dz] = [Math.sin(b.headingRad) * b.spec.chassisLength, Math.cos(b.headingRad) * b.spec.chassisLength];
    return [-0.5, -0.25, 0, 0.25, 0.5].some((s) => this.passes(path, b.x + dx * s, b.z + dz * s, clear));
  }

  private passes(path: RoadPath, x: number, z: number, clear: number): boolean {
    const n = Math.max(4, Math.ceil(path.length / 1.5));
    for (let k = 0; k <= n; k++) {
      const p = path.poseAt((path.length * k) / n);
      if (Math.hypot(p.x - x, p.z - z) < clear) return true;
    }
    return false;
  }

  /** Where nose, middle and tail pass on the way through the junction, a point every metre and a half. */
  private swept(a: TrafficAgent): number[] {
    if (a.sweptAt === this.tick) return a.sweptWay;
    const out: number[] = [];
    const half = a.spec.chassisLength / 2;
    const until = a.turn.length + half + 1;
    for (let d = a.inTurn ? a.along : -half; d <= until; d += 1.5) {
      const p = d < 0 ? a.lane.poseAt(a.lane.length + d) : d <= a.turn.length ? a.turn.poseAt(d) : a.nextLane.poseAt(d - a.turn.length);
      for (const s of [-1, -0.5, 0, 0.5, 1]) out.push(p.x + p.dirX * half * s * 0.92, p.z + p.dirZ * half * s * 0.92);
    }
    a.sweptAt = this.tick;
    a.sweptWay = out;
    return out;
  }

  private bodiesMeet(a: TrafficAgent, b: TrafficAgent): boolean {
    const [one, two] = [this.swept(a), this.swept(b)];
    const clear = (a.spec.chassisWidth + b.spec.chassisWidth) / 2 + 0.25;
    for (let i = 0; i < one.length; i += 2) for (let k = 0; k < two.length; k += 2) if (Math.hypot(one[i] - two[k], one[i + 1] - two[k + 1]) < clear) return true;
    return false;
  }

  private mayEnter(a: TrafficAgent): boolean {
    // Through junctions that hang together one after the other: their ways cross in too many
    // places. Only who goes the same way may follow
    const crossing = this.crossings.get(a.edge.toNodeId);
    if (crossing !== undefined && this.agents.some((b) => b !== a && !b.resting && this.inCrossing(b, crossing) && !(b.edge === a.edge && b.nextEdge === a.nextEdge) && !(b.edge === a.nextEdge))) return false;
    // Nobody drives into a junction that he could not leave again: there must be room behind the queue
    if (!this.isLink(a.nextEdge) && this.queueOn(a.nextEdge, a) + a.spec.chassisLength + 3 > a.nextLane.length) return false;
    for (const b of this.agents) {
      if (b === a || b.resting) continue;
      // The tail of a long vehicle swings out and cuts the corner
      const clear = (a.spec.chassisWidth + b.spec.chassisWidth) / 2 + 0.35 + (isHeavyVehicle(a.spec) || isHeavyVehicle(b.spec) ? 0.5 : 0);
      if ((b.inTurn || b.entering) && b.edge.toNodeId === a.edge.toNodeId && b.edge !== a.edge) {
        if (b.nextEdge !== a.nextEdge && waysCross(a.turn, b.turn, clear)) return false;
        // Nose and tail of a long vehicle leave its own way by metres; there the whole bodies are compared
        if (b.nextEdge !== a.nextEdge && (isHeavyVehicle(a.spec) || isHeavyVehicle(b.spec)) && this.bodiesMeet(a, b)) return false;
        // Into the same road, but far ahead already
        // The curve must not pass over whoever is about to come out of that road
        if (!b.inTurn && [0.4, 2.2, 4].some((back) => { const p = b.lane.poseAt(Math.max(0, b.lane.length - back)); return this.passes(a.turn, p.x, p.z, clear - 0.15); })) return false;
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
      // Somebody who came through before may still stand in the way, with the whole vehicle or its tail
      const past = b.inTurn ? b.edge.toNodeId === a.edge.toNodeId : b.edge.fromNodeId === a.edge.toNodeId;
      if (past && b.speedMs < 2.5 && aheadOnRoute(a, b) === null && this.standsOn(a.turn, b, clear)) return false;
      if (!b.inTurn && b.edge.fromNodeId === a.edge.toNodeId && b.edge !== a.nextEdge && b.along < b.spec.chassisLength / 2 + 1 && this.standsOn(a.turn, b, clear)) return false;
    }
    return true;
  }

  /** Whether this car stops for the signal ahead: at red always, at amber when it still can without a shock. */
  private stopsFor(a: TrafficAgent, node: RoadNode, toLine: number, lane = a.lane): boolean {
    // Between two halves of one crossing nobody waits for the second light: they would block the first
    if (this.isLink(a.lane === lane ? a.edge : a.nextEdge)) return false;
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

  /** Houses, trees and posts, for whatever slides about after a crash. */
  ground: Ground | null = null;
  floor: (x: number, z: number) => number = () => 0;
  private stance = new Stance();

  /**
   * The taxi has run into a vehicle: both go on as their weights decide. Returns the taxi's speed
   * afterwards, and who has fallen off two wheels.
   */
  crash(index: number, taxi: Rolling & { x: number; z: number }, nx: number, nz: number, at: { x: number; z: number }): { vx: number; vz: number; closing: number; /** A two-wheeler: hardly felt by a car. */ light: boolean; rider: { x: number; z: number; vx: number; vz: number } | null } | null {
    const a = this.agents[index];
    if (!a || a.resting) return null;
    const [sin, cos] = [Math.sin(a.headingRad), Math.cos(a.headingRad)];
    const before = a.slide ?? { vx: sin * a.speedMs, vz: cos * a.speedMs };
    const mass = a.spec.massKg * (isHeavyVehicle(a.spec) ? 1.4 : 1) + (a.model?.isTwoWheeler ? 60 : 0);
    const after = crash(taxi, { ...before, massKg: mass }, nx, nz);
    const { closing } = after;
    const light = /motorcycle|scooter|bicycle/.test(a.spec.vehicleClass);
    const dmg = Math.min(60, Math.round(closing * 4));
    const ahead = -(nx * sin + nz * cos);
    a.damage = {
      ...a.damage,
      front: Math.min(100, a.damage.front + (ahead > -0.4 ? dmg : 0)),
      rear: Math.min(100, a.damage.rear + (ahead < 0.4 ? dmg : 0)),
      overallCondition: Math.max(10, a.damage.overallCondition - Math.round(dmg * 0.6)),
    };
    if (a.model) applyVehicleDamageVisuals(a.model, a.damage, a.spec, true);
    // A touch stops it for a moment, a blow pushes it away
    if (closing < 1.5) {
      if (a.shockCooldown <= 0) [a.damagedTimer, a.shockCooldown, a.speedMs] = [3, 14, 0];
      return { vx: after.a.vx, vz: after.a.vz, closing, light, rider: null };
    }
    const pushed = Math.hypot(after.b.vx - before.vx, after.b.vz - before.vz);
    const off = (at.x - a.x) * nz - (at.z - a.z) * nx;
    a.slide = { ...after.b, spin: spinOf(pushed, off, a.spec.chassisLength) };
    a.speedMs = 0;
    a.shockCooldown = 14;
    a.damagedTimer = 9 + Math.min(9, closing);
    let rider: { x: number; z: number; vx: number; vz: number } | null = null;
    if (/motorcycle|scooter|bicycle/.test(a.spec.vehicleClass) && !a.fallen && closing > 2.2) {
      a.fallen = nx * cos - nz * sin > 0 ? -1 : 1;
      // It goes down and scrapes along for ten metres or so, out to the side; it does not fly ahead of the car
      const v = Math.hypot(a.slide.vx, a.slide.vz) || 1;
      const k = Math.min(1, 11.5 / v);
      const aside = Math.min(3, v * 0.2) * (off > 0 ? 1 : -1);
      a.slide.vx = a.slide.vx * k + nz * aside;
      a.slide.vz = a.slide.vz * k - nx * aside;
      a.leanRad = 0;
      const seat = a.model?.root.getObjectByName('rider');
      if (seat) seat.visible = false;
      const helmet = a.model?.chassisGroup.getObjectByName('helmet');
      if (helmet) helmet.visible = false;
      // Thrown to the side, not under the taxi's wheels
      const side = Math.sign((a.x - taxi.x) * nz - (a.z - taxi.z) * nx) || 1;
      rider = { x: a.x + nx * 0.4 + nz * side * 0.7, z: a.z + nz * 0.4 - nx * side * 0.7, vx: after.b.vx * 0.55 + nz * side * 3.2, vz: after.b.vz * 0.55 - nx * side * 3.2 };
    }
    return { vx: after.a.vx, vz: after.a.vz, closing, light, rider };
  }

  private pickUp(a: TrafficAgent): void {
    a.fallen = 0;
    a.leanRad = 0;
    a.damage = { ...PRISTINE_DAMAGE };
    a.model?.root.traverse((o) => {
      if (o.name === 'rider' || o.name === 'helmet') o.visible = true;
    });
  }

  /** After a crash: slides, turns, comes to rest, and waits with its lights blinking. */
  private slideOn(a: TrafficAgent, dt: number, physics: PhysicsSimulation, playerPos: THREE.Vector3, headlightsOn: boolean, blinkPhase: boolean, graph: RoadGraph): void {
    const { slide } = a;
    if (slide) {
      const v = Math.hypot(slide.vx, slide.vz);
      const keep = v > 0 ? Math.max(0, v - (a.fallen ? 7 : 6.5) * dt) / v : 0;
      slide.vx *= keep;
      slide.vz *= keep;
      slide.spin *= Math.exp(-2.6 * dt);
      const next = { x: a.x + slide.vx * dt, z: a.z + slide.vz * dt, headingRad: a.headingRad + slide.spin * dt, halfW: a.spec.chassisWidth / 2, halfL: a.spec.chassisLength / 2 };
      const barred = (this.ground && !this.ground.fits(next, 0.02)) || this.agents.some((o) => o !== a && !o.resting && Math.hypot(o.x - a.x, o.z - a.z) < 12 && gapBetween(next, this.boxOf(o)) < 0.05 && Math.hypot(o.x - next.x, o.z - next.z) < Math.hypot(o.x - a.x, o.z - a.z));
      if (barred) slide.vx = slide.vz = slide.spin = 0;
      else [a.x, a.z, a.headingRad] = [next.x, next.z, next.headingRad];
      if (v * keep < 0.12) a.slide = null;
    }
    a.damagedTimer -= dt;
    a.leanRad += (a.fallen * 1.42 - a.leanRad) * Math.min(1, dt * 7);
    const far = Math.hypot(playerPos.x - a.x, playerPos.z - a.z);
    if (a.model) {
      a.model.root.visible = far < DRAW_RANGE_M;
      a.near = far < this.detailRangeM + 5 || a.model.farModel === null;
      if (a.fallen) {
        a.model.root.position.set(a.x, this.floor(a.x, a.z) + 0.12 * Math.min(1, Math.abs(a.leanRad)), a.z);
        a.model.root.rotation.set(0, a.headingRad, a.leanRad);
      } else this.stance.settle(a.model, a.x, a.z, a.headingRad, this.floor, 0);
      if (a.model.farModel) setVehicleDetail(a.model, a.near);
      a.model.contactShadow.visible = !a.fallen;
      updateVehicleLights(a.model, { braking: true, reversing: false, headlightsOn, leftSignal: true, rightSignal: true, blinkPhase, damage: a.damage });
    }
    this.fleet?.place(a, far < DRAW_RANGE_M && !a.model, a.x, a.z, a.headingRad);
    // On its side it is no wall any more
    if (a.fallen) physics.syncTrafficBody(a.index, 1e5, 0, 1e5, 0);
    else physics.syncTrafficBody(a.index, a.x, 0, a.z, a.headingRad);
    if (a.slide || a.damagedTimer > 0) return;
    if (a.fallen) {
      // Somebody fetches it when nobody looks
      if (this.hides(a) && far > 30) this.settle(a, graph);
      return;
    }
    for (const w of a.model?.wheels ?? []) w.steerPivot.position.y = w.restLocalY;
    this.driveOn(a, graph);
  }

  /** After a crash: from where it was pushed to, not from where it was hit. */
  private driveOn(a: TrafficAgent, graph: RoadGraph): void {
    const path = a.inTurn ? a.turn : a.lane;
    a.along = path.project(a.x, a.z, 9)?.along ?? a.along;
    const pose = path.poseAt(a.along);
    a.aside = 0;
    [a.offX, a.offZ] = [a.x - pose.x, a.z - pose.z];
    if (Math.hypot(a.offX, a.offZ) <= 9) return;
    // Too far off its lane to find back: it waits until nobody looks
    if (!this.hides(a) || !this.settle(a, graph)) a.damagedTimer = 1;
  }

  private boxOf(a: TrafficAgent): Box {
    return { x: a.x, z: a.z, headingRad: a.headingRad, halfW: a.spec.chassisWidth / 2, halfL: a.spec.chassisLength / 2 };
  }

  update(
    step: number,
    graph: RoadGraph,
    physics: PhysicsSimulation,
    trafficLights: TrafficLightVisual[],
    playerPos: THREE.Vector3,
    headlightsOn: boolean,
    walkers: readonly { worldX: number; worldZ: number; headingRad?: number; waits?: boolean }[] = [],
    sirens: readonly { x: number; z: number; headingRad: number }[] = [],
    /** Vehicles and ground of an accident: nobody drives into them. */
    keepOut: readonly Box[] = [],
    /** Player's oriented bounding box for accurate vehicle spacing. */
    playerBox?: Box
  ): void {
    this.signals.update(step);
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

    this.keepOut = keepOut;
    this.tick++;
    this.showParked(playerPos);
    this.flow(step, graph);
    for (const a of this.agents) {
      if (this.isResting(a, graph, physics)) continue;
      a.placedSec += step;
      a.owedSec += step;
      // Far off and out of sight every third step is enough
      if (a.hidden && (this.tick + a.index) % 3 !== 0 && Math.hypot(playerPos.x - a.x, playerPos.z - a.z) > 70) continue;
      const dt = a.owedSec;
      a.owedSec = 0;
      a.shockCooldown = Math.max(0, a.shockCooldown - dt);
      if (a.slide || a.fallen) {
        this.slideOn(a, dt, physics, playerPos, headlightsOn, blinkPhase, graph);
        continue;
      }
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
        if (a.damagedTimer <= 0) this.driveOn(a, graph);
        continue;
      }

      const fwdX = Math.sin(a.headingRad);
      const fwdZ = Math.cos(a.headingRad);
      const nose = a.spec.chassisLength / 2;
      const pDist = Math.hypot(playerPos.x - a.x, playerPos.z - a.z);

      let limit = a.targetSpeedMs;
      // With nobody close to the player, those ahead who go his way let him catch up a little
      const { view } = this;
      if (view && this.closeBy < 3 && pDist > 42 && pDist < 135 && !a.inTurn && fwdX * Math.sin(view.headingRad) + fwdZ * Math.cos(view.headingRad) > 0.7 && bearing(view, a.x, a.z) > 0.8) limit *= 0.68;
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
        // Only the first of a queue can have its turn; a claim further back would hold up everybody
        const first = this.isLink(a.edge) || !this.agents.some((b) => b !== a && !b.resting && !b.inTurn && b.edge === a.edge && b.along > a.along);
        if (!first) a.entering = false;
        // Nobody drives into a junction while somebody else is crossing the way through it
        if (toLine < 16 && !waitingAtLight && !a.entering) {
          if (this.mayEnter(a) && !(toLine < 10 && a.pushThroughSec <= 0 && this.letsOncomingPass(a, graph))) a.entering = first && toLine < 9;
          else if (toLine > -1.5) limit = Math.min(limit, brakingSpeed(toLine - 0.8));
        } else if (waitingAtLight) a.entering = false;
        // Somebody turns tightly past the line: stop short of it and leave room
        if (toLine < 24 && toLine > 1 && !a.entering) {
          const short = this.sweptOver(a);
          if (short > 0) limit = Math.min(limit, brakingSpeed(toLine - short));
        }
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
      if (playerBox) {
        const pFx = Math.sin(playerBox.headingRad);
        const pFz = Math.cos(playerBox.headingRad);
        const pRx = Math.cos(playerBox.headingRad);
        const pRz = -Math.sin(playerBox.headingRad);
        const reach = Math.abs(pFx * fwdX + pFz * fwdZ) * playerBox.halfL + Math.abs(pRx * fwdX + pRz * fwdZ) * playerBox.halfW;
        const pSide = Math.abs(pFx * fwdZ - pFz * fwdX) * playerBox.halfL + Math.abs(pRx * fwdZ - pRz * fwdX) * playerBox.halfW;
        holdFor(playerBox.x, playerBox.z, reach + 0.25, pSide + 0.1, 0);
      } else {
        holdFor(playerPos.x, playerPos.z, 2.4, 1.15, 0);
      }
      for (const other of this.agents) {
        if (other === a || other.resting || Math.abs(other.x - a.x) > 60 || Math.abs(other.z - a.z) > 60) continue;
        const onRoute = aheadOnRoute(a, other);
        if (onRoute !== null) {
          if (onRoute < 40) limit = Math.min(limit, brakingSpeed(onRoute - nose - other.spec.chassisLength / 2 - a.followDistM * 0.28, Math.max(0, other.speedMs)));
          continue;
        }
        // It left the same road for another one, and its tail is still in the way
        if (other.inTurn && other.edge === a.edge && other.nextEdge !== a.nextEdge && (!a.inTurn || a.along < other.along) && this.standsOn(a.turn, other, (a.spec.chassisWidth + other.spec.chassisWidth) / 2 + 0.3)) {
          const tail = (a.inTurn ? -a.along : a.lane.length - a.along) + Math.max(0, other.along - other.spec.chassisLength / 2);
          limit = Math.min(limit, brakingSpeed(tail - nose - 0.8, other.speedMs * 0.6));
          continue;
        }
        // Behind on the same way: that one keeps its distance, not this one
        if (aheadOnRoute(other, a) !== null) continue;
        const sameWay = Math.sin(other.headingRad) * fwdX + Math.cos(other.headingRad) * fwdZ;
        // Two crossing cars must not both wait: the later one in the list yields
        if (sameWay < 0.5 && a.index < other.index) continue;
        const reach = sameWay > 0.5 ? other.spec.chassisLength / 2 : other.spec.chassisWidth / 2 + 0.6;
        holdFor(other.x, other.z, reach, other.spec.chassisWidth / 2 + 0.2, sameWay > 0.5 ? other.speedMs : 0);
      }
      for (const w of walkers) {
        if (Math.abs(w.worldX - a.x) > 36 || Math.abs(w.worldZ - a.z) > 36) continue;
        holdFor(w.worldX, w.worldZ, 0.6, 0.35, 0);
        // Somebody at the kerb who is about to cross goes first; before a car that stands already
        // neither would move
        if (w.headingRad !== undefined && !w.waits && a.speedMs > 0.6) holdFor(w.worldX + Math.sin(w.headingRad) * 1.8, w.worldZ + Math.cos(w.headingRad) * 1.8, 0.9, 0.2, 0);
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
      if (a.stuckSec > 7) {
        a.stuckSec = 0;
        // Recycle jammed traffic off-screen instead of driving through cars and pedestrians
        if (++a.jams >= 2 && this.hides(a) && this.settle(a, graph)) a.jams = 0;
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
        // Through a double crossing in one go: whoever is in it keeps his turn
        a.entering = this.isLink(a.edge);
        a.along = carry;
        a.targetSpeedMs = (a.edge.segment.speedLimitKmh / 3.6) * Math.min(1, a.speedProfileFactor);
      }

      const path = a.inTurn ? a.turn : a.lane;
      const pose = path.poseAt(a.along);
      // Not back into the lane while an ambulance or police car stands beside it
      if (!held) a.aside += ((makeRoom ? 0.9 : 0) - a.aside) * Math.min(1, dt * 1.5);
      const kerbward = (graph.drivingSide === 'right' ? 1 : -1) * a.aside;
      const off = Math.hypot(a.offX, a.offZ);
      if (off > 0) {
        // Back into the lane as it drives on
        const back = Math.max(0, off - (a.speedMs * 0.35 + 0.1) * dt) / off;
        a.offX *= back;
        a.offZ *= back;
      }
      a.x = pose.x - pose.dirZ * kerbward + a.offX;
      a.z = pose.z + pose.dirX * kerbward + a.offZ;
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
          const eyeM = this.eye ? Math.min(pDist, Math.hypot(this.eye.x - a.x, this.eye.z - a.z)) : pDist;
          a.near = eyeM < (a.near ? this.detailRangeM + 5 : this.detailRangeM);
          a.model.contactShadow.visible = a.near || !a.model.farModel;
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

      const far = pDist < DRAW_RANGE_M && (!a.model || (!a.near && a.model.farModel !== null));
      this.fleet?.place(a, far, a.x, a.z, a.headingRad);
      // Nothing of its own left to draw
      if (far && a.model?.farModel?.children.length === 0) a.model.root.visible = false;

      physics.syncTrafficBody(a.index, a.x, 0, a.z, a.headingRad);
    }
  }

  /** A police car on patrol close by takes over the case: it leaves the traffic here, if it `suits` where it is. */
  takePolice(x: number, z: number, reach: number, graph: RoadGraph, suits: (box: Box) => boolean): (Box & { speedMs: number }) | null {
    let best: TrafficAgent | null = null;
    let far = reach;
    for (const a of this.agents) {
      const d = Math.hypot(a.x - x, a.z - z);
      if (a.resting || a.slide || a.spec.vehicleClass !== 'police_sedan' || d >= far) continue;
      [best, far] = [a, d];
    }
    if (!best) return null;
    const box = { ...this.boxOf(best), speedMs: best.speedMs };
    return suits(box) && this.settle(best, graph) ? box : null;
  }

  /** Takes a car off the street that keeps an ambulance from getting through. */
  clearAway(box: { x: number; z: number }, graph: RoadGraph): void {
    for (const a of this.agents) if (!a.resting && Math.hypot(a.x - box.x, a.z - box.z) < 0.5) this.settle(a, graph);
  }

  boxesNear(x: number, z: number, reach: number): Box[] {
    return this.agents.filter((a) => !a.resting && Math.hypot(a.x - x, a.z - z) < reach).map((a) => ({
      x: a.x, z: a.z, headingRad: a.headingRad, halfW: a.spec.chassisWidth / 2, halfL: a.spec.chassisLength / 2, height: a.spec.chassisHeight,
    }));
  }

  getTrafficPositions(): { x: number; z: number }[] {
    return this.agents.filter((a) => !a.resting).map((a) => ({ x: a.x, z: a.z }));
  }

  getTrafficColliders(): TrafficColliderBox[] {
    const out = this.colliderScratch;
    out.length = this.agents.length;
    this.agents.forEach((a, i) => {
      const box = (out[i] ??= { x: 0, z: 0, headingRad: 0, halfWidth: 0, halfLength: 0, speedMs: 0 });
      box.x = a.x;
      box.z = a.z;
      box.headingRad = a.headingRad;
      box.halfWidth = a.spec.chassisWidth * 0.5;
      box.halfLength = a.spec.chassisLength * 0.5;
      box.speedMs = a.speedMs;
      if (a.slide) box.speedMs = Math.hypot(a.slide.vx, a.slide.vz);
      box.going = !a.resting && a.damagedTimer <= 0 && !a.fallen && (a.speedMs > 0.3 || a.entering || (!a.waitsAtLight && a.stuckSec > 0.8));
    });
    return out;
  }

  dispose(): void {
    this.buildEpoch++;
    for (const model of this.closeUp.values()) {
      model?.root.removeFromParent();
      model?.dispose();
    }
    this.closeUp.clear();
    this.closeParts = null;
    for (const a of this.agents) {
      if (a.model) {
        this.group.remove(a.model.root);
        a.model.dispose();
      }
    }
    this.agents = [];
    this.spots = [];
    this.lanes.clear();
    this.fleet?.dispose();
    this.fleet = null;
    this.dice = new Dice();
  }
}
