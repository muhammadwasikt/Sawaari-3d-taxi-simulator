import * as THREE from 'three';
import {
  animateHumanRig,
  buildHumanRig,
  loadAndBuildHumanRig,
  type HumanAnimState,
  type HumanRig,
} from '../3d/humanBuilder';
import type { TextureBundle } from '../3d/textures';
import { sampleRouteGuidancePoints, type RoadGraph } from '../game/navigation';
import type { CityDefinition, PassengerJob, RoadNode, RoadSegment } from '../types';

interface SidewalkWalker {
  rig: HumanRig | null;
  fromNode: RoadNode;
  toNode: RoadNode;
  segment: RoadSegment;
  sideSign: number;
  progress: number;
  segLen: number;
  walkSpeed: number;
  gaitPhase: number;
  panicTimer: number;
}

const ROUTE_ARROW_MAX = 48;

export class PedestrianManager {
  readonly group = new THREE.Group();
  private walkers: SidewalkWalker[] = [];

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

  private pickupBeacon: THREE.Group;
  private dropoffBeacon: THREE.Group;
  private routeArrowMesh: THREE.InstancedMesh;
  private routeArrowMat: THREE.MeshBasicMaterial;
  private routePulseTime = 0;

  private textures!: TextureBundle;
  private city!: CityDefinition;
  private buildEpoch = 0;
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
    densityScale: number
  ): void {
    this.clearWalkers();
    this.city = city;
    this.textures = textures;
    const epoch = ++this.buildEpoch;

    const edges: { from: RoadNode; to: RoadNode; segment: RoadSegment }[] = [];
    for (const [fromId, list] of graph.adjacency.entries()) {
      const fromNode = graph.nodesById.get(fromId)!;
      for (const e of list) {
        const toNode = graph.nodesById.get(e.toNodeId)!;
        edges.push({ from: fromNode, to: toNode, segment: e.segment });
      }
    }
    if (edges.length === 0) return;

    const count = Math.max(10, Math.round(24 * densityScale));
    for (let i = 0; i < count; i++) {
      const edge = edges[(i * 3) % edges.length];
      const outfit = city.pedestrianOutfitColors[i % city.pedestrianOutfitColors.length];
      const rig = buildHumanRig(i + 10, outfit, textures);
      if (rig) {
        this.group.add(rig.root);
      }

      const dx = edge.to.x - edge.from.x;
      const dz = edge.to.z - edge.from.z;
      const segLen = Math.hypot(dx, dz) || 1;
      const walker: SidewalkWalker = {
        rig,
        fromNode: edge.from,
        toNode: edge.to,
        segment: edge.segment,
        sideSign: i % 2 === 0 ? 1 : -1,
        progress: 0.15 + ((i * 13) % 70) / 100,
        segLen,
        walkSpeed: 1.35 + ((i * 7) % 5) * 0.12,
        gaitPhase: i * 0.9,
        panicTimer: 0,
      };
      this.walkers.push(walker);

      if (!rig) {
        void loadAndBuildHumanRig(i + 10, outfit, textures).then((loaded) => {
          if (this.buildEpoch !== epoch) {
            loaded.dispose();
            return;
          }
          walker.rig = loaded;
          this.group.add(loaded.root);
        });
      }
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
    playerHeadingRad: number
  ): {
    doorOpenAmount: number;
    boardingDone: boolean;
    exitingDone: boolean;
  } {
    let doorOpenAmount = 0;
    let boardingDone = false;
    let exitingDone = false;

    this.pickupBeacon.rotation.y += dt * 1.4;
    this.dropoffBeacon.rotation.y += dt * 1.4;

    if (!job) {
      this.pickupBeacon.visible = false;
      this.dropoffBeacon.visible = false;
      this.hideRouteGuide();
      if (this.passengerRig) {
        this.passengerRig.root.visible = false;
      }
      this.passengerState = 'hidden';
      return { doorOpenAmount, boardingDone, exitingDone };
    }

    if (job.state === 'EN_ROUTE_PICKUP') {
      this.pickupBeacon.visible = true;
      this.pickupBeacon.position.set(job.pickupX, 0, job.pickupZ);
      this.dropoffBeacon.visible = false;

      this.ensurePassengerRig(job);
      if (this.passengerRig) {
        if (this.passengerState !== 'waiting') {
          this.passengerPos.set(job.pickupX + 2.2, 0, job.pickupZ + 2.2);
          this.passengerState = 'waiting';
        }
        this.passengerRig.root.visible = true;
        this.passengerRig.root.position.copy(this.passengerPos);
        this.passengerRig.root.lookAt(playerPos.x, 0, playerPos.z);
        this.passengerPhase += dt * 2.2;
        animateHumanRig(this.passengerRig, 'hailing', this.passengerPhase, dt);
      }
    } else if (job.state === 'BOARDING') {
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
              const step = Math.min(dist, 2.3 * dt);
              this.passengerPos.x += (dx / dist) * step;
              this.passengerPos.z += (dz / dist) * step;
              this.passengerRig.root.position.copy(this.passengerPos);
              this.passengerRig.root.lookAt(doorWorldX, 0, doorWorldZ);
              this.passengerPhase += step * 4.6;
              animateHumanRig(this.passengerRig, 'walking', this.passengerPhase, dt);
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
      this.pickupBeacon.visible = false;
      this.dropoffBeacon.visible = true;
      this.dropoffBeacon.position.set(job.dropoffX, 0, job.dropoffZ);
      if (this.passengerRig) {
        this.passengerRig.root.visible = true;
        const seatX =
          playerPos.x - Math.cos(playerHeadingRad) * 0.25 - Math.sin(playerHeadingRad) * 0.45;
        const seatZ =
          playerPos.z + Math.sin(playerHeadingRad) * 0.25 - Math.cos(playerHeadingRad) * 0.45;
        this.passengerRig.root.position.set(seatX, 0.22, seatZ);
        this.passengerRig.root.rotation.set(0, playerHeadingRad, 0);
        animateHumanRig(this.passengerRig, 'seated', 0, dt);
      }
    } else if (job.state === 'EXITING') {
      this.dropoffBeacon.visible = false;
      this.hideRouteGuide();
      if (this.passengerRig) {
        if (this.passengerState !== 'exiting' && this.passengerState !== 'exiting_closing') {
          this.passengerState = 'exiting';
          this.passengerDoorTimer = 0;
          this.passengerPos.set(
            playerPos.x - Math.cos(playerHeadingRad) * 1.45 - Math.sin(playerHeadingRad) * 0.3,
            0,
            playerPos.z + Math.sin(playerHeadingRad) * 1.45 - Math.cos(playerHeadingRad) * 0.3
          );
        }
        const targetX = job.dropoffX + 2.5;
        const targetZ = job.dropoffZ + 2.5;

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
              const step = Math.min(dist, 2.5 * dt);
              this.passengerPos.x += (dx / dist) * step;
              this.passengerPos.z += (dz / dist) * step;
              this.passengerRig.root.position.copy(this.passengerPos);
              this.passengerRig.root.lookAt(targetX, 0, targetZ);
              this.passengerPhase += step * 4.5;
              animateHumanRig(this.passengerRig, 'walking', this.passengerPhase, dt);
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
    const outfit =
      this.city.pedestrianOutfitColors[job.passengerSeed % this.city.pedestrianOutfitColors.length];
    const rig = buildHumanRig(job.passengerSeed, outfit, this.textures);
    if (rig) {
      this.passengerRig = rig;
      this.group.add(rig.root);
      return;
    }
    const epoch = ++this.passengerEpoch;
    void loadAndBuildHumanRig(job.passengerSeed, outfit, this.textures).then((loaded) => {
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
  }

  updateSidewalkWalkers(
    dt: number,
    graph: RoadGraph,
    playerPos: THREE.Vector3,
    playerSpeedKmh: number
  ): void {
    for (const w of this.walkers) {
      const dx = w.toNode.x - w.fromNode.x;
      const dz = w.toNode.z - w.fromNode.z;
      const nx = dx / w.segLen;
      const nz = dz / w.segLen;
      const px = -nz;
      const pz = nx;
      const sidewalkDist = w.segment.width / 2 + 2.3;

      const wx = w.fromNode.x + dx * w.progress + px * sidewalkDist * w.sideSign;
      const wz = w.fromNode.z + dz * w.progress + pz * sidewalkDist * w.sideSign;

      const distToPlayer = Math.hypot(playerPos.x - wx, playerPos.z - wz);
      if (distToPlayer < 6.5 && playerSpeedKmh > 25) {
        w.panicTimer = 1.6;
      } else if (w.panicTimer > 0) {
        w.panicTimer -= dt;
      }

      const speedMult = w.panicTimer > 0 ? 2.1 : 1.0;
      const travel = w.walkSpeed * speedMult * dt;
      w.progress += travel / w.segLen;

      if (w.progress >= 0.92) {
        w.progress = 0.08;
        const outgoing = graph.adjacency.get(w.toNode.id) ?? [];
        if (outgoing.length > 0) {
          const next = outgoing[Math.floor(w.gaitPhase * 10) % outgoing.length];
          w.fromNode = w.toNode;
          w.toNode = graph.nodesById.get(next.toNodeId)!;
          w.segment = next.segment;
          w.segLen = next.distance || 1;
        }
      }

      w.gaitPhase += travel * 3.4;

      if (w.rig) {
        w.rig.root.visible = distToPlayer < 160;
        w.rig.root.position.set(wx, 0.16, wz);
        w.rig.root.rotation.y = Math.atan2(dx, dz);

        if (w.rig.root.visible) {
          const animState: HumanAnimState = w.panicTimer > 0 ? 'running' : 'walking';
          animateHumanRig(w.rig, animState, w.gaitPhase, dt);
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
