import * as THREE from 'three';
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

export interface TrafficColliderBox {
  x: number;
  z: number;
  headingRad: number;
  halfWidth: number;
  halfLength: number;
  speedMs: number;
}

interface SidewalkWalker {
  resting: boolean;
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
}

const ROUTE_ARROW_MAX = 48;
const PASSENGER_WALK_MS = 1.7;
/** Middle of the pavement, measured from the edge of the carriageway. */
const PAVEMENT_OFFSET_M = 2.3;
const CROSS_ROAD_CHANCE = 0.2;

function pavementPath(graph: RoadGraph, edge: DirectedEdge, sideSign: number): RoadPath {
  const limit = edge.distance * 0.4;
  const start = Math.min(limit, junctionRadius(graph.nodesById.get(edge.fromNodeId)!) + 1);
  const end = Math.min(limit, junctionRadius(graph.nodesById.get(edge.toNodeId)!) + 1);
  return edge.path
    .slice(start, edge.distance - end)
    .offset((edge.segment.width / 2 + PAVEMENT_OFFSET_M) * sideSign);
}

export class PedestrianManager {
  readonly group = new THREE.Group();
  private walkers: SidewalkWalker[] = [];
  /** People above this number go indoors once they are far away. */
  maxActive = 99;
  private edges: DirectedEdge[] = [];
  private relocateSeed = 5;

  private passengerRig: HumanRig | null = null;
  private passengerState:
    | 'hidden'
    | 'waiting'
    | 'boarding'
    | 'boarding_closing'
    | 'seated'
    | 'exiting'
    | 'exiting_closing' = 'hidden';
  private passengerPos = new THREE.Vector3();
  private passengerPhase = 0;
  private passengerDoorTimer = 0;
  private passengerEpoch = 0;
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

