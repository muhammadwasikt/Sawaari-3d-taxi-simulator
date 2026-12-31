import type { Crowd } from '../3d/crowd';
import { slice, isBeforeDriving } from '../3d/pace';
import { look } from '../3d/look';
import { assetLoader } from '../3d/assetLoader';
import type { Seat } from '../3d/worldBuilder';
import * as THREE from 'three';
import { RainWear } from '../3d/rainWear';
import { Actor } from '../3d/actor';
import type { CarFrame } from './scenes/carFrame';
import type { Patient } from './scenes/rescue';
import { AlightingScene, BoardingScene } from './scenes/rideScenes';
import { skipWhenHidden } from '../3d/skipHidden';
import {
  TALK_S, animateHumanRig,
  buildHumanRig,
  loadAndBuildHumanRig,
  type HumanAnimState,
  type HumanRig, cradle, handsOff, keepClip, stretchOut } from '../3d/humanBuilder';
import type { TextureBundle } from '../3d/textures';
import { sampleRouteGuidancePoints, type DirectedEdge, type RoadGraph } from '../game/navigation';
import { junctionRadius, RoadPath } from '../game/roadPath';
import type { PhysicsSimulation } from '../physics/vehiclePhysics';
import type { CityDefinition, PassengerJob } from '../types';
import { footpath, footpathSteps, toBox, type Box, type Ground } from './scenes/ground';
import { BODY_M, layInSteps, layWalkways, linkSteps, type Walkway } from './walkway';
import { bearing, chooseSpot, Dice, type Spot, type View } from './nearby';

export interface TrafficColliderBox {
  x: number;
  z: number;
  headingRad: number;
  halfWidth: number;
  halfLength: number;
  speedMs: number;
  /** Rolls, or is about to. */
  going?: boolean;
  backwards?: boolean;
  isPlayer?: boolean;
}

interface SidewalkWalker {
  /** Lets a car pass before stepping into the road. */
  waits: boolean;
  /** Seconds of waiting; nobody stands at the kerb for ever. */
  waitedSec: number;
  /** So long they walk on without waiting again. */
  goesSec: number;
  resting: boolean;
  /** Sits on a bench or stands talking, and stays there as long as the player is about. */
  stay: { x: number; z: number; yaw: number; seat: Seat | null; with: SidewalkWalker | null } | null;
  /** Seconds in which somebody who gets up steps clear of the seat, before walking on. */
  rises: number;
  /** Metres a second of that step. */
  riseX: number;
  riseZ: number;
  /** On a stretcher. */
  carried: Patient | null;
  rig: HumanRig | null;
  /** Has a figure, but nobody has seen it yet and it must not come out of nothing. */
  fresh: boolean;
  /** Umbrella or hood: 0 put away, 1 up. */
  cover: number;
  edge: DirectedEdge;
  sideSign: number;
  /** Pavement line being walked, including the corner that leads onto it. */
  path: RoadPath;
  along: number;
  headingRad: number;
  walkSpeed: number;
  gaitPhase: number;
  panicTimer: number;
  /** So many times faster than their usual walk, on the road, in rain or in fright; never at once. */
  haste: number;
  worldX: number;
  worldZ: number;
  knockOffsetX: number;
  knockOffsetZ: number;
  knockVelX: number;
  knockVelZ: number;
  fallTimer: number;
  hitCooldown: number;
  placedSec: number;
  hidden: boolean;
  /** Where the pavement leads: the junction at its far end. */
  toNode: string;
  /** The path ends at the end of the pavement, not before something that fills it. */
  toEnd: boolean;
  /** Up to here the path leads over a road, from the last corner. */
  roadFrom: number;
  roadTo: number;
  /** Seconds still to look before stepping into the road. */
  look: number;
  /** Side step past somebody, to the right of the way. */
  aside: number;
  /** Seconds without getting on. */
  stuck: number;
  /** Jumping out of the way of a car. */
  evade: number;
  evadeX: number;
  evadeZ: number;
  /** Steps back from the taxi and complains. */
  protest: number;
  moving: number;
  /** Until the next search for a way round something. */
  searchWait: number;
}

/** Longest search for the way round a corner in one picture, in milliseconds. */
const ONTO_MS = 1.2;
/** Of all people about this share is within sight of the taxi; the others are round the corner. */
const PEOPLE = 24;
/** People are drawn up to here. */
const DRAW_RANGE_M = 135;

interface PavementSpot extends Spot {
  edge: DirectedEdge;
  sideSign: number;
  along: number;
}

const ROUTE_ARROW_MAX = 48;
/** Middle of the pavement, measured from the edge of the carriageway. */
const PAVEMENT_OFFSET_M = 2.3;
const CROSS_ROAD_CHANCE = 0.1;
/** Seconds from the seat to the feet. */
const RISE_S = 0.6;
/** How far a figure is lifted to sit on a bench. */
const SEAT_M = 0.24;
/** Radius of the corners of a car, seen from above. */
const CORNER_M = 0.3;

function pavementPath(graph: RoadGraph, edge: DirectedEdge, sideSign: number): RoadPath {
  const limit = edge.distance * 0.4;
  const start = Math.min(limit, junctionRadius(graph.nodesById.get(edge.fromNodeId)!) + 1);
  const end = Math.min(limit, junctionRadius(graph.nodesById.get(edge.toNodeId)!) + 1);
  return edge.path
    .slice(start, edge.distance - end)
    .offset((edge.segment.width / 2 + PAVEMENT_OFFSET_M) * sideSign);
}

/** What the passenger needs to know about the car and the way it is driven. */
export interface PassengerStage {
  car: CarFrame | null;
  driver: Actor | null;
  floor: (x: number, z: number) => number;
  speedMs: number;
  accel: number;
  sideAccel: number;
  bumped: boolean;
}

/** What somebody has with them when it rains: most an umbrella, some a cape with a hood, a few nothing, and they run. */
const coverOf = (i: number): 'umbrella' | 'cape' | 'none' => (i % 7 === 5 ? 'none' : i % 5 === 3 ? 'cape' : 'umbrella');

export class PedestrianManager {
  readonly group = new THREE.Group();
  private walkers: SidewalkWalker[] = [];
  /** Share of the usual people; weaker devices and automatic quality take some away. */
  crowd = 1;
  /** On weak devices people count as further away than they are: the simpler body and fewer poses. */
  haste = 1;
  /** Where the player is and what he sees. Set before every update. */
  view: View | null = null;
  /** What stands where; without it (invented cities) nobody looks out for posts. */
  ground: Ground | null = null;
  /** Somebody has been pushed by the creeping taxi. */
  onProtest: () => void = () => {};
  private searched = -1;
  private ways = new Map<string, Walkway[]>();
  private nodes: RoadGraph['nodesById'] = new Map();
  private around: Box[] = [];
  private spots: PavementSpot[] = [];
  private dice = new Dice(5);
  private flowTimer = 0;
  /** Clock of those who talk. */
  private talkS = 0;
  private lastSeat = { x: 0, z: 0 };
  /** An accident that people nearby stop to look at. */
  attention: { x: number; z: number } | null = null;
  /** Height of the ground, a step up on the pavement. */
  floor: (x: number, z: number) => number = () => 0.16;
  private edges: DirectedEdge[] = [];

  private passenger: Actor | null = null;
  private passengerFor = '';
  private boarding: BoardingScene | null = null;
  private alighting: AlightingScene | null = null;
  private rideTime = 0;
  /** Since the ride was over, while the taxi still rolls. */
  private rollsS = 0;
  private holdOn = 0;
  private _look = new THREE.Vector3();
  private passengerPos = new THREE.Vector3();
  private passengerEpoch = 0;
  private passengerSeed = -1;
  private heldFor = 0;
  private passengerLoading = false;
  private passengerKnockVelX = 0;
  private passengerKnockVelZ = 0;
  private passengerFallTimer = 0;
  private passengerHitCooldown = 0;
  private passengerCarried: Patient | null = null;
  /** The passenger who was waiting lies on the ground. */
  get passengerDown(): boolean {
    return this.passengerFallTimer > 0.6;
  }

  private pickupBeacon: THREE.Group;
  private dropoffBeacon: THREE.Group;
  private routeArrowMesh: THREE.InstancedMesh;
  private routeArrowMat: THREE.MeshBasicMaterial;
  private routePulseTime = 0;

  private textures!: TextureBundle;
  private city!: CityDefinition;
  private buildEpoch = 0;
  private animFrameTick = 0;
  /** It rains, and since how many seconds it does or does not. */
  raining = false;
  /** The player has been driving for a while: from now on nobody may come out of nothing. */
  live = false;
  private wasRaining = false;
  private weatherS = 99;
  private wear = new RainWear(56);
  private passengerCover = 0;
  /** Police and paramedics on foot, who put on a cape. */
  onDuty: { rig: HumanRig }[] = [];
  private _dummy = new THREE.Object3D();

  constructor() {
    this.pickupBeacon = this.createBeaconMesh(0x22c55e);
    this.dropoffBeacon = this.createBeaconMesh(0xf59e0b);
    this.pickupBeacon.visible = false;
    this.dropoffBeacon.visible = false;
    this.group.add(this.pickupBeacon, this.dropoffBeacon, this.wear.group);

    // 3D animated road-following route chevrons (tip at -Y in 2D shape -> +Z forward after -PI/2 X rotation!)
    const chevronShape = new THREE.Shape();
    chevronShape.moveTo(0, -1.05);
    chevronShape.lineTo(-0.92, 0.35);
    chevronShape.lineTo(-0.44, 0.35);
    chevronShape.lineTo(0, -0.32);
    chevronShape.lineTo(0.44, 0.35);
    chevronShape.lineTo(0.92, 0.35);
    chevronShape.closePath();

    const chevronGeo = new THREE.ShapeGeometry(chevronShape);
    chevronGeo.rotateX(-Math.PI / 2);
    this.routeArrowMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.routeArrowMesh = new THREE.InstancedMesh(chevronGeo, this.routeArrowMat, ROUTE_ARROW_MAX);
    this.routeArrowMesh.frustumCulled = false;
    this.routeArrowMesh.visible = false;
    this.group.add(this.routeArrowMesh);
  }

