import { assetLoader } from '../3d/assetLoader';
import * as THREE from 'three';
import { Actor } from '../3d/actor';
import type { CarFrame } from './scenes/carFrame';
import type { Patient } from './scenes/rescue';
import { AlightingScene, BoardingScene } from './scenes/rideScenes';
import { skipWhenHidden } from '../3d/skipHidden';
import {
  animateHumanRig,
  buildHumanRig,
  loadAndBuildHumanRig,
  type HumanAnimState,
  type HumanRig,
} from '../3d/humanBuilder';
import type { TextureBundle } from '../3d/textures';
import { sampleRouteGuidancePoints, type DirectedEdge, type RoadGraph } from '../game/navigation';
import { junctionRadius, RoadPath } from '../game/roadPath';
import type { PhysicsSimulation } from '../physics/vehiclePhysics';
import type { CityDefinition, PassengerJob } from '../types';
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
}

interface SidewalkWalker {
  /** Lets a car pass before stepping into the road. */
  waits: boolean;
  /** Seconds of waiting; nobody stands at the kerb for ever. */
  waitedSec: number;
  resting: boolean;
  /** On a stretcher. */
  carried: Patient | null;
  rig: HumanRig | null;
  edge: DirectedEdge;
  sideSign: number;
  /** Pavement line being walked, including the corner that leads onto it. */
  path: RoadPath;
  along: number;
  headingRad: number;
  walkSpeed: number;
  gaitPhase: number;
  panicTimer: number;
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
}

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

export class PedestrianManager {
  readonly group = new THREE.Group();
  private walkers: SidewalkWalker[] = [];
  /** Share of the usual people; weaker devices and automatic quality take some away. */
  crowd = 1;
  /** On weak devices people count as further away than they are: the simpler body and fewer poses. */
  haste = 1;
  /** Where the player is and what he sees. Set before every update. */
  view: View | null = null;
  private spots: PavementSpot[] = [];
  private dice = new Dice(5);
  private flowTimer = 0;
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

  private pickupBeacon: THREE.Group;
  private dropoffBeacon: THREE.Group;
  private routeArrowMesh: THREE.InstancedMesh;
  private routeArrowMat: THREE.MeshBasicMaterial;
  private routePulseTime = 0;

  private textures!: TextureBundle;
  private city!: CityDefinition;
  private buildEpoch = 0;
  private animFrameTick = 0;
  private _dummy = new THREE.Object3D();