    const count = Math.max(10, Math.round(24 * densityScale));
    for (let i = 0; i < count; i++) {
      const edge = edges[(i * 3) % edges.length];
      const sideSign = i % 2 === 0 ? 1 : -1;
      const path = pavementPath(graph, edge, sideSign);
      const along = path.length * (0.1 + ((i * 13) % 80) / 100);
      const pose = path.poseAt(along);
      const walker: SidewalkWalker = {
        rig: null,
        resting: false,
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
      };
      this.walkers.push(walker);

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

  private relocate(w: SidewalkWalker, graph: RoadGraph, playerPos: THREE.Vector3): void {
    for (let attempt = 0; attempt < 12; attempt++) {
      this.relocateSeed = (this.relocateSeed * 16807 + 13) % 2147483647;
      const edge = this.edges[this.relocateSeed % this.edges.length];
      const mid = edge.path.poseAt(edge.distance / 2);
      const d = Math.hypot(mid.x - playerPos.x, mid.z - playerPos.z);
      if (d < 136 || d > 175) continue;
      w.edge = edge;
      w.path = pavementPath(graph, edge, w.sideSign);
      w.along = w.path.length * ((this.relocateSeed % 89) / 100);
      const pose = w.path.poseAt(w.along);
      w.headingRad = Math.atan2(pose.dirX, pose.dirZ);
      w.knockOffsetX = 0;
      w.knockOffsetZ = 0;
      return;
    }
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

  syncPassengerForJob(
    job: PassengerJob | null,
    dt: number,
    playerPos: THREE.Vector3,
    playerHeadingRad: number,
    physics?: PhysicsSimulation
  ): {
    doorOpenAmount: number;
    boardingDone: boolean;
    exitingDone: boolean;
  } {
    let doorOpenAmount = 0;
    let boardingDone = false;
    let exitingDone = false;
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

    if (!job) {
      this.pickupBeacon.visible = false;
      this.dropoffBeacon.visible = false;
      this.hideRouteGuide();
      if (this.passengerRig) {
        this.passengerRig.root.visible = false;
        this.passengerRig.root.rotation.x = 0;
      }
      this.passengerState = 'hidden';
      physics?.syncPedestrianBody(passengerColliderIdx, 0, -50, 0, false);
      return { doorOpenAmount, boardingDone, exitingDone };
    }

    if (job.state === 'EN_ROUTE_PICKUP') {
      this.pickupBeacon.visible = true;
      this.pickupBeacon.position.set(job.pickupX, 0, job.pickupZ);
      this.dropoffBeacon.visible = false;

      this.ensurePassengerRig(job);
      if (this.passengerRig) {
        if (this.passengerState !== 'waiting') {
          this.passengerPos.set(job.pickupKerbX, 0, job.pickupKerbZ);
          this.passengerState = 'waiting';
          this.passengerFallTimer = 0;
          this.passengerKnockVelX = 0;
          this.passengerKnockVelZ = 0;
        }
        this.passengerRig.root.visible = true;
        this.passengerRig.root.position.copy(this.passengerPos);
        if (this.passengerFallTimer > 0) {
          const tilt = this.passengerFallTimer > 0.45 ? -Math.PI * 0.47 : -Math.PI * 0.47 * (this.passengerFallTimer / 0.45);
          this.passengerRig.root.position.y = Math.abs(tilt) * 0.12;
          this.passengerRig.root.rotation.x = tilt;
          animateHumanRig(this.passengerRig, 'idle', this.passengerPhase, dt);
          physics?.syncPedestrianBody(passengerColliderIdx, 0, -50, 0, false);
        } else {
          this.passengerRig.root.rotation.x = 0;
          this.passengerRig.root.lookAt(playerPos.x, 0, playerPos.z);
          this.passengerPhase += dt * 2.2;
          animateHumanRig(this.passengerRig, 'hailing', this.passengerPhase, dt);
          physics?.syncPedestrianBody(
            passengerColliderIdx,
            this.passengerPos.x,
            0,
            this.passengerPos.z,
            true
          );
        }
      }
    } else if (job.state === 'BOARDING') {
      physics?.syncPedestrianBody(passengerColliderIdx, 0, -50, 0, false);
      if (this.passengerRig) this.passengerRig.root.rotation.x = 0;
      this.pickupBeacon.visible = false;
      this.dropoffBeacon.visible = true;
      this.dropoffBeacon.position.set(job.dropoffX, 0, job.dropoffZ);

      this.ensurePassengerRig(job);
      if (this.passengerRig) {
        this.passengerRig.root.visible = true;
        if (this.passengerState !== 'boarding' && this.passengerState !== 'boarding_closing') {
          this.passengerState = 'boarding';
          this.passengerDoorTimer = 0;
        }

        const doorWorldX =
          playerPos.x - Math.cos(playerHeadingRad) * 1.25 - Math.sin(playerHeadingRad) * 0.4;
        const doorWorldZ =
          playerPos.z + Math.sin(playerHeadingRad) * 1.25 - Math.cos(playerHeadingRad) * 0.4;

        if (this.passengerState === 'boarding') {
          doorOpenAmount = 1;
          this.passengerDoorTimer += dt;
          if (this.passengerDoorTimer < 0.36) {
            this.passengerRig.root.position.copy(this.passengerPos);
            this.passengerRig.root.lookAt(doorWorldX, 0, doorWorldZ);
            animateHumanRig(this.passengerRig, 'idle', this.passengerPhase, dt);
          } else {
            const dx = doorWorldX - this.passengerPos.x;
            const dz = doorWorldZ - this.passengerPos.z;
            const dist = Math.hypot(dx, dz);
            if (dist > 0.38) {
              const step = Math.min(dist, PASSENGER_WALK_MS * dt);
              this.passengerPos.x += (dx / dist) * step;
              this.passengerPos.z += (dz / dist) * step;
              this.passengerRig.root.position.copy(this.passengerPos);
              this.passengerRig.root.lookAt(doorWorldX, 0, doorWorldZ);
              this.passengerPhase += step * 4.6;
              animateHumanRig(this.passengerRig, 'walking', this.passengerPhase, dt, PASSENGER_WALK_MS);
            } else {
              this.passengerState = 'boarding_closing';
              this.passengerDoorTimer = 0;
            }
          }
        } else {
          // Passenger seated inside while rear door closes cleanly
          doorOpenAmount = 0;
          const seatX =
            playerPos.x - Math.cos(playerHeadingRad) * 0.25 - Math.sin(playerHeadingRad) * 0.45;
          const seatZ =
            playerPos.z + Math.sin(playerHeadingRad) * 0.25 - Math.cos(playerHeadingRad) * 0.45;
          this.passengerRig.root.position.set(seatX, 0.22, seatZ);
          this.passengerRig.root.rotation.set(0, playerHeadingRad, 0);
          animateHumanRig(this.passengerRig, 'seated', 0, dt);
          this.passengerDoorTimer += dt;
          if (this.passengerDoorTimer >= 0.42) {
            this.passengerState = 'seated';
            boardingDone = true;
          }
        }
      } else {
        boardingDone = true;
      }
    } else if (job.state === 'EN_ROUTE_DROPOFF') {
      physics?.syncPedestrianBody(passengerColliderIdx, 0, -50, 0, false);
      this.pickupBeacon.visible = false;
      this.dropoffBeacon.visible = true;
      this.dropoffBeacon.position.set(job.dropoffX, 0, job.dropoffZ);
      if (this.passengerRig) {
        this.passengerRig.root.visible = true;
        this.passengerRig.root.rotation.x = 0;
        const seatX =
          playerPos.x - Math.cos(playerHeadingRad) * 0.25 - Math.sin(playerHeadingRad) * 0.45;
        const seatZ =
          playerPos.z + Math.sin(playerHeadingRad) * 0.25 - Math.cos(playerHeadingRad) * 0.45;
        this.passengerRig.root.position.set(seatX, 0.22, seatZ);
        this.passengerRig.root.rotation.set(0, playerHeadingRad, 0);
        animateHumanRig(this.passengerRig, 'seated', 0, dt);
      }
    } else if (job.state === 'EXITING') {
      physics?.syncPedestrianBody(passengerColliderIdx, 0, -50, 0, false);
      this.dropoffBeacon.visible = false;
      this.hideRouteGuide();
      if (this.passengerRig) {
        this.passengerRig.root.rotation.x = 0;
        if (this.passengerState !== 'exiting' && this.passengerState !== 'exiting_closing') {
          this.passengerState = 'exiting';
          this.passengerDoorTimer = 0;
          this.passengerPos.set(
            playerPos.x - Math.cos(playerHeadingRad) * 1.45 - Math.sin(playerHeadingRad) * 0.3,
            0,
            playerPos.z + Math.sin(playerHeadingRad) * 1.45 - Math.cos(playerHeadingRad) * 0.3
          );
        }
        const targetX = job.dropoffKerbX;
        const targetZ = job.dropoffKerbZ;

        if (this.passengerState === 'exiting') {
          doorOpenAmount = 1;
          this.passengerDoorTimer += dt;
          if (this.passengerDoorTimer < 0.36) {
            const seatX =
              playerPos.x - Math.cos(playerHeadingRad) * 0.25 - Math.sin(playerHeadingRad) * 0.45;
            const seatZ =
              playerPos.z + Math.sin(playerHeadingRad) * 0.25 - Math.cos(playerHeadingRad) * 0.45;
            this.passengerRig.root.position.set(seatX, 0.22, seatZ);
            this.passengerRig.root.rotation.set(0, playerHeadingRad, 0);
            animateHumanRig(this.passengerRig, 'seated', 0, dt);
          } else {
            const dx = targetX - this.passengerPos.x;
            const dz = targetZ - this.passengerPos.z;
            const dist = Math.hypot(dx, dz);
            if (dist > 0.45) {
              const step = Math.min(dist, PASSENGER_WALK_MS * dt);
              this.passengerPos.x += (dx / dist) * step;
              this.passengerPos.z += (dz / dist) * step;
              this.passengerRig.root.position.copy(this.passengerPos);
              this.passengerRig.root.lookAt(targetX, 0, targetZ);
              this.passengerPhase += step * 4.5;
              animateHumanRig(this.passengerRig, 'walking', this.passengerPhase, dt, PASSENGER_WALK_MS);
            } else {
              this.passengerState = 'exiting_closing';
              this.passengerDoorTimer = 0;
            }
          }
        } else {
          // Passenger waits calmly at curb while rear door closes
          doorOpenAmount = 0;
          this.passengerRig.root.position.copy(this.passengerPos);
          this.passengerRig.root.lookAt(playerPos.x, 0, playerPos.z);
          animateHumanRig(this.passengerRig, 'idle', this.passengerPhase, dt);
          this.passengerDoorTimer += dt;
          if (this.passengerDoorTimer >= 0.42) {
            exitingDone = true;
          }
        }
      } else {
        exitingDone = true;
      }
    }

    return { doorOpenAmount, boardingDone, exitingDone };
  }

  private ensurePassengerRig(job: PassengerJob): void {
    if (this.passengerRig) return;
    const rig = buildHumanRig(job.passengerSeed, this.textures);
    if (rig) {
      this.passengerRig = rig;
      this.group.add(rig.root);
      return;
    }
    const epoch = ++this.passengerEpoch;
    void loadAndBuildHumanRig(job.passengerSeed, this.textures).then((loaded) => {
      if (this.passengerEpoch !== epoch || this.passengerRig) {
        loaded.dispose();
        return;
      }
      this.passengerRig = loaded;
      this.group.add(loaded.root);
    });
  }

  clearPassengerRig(): void {
    this.passengerEpoch++;
    if (this.passengerRig) {
      this.group.remove(this.passengerRig.root);
      this.passengerRig.dispose();
      this.passengerRig = null;
    }
    this.passengerState = 'hidden';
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
      if (this.passengerState !== 'waiting' || this.passengerHitCooldown > 0) return null;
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

  /** Keep the injured pedestrian lying down until the ambulance arrives to rescue them. */
  holdInjuredPedestrian(pedestrianIndex: number): void {
    if (pedestrianIndex === this.walkers.length) {
      this.passengerFallTimer = Math.max(this.passengerFallTimer, 22);
      this.passengerHitCooldown = Math.max(this.passengerHitCooldown, 22);
      return;
    }
    const w = this.walkers[pedestrianIndex];
    if (!w) return;
    w.fallTimer = Math.max(w.fallTimer, 22);
    w.hitCooldown = Math.max(w.hitCooldown, 22);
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
      this.passengerState === 'waiting' &&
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
    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      if (w.resting && i < this.maxActive) {
        w.resting = false;
        this.relocate(w, graph, playerPos);
      } else if (!w.resting && i >= this.maxActive && w.fallTimer <= 0 && Math.hypot(playerPos.x - w.worldX, playerPos.z - w.worldZ) > 80) {
        w.resting = true;
        w.worldX = w.worldZ = 1e5;
        if (w.rig) w.rig.root.visible = false;
        physics?.syncPedestrianBody(i, 0, 0, 0, false);
      }
      if (w.resting) continue;
      if (w.hitCooldown > 0) w.hitCooldown -= dt;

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

        const speedMult = w.panicTimer > 0 ? 2.1 : 1.0;
        const travel = w.walkSpeed * speedMult * dt;
        w.along += travel;
        if (w.along >= w.path.length) this.walkOnto(w, graph);
        if (distToPlayer > 190) this.relocate(w, graph, playerPos);
        w.gaitPhase += travel * 3.4;
      }

      const pose = w.path.poseAt(w.along);
      let turn = Math.atan2(pose.dirX, pose.dirZ) - w.headingRad;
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
        w.rig.root.visible = distToPlayer < 135;
        w.rig.setDistance(distToPlayer);
        if (w.fallTimer > 0) {
          const tilt = w.fallTimer > 0.45 ? -Math.PI * 0.47 : -Math.PI * 0.47 * (w.fallTimer / 0.45);
          w.rig.root.position.set(w.worldX, 0.16 + Math.abs(tilt) * 0.12, w.worldZ);
          w.rig.root.rotation.set(tilt, w.headingRad, 0);
        } else {
          w.rig.root.position.set(w.worldX, 0.16, w.worldZ);
          w.rig.root.rotation.set(0, w.headingRad, 0);
        }

        if (w.rig.root.visible && distToPlayer < 75) {
          // Further away every second or third frame is enough
          const every = distToPlayer < 25 || w.fallTimer > 0 ? 1 : distToPlayer < 45 ? 2 : 3;
          const shouldTick = (this.animFrameTick + i) % every === 0;
          if (shouldTick) {
            const animState: HumanAnimState =
              w.fallTimer > 0 ? 'idle' : w.panicTimer > 0 ? 'running' : 'walking';
            const animDt = dt * every;
            const speed = w.walkSpeed * (w.panicTimer > 0 ? 2.1 : 1);
            animateHumanRig(w.rig, animState, w.gaitPhase, animDt, w.fallTimer > 0 ? 0 : speed);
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