  private createBeaconMesh(colorHex: number): THREE.Group {
    const g = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(2.1, 2.55, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.05;

    const beamGeo = new THREE.CylinderGeometry(0.18, 0.75, 9, 16, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = 4.5;
    g.add(ring, beam);
    return g;
  }

  build(
    city: CityDefinition,
    graph: RoadGraph,
    textures: TextureBundle,
    densityScale: number,
    physics: PhysicsSimulation,
    prepare: (root: THREE.Object3D) => Promise<unknown>
  ): void {
    this.clearWalkers();
    this.city = city;
    this.textures = textures;
    const epoch = ++this.buildEpoch;

    this.ways.clear();
    this.nodes = graph.nodesById;
    this.edges = [...graph.adjacency.values()].flat().filter((e) => e.distance > 20);
    const edges = this.edges;
    if (edges.length === 0) return;

    this.spots = [];
    for (const edge of edges) for (const sideSign of [1, -1]) {
      const path = pavementPath(graph, edge, sideSign);
      for (let along = 2; along < path.length - 4; along += 9) {
        const p = path.poseAt(along);
        this.spots.push({ edge, sideSign, along, x: p.x, z: p.z, dirX: p.dirX, dirZ: p.dirZ });
      }
    }
    const count = Math.round(PEOPLE * densityScale);
    for (let i = 0; i < count; i++) {
      const edge = edges[(i * 3) % edges.length];
      const sideSign = i % 2 === 0 ? 1 : -1;
      const path = pavementPath(graph, edge, sideSign);
      const along = path.length * (0.1 + ((i * 13) % 80) / 100);
      const pose = path.poseAt(along);
      const walker: SidewalkWalker = {
        rig: null,
        resting: false,
        carried: null,
        edge,
        sideSign,
        path,
        along,
        headingRad: Math.atan2(pose.dirX, pose.dirZ),
        walkSpeed: 1.12 + ((i * 7) % 5) * 0.08,
        gaitPhase: i * 0.9,
        panicTimer: 0,
        haste: 1,
        worldX: pose.x,
        worldZ: pose.z,
        knockOffsetX: 0,
        knockOffsetZ: 0,
        knockVelX: 0,
        knockVelZ: 0,
        fallTimer: 0,
        hitCooldown: 0,
        placedSec: 99,
        hidden: false,
        stay: null,
        rises: 0,
        fresh: false,
        cover: 0,
        riseX: 0,
        riseZ: 0,
        waits: false,
        waitedSec: 0,
        goesSec: 0,
        toNode: edge.toNodeId,
        toEnd: true,
        roadFrom: 0,
        roadTo: 0,
        look: 0,
        aside: 0,
        stuck: 0,
        evade: 0,
        evadeX: 0,
        evadeZ: 0,
        protest: 0,
        moving: 1,
        searchWait: 0,
      };
      this.walkers.push(walker);
      if (i >= Math.round(count * this.crowd)) {
        // More than this device is to draw: they wait until there is room
        walker.resting = true;
        walker.worldX = walker.worldZ = 1e5;
        continue;
      }
      for (let k = 0; k < 6 && !this.place(walker, graph, true); k++);

    }
    this.ready = new Promise((done) => void this.attachRigs(textures, prepare, epoch, done).then(done, done));
    void this.layAhead(graph, epoch);

    // Reserve one extra collider slot for the active waiting passenger
    physics?.registerPedestrianColliders(count + 1);
  }

  /** Done when everybody has a figure. */
  ready: Promise<void> = Promise.resolve();

  /** The plainest step: only as many figures as walk about, and all of them before the first picture. */
  sparse = false;

  private async attachRigs(
    textures: TextureBundle,
    prepare: (root: THREE.Object3D) => Promise<unknown>,
    epoch: number,
    settled: () => void
  ): Promise<void> {
    for (const [i, walker] of [...this.walkers].entries()) {
      while (this.sparse && (!isBeforeDriving() || i >= Math.round(this.walkers.length * this.crowd))) {
        settled();
        await new Promise((go) => setTimeout(go, 1000));
        if (this.buildEpoch !== epoch) return;
      }
      await slice();
      // Three kinds of people are three draw calls
      const figure = this.sparse ? i % 3 : i;
      const rig = buildHumanRig(figure, textures) ?? (await loadAndBuildHumanRig(figure, textures));
      if (this.buildEpoch === epoch) await prepare(rig.root);
      if (this.buildEpoch !== epoch) {
        rig.dispose();
        return;
      }
      // Before anybody moves these bones
      await this.crowdOf?.learn(rig);
      if (this.buildEpoch !== epoch) return rig.dispose();
      // One who was hit before may have borrowed a figure already
      const owner = walker.rig ? (this.walkers.find((w) => !w.rig) ?? walker) : walker;
      owner.rig = rig;
      // Loaded while the player looks at the place: shown once he has looked away
      owner.fresh = this.live && owner.fallTimer <= 0;
      rig.root.visible = false;
      skipWhenHidden(rig.root);
      this.group.add(rig.root);
    }
  }

  /** Draws those further off together; only on weak devices. */
  crowdOf: Crowd | null = null;

  /** Hides those further away than `metres` for a small picture, and returns them. */
  hideBeyond(metres: number, x: number, z: number): THREE.Object3D[] {
    const out = this.walkers.flatMap((w) => (w.rig?.root.visible && Math.hypot(w.worldX - x, w.worldZ - z) > metres ? [w.rig.root] : []));
    for (const o of out) o.visible = false;
    return out;
  }

  /** People near a place, as small as they are. */
  standing(x: number, z: number, reach: number): Box[] {
    return this.walkers.filter((w) => !w.resting && Math.hypot(w.worldX - x, w.worldZ - z) < reach).map((w) => ({ x: w.worldX, z: w.worldZ, headingRad: 0, halfW: 0.12, halfL: 0.12, height: w.fallTimer > 0 ? 0.35 : 1.8 }));
  }

  /** The payment at the window, which has a picture of its own. */
  get window(): AlightingScene | null {
    return this.alighting;
  }

  /** The passenger on foot. */
  get rider(): { x: number; z: number } | null {
    return this.passenger?.rig.root.visible && !this.riding ? { x: this.passenger.position.x, z: this.passenger.position.z } : null;
  }

  getWalkers(): readonly SidewalkWalker[] {
    return this.walkers;
  }

  /** The pavement of one side of a street, bent round what stands on it. */
  private wayKey(edge: DirectedEdge, sideSign: number): string {
    return `${edge.fromNodeId}>${edge.toNodeId}>${edge.segment.id}>${sideSign}`;
  }

  /** Works out the ways of the streets around the player before anybody is to walk there, a little in every picture. */
  private async layAhead(graph: RoadGraph, epoch: number): Promise<void> {
    while (this.buildEpoch === epoch) {
      const { view, ground } = this;
      let next: PavementSpot | null = null;
      // Before the drive only what lies close by; the rest follows a little in every picture
      let best = isBeforeDriving() ? 90 : 190;
      if (view && ground) for (const s of this.spots) {
        const far = Math.hypot(s.x - view.x, s.z - view.z);
        if (far < best && !this.ways.has(this.wayKey(s.edge, s.sideSign))) [next, best] = [s, far];
      }
      if (!next || !ground) {
        await new Promise((go) => setTimeout(go, 700));
        continue;
      }
      const work = layInSteps(pavementPath(graph, next.edge, next.sideSign), next.sideSign > 0 ? 1 : -1, ground);
      let step = work.next();
      while (!step.done) {
        await slice();
        step = work.next();
      }
      if (this.buildEpoch === epoch && this.ground === ground) this.ways.set(this.wayKey(next.edge, next.sideSign), step.value);
    }
  }

  private waysOf(graph: RoadGraph, edge: DirectedEdge, sideSign: number): Walkway[] {
    const key = this.wayKey(edge, sideSign);
    let ways = this.ways.get(key);
    if (!ways) {
      const line = pavementPath(graph, edge, sideSign);
      ways = this.ground ? layWalkways(line, sideSign > 0 ? 1 : -1, this.ground) : [{ path: line, opens: 0, closes: 0 }];
      this.ways.set(key, ways);
    }
    return ways;
  }

  private *waySteps(graph: RoadGraph, edge: DirectedEdge, sideSign: number): Generator<void, Walkway[]> {
    const { ground } = this;
    const key = this.wayKey(edge, sideSign);
    if (!ground || this.ways.has(key)) return this.waysOf(graph, edge, sideSign);
    const ways = yield* layInSteps(pavementPath(graph, edge, sideSign), sideSign > 0 ? 1 : -1, ground);
    if (this.ground === ground) this.ways.set(key, ways);
    return ways;
  }

  private setPath(w: SidewalkWalker, points: { x: number; z: number }[]): void {
    w.path = new RoadPath(points.flatMap((p) => [p.x, p.z]));
    w.along = 0;
    w.knockOffsetX = w.knockOffsetZ = w.aside = 0;
    w.stuck = 0;
    w.roadFrom = w.roadTo = 0;
  }

  private turnBack(w: SidewalkWalker): void {
    const rest = w.path.slice(0, Math.max(0.6, w.along)).reversed();
    const points = [{ x: w.worldX, z: w.worldZ }];
    for (let i = 0; i < rest.points.length; i += 2) if (Math.hypot(rest.points[i] - w.worldX, rest.points[i + 1] - w.worldZ) > 0.5) points.push({ x: rest.points[i], z: rest.points[i + 1] });
    if (points.length < 2) return;
    this.setPath(w, points);
    w.toNode = w.toNode === w.edge.toNodeId ? w.edge.fromNodeId : w.edge.toNodeId;
    w.toEnd = true;
  }

  /** The search for the way round the next corner, and for whom. Begun a few steps before it is needed. */
  private onto: { w: SidewalkWalker; path: RoadPath; work: Generator<void, (() => void) | null>; found: (() => void) | null | undefined; asked: number } | null = null;

  /**
   * Continue round the corner, or sometimes across the road, onto the next pavement. For one at a time, and a little
   * in every picture: on a weak phone the whole search in one picture is a jolt of half a second.
   */
  private walkOnto(w: SidewalkWalker, graph: RoadGraph): void {
    // Whoever has turned off, or no longer asks, makes room for the next
    if (this.onto && (this.onto.w.resting || this.onto.w.path !== this.onto.path || this.animFrameTick - this.onto.asked > 2 || this.animFrameTick < this.onto.asked)) this.onto = null;
    const there = w.along >= w.path.length - 0.02;
    if (!w.toEnd) {
      if (there) this.turnBack(w);
      return;
    }
    if (!this.onto) {
      // The place where the way ends, from which the next one goes on
      const end = w.path.poseAt(w.path.length);
      this.onto = { w, path: w.path, work: this.ontoSteps(w, graph, { x: end.x + w.knockOffsetX - end.dirZ * w.aside, z: end.z + w.knockOffsetZ + end.dirX * w.aside }), found: undefined, asked: 0 };
    }
    const { onto } = this;
    if (onto.w !== w) return;
    onto.asked = this.animFrameTick;
    const until = performance.now() + ONTO_MS;
    while (onto.found === undefined) {
      const step = onto.work.next();
      if (step.done) onto.found = step.value;
      else if (performance.now() > until) return;
    }
    if (!there) return;
    this.onto = null;
    if (onto.found) onto.found();
    else this.turnBack(w);
  }

  /** Finds the way; what it gives back puts them onto it. */
  private *ontoSteps(w: SidewalkWalker, graph: RoadGraph, here: { x: number; z: number }): Generator<void, (() => void) | null> {
    const options: { edge: DirectedEdge; sideSign: number; way: Walkway; gap: number }[] = [];
    for (const edge of graph.adjacency.get(w.toNode) ?? []) {
      for (const sideSign of [1, -1]) {
        yield;
        const way = (yield* this.waySteps(graph, edge, sideSign))[0];
        if (!way || way.opens > 4 || way.path.length < 5) continue;
        const start = way.path.poseAt(0);
        const gap = Math.hypot(start.x - here.x, start.z - here.z);
        // Turning straight back along the same pavement looks odd unless there is no other way
        options.push({ edge, sideSign, way, gap: gap + (edge.segment === w.edge.segment ? 60 : 0) });
      }
    }
    options.sort((a, b) => a.gap - b.gap);
    const crossing = (w.gaitPhase * 0.37) % 1 < CROSS_ROAD_CHANCE;
    const tries = crossing ? [...options.slice(1, 2), ...options.slice(0, 1)] : options.slice(0, 2);
    for (const next of tries) {
      const start = next.way.path.poseAt(0);
      const link = this.ground ? yield* linkSteps(this.ground, here, start, this.around.filter((b) => Math.hypot(b.x - here.x, b.z - here.z) < 30), true) : { points: [start], road: true };
      if (!link) continue;
      const rest = next.way.path.points;
      const points = [here, ...link.points];
      for (let i = 2; i < rest.length; i += 2) points.push({ x: rest[i], z: rest[i + 1] });
      const linkLength = link.points.reduce((s, p, i) => s + Math.hypot(p.x - points[i].x, p.z - points[i].z), 0);
      return () => {
        // They may have stepped aside meanwhile
        points[0] = { x: w.worldX, z: w.worldZ };
        this.setPath(w, points);
        w.edge = next.edge;
        w.sideSign = next.sideSign;
        w.toNode = next.edge.toNodeId;
        w.toEnd = next.way.closes < 4;
        if (link.road && this.ground) {
          // Where the road begins on the way: there they stop and look
          for (let d = 0; d < linkLength; d += 0.25) {
            const p = w.path.poseAt(d);
            if (!this.ground.isRoad(p.x, p.z)) continue;
            if (!w.roadFrom) w.roadFrom = Math.max(0.01, d - 0.35);
            w.roadTo = d + 0.4;
          }
          w.look = 0.9;
        }
      };
    }
    return null;
  }

  private back: { w: SidewalkWalker; path: RoadPath; work: Generator<void, (() => void) | null>; x: number; z: number; asked: number } | null = null;

  /** Back onto the way, or round something that has come to stand on it. True when that is done, or still being looked for. */
  private rejoin(w: SidewalkWalker): boolean {
    const { ground, back } = this;
    if (!ground) return false;
    const over = !back || back.w.resting || back.path !== back.w.path || this.animFrameTick - back.asked > 2 || this.animFrameTick < back.asked || Math.hypot(back.x - back.w.worldX, back.z - back.w.worldZ) > 0.3;
    if (over) {
      // One search at a time, and for each not again at once
      this.back = null;
      if (this.searched === this.animFrameTick || w.searchWait > 0) return false;
      this.searched = this.animFrameTick;
      w.searchWait = 0.6;
      this.back = { w, path: w.path, work: this.backSteps(w, ground), x: w.worldX, z: w.worldZ, asked: 0 };
    } else if (back.w !== w) return false;
    const mine = this.back!;
    mine.asked = this.animFrameTick;
    const until = performance.now() + ONTO_MS;
    for (;;) {
      const { done, value } = mine.work.next();
      if (done) {
        this.back = null;
        value?.();
        return Boolean(value);
      }
      if (performance.now() > until) return true;
    }
  }

  private *backSteps(w: SidewalkWalker, ground: Ground): Generator<void, (() => void) | null> {
    const others = this.around.filter((b) => Math.hypot(b.x - w.worldX, b.z - w.worldZ) < 14);
    const from = { x: w.worldX, z: w.worldZ };
    for (const ahead of [1.5, 3, 5, 8, 11]) {
      if (w.along + ahead > w.path.length) break;
      const to = w.path.poseAt(w.along + ahead);
      if (others.some((b) => toBox(b, to.x, to.z) < BODY_M)) continue;
      const onRoad = ground.isRoad(from.x, from.z) || w.roadTo > w.along;
      const way = (yield* footpathSteps(ground, from, to, others, BODY_M, ahead + 9, onRoad ? undefined : (x, z) => !ground.isRoad(x, z))) ?? (ahead > 4 ? yield* footpathSteps(ground, from, to, others, BODY_M, ahead + 9) : null);
      if (!way) continue;
      const rest = w.path.slice(w.along + ahead, w.path.length).points;
      const points = [...way];
      for (let i = 2; i < rest.length; i += 2) points.push({ x: rest[i], z: rest[i + 1] });
      return () => {
        const { roadFrom, roadTo, along } = w;
        points[0] = { x: w.worldX, z: w.worldZ };
        this.setPath(w, points);
        if (roadTo > along) [w.roadFrom, w.roadTo] = [Math.max(0, roadFrom - along), roadTo - along + 2];
      };
    }
    return null;
  }

  /** Nothing solid here: neither a house nor a tree nor a vehicle. */
  private isFree(x: number, z: number, room = BODY_M - 0.06): boolean {
    for (const b of this.around) {
      // A box reaches no further than its two halves together; most cars are far away
      const most = b.halfW + b.halfL + room;
      if (Math.abs(b.x - x) < most && Math.abs(b.z - z) < most && toBox(b, x, z) < room) return false;
    }
    return this.ground?.clear(x, z, room) ?? true;
  }

  /** The line of sight to somebody's middle may just touch the corner of a house: a step to every side is looked at, too. */
  private wellHidden(x: number, z: number): boolean {
    return [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => !this.view?.seen(x + dx, z + dz, DRAW_RANGE_M));
  }

  /** Puts somebody on a pavement near the player where he cannot see it, or `anywhere` before the first picture. */
  private place(w: SidewalkWalker, graph: RoadGraph, anywhere = false): boolean {
    const { view } = this;
    if (!view) return false;
    const spot = chooseSpot(
      this.spots, view, anywhere ? 9 : 26, anywhere ? 85 : 110, this.dice,
      (s) => anywhere || !view.seen(s.x, s.z, DRAW_RANGE_M),
      (s) => -0.3 * this.walkers.filter((o) => o !== w && !o.resting && Math.hypot(o.worldX - s.x, o.worldZ - s.z) < 12).length,
      12
    );
    if (!spot) return false;
    // Its way is still being worked out: somewhere else, or a moment later
    if (!anywhere && this.ground && !this.ways.has(this.wayKey(spot.edge, spot.sideSign))) return false;
    const way = this.waysOf(graph, spot.edge, spot.sideSign).find((k) => k.path.project(spot.x, spot.z, 3));
    if (!way) {
      // Nobody can walk there
      this.spots = this.spots.filter((s) => s !== spot);
      return false;
    }
    const along = way.path.project(spot.x, spot.z, 3)!.along;
    const pose = way.path.poseAt(along);
    // The way may pass the spot a step or two beside it, just round the corner
    if (!anywhere && ([2, -2].some((d) => view.seen(pose.x + pose.dirX * d, pose.z + pose.dirZ * d, DRAW_RANGE_M)) || !this.wellHidden(pose.x, pose.z))) return false;
    if (!this.isFree(pose.x, pose.z) || this.walkers.some((o) => o !== w && !o.resting && Math.hypot(o.worldX - pose.x, o.worldZ - pose.z) < 1.2)) return false;
    w.edge = spot.edge;
    w.sideSign = spot.sideSign;
    w.path = way.path;
    w.toNode = spot.edge.toNodeId;
    w.toEnd = way.closes < 4;
    w.roadFrom = w.roadTo = w.look = w.aside = w.stuck = w.evade = w.protest = 0;
    w.along = along;
    w.headingRad = Math.atan2(pose.dirX, pose.dirZ);
    w.worldX = pose.x;
    w.worldZ = pose.z;
    w.knockOffsetX = w.knockOffsetZ = 0;
    w.knockVelX = w.knockVelZ = 0;
    w.panicTimer = 0;
    w.haste = 1;
    w.placedSec = 0;
    w.hidden = !anywhere;
    w.stay = null;
    this.settleDown(w, anywhere);
    return true;
  }

  /** Benches and chairs of the city. */
  seats: readonly Seat[] = [];
  /** So far from the walls stand the goods of the shops and the poles of their awnings: nobody stops to talk there. */
  goodsM = 0;
  /** False on the plainest step, where benches are not drawn. */
  seatsShown = true;

  /**
   * Some stay where they are for a while: on a free seat beside their own way, or in a
   * talk with somebody there.
   */
  private settleDown(w: SidewalkWalker, anywhere: boolean): void {
    const { view } = this;
    const staying = this.walkers.filter((o) => o.stay && !o.resting);
    if (!view || staying.length >= this.walkers.length * this.crowd * 0.4 || this.dice.next() > 0.55) return;
    const unseen = (x: number, z: number) => anywhere || this.wellHidden(x, z);
    const stand = (x: number, z: number, yaw: number, seat: Seat | null, partner: SidewalkWalker | null) => {
      w.stay = { x, z, yaw, seat, with: partner };
      const near = w.path.project(x, z, 6);
      if (near) w.along = near.along;
      const p = w.path.poseAt(w.along);
      [w.knockOffsetX, w.knockOffsetZ, w.aside] = [x - p.x, z - p.z, 0];
      [w.worldX, w.worldZ, w.headingRad] = [x, z, yaw];
    };
    const clearOfGoods = (x: number, z: number) => !this.goodsM || ![0.35, 0.7, 1].some((k) => Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6).some((a) => this.ground?.isSolid(x + Math.sin(a) * k * this.goodsM, z + Math.cos(a) * k * this.goodsM)));
    const lonely = (x: number, z: number) => !this.walkers.some((o) => o !== w && !o.resting && Math.hypot(o.worldX - x, o.worldZ - z) < 0.75);
    const seat = !this.seatsShown || this.raining ? undefined : this.seats
      .filter((s) => !s.gone && Math.hypot(s.x - w.worldX, s.z - w.worldZ) < 34 && unseen(s.x, s.z) && lonely(s.x, s.z) && w.path.project(s.x, s.z, 5) !== null && !staying.some((o) => o.stay!.seat === s))
      .sort((a, b) => Math.hypot(a.x - w.worldX, a.z - w.worldZ) - Math.hypot(b.x - w.worldX, b.z - w.worldZ))[0];
    if (seat && this.dice.next() < 0.6) return stand(seat.x, seat.z, seat.yaw, seat, null);
    // Somebody who stands there alone gets company, face to face
    const alone = staying.find((o) => !o.stay!.seat && !o.stay!.with && unseen(o.worldX, o.worldZ) && w.path.project(o.worldX, o.worldZ, 4) !== null);
    if (alone) {
      const { x, z, yaw } = alone.stay!;
      const [nx, nz] = [x + Math.sin(yaw) * 0.95, z + Math.cos(yaw) * 0.95];
      if (!this.isFree(nx, nz, 0.4) || !clearOfGoods(nx, nz) || !lonely(nx, nz) || !unseen(nx, nz)) return;
      stand(nx, nz, yaw + Math.PI + 0.2, null, alone);
      alone.stay!.with = w;
      return;
    }
    // Towards the houses, out of the way of those who walk
    const p = w.path.poseAt(w.along);
    for (const out of [1.5, 1.1, 0.7]) {
      const [x, z] = [w.worldX - p.dirZ * out * w.sideSign, w.worldZ + p.dirX * out * w.sideSign];
      const yaw = Math.atan2(p.dirX, p.dirZ) + (this.dice.next() - 0.5) * 0.6;
      if (unseen(x, z) && lonely(x, z) && clearOfGoods(x, z) && this.isFree(x, z, 0.45) && this.isFree(x + Math.sin(yaw) * 0.95, z + Math.cos(yaw) * 0.95, 0.4)) return stand(x, z, yaw, null, null);
    }
  }

  /** Up and away: something comes, or the chair is gone. */
  private getUp(w: SidewalkWalker): void {
    if (w.stay?.with?.stay) w.stay.with.stay.with = null;
    if (w.stay?.seat) {
      // To the nearest place on their feet, in front of the seat if there is room
      const { yaw } = w.stay;
      [w.rises, w.riseX, w.riseZ] = [RISE_S, 0, 0];
      search: for (let r = 0.45; r < 1.8; r += 0.15) for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 1.7, -1.7, 2.4, -2.4, Math.PI]) {
        const [x, z] = [Math.sin(yaw + turn) * r, Math.cos(yaw + turn) * r];
        if (!this.isFree(w.worldX + x, w.worldZ + z)) continue;
        [w.riseX, w.riseZ] = [x / RISE_S, z / RISE_S];
        break search;
      }
    }
    w.stay = null;
  }

  /** Whether the next step would lead in front of a car that rolls or is about to. */
  private carComes(w: SidewalkWalker, cars: TrafficColliderBox[] | undefined): boolean {
    if (!cars) return false;
    const [sx, sz] = [Math.sin(w.headingRad), Math.cos(w.headingRad)];
    for (const c of cars) {
      if (!c.going) continue;
      const [rx, rz] = [w.worldX - c.x, w.worldZ - c.z];
      const reach = c.halfLength + 5 + c.speedMs * 1.6;
      if (Math.abs(rx) > reach + 2 || Math.abs(rz) > reach + 2) continue;
      const [sin, cos] = [Math.sin(c.headingRad), Math.cos(c.headingRad)];
      const ahead = rx * sin + rz * cos;
      const side = rx * cos - rz * sin;
      const near = c.halfWidth + 0.45;
      if (ahead < -c.halfLength || ahead > reach || Math.abs(side) < near || Math.abs(side) > near + 1.3) continue;
      // Towards the car's way, not along it
      if ((sx * cos - sz * sin) * -Math.sign(side) > 0.45) return true;
    }
    return false;
  }

  /** Whoever is left behind comes round a corner where the player is going. */
  private flow(dt: number, graph: RoadGraph): void {
    const { view } = this;
    if (!view) return;
    const jumped = Math.hypot(view.x - this.lastSeat.x, view.z - this.lastSeat.z) > 60;
    this.lastSeat = { x: view.x, z: view.z };
    for (let i = this.animFrameTick % 8; i < this.walkers.length; i += 8) {
      const w = this.walkers[i];
      w.hidden = Math.hypot(w.worldX - view.x, w.worldZ - view.z) > DRAW_RANGE_M || !view.seen(w.worldX, w.worldZ, DRAW_RANGE_M);
      if (w.fresh && w.hidden && this.wellHidden(w.worldX, w.worldZ)) w.fresh = false;
    }
    this.talkS += dt;
    this.flowTimer -= dt;
    if (this.flowTimer > 0 && !jumped) return;
    this.flowTimer = 0.25;
    let idle: SidewalkWalker | null = null;
    let idleBy = 78;
    for (const w of this.walkers) {
      if (w.resting) continue;
      const d = Math.hypot(w.worldX - view.x, w.worldZ - view.z);
      if (jumped && d > 85 && w.fallTimer <= 0) {
        this.place(w, graph, true);
        continue;
      }
      if (!w.hidden || w.fallTimer > 0 || w.carried || w.placedSec < 6 || d < 28) continue;
      const by = d + (bearing(view, w.worldX, w.worldZ) < 0 ? 45 : 0);
      if (by > idleBy) [idle, idleBy] = [w, by];
    }
    if (idle && this.wellHidden(idle.worldX, idle.worldZ)) this.place(idle, graph);
  }

  updateRouteGuide(
    graph: RoadGraph,
    routeNodeIds: string[],
    isPickup: boolean,
    dt: number,
    playerX = 0,
    playerZ = 0
  ): void {
    this.routePulseTime += dt * 2.4;
    if (routeNodeIds.length < 2) {
      this.routeArrowMesh.visible = false;
      return;
    }

    this.routeArrowMat.color.setHex(isPickup ? 0x22c55e : 0xf59e0b);
    const arrows = sampleRouteGuidancePoints({
      graph,
      routeNodeIds,
      drivingSide: this.city?.drivingSide ?? 'right',
      playerX,
      playerZ,
      flowPhaseM: this.routePulseTime * 4.5,
      spacingM: 12,
      maxArrows: ROUTE_ARROW_MAX,
    });

    let instanceIdx = 0;
    for (const arr of arrows) {
      this._dummy.position.set(arr.x, 0.06, arr.z);
      this._dummy.rotation.set(0, arr.yawRad, 0);
      const pulse = 0.88 + Math.sin(this.routePulseTime * 3.2 - instanceIdx * 0.45) * 0.14;
      this._dummy.scale.set(pulse, 1, pulse);
      this._dummy.updateMatrix();
      this.routeArrowMesh.setMatrixAt(instanceIdx++, this._dummy.matrix);
    }

    this.routeArrowMesh.count = instanceIdx;
    this.routeArrowMesh.visible = instanceIdx > 0;
    this.routeArrowMesh.instanceMatrix.needsUpdate = true;
  }

  hideRouteGuide(): void {
    this.routeArrowMesh.visible = false;
  }

  /** Everything the passenger does, from waving at the kerb to walking away after paying. */
  syncPassengerForJob(
    job: PassengerJob | null,
    dt: number,
    playerPos: THREE.Vector3,
    stage: PassengerStage,
    physics?: PhysicsSimulation
  ): { boardingDone: boolean; exitingDone: boolean; busy: boolean } {
    const result = { boardingDone: false, exitingDone: false, busy: false };
    const passengerColliderIdx = this.walkers.length;
    if (this.passengerHitCooldown > 0) this.passengerHitCooldown -= dt;
    if (this.passengerFallTimer > 0) {
      this.passengerFallTimer = Math.max(0, this.passengerFallTimer - dt);
      if (this.ground && !this.ground.clear(this.passengerPos.x + this.passengerKnockVelX * dt * 2, this.passengerPos.z + this.passengerKnockVelZ * dt * 2, 0.3)) this.passengerKnockVelX = this.passengerKnockVelZ = 0;
      this.passengerPos.x += this.passengerKnockVelX * dt;
      this.passengerPos.z += this.passengerKnockVelZ * dt;
      const drag = Math.exp(-4.5 * dt);
      this.passengerKnockVelX *= drag;
      this.passengerKnockVelZ *= drag;
    }
    this.pickupBeacon.rotation.y += dt * 1.4;
    this.dropoffBeacon.rotation.y += dt * 1.4;
    this.pickupBeacon.visible = job?.state === 'EN_ROUTE_PICKUP';
    this.dropoffBeacon.visible = job?.state === 'BOARDING' || job?.state === 'EN_ROUTE_DROPOFF';
    if (job) {
      this.pickupBeacon.position.set(job.pickupX, 0, job.pickupZ);
      this.dropoffBeacon.position.set(job.dropoffX, 0, job.dropoffZ);
      this.ensurePassengerRig(job);
    }
    if (!job || job.state === 'EXITING') this.hideRouteGuide();
    const waiting = job?.state === 'EN_ROUTE_PICKUP' && this.passengerFallTimer <= 0;
    physics?.syncPedestrianBody(passengerColliderIdx, this.passengerPos.x, 0, this.passengerPos.z, waiting);

    const { car, floor } = stage;
    if (job && !this.passenger && (job.state !== 'EN_ROUTE_PICKUP' || Math.hypot(job.pickupX - playerPos.x, job.pickupZ - playerPos.z) < 70)) this.standIn();
    const actor = this.passenger;
    this.riding = job?.state === 'EN_ROUTE_DROPOFF' || (job?.state === 'BOARDING' && (this.boarding?.timeline.past('enter') ?? false));
    if (!actor || !car) {
      // Without a car or a person to show, the ride waits a little and then goes on
      result.busy = job?.state === 'BOARDING' || job?.state === 'EXITING';
      this.heldFor = result.busy ? this.heldFor + dt : 0;
      const enough = this.heldFor > 6;
      result.boardingDone = enough && job?.state === 'BOARDING';
      result.exitingDone = enough && job?.state === 'EXITING';
      return result;
    }
    this.heldFor = 0;
    if (!job) {
      if (this.passengerFallTimer > 0.6) {
        // Hit while waiting: lies there until the ambulance has come
        actor.rig.root.visible = true;
        const { x, z } = this.passengerPos;
        if (this.passengerCarried) {
          actor.position.copy(this.passengerCarried.position);
          actor.yaw = this.passengerCarried.yaw;
        } else actor.position.set(x, floor(x, z), z);
        actor.play({ lie: 1 }).lookAt(null).reach('l', null).reach('r', null);
        actor.update(dt);
        return result;
      }
      // The last passenger is still walking away
      if (this.alighting && !this.alighting.update(dt)) actor.rig.root.visible = true;
      else {
        this.alighting?.dispose();
        this.alighting = null;
        actor.rig.root.visible = false;
      }
      return result;
    }
    actor.rig.root.visible = true;

    if (job.state === 'EN_ROUTE_PICKUP') {
      this.skipPending = false;
      // A new ride does not take the last passenger off the pavement
      if (this.passengerFor !== job.id && this.alighting && !this.alighting.update(dt)) return result;
      if (this.passengerFor !== job.id) this.waitAtKerb(job, actor, playerPos, floor);
      const { x, z } = this.passengerPos;
      actor.position.set(x, floor(x, z), z);
      if (this.passengerFallTimer > 0.6) actor.play({ lie: 1 }).lookAt(null);
      else {
        const far = Math.hypot(playerPos.x - x, playerPos.z - z);
        actor.turnTo(Math.atan2(playerPos.x - x, playerPos.z - z), dt, 5);
        // The arm comes down once the taxi is there
        actor.play(far < 9 && stage.speedMs < 3.5 ? { idle: 1 } : { hail: 1 }).lookAt(stage.driver?.bone('head')?.getWorldPosition(this._look) ?? null);
      }
      actor.update(dt);
    } else if (job.state === 'BOARDING') {
      result.busy = true;
      // The last one may still be walking away when the next is reached
      if (this.passengerFor !== job.id) this.waitAtKerb(job, actor, playerPos, floor);
      if (this.skipPending && !this.boarding) {
        this.skipPending = false;
        this.rollsS = 0;
        car.sit(actor, 'guest');
        result.boardingDone = true;
        return result;
      }
      // Nobody walks to a door that is still rolling past
      if (!this.boarding && stage.speedMs > 0.2 && (this.rollsS += dt) < 1.5) {
        actor.play({ idle: 1 });
        actor.update(dt);
        return result;
      }
      this.rollsS = 0;
      this.boarding ??= new BoardingScene(car, actor, floor);
      result.boardingDone = this.boarding.update(dt);
      if (result.boardingDone) this.boarding = null;
    } else if (job.state === 'EN_ROUTE_DROPOFF') {
      this.skipPending = false;
      if (this.boarding) {
        this.boarding.skip();
        this.boarding = null;
      }
      this.ridePassenger(actor, car, dt, stage);
    } else if (job.state === 'EXITING') {
      result.busy = true;
      if (this.skipPending && !this.alighting) {
        this.skipPending = false;
        this.rollsS = 0;
        result.exitingDone = true;
        return result;
      }
      if (!this.alighting && stage.speedMs > 0.2 && (this.rollsS += dt) < 1.5) {
        this.ridePassenger(actor, car, dt, stage);
        return result;
      }
      this.rollsS = 0;
      if (!this.alighting) {
        this.alighting = new AlightingScene(car, actor, stage.driver, floor, job.satisfaction >= 60, () => this.wayFrom(job, car), () => {});
        this.group.add(this.alighting.deal.note);
      }
      this.alighting.update(dt);
      result.exitingDone = this.alighting.paid;
      if (result.exitingDone) this.skipPending = false;
    }
    return result;
  }

  private waitAtKerb(job: PassengerJob, actor: Actor, playerPos: THREE.Vector3, floor: (x: number, z: number) => number): void {
    this.passengerFor = job.id;
    this.dropScenes();
    this.passengerPos.set(job.pickupKerbX, 0, job.pickupKerbZ);
    this.passengerFallTimer = 0;
    this.passengerKnockVelX = this.passengerKnockVelZ = 0;
    actor.place(job.pickupKerbX, floor(job.pickupKerbX, job.pickupKerbZ), job.pickupKerbZ, Math.atan2(playerPos.x - job.pickupKerbX, playerPos.z - job.pickupKerbZ));
    actor.tilt.identity();
  }

  /** Sits, gives way to braking and turning, looks about, and holds on when it gets rough. */
  private ridePassenger(actor: Actor, car: CarFrame, dt: number, stage: PassengerStage): void {
    this.rideTime += dt;
    const push = THREE.MathUtils.clamp(-stage.accel * 0.035, -0.04, 0.3);
    const rough = Math.max(Math.abs(stage.accel) / 5.5, Math.abs(stage.sideAccel) / 4.5, stage.bumped ? 2 : 0);
    if (rough > 1) this.holdOn = 1.6;
    this.holdOn = Math.max(0, this.holdOn - dt);
    // Whoever leans far back under a low roof has little room to come forward
    actor.play({ sit: 1 }).bend(push * Math.max(0.2, 1 - car.postureOf(actor, 'guest').back * 1.7));
    car.sit(actor, 'guest');
    actor.handsOnLap(true);
    // Lean against the turn, from the hips: those stay in the seat
    actor.lean(THREE.MathUtils.clamp(-stage.sideAccel * 0.018, -0.1, 0.1));
    const c = car.cabin;
    const outer = car.kerb < 0 ? 'r' : 'l';
    actor.reach(outer, this.holdOn > 0 ? car.world(car.kerb * c.roofHalf * 0.86, c.roof - 0.15, car.rearSeat.z + 0.32, this._look) : null);
    // Now the street on one side, now ahead, now the driver
    const phase = Math.floor(this.rideTime / 3.4) % 4;
    const views: [number, number, number][] = [[car.kerb * 6, 1.4, 3], [0, 1.2, 9], [-car.kerb * 6, 1.4, 4], [car.driverSeat.x, 1.2, car.driverSeat.z]];
    actor.lookAt(this.holdOn > 0 ? car.world(0, 1.1, 8, this._look) : car.world(...views[phase], this._look));
    actor.rig.shadowDisc.visible = false;
    actor.update(dt);
  }

  /** To the pavement and on along it, round whatever stands there. */
  private wayFrom(job: PassengerJob, car: CarFrame): { x: number; z: number }[] {
    const from = this.passenger!.position;
    const { ground } = this;
    if (!ground) return [{ x: job.dropoffKerbX, z: job.dropoffKerbZ }];
    const { x, z } = car.model.root.position;
    const taxi: Box = { x, z, headingRad: car.heading, halfW: car.halfW, halfL: car.halfL };
    const others = [taxi, ...(car.around?.others() ?? [])].filter((b) => Math.hypot(b.x - from.x, b.z - from.z) < 26);
    const here = { x: from.x, z: from.z };
    // Along the street, best away from the car's nose; the pavement line knows where one gets through
    const near = [...this.ways.values()].flat().flatMap((way) => {
      const hit = way.path.project(from.x, from.z, 9);
      return hit ? [{ way, hit }] : [];
    });
    if (near.length === 0) {
      for (const edge of this.edges) for (const s of [1, -1] as const) {
        if (!edge.path.project(from.x, from.z, edge.segment.width / 2 + 6)) continue;
        const line = pavementPath({ nodesById: this.nodes } as unknown as RoadGraph, edge, s);
        if (!line.project(from.x, from.z, 9)) continue;
        for (const way of layWalkways(line, s, ground)) {
          const hit = way.path.project(from.x, from.z, 9);
          if (hit) near.push({ way, hit });
        }
      }
    }
    const back = [Math.sin(car.heading + Math.PI), Math.cos(car.heading + Math.PI)];
    const choices = near.flatMap(({ way, hit }) => {
      const p = way.path.poseAt(hit.along);
      const first = p.dirX * back[0] + p.dirZ * back[1] > 0 ? 1 : -1;
      return ([1, -1] as const).map((dir) => {
        const room = Math.min(16, dir > 0 ? way.path.length - hit.along : hit.along);
        return { way, hit, dir, room, worth: room + (dir === first ? 3 : 0) - hit.distance };
      });
    });
    choices.sort((a, b) => b.worth - a.worth);
    for (const { way, hit, dir, room } of choices.slice(0, 6)) {
      if (room < 4) break;
      const join = way.path.poseAt(hit.along + dir * 3);
      const start = footpath(ground, here, join, others, 0.24, 24, (px, pz) => !ground.isRoad(px, pz)) ?? footpath(ground, here, join, others, 0.24, 24);
      if (!start) continue;
      const out = start.slice(1);
      for (let d = 4; d <= room; d += 0.5) out.push(way.path.poseAt(hit.along + dir * d));
      return out;
    }
    return [];
  }

  /** Ends the running scene at once, with everything it stands for done. */
  /** Easy boarding: no payment at the window, but the passenger is still seen leaving. */
  letOut(job: PassengerJob, stage: PassengerStage): void {
    if (!this.passenger || !stage.car) return;
    this.dropScenes();
    this.passenger.rig.root.visible = true;
    this.alighting = new AlightingScene(stage.car, this.passenger, stage.driver, stage.floor, true, () => this.wayFrom(job, stage.car!), () => {});
    this.group.add(this.alighting.deal.note);
    this.alighting.skip();
  }

  private skipPending = false;

  skipScene(): void {
    this.skipPending = true;
    this.boarding?.skip();
    this.alighting?.skip();
  }

  private dropScenes(): void {
    this.boarding = null;
    this.alighting?.dispose();
    this.alighting = null;
    this.holdOn = 0;
  }

  private ensurePassengerRig(job: PassengerJob): void {
    if (this.passengerFor !== job.id && this.alighting) {
      // The last passenger is still in sight; the next one is fetched meanwhile
      void assetLoader.loadHumanGLB(job.passengerSeed).catch(() => {});
      return;
    }
    if (this.passengerSeed === job.passengerSeed && (this.passenger || this.passengerLoading)) return;
    this.clearPassengerRig();
    this.passengerSeed = job.passengerSeed;
    const mount = (rig: HumanRig) => {
      this.passenger = new Actor(rig);
      this.group.add(rig.root);
    };
    const rig = buildHumanRig(job.passengerSeed, this.textures);
    if (rig) return mount(rig);
    const epoch = ++this.passengerEpoch;
    this.passengerLoading = true;
    void loadAndBuildHumanRig(job.passengerSeed, this.textures).then((loaded) => {
      if (this.passengerEpoch !== epoch) loaded.dispose();
      else {
        this.passengerLoading = false;
        mount(loaded);
      }
    }, (err) => console.warn('This passenger could not be loaded:', err));
  }

  /** Somebody always gets in: the person who came with the first download takes the place of one still on the way. */
  private standIn(): void {
    const rig = buildHumanRig(0, this.textures);
    if (!rig) return;
    this.passengerEpoch++;
    this.passengerLoading = false;
    this.passenger = new Actor(rig);
    this.group.add(rig.root);
  }

  clearPassengerRig(): void {
    this.passengerEpoch++;
    this.passengerLoading = false;
    this.dropScenes();
    this.passenger?.dispose();
    this.passenger = null;
    this.passengerFor = '';
    this.passengerSeed = -1;
    this.passengerCarried = null;
    this.passengerFallTimer = 0;
    this.passengerKnockVelX = 0;
    this.passengerKnockVelZ = 0;
  }

  handlePedestrianImpact(
    pedestrianIndex: number,
    vehicleX: number,
    vehicleZ: number,
    vehicleSpeedMs: number,
    physics?: PhysicsSimulation
  ): THREE.Vector3 | null {
    const pushSpeed = Math.min(9.5, Math.max(3.8, Math.abs(vehicleSpeedMs) * 0.65));

    if (pedestrianIndex === this.walkers.length) {
      if (this.boarding || this.alighting || this.passengerHitCooldown > 0) return null;
      let dx = this.passengerPos.x - vehicleX;
      let dz = this.passengerPos.z - vehicleZ;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      if (!this.ground || this.ground.clear(this.passengerPos.x + dx * 0.6, this.passengerPos.z + dz * 0.6, 0.25)) {
        this.passengerPos.x += dx * 0.6;
        this.passengerPos.z += dz * 0.6;
      }
      this.passengerKnockVelX = dx * pushSpeed;
      this.passengerKnockVelZ = dz * pushSpeed;
      this.passengerFallTimer = 2.4;
      this.passengerHitCooldown = 2.2;
      physics?.syncPedestrianBody(pedestrianIndex, 0, -50, 0, false);
      return this.passengerPos.clone();
    }

    const w = this.walkers[pedestrianIndex];
    if (!w || w.hitCooldown > 0) return null;
    let dx = w.worldX - vehicleX;
    let dz = w.worldZ - vehicleZ;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const push = this.ground && !this.ground.clear(w.worldX + dx * 0.6, w.worldZ + dz * 0.6, 0.25) ? 0 : 0.6;
    w.knockOffsetX += dx * push;
    w.knockOffsetZ += dz * push;
    w.evade = w.protest = 0;
    w.knockVelX = dx * pushSpeed;
    w.knockVelZ = dz * pushSpeed;
    w.fallTimer = 2.5;
    w.panicTimer = 4.5;
    w.hitCooldown = 2.2;
    physics?.syncPedestrianBody(pedestrianIndex, 0, -50, 0, false);
    return new THREE.Vector3(w.worldX + w.knockOffsetX, 0.7, w.worldZ + w.knockOffsetZ);
  }

  /** Somebody who was riding on two wheels now lies on the road: a walker whom nobody sees takes the part. */
  casualty(x: number, z: number, vx: number, vz: number): number {
    let best = -1;
    let bestBy = -1;
    this.walkers.forEach((w, i) => {
      if (w.fallTimer > 0 || w.carried) return;
      // With few figures on the street nobody may be free: then one without a figure, which `reveal` gives it, or whoever is farthest
      const by = Math.hypot(w.worldX - x, w.worldZ - z) + (w.resting || w.hidden ? 1e4 : 0) + (w.rig ? 1e3 : 0);
      if (by > bestBy) [best, bestBy] = [i, by];
    });
    const w = this.walkers[best];
    if (!w) return -1;
    this.reveal(best);
    if (this.ground && !this.ground.clear(x, z, 0.3)) [vx, vz] = [0, 0];
    this.setPath(w, [{ x, z }, { x: x + 1, z }]);
    Object.assign(w, { resting: false, worldX: x, worldZ: z, toEnd: false, evade: 0, protest: 0, panicTimer: 0, knockVelX: vx, knockVelZ: vz, fallTimer: 50, hitCooldown: 50, placedSec: 0, headingRad: Math.atan2(vx, vz) });
    return best;
  }

  /** Whoever was hit is seen from now on, also one whose figure has not come yet: it takes that of somebody nobody sees. */
  reveal(index: number): void {
    const w = this.walkers[index];
    if (!w) return;
    w.fresh = false;
    if (w.rig) return;
    const far = (o: SidewalkWalker) => (o.resting ? 1e6 : 0) + (o.hidden || o.fresh ? 1e4 : 0) + Math.hypot(o.worldX - w.worldX, o.worldZ - w.worldZ);
    const from = this.walkers.filter((o) => o !== w && o.rig && !o.carried && o.fallTimer <= 0).sort((a, b) => far(b) - far(a))[0];
    if (from) [w.rig, from.rig] = [from.rig, null];
  }

  /** Where an injured person lies, or null once they are up again. */
  patientAt(index: number): Patient | null {
    if (index === this.walkers.length) {
      const a = this.passenger;
      return a && this.passengerFallTimer > 0.6 ? { position: a.position.clone(), yaw: a.yaw } : null;
    }
    const w = this.walkers[index];
    return w && w.fallTimer > 0.6 ? { position: new THREE.Vector3(w.worldX, this.floor(w.worldX, w.worldZ), w.worldZ), yaw: w.headingRad } : null;
  }

  /** The line through the body of somebody who lies, from the neck to the knees: `v` towards the feet, `y` over the ground they lie on. */
  bodyOf(index: number): { v: number; y: number }[] | null {
    const root = (index === this.walkers.length ? this.passenger?.rig : this.walkers[index]?.rig)?.root;
    if (!root) return null;
    root.updateWorldMatrix(true, true);
    const at = new THREE.Vector3();
    const line = ['neck', 'chest', 'spine', 'hips'].flatMap((name) => {
      const bone = root.getObjectByName(name);
      if (!bone) return [];
      root.worldToLocal(bone.getWorldPosition(at));
      return [{ v: at.z, y: at.y }];
    });
    const knees = ['shin_l', 'shin_r'].flatMap((name) => {
      const bone = root.getObjectByName(name);
      return bone ? [root.worldToLocal(bone.getWorldPosition(new THREE.Vector3()))] : [];
    }).sort((a, b) => a.y - b.y);
    // The lower knee decides how far an arm gets under both
    if (knees[0]) line.push({ v: knees[0].z, y: knees[0].y });
    return line.sort((a, b) => a.v - b.v);
  }

  /** Lays an injured person at a place where there is room. */
  settle(index: number, x: number, z: number): void {
    if (index === this.walkers.length) {
      this.passengerPos.x = x;
      this.passengerPos.z = z;
      this.passengerKnockVelX = this.passengerKnockVelZ = 0;
      return;
    }
    const w = this.walkers[index];
    if (!w) return;
    w.knockOffsetX += x - w.worldX;
    w.knockOffsetZ += z - w.worldZ;
    w.worldX = x;
    w.worldZ = z;
    w.knockVelX = w.knockVelZ = 0;
  }

  carry(index: number, patient: Patient): void {
    if (index === this.walkers.length) this.passengerCarried = patient;
    const w = this.walkers[index];
    if (!w) return;
    w.carried = patient;
    // Also in this very picture: a cut may just have been made to where they lie
    w.rig?.root.position.copy(patient.position);
    w.rig?.root.rotation.set(0, patient.yaw, 0);
  }

  /** Whoever was hit is taken along. */
  staysHere(_index: number): boolean {
    return false;
  }

  /** Only shaken: up again and on the way. */
  getsUp(index: number): void {
    if (index === this.walkers.length) {
      this.passengerCarried = null;
      this.passengerFallTimer = 0.9;
      this.passengerHitCooldown = 3;
      return;
    }
    const w = this.walkers[index];
    if (!w) return;
    w.carried = null;
    w.fallTimer = 1.1;
    w.hitCooldown = 3;
  }

  /** Keep the injured pedestrian lying down until the ambulance arrives to rescue them. */
  holdInjuredPedestrian(pedestrianIndex: number): void {
    if (pedestrianIndex === this.walkers.length) {
      this.passengerFallTimer = Math.max(this.passengerFallTimer, 50);
      this.passengerHitCooldown = Math.max(this.passengerHitCooldown, 50);
      return;
    }
    const w = this.walkers[pedestrianIndex];
    if (!w) return;
    w.fallTimer = Math.max(w.fallTimer, 50);
    w.hitCooldown = Math.max(w.hitCooldown, 50);
  }

  /** Evacuate the injured pedestrian after ambulance rescue so they clear the accident spot cleanly. */
  evacuatePedestrianToAmbulance(pedestrianIndex: number, graph?: RoadGraph): void {
    if (pedestrianIndex === this.walkers.length) {
      this.passengerCarried = null;
      this.passengerFor = '';
      this.passengerFallTimer = 0;
      this.passengerHitCooldown = 0;
      this.passengerKnockVelX = 0;
      this.passengerKnockVelZ = 0;
      return;
    }
    const w = this.walkers[pedestrianIndex];
    if (!w) return;
    w.carried = null;
    w.fallTimer = 0;
    w.hitCooldown = 1.5;
    w.panicTimer = 0;
    w.haste = 1;
    w.knockOffsetX = 0;
    w.knockOffsetZ = 0;
    w.knockVelX = 0;
    w.knockVelZ = 0;
    if (graph) {
      // Taken away; somebody else comes along elsewhere
      w.resting = true;
      w.worldX = w.worldZ = 1e5;
      if (w.rig) w.rig.root.visible = false;
    }
  }

  /**
   * Secondary footprint overlap check so slow-moving/grazing vehicle contact
   * also triggers solid knockback and accident events reliably.
   */
  checkPlayerOverlap(
    playerX: number,
    playerZ: number,
    playerHeadingRad: number,
    halfWidth: number,
    halfLength: number,
    forwardSpeedMs: number,
    physics?: PhysicsSimulation
  ): { pedestrianIndex: number; worldPoint: THREE.Vector3 } | null {
    const cos = Math.cos(playerHeadingRad);
    const sin = Math.sin(playerHeadingRad);
    const checkBox = (px: number, pz: number): boolean => {
      const rx = px - playerX;
      const rz = pz - playerZ;
      // The corners of a car are round, and a body is less than half a metre wide
      const right = Math.max(0, Math.abs(rx * cos - rz * sin) - halfWidth + CORNER_M);
      const ahead = Math.max(0, Math.abs(rx * sin + rz * cos) - halfLength + CORNER_M);
      return Math.hypot(right, ahead) < CORNER_M + 0.2;
    };

    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      // Nobody is run over whom one cannot see
      if (w.hitCooldown > 0 || w.fallTimer > 0 || !w.rig || w.fresh) continue;
      if (checkBox(w.worldX, w.worldZ)) {
        const pt = this.handlePedestrianImpact(i, playerX, playerZ, forwardSpeedMs, physics);
        if (pt) return { pedestrianIndex: i, worldPoint: pt };
      }
    }

    if (
      this.passengerFor !== '' && !this.boarding && !this.alighting && this.pickupBeacon.visible &&
      this.passengerFallTimer <= 0 &&
      this.passengerHitCooldown <= 0 &&
      checkBox(this.passengerPos.x, this.passengerPos.z)
    ) {
      const idx = this.walkers.length;
      const pt = this.handlePedestrianImpact(idx, playerX, playerZ, forwardSpeedMs, physics);
      if (pt) return { pedestrianIndex: idx, worldPoint: pt };
    }

    return null;
  }

  updateSidewalkWalkers(
    dt: number,
    graph: RoadGraph,
    playerPos: THREE.Vector3,
    playerSpeedKmh: number,
    physics?: PhysicsSimulation,
    trafficColliders?: TrafficColliderBox[]
  ): void {
    this.animFrameTick = (this.animFrameTick + 1) % 1026;
    this.around = (trafficColliders ?? []).map((c) => ({ x: c.x, z: c.z, headingRad: c.headingRad, halfW: c.halfWidth, halfL: c.halfLength }));
    this.flow(dt, graph);
    this.weatherS = this.raining === this.wasRaining ? this.weatherS + dt : 0;
    this.wasRaining = this.raining;
    this.wear.begin();
    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      w.placedSec += dt;
      const wanted = i < Math.round(this.walkers.length * this.crowd);
      if (w.resting && wanted) {
        if (this.place(w, graph)) w.resting = false;
      } else if (!w.resting && !wanted && w.fallTimer <= 0 && !w.carried && w.hidden) {
        w.resting = true;
        w.worldX = w.worldZ = 1e5;
        if (w.rig) w.rig.root.visible = false;
        physics?.syncPedestrianBody(i, 0, 0, 0, false);
      }
      if (w.resting) continue;
      if (w.hitCooldown > 0) w.hitCooldown -= dt;
      if (w.searchWait > 0) w.searchWait -= dt;

      let watching = false;
      if (w.fallTimer > 0) {
        w.fallTimer = Math.max(0, w.fallTimer - dt);
        // Thrown against a wall or a tree, not through it
        if (this.ground && !this.ground.clear(w.worldX + w.knockVelX * dt * 2, w.worldZ + w.knockVelZ * dt * 2, 0.3)) w.knockVelX = w.knockVelZ = 0;
        w.knockOffsetX += w.knockVelX * dt;
        w.knockOffsetZ += w.knockVelZ * dt;
        const drag = Math.exp(-4.2 * dt);
        w.knockVelX *= drag;
        w.knockVelZ *= drag;
      } else {
        if (w.stay && (w.evade > 0 || w.panicTimer > 0 || w.protest > 0 || (w.stay.seat && (w.stay.seat.gone || !this.seatsShown || (this.raining && this.weatherS > 0.5 + ((i * 0.61) % 2.5)))))) this.getUp(w);
        if (!w.stay && Math.hypot(w.knockOffsetX, w.knockOffsetZ) > 0.05 && (w.evade <= 0 || w.rises > 0)) {
          // On the feet again, or safe from a car: from here back to the way
          if (w.rises > 0) {
            const step = Math.min(dt, w.rises);
            w.knockOffsetX += w.riseX * step;
            w.knockOffsetZ += w.riseZ * step;
          } else if (!this.rejoin(w)) {
            const rec = 1 - Math.exp(-1.5 * dt);
            const [nx, nz] = [w.worldX - w.knockOffsetX * rec, w.worldZ - w.knockOffsetZ * rec];
            if (this.isFree(nx, nz)) {
              w.knockOffsetX *= 1 - rec;
              w.knockOffsetZ *= 1 - rec;
            } else if ((w.stuck += dt) > 4) this.turnBack(w);
          }
        }
        const near = Math.hypot(playerPos.x - w.worldX, playerPos.z - w.worldZ);
        if (near < 6.5 && playerSpeedKmh > 25) w.panicTimer = Math.max(w.panicTimer, 1.6);
        else if (w.panicTimer > 0) w.panicTimer -= dt;
        this.watchCars(w, dt, trafficColliders);

        const seen = this.attention;
        watching = Boolean(seen && w.panicTimer <= 0 && Math.hypot(seen.x - w.worldX, seen.z - w.worldZ) < 14);
        const onRoad = w.along > w.roadFrom && w.along < w.roadTo;
        if (watching && onRoad) watching = false;
        // Who sits or talks does not walk on either
        const stays = w.stay !== null;
        // Before the road a look to both sides, and not while something comes
        const atKerb = w.roadTo > 0 && w.along <= w.roadFrom && w.roadFrom - w.along < 0.25;
        if (atKerb && w.look > 0) w.look -= dt;
        w.goesSec = Math.max(0, w.goesSec - dt);
        w.waits = !stays && !watching && w.evade <= 0 && ((atKerb && (w.look > 0 || (w.waitedSec < 14 && this.roadBusy(w, trafficColliders)))) || (w.panicTimer <= 0 && !onRoad && w.goesSec <= 0 && this.carComes(w, trafficColliders)));
        w.waitedSec = w.waits ? w.waitedSec + dt : 0;
        // Two who wait for each other would stand there for ever: this one goes, on the road all the sooner
        if (!atKerb && w.waitedSec > (this.ground?.source.isRoad(w.worldX, w.worldZ) ? 1.6 : 6)) w.goesSec = 4;
        w.rises = Math.max(0, w.rises - dt);
        const wish = stays || w.rises > 0 || watching || w.waits || w.evade > 0 || w.protest > 0 ? 0 : this.paceOf(w, i, dt);
        // Nobody stops or sets off from one picture to the next
        const pace = stays || w.rises > 0 || w.evade > 0 ? 0 : w.moving + THREE.MathUtils.clamp(wish - w.moving, -4.5 * dt, 2.5 * dt);
        const haste = w.panicTimer > 0 ? 2.1 : onRoad ? 1.35 : this.raining && coverOf(i) === 'none' ? 1.7 : 1;
        // A start takes a third of a second, slowing down again longer
        w.haste += THREE.MathUtils.clamp(haste - w.haste, -1.4 * dt, 2.8 * dt);
        const travel = w.walkSpeed * pace * w.haste * dt;
        const next = w.path.poseAt(w.along + travel);
        const [nx, nz] = [next.x + w.knockOffsetX - next.dirZ * w.aside, next.z + w.knockOffsetZ + next.dirX * w.aside];
        // Never into anything; whoever is in something already may walk out of it
        if (travel > 0 && (this.isFree(nx, nz, BODY_M - 0.08) || !this.isFree(w.worldX, w.worldZ, 0.1))) {
          w.along += travel;
          w.gaitPhase += travel * 3.4;
          w.moving = pace;
          w.stuck = Math.max(0, w.stuck - dt * 2);
        } else {
          w.moving = 0;
          if (!stays && !watching && !w.waits && w.evade <= 0 && w.protest <= 0) {
            w.stuck += dt;
            if (w.stuck > 0.5) this.rejoin(w);
            if (w.stuck > 3.5) this.turnBack(w);
          }
        }
        if (w.along >= w.path.length - 2.5) this.walkOnto(w, graph);
      }

      const pose = w.path.poseAt(w.along);
      let turn = (w.stay?.seat ? w.stay.yaw : watching ? Math.atan2(this.attention!.x - w.worldX, this.attention!.z - w.worldZ) : w.fallTimer > 0 ? w.headingRad : w.evade > 0 ? Math.atan2(w.evadeX, w.evadeZ) : w.protest > 0 ? Math.atan2(playerPos.x - w.worldX, playerPos.z - w.worldZ) : w.stay ? w.stay.yaw + Math.sin(this.animFrameTick * 0.0061 + i) * 0.12 : Math.atan2(pose.dirX, pose.dirZ)) - w.headingRad;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      w.headingRad += turn * Math.min(1, dt * 6);
      w.worldX = pose.x + w.knockOffsetX - pose.dirZ * w.aside;
      w.worldZ = pose.z + w.knockOffsetZ + pose.dirX * w.aside;
      if (w.fallTimer > 0 && w.stay) this.getUp(w);
      if (w.fallTimer <= 0 && !w.stay) this.keepOut(w, dt, playerPos, trafficColliders);

      const distToPlayer = Math.hypot(playerPos.x - w.worldX, playerPos.z - w.worldZ);
      physics?.syncPedestrianBody(i, w.worldX, 0.16, w.worldZ, w.fallTimer <= 0 && distToPlayer < 95 && w.rig !== null && !w.fresh);

      if (w.rig) {
        w.rig.root.visible = distToPlayer < DRAW_RANGE_M && !w.fresh;
        w.rig.setDistance(distToPlayer * this.haste);
        if (w.fallTimer > 0) {
          if (w.carried) {
            w.rig.root.position.copy(w.carried.position);
            w.rig.root.rotation.set(0, w.carried.yaw, 0);
          } else {
            w.rig.root.position.set(w.worldX, this.floor(w.worldX, w.worldZ), w.worldZ);
            w.rig.root.rotation.set(0, w.headingRad, 0);
          }
        } else {
          w.rig.root.position.set(w.worldX, w.stay?.seat ? 0.14 + SEAT_M : 0.16, w.worldZ);
          w.rig.root.rotation.set(0, w.headingRad, 0);
        }

        if (w.rig.root.visible && distToPlayer < 75) {
          // Keep nearby pedestrians animating smoothly every frame even on lower quality settings
          const far = distToPlayer * Math.min(this.haste, 1.45);
          const every = w.fallTimer > 0 ? 1 : look.lean ? (far < 16 ? 1 : far < 34 ? 2 : 4) : far < 32 ? 1 : far < 55 ? 2 : 3;
          const shouldTick = (this.animFrameTick + i) % every === 0;
          if (shouldTick) {
            const animState: HumanAnimState =
              w.stay?.seat ? 'seated' : w.stay?.with && !watching && w.fallTimer <= 0 ? 'talking' : w.fallTimer > 0.5 ? 'lying' : w.evade > 0 ? 'running' : w.fallTimer > 0 || watching || w.waits || w.moving < 0.05 ? 'idle' : w.haste > 1.5 ? 'running' : 'walking';
            const animDt = dt * every;
            const speed = w.walkSpeed * w.haste;
            if (w.carried) handsOff(w.rig.root);
            animateHumanRig(w.rig, animState, animState === 'talking' ? this.talkS + (this.walkers.indexOf(w.stay!.with!) < i ? TALK_S / 2 : 0) : w.gaitPhase, animDt, w.evade > 0 ? 2.6 : w.fallTimer > 0 || watching || w.waits || w.moving < 0.05 ? 0 : speed * w.moving);
            if (w.carried) keepClip(w.rig.root);
            if (w.carried?.straight) stretchOut(w.rig.root, w.carried.straight);
            if (w.carried?.held) cradle(w.rig.root, w.carried.held, w.carried.limp ?? 1);
          }
        }
        this.crowdOf?.join(w.rig, w.rig.simple && w.rig.root.visible && w.fallTimer <= 0 && !w.carried && !w.stay?.seat && w.cover <= 0.02 && !(this.raining && coverOf(i) !== 'none') && this.crowdOf.takes(w.rig));
        // Each reacts in a moment of their own, and shuts it again when it is dry
        const wants = this.raining && w.fallTimer <= 0 && !w.carried && !w.stay?.seat;
        if (this.weatherS > 0.4 + ((i * 0.37) % 2.6) || w.fallTimer > 0) w.cover += THREE.MathUtils.clamp((wants ? 1 : 0) - w.cover, -dt * 2.2, dt * 1.8);
        if (w.cover > 0.02 && w.rig.root.visible) {
          const kind = coverOf(i);
          if (kind === 'cape') this.wear.wear(i, w.rig, w.cover);
          else if (kind === 'umbrella' && w.evade <= 0) this.wear.carry(i, w.rig, w.cover, this.isFree(w.worldX, w.worldZ, 0.52) ? 1 : 0.76, (i % 3) * 0.22);
        }
      }
    }
  }

  /** Passenger and people on duty, once everybody has moved. */
  finishRain(dt: number): void {
    const actor = this.passenger;
    const outside = actor?.rig.root.visible && !this.riding && this.passengerFallTimer <= 0;
    const free = outside && (!this.boarding || this.boarding.timeline.is('walk')) && (!this.alighting || this.alighting.timeline.is('leave'));
    this.passengerCover += THREE.MathUtils.clamp((this.raining && free ? 1 : 0) - this.passengerCover, -dt * 3.4, dt * 2.4);
    if (!outside) this.passengerCover = 0;
    if (actor && this.passengerCover > 0.02) this.wear.carry(3, actor.rig, this.passengerCover, 1, 0, 'l');
    if (this.raining) for (const who of this.onDuty) if (who.rig.root.visible) this.wear.wear(3, who.rig, 1);
    this.wear.end();
  }

  /** How briskly somebody goes on: past others on the right, behind the slower, and not into anybody. */
  private paceOf(w: SidewalkWalker, index: number, dt: number): number {
    const [dx, dz] = [Math.sin(w.headingRad), Math.cos(w.headingRad)];
    let pace = 1;
    let want = 0;
    const meet = (x: number, z: number, hx: number, hz: number, speed: number, first: boolean) => {
      const [rx, rz] = [x - w.worldX, z - w.worldZ];
      const ahead = rx * dx + rz * dz;
      const right = -rx * dz + rz * dx;
      if (ahead < 0.05 || ahead > 2.2 || Math.abs(right) > 0.62) return;
      const along = hx * dx + hz * dz;
      if (speed > 0.3 && along > 0.5) {
        // Somebody slower who goes the same way
        if (ahead < 1.2) pace = Math.min(pace, Math.max(0.2, speed / w.walkSpeed));
        return;
      }
      // Each to the right; past somebody who stands on the side with more room
      want = speed > 0.3 ? 0.55 : right > 0 ? right - 0.66 : right + 0.66;
      if (ahead < 0.62 && Math.abs(right) < 0.42) pace = first ? Math.min(pace, 0.35) : 0;
    };
    this.walkers.forEach((o, k) => {
      if (o !== w && !o.resting && o.fallTimer <= 0 && Math.abs(o.worldX - w.worldX) < 2.5 && Math.abs(o.worldZ - w.worldZ) < 2.5) meet(o.worldX, o.worldZ, Math.sin(o.headingRad), Math.cos(o.headingRad), o.moving * o.walkSpeed, index < k);
    });
    if (this.passenger?.rig.root.visible && !this.riding) meet(this.passenger.position.x, this.passenger.position.z, 0, 0, 0, false);
    for (const p of this.bystanders) meet(p.x, p.z, 0, 0, 0, false);
    const clear = (a: number) => {
      const p = w.path.poseAt(w.along + 0.4);
      const [x, z] = [p.x - p.dirZ * a, p.z + p.dirX * a];
      return this.isFree(x, z) && (w.roadTo > w.along || !this.ground?.isRoad(x, z));
    };
    if (want !== 0 && !clear(want)) want = clear(-want) ? -want : w.aside;
    if (want === 0 && w.aside !== 0 && !clear(0)) want = w.aside;
    const step = THREE.MathUtils.clamp(want - w.aside, -0.8 * dt, 0.8 * dt);
    if (step !== 0) {
      const p = w.path.poseAt(w.along);
      if (this.isFree(w.worldX - p.dirZ * step, w.worldZ + p.dirX * step)) w.aside += step;
    }
    return pace;
  }

  /** Others who stand or work on the street: police, paramedics, the driver beside the car. */
  bystanders: readonly { x: number; z: number }[] = [];
  /** The passenger sits in the taxi. */
  private riding = false;

  /** Something on wheels will be on the crossing before this person is over it. */
  private roadBusy(w: SidewalkWalker, cars: TrafficColliderBox[] | undefined): boolean {
    if (!cars) return false;
    const mid = w.path.poseAt((w.roadFrom + w.roadTo) / 2);
    const needs = (w.roadTo - w.along) / (w.walkSpeed * 1.35) + 0.6;
    return cars.some((c) => {
      if (c.speedMs < 0.8) return false;
      const [rx, rz] = [mid.x - c.x, mid.z - c.z];
      const ahead = rx * Math.sin(c.headingRad) + rz * Math.cos(c.headingRad);
      const side = Math.abs(rx * Math.cos(c.headingRad) - rz * Math.sin(c.headingRad));
      return ahead > -2 && side < (w.roadTo - w.roadFrom) / 2 + 2 && ahead - c.halfLength < c.speedMs * needs + 3;
    });
  }

  /** Jumps aside when a car is about to come over the place where somebody walks. */
  private watchCars(w: SidewalkWalker, dt: number, cars: TrafficColliderBox[] | undefined): void {
    if (w.protest > 0) w.protest -= dt;
    if (w.evade > 0) {
      w.evade -= dt;
      const step = 3 * dt;
      for (const [x, z] of [[w.evadeX, w.evadeZ], [-w.evadeZ, w.evadeX], [w.evadeZ, -w.evadeX]] as const) {
        if (!this.isFree(w.worldX + x * step * 1.5, w.worldZ + z * step * 1.5)) continue;
        w.knockOffsetX += x * step;
        w.knockOffsetZ += z * step;
        break;
      }
      return;
    }
    for (const c of cars ?? []) {
      if (c.speedMs < 1.2) continue;
      const [rx, rz] = [w.worldX - c.x, w.worldZ - c.z];
      const reach = c.halfLength + c.speedMs * 0.95 + 0.6;
      if (Math.abs(rx) > reach + 1 || Math.abs(rz) > reach + 1) continue;
      const [sin, cos] = [Math.sin(c.headingRad), Math.cos(c.headingRad)];
      const ahead = (rx * sin + rz * cos) * (c.backwards ? -1 : 1);
      const side = rx * cos - rz * sin;
      if (ahead < -c.halfLength * 0.5 || ahead > reach || Math.abs(side) > c.halfWidth + 0.35) continue;
      // Sideways out of the way, to the nearer side unless a wall is there
      const s = (Math.sign(side) || 1) * (this.isFree(w.worldX + cos * Math.sign(side || 1) * 0.8, w.worldZ - sin * Math.sign(side || 1) * 0.8) ? 1 : -1);
      [w.evadeX, w.evadeZ, w.evade] = [cos * s, -sin * s, 0.55];
      w.panicTimer = Math.max(w.panicTimer, 0.9);
      return;
    }
  }

  /** Nobody stands in a car or in somebody else. */
  private keepOut(w: SidewalkWalker, dt: number, playerPos: THREE.Vector3, cars: TrafficColliderBox[] | undefined): void {
    const shift = (dx: number, dz: number): boolean => {
      if (this.ground && !this.ground.clear(w.worldX + dx, w.worldZ + dz, 0.18)) return false;
      w.knockOffsetX += dx;
      w.knockOffsetZ += dz;
      w.worldX += dx;
      w.worldZ += dz;
      return true;
    };
    for (const c of cars ?? []) {
      const [rx, rz] = [w.worldX - c.x, w.worldZ - c.z];
      if (Math.abs(rx) > c.halfLength + 1.2 || Math.abs(rz) > c.halfLength + 1.2) continue;
      const [sin, cos] = [Math.sin(c.headingRad), Math.cos(c.headingRad)];
      const [right, ahead] = [rx * cos - rz * sin, rx * sin + rz * cos];
      const [overW, overL] = [c.halfWidth + 0.24 - Math.abs(right), c.halfLength + 0.24 - Math.abs(ahead)];
      if (overW <= 0 || overL <= 0) continue;
      const [sr, sa] = [Math.sign(right) || 1, Math.sign(ahead) || 1];
      if (c.speedMs > 2.2 && !c.isPlayer) {
        w.knockVelX = cos * sr * Math.min(7, c.speedMs * 0.55);
        w.knockVelZ = -sin * sr * Math.min(7, c.speedMs * 0.55);
        w.fallTimer = 2;
        w.panicTimer = 3.5;
        return;
      }
      // Out by the shorter way; if that is barred, by the other
      const across: [number, number] = [cos * sr * overW, -sin * sr * overW];
      const along: [number, number] = [sin * sa * overL, cos * sa * overL];
      const ways = overW < overL ? [across, along] : [along, across];
      if (!ways.some(([x, z]) => shift(x, z))) {
        // Between the car and a wall: to the nearest place with room
        search: for (let r = 0.4; r < 3; r += 0.3) for (let k = 0; k < 12; k++) {
          const [x, z] = [Math.sin((k * Math.PI) / 6) * r, Math.cos((k * Math.PI) / 6) * r];
          if (this.isFree(w.worldX + x, w.worldZ + z, 0.24) && shift(x, z)) break search;
        }
      }
      if (c.isPlayer && c.speedMs > 0.15 && w.protest <= 0) {
        w.protest = 1.4;
        if (Math.hypot(playerPos.x - w.worldX, playerPos.z - w.worldZ) < 8) this.onProtest();
      }
    }
    const apart = (x: number, z: number, share: number) => {
      const [dx, dz] = [w.worldX - x, w.worldZ - z];
      const d = Math.hypot(dx, dz);
      if (d >= 0.46 || d < 1e-4) return;
      const k = (Math.min(0.46 - d, 3 * dt) * share) / d;
      shift(dx * k, dz * k);
    };
    for (const o of this.walkers) if (o !== w && !o.resting && o.fallTimer <= 0) apart(o.worldX, o.worldZ, 0.5);
    if (this.passenger?.rig.root.visible && !this.riding) apart(this.passenger.position.x, this.passenger.position.z, 1);
    for (const p of this.bystanders) apart(p.x, p.z, 1);
  }

  private clearWalkers(): void {
    this.buildEpoch++;
    for (const w of this.walkers) {
      if (w.rig) {
        this.crowdOf?.join(w.rig, false);
        this.group.remove(w.rig.root);
        w.rig.dispose();
      }
    }
    this.walkers = [];
  }

  dispose(): void {
    this.clearWalkers();
    this.clearPassengerRig();
    this.routeArrowMesh.geometry.dispose();
    this.routeArrowMat.dispose();
  }
}