  constructor() {
    this.pickupBeacon = this.createBeaconMesh(0x22c55e);
    this.dropoffBeacon = this.createBeaconMesh(0xf59e0b);
    this.pickupBeacon.visible = false;
    this.dropoffBeacon.visible = false;
    this.group.add(this.pickupBeacon, this.dropoffBeacon);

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
        waits: false,
        waitedSec: 0,
      };
      this.walkers.push(walker);
      this.place(walker, graph, true);

    }
    void this.attachRigs(textures, prepare, epoch);

    // Reserve one extra collider slot for the active waiting passenger
    physics?.registerPedestrianColliders(count + 1);
  }

  private async attachRigs(
    textures: TextureBundle,
    prepare: (root: THREE.Object3D) => Promise<unknown>,
    epoch: number
  ): Promise<void> {
    for (const [i, walker] of [...this.walkers].entries()) {
      const rig = buildHumanRig(i, textures) ?? (await loadAndBuildHumanRig(i, textures));
      if (this.buildEpoch === epoch) await prepare(rig.root);
      if (this.buildEpoch !== epoch) {
        rig.dispose();
        return;
      }
      walker.rig = rig;
      rig.root.visible = false;
      skipWhenHidden(rig.root);
      this.group.add(rig.root);
    }
  }

  /** Hides those further away than `metres` for a small picture, and returns them. */
  hideBeyond(metres: number, x: number, z: number): THREE.Object3D[] {
    const out = this.walkers.flatMap((w) => (w.rig?.root.visible && Math.hypot(w.worldX - x, w.worldZ - z) > metres ? [w.rig.root] : []));
    for (const o of out) o.visible = false;
    return out;
  }

  getWalkers(): readonly SidewalkWalker[] {
    return this.walkers;
  }

  /** Continue round the corner, or sometimes across the road, onto the next pavement. */
  private walkOnto(w: SidewalkWalker, graph: RoadGraph): void {
    const here = w.path.poseAt(w.path.length);
    const options: { edge: DirectedEdge; sideSign: number; path: RoadPath; gap: number }[] = [];
    for (const edge of graph.adjacency.get(w.edge.toNodeId) ?? []) {
      for (const sideSign of [1, -1]) {
        const path = pavementPath(graph, edge, sideSign);
        const start = path.poseAt(0);
        const gap = Math.hypot(start.x - here.x, start.z - here.z);
        // Turning straight back along the same pavement looks odd unless there is no other way
        const back = edge.segment === w.edge.segment ? 60 : 0;
        options.push({ edge, sideSign, path, gap: gap + back });
      }
    }
    if (options.length === 0) return;
    options.sort((a, b) => a.gap - b.gap);
    const crossing = (w.gaitPhase * 0.37) % 1 < CROSS_ROAD_CHANCE;
    const next = options[crossing ? Math.min(1, options.length - 1) : 0];
    w.edge = next.edge;
    w.sideSign = next.sideSign;
    w.path = new RoadPath([here.x, here.z, ...next.path.points]);
    w.along = 0;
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
    w.edge = spot.edge;
    w.sideSign = spot.sideSign;
    w.path = pavementPath(graph, spot.edge, spot.sideSign);
    w.along = spot.along;
    w.headingRad = Math.atan2(spot.dirX, spot.dirZ);
    w.worldX = spot.x;
    w.worldZ = spot.z;
    w.knockOffsetX = w.knockOffsetZ = 0;
    w.knockVelX = w.knockVelZ = 0;
    w.panicTimer = 0;
    w.placedSec = 0;
    w.hidden = !anywhere;
    return true;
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
    }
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
    if (idle && !view.seen(idle.worldX, idle.worldZ, DRAW_RANGE_M)) this.place(idle, graph);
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
      // A new ride does not take the last passenger off the pavement
      if (this.passengerFor !== job.id && this.alighting && !this.alighting.update(dt)) return result;
      if (this.passengerFor !== job.id) {
        this.passengerFor = job.id;
        this.dropScenes();
        this.passengerPos.set(job.pickupKerbX, 0, job.pickupKerbZ);
        this.passengerFallTimer = 0;
        this.passengerKnockVelX = this.passengerKnockVelZ = 0;
        actor.place(job.pickupKerbX, floor(job.pickupKerbX, job.pickupKerbZ), job.pickupKerbZ, Math.atan2(playerPos.x - job.pickupKerbX, playerPos.z - job.pickupKerbZ));
        actor.tilt.identity();
      }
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
      this.boarding ??= new BoardingScene(car, actor, floor);
      result.boardingDone = this.boarding.update(dt);
      if (result.boardingDone) this.boarding = null;
    } else if (job.state === 'EN_ROUTE_DROPOFF') {
      if (this.boarding) {
        this.boarding.skip();
        this.boarding = null;
      }
      this.ridePassenger(actor, car, dt, stage);
    } else if (job.state === 'EXITING') {
      result.busy = true;
      if (!this.alighting) {
        this.alighting = new AlightingScene(car, actor, stage.driver, floor, job.satisfaction >= 60, this.wayFrom(job, playerPos), () => {});
        this.group.add(this.alighting.note);
      }
      this.alighting.update(dt);
      result.exitingDone = this.alighting.paid;
    }
    return result;
  }

  /** Sits, gives way to braking and turning, looks about, and holds on when it gets rough. */
  private ridePassenger(actor: Actor, car: CarFrame, dt: number, stage: PassengerStage): void {
    this.rideTime += dt;
    const push = THREE.MathUtils.clamp(-stage.accel * 0.035, -0.12, 0.3);
    const rough = Math.max(Math.abs(stage.accel) / 5.5, Math.abs(stage.sideAccel) / 4.5, stage.bumped ? 2 : 0);
    if (rough > 1) this.holdOn = 1.6;
    this.holdOn = Math.max(0, this.holdOn - dt);
    actor.play({ sit: 1 }).bend(push);
    car.seat(actor, car.rearSeat);
    // Lean against the turn
    actor.tilt.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.clamp(stage.sideAccel * 0.018, -0.1, 0.1)));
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

  /** To the pavement and on along it. */
  private wayFrom(job: PassengerJob, taxi: THREE.Vector3): { x: number; z: number }[] {
    const [kx, kz] = [job.dropoffKerbX, job.dropoffKerbZ];
    const out = Math.atan2(kx - taxi.x, kz - taxi.z);
    // Along the street, away from the car's nose
    const along = job.dropoffHeadingRad + Math.PI;
    return [
      { x: kx + Math.sin(out) * 0.4, z: kz + Math.cos(out) * 0.4 },
      { x: kx + Math.sin(along) * 14, z: kz + Math.cos(along) * 14 },
    ];
  }

  /** Ends the running scene at once, with everything it stands for done. */
  /** Easy boarding: no payment at the window, but the passenger is still seen leaving. */
  letOut(job: PassengerJob, playerPos: THREE.Vector3, stage: PassengerStage): void {
    if (!this.passenger || !stage.car) return;
    this.dropScenes();
    this.passenger.rig.root.visible = true;
    this.alighting = new AlightingScene(stage.car, this.passenger, stage.driver, stage.floor, true, this.wayFrom(job, playerPos), () => {});
    this.group.add(this.alighting.note);
    this.alighting.skip();
  }

  skipScene(): void {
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
      this.passengerPos.x += dx * 1.4;
      this.passengerPos.z += dz * 1.4;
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
    w.knockOffsetX += dx * 1.4;
    w.knockOffsetZ += dz * 1.4;
    w.knockVelX = dx * pushSpeed;
    w.knockVelZ = dz * pushSpeed;
    w.fallTimer = 2.5;
    w.panicTimer = 4.5;
    w.hitCooldown = 2.2;
    physics?.syncPedestrianBody(pedestrianIndex, 0, -50, 0, false);
    return new THREE.Vector3(w.worldX + w.knockOffsetX, 0.7, w.worldZ + w.knockOffsetZ);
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
    const w = this.walkers[index];
    if (w) w.carried = patient;
  }

  /** The waiting passenger is only shaken and still wants the ride. */
  staysHere(index: number): boolean {
    return index === this.walkers.length;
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
    w.knockOffsetX = 0;
    w.knockOffsetZ = 0;
    w.knockVelX = 0;
    w.knockVelZ = 0;
    if (graph) {
      w.along = w.path.length;
      this.walkOnto(w, graph);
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
      const localRight = rx * cos - rz * sin;
      const localFwd = rx * sin + rz * cos;
      return Math.abs(localRight) < halfWidth + 0.36 && Math.abs(localFwd) < halfLength + 0.36;
    };

    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      if (w.hitCooldown > 0 || w.fallTimer > 0) continue;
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
    this.flow(dt, graph);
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

      let watching = false;
      if (w.fallTimer > 0) {
        w.fallTimer = Math.max(0, w.fallTimer - dt);
        w.knockOffsetX += w.knockVelX * dt;
        w.knockOffsetZ += w.knockVelZ * dt;
        const drag = Math.exp(-4.2 * dt);
        w.knockVelX *= drag;
        w.knockVelZ *= drag;
      } else {
        // Recover knocked offset smoothly back onto sidewalk
        const rec = 1 - Math.exp(-1.5 * dt);
        w.knockOffsetX *= 1 - rec;
        w.knockOffsetZ *= 1 - rec;

        const base = w.path.poseAt(w.along);
        const baseX = base.x;
        const baseZ = base.z;

        const distToPlayer = Math.hypot(playerPos.x - (baseX + w.knockOffsetX), playerPos.z - (baseZ + w.knockOffsetZ));
        if (distToPlayer < 6.5 && playerSpeedKmh > 25) {
          w.panicTimer = Math.max(w.panicTimer, 1.6);
        } else if (w.panicTimer > 0) {
          w.panicTimer -= dt;
        }

        const seen = this.attention;
        watching = Boolean(seen && w.panicTimer <= 0 && Math.hypot(seen.x - w.worldX, seen.z - w.worldZ) < 14);
        w.waits = !watching && w.panicTimer <= 0 && w.waitedSec < 6 && this.carComes(w, trafficColliders);
        w.waitedSec = w.waits ? w.waitedSec + dt : w.waitedSec >= 6 && w.waitedSec < 10 ? w.waitedSec + dt : 0;
        const speedMult = watching || w.waits ? 0 : w.panicTimer > 0 ? 2.1 : 1.0;
        const travel = w.walkSpeed * speedMult * dt;
        w.along += travel;
        if (w.along >= w.path.length) this.walkOnto(w, graph);
        w.gaitPhase += travel * 3.4;
      }

      const pose = w.path.poseAt(w.along);
      let turn = (watching ? Math.atan2(this.attention!.x - w.worldX, this.attention!.z - w.worldZ) : w.fallTimer > 0 ? w.headingRad : Math.atan2(pose.dirX, pose.dirZ)) - w.headingRad;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      w.headingRad += turn * Math.min(1, dt * 6);
      w.worldX = pose.x + w.knockOffsetX;
      w.worldZ = pose.z + w.knockOffsetZ;

      // Keep pedestrians solidly outside traffic vehicle footprints (no walking through cars)
      if (trafficColliders && trafficColliders.length > 0) {
        for (let t = 0; t < trafficColliders.length; t++) {
          const tc = trafficColliders[t];
          const rx = w.worldX - tc.x;
          const rz = w.worldZ - tc.z;
          if (Math.abs(rx) > tc.halfLength + 1.5 || Math.abs(rz) > tc.halfLength + 1.5) continue;
          const cos = Math.cos(tc.headingRad);
          const sin = Math.sin(tc.headingRad);
          const localRight = rx * cos - rz * sin;
          const localFwd = rx * sin + rz * cos;
          const limW = tc.halfWidth + 0.42;
          const limL = tc.halfLength + 0.42;
          if (Math.abs(localRight) < limW && Math.abs(localFwd) < limL) {
            const pushSide = localRight >= 0 ? 1 : -1;
            const pushDist = limW - Math.abs(localRight) + 0.25;
            const offX = cos * pushSide * pushDist;
            const offZ = -sin * pushSide * pushDist;
            w.knockOffsetX += offX;
            w.knockOffsetZ += offZ;
            w.worldX += offX;
            w.worldZ += offZ;
            if (tc.speedMs > 2.2 && w.fallTimer <= 0) {
              w.knockVelX = cos * pushSide * Math.min(7, tc.speedMs * 0.55);
              w.knockVelZ = -sin * pushSide * Math.min(7, tc.speedMs * 0.55);
              w.fallTimer = 2.0;
              w.panicTimer = 3.5;
            }
          }
        }
      }

      const distToPlayer = Math.hypot(playerPos.x - w.worldX, playerPos.z - w.worldZ);
      physics?.syncPedestrianBody(i, w.worldX, 0.16, w.worldZ, w.fallTimer <= 0 && distToPlayer < 95);

      if (w.rig) {
        w.rig.root.visible = distToPlayer < DRAW_RANGE_M;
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
          w.rig.root.position.set(w.worldX, 0.16, w.worldZ);
          w.rig.root.rotation.set(0, w.headingRad, 0);
        }

        if (w.rig.root.visible && distToPlayer < 75) {
          // Further away every second or third frame is enough
          const far = distToPlayer * this.haste;
          const every = far < 25 || w.fallTimer > 0 ? 1 : far < 45 ? 2 : far < 90 ? 3 : 4;
          const shouldTick = (this.animFrameTick + i) % every === 0;
          if (shouldTick) {
            const animState: HumanAnimState =
              w.fallTimer > 0.5 ? 'lying' : w.fallTimer > 0 || watching || w.waits ? 'idle' : w.panicTimer > 0 ? 'running' : 'walking';
            const animDt = dt * every;
            const speed = w.walkSpeed * (w.panicTimer > 0 ? 2.1 : 1);
            animateHumanRig(w.rig, animState, w.gaitPhase, animDt, w.fallTimer > 0 || watching || w.waits ? 0 : speed);
          }
        }
      }
    }
  }

  private clearWalkers(): void {
    this.buildEpoch++;
    for (const w of this.walkers) {
      if (w.rig) {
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
