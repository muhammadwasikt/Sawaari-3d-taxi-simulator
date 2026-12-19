import * as THREE from 'three';
import { assetLoader } from '../3d/assetLoader';
import type { TextureBundle } from '../3d/textures';
import {
  applyVehicleDamageVisuals,
  buildVehicleModelFromCached,
  loadAndBuildVehicleModel,
  updateVehicleLights,
  type VehicleModelInstance,
} from '../3d/vehicleBuilder';
import type { TrafficLightVisual } from '../3d/worldBuilder';
import { PRISTINE_DAMAGE, TRAFFIC_VEHICLE_SPECS } from '../constants';
import { computeLaneCenterOffset, type RoadGraph } from '../game/navigation';
import type { PhysicsSimulation } from '../physics/vehiclePhysics';
import type { CityDefinition, DamageState, RoadNode, RoadSegment, VehicleSpec } from '../types';

interface TrafficAgent {
  index: number;
  model: VehicleModelInstance | null;
  spec: VehicleSpec;
  paintHex: string;
  plateText: string;
  isTaxi: boolean;
  fromNode: RoadNode;
  toNode: RoadNode;
  segment: RoadSegment;
  progress: number;
  segLength: number;
  speedMs: number;
  targetSpeedMs: number;
  x: number;
  z: number;
  headingRad: number;
  leanRad: number;
  braking: boolean;
  damagedTimer: number;
  damage: DamageState;
  wheelSpin: number;
  speedProfileFactor: number;
  followDistM: number;
}

const TRAFFIC_COLORS = [
  '#3b82f6',
  '#ef4444',
  '#64748b',
  '#e2e8f0',
  '#10b981',
  '#475569',
  '#8b5cf6',
  '#f59e0b',
];

const FIXED_PAINT_CLASSES = new Set<VehicleSpec['vehicleClass']>([
  'police_sedan',
  'ambulance',
  'firetruck',
  'garbage_truck',
  'taxi_modern',
  'tuk_tuk',
  'scooter',
]);

function getCategoryBehavior(spec: VehicleSpec): {
  speedFactor: number;
  followDist: number;
} {
  switch (spec.vehicleClass) {
    case 'bus':
    case 'firetruck':
    case 'garbage_truck':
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
  private lightPhaseTimer = 0;
  private nsGreen = true;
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
    isSoftwareGl: boolean
  ): void {
    this.dispose();
    const epoch = ++this.buildEpoch;
    const targetCount = Math.max(12, Math.round(20 * densityScale));

    const edges: { from: RoadNode; to: RoadNode; segment: RoadSegment }[] = [];
    for (const [fromId, list] of graph.adjacency.entries()) {
      const fromNode = graph.nodesById.get(fromId)!;
      for (const e of list) {
        const toNode = graph.nodesById.get(e.toNodeId)!;
        edges.push({ from: fromNode, to: toNode, segment: e.segment });
      }
    }
    if (edges.length === 0) return;

    const colliderSpecs: { width: number; height: number; length: number }[] = [];

    for (let i = 0; i < targetCount; i++) {
      const spec = TRAFFIC_VEHICLE_SPECS[i % TRAFFIC_VEHICLE_SPECS.length];
      const isTaxi = spec.vehicleClass === 'taxi_modern';
      const paintHex = isTaxi
        ? '#f59e0b'
        : FIXED_PAINT_CLASSES.has(spec.vehicleClass)
          ? spec.defaultPaintHex
          : TRAFFIC_COLORS[(i * 3) % TRAFFIC_COLORS.length];
      const plateText = `${city.taxiPlatePrefix}-${100 + i * 7}`;

      const edge = edges[(i * 5) % edges.length];
      const progress = 0.2 + ((i * 19) % 60) / 100;
      const dx = edge.to.x - edge.from.x;
      const dz = edge.to.z - edge.from.z;
      const segLength = Math.hypot(dx, dz) || 1;
      const { offsetX, offsetZ } = computeLaneCenterOffset(
        dx,
        dz,
        edge.segment.width,
        city.drivingSide,
        edge.segment.oneWay
      );
      const x = edge.from.x + dx * progress + offsetX;
      const z = edge.from.z + dz * progress + offsetZ;
      const headingRad = Math.atan2(dx, dz);

      const behavior = getCategoryBehavior(spec);
      const model = buildVehicleModelFromCached(spec, {
        paintHex,
        isTaxi,
        plateText,
        textures,
        isSoftwareGl,
      });

      if (model) {
        model.root.position.set(x, 0, z);
        model.root.rotation.y = headingRad;
        this.group.add(model.root);
      }

      colliderSpecs.push({
        width: spec.chassisWidth,
        height: spec.chassisHeight,
        length: spec.chassisLength,
      });

      const agent: TrafficAgent = {
        index: i,
        model,
        spec,
        paintHex,
        plateText,
        isTaxi,
        fromNode: edge.from,
        toNode: edge.to,
        segment: edge.segment,
        progress,
        segLength,
        speedMs: 7.0,
        targetSpeedMs: (edge.segment.speedLimitKmh / 3.6) * behavior.speedFactor,
        x,
        z,
        headingRad,
        leanRad: 0,
        braking: false,
        damagedTimer: 0,
        damage: { ...PRISTINE_DAMAGE },
        wheelSpin: 0,
        speedProfileFactor: behavior.speedFactor,
        followDistM: behavior.followDist,
      };
      this.agents.push(agent);

      // Lazily attach remaining GLB models once cached promise resolves
      if (!model) {
        void loadAndBuildVehicleModel(spec, {
          paintHex,
          isTaxi,
          plateText,
          textures,
          isSoftwareGl,
        }).then((loadedModel) => {
          if (this.buildEpoch !== epoch) {
            loadedModel.dispose();
            return;
          }
          agent.model = loadedModel;
          loadedModel.root.position.set(agent.x, 0, agent.z);
          loadedModel.root.rotation.y = agent.headingRad;
          applyVehicleDamageVisuals(loadedModel, agent.damage, agent.spec);
          this.group.add(loadedModel.root);
        });
      }
    }

    // Warm remaining fleet classes in background
    void assetLoader.preloadTrafficFleet();

    physics.registerTrafficColliders(colliderSpecs);
    for (const a of this.agents) {
      physics.syncTrafficBody(a.index, a.x, 0, a.z, a.headingRad);
    }
  }

  handleTrafficCollision(index: number, impactSpeed: number): void {
    const agent = this.agents[index];
    if (!agent) return;
    agent.damagedTimer = 4.5;
    agent.speedMs = 0;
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
    city: CityDefinition,
    graph: RoadGraph,
    physics: PhysicsSimulation,
    trafficLights: TrafficLightVisual[],
    playerPos: THREE.Vector3,
    headlightsOn: boolean
  ): void {
    this.lightPhaseTimer += dt;
    if (this.lightPhaseTimer > 9.0) {
      this.lightPhaseTimer = 0;
      this.nsGreen = !this.nsGreen;
    }

    for (const tl of trafficLights) {
      tl.nsGreenMat.color.setHex(this.nsGreen ? 0x22c55e : 0x14331d);
      tl.nsRedMat.color.setHex(this.nsGreen ? 0x3f1515 : 0xef4444);
      tl.ewGreenMat.color.setHex(!this.nsGreen ? 0x22c55e : 0x14331d);
      tl.ewRedMat.color.setHex(!this.nsGreen ? 0x3f1515 : 0xef4444);
    }

    const blinkPhase = Math.floor(performance.now() / 380) % 2 === 0;

    for (const a of this.agents) {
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

      let desiredSpeed = a.targetSpeedMs;
      let shouldStop = false;

      // 1. Traffic light compliance
      const distToEnd = (1 - a.progress) * a.segLength;
      if (a.toNode.hasTrafficLight && distToEnd < 16 && distToEnd > 8.5) {
        const dx = a.toNode.x - a.fromNode.x;
        const dz = a.toNode.z - a.fromNode.z;
        const movingNS = Math.abs(dz) >= Math.abs(dx);
        const green = movingNS ? this.nsGreen : !this.nsGreen;
        if (!green) shouldStop = true;
      }

      // 2. Player forward obstacle awareness
      const fwdX = Math.sin(a.headingRad);
      const fwdZ = Math.cos(a.headingRad);
      const pdx = playerPos.x - a.x;
      const pdz = playerPos.z - a.z;
      const pDist = Math.hypot(pdx, pdz);
      if (pDist < a.followDistM + 4.5 && pDist > 0.1) {
        const dot = (pdx * fwdX + pdz * fwdZ) / pDist;
        if (dot > 0.8) shouldStop = true;
      }

      // 3. Lead traffic vehicle following distance
      for (const other of this.agents) {
        if (other.index === a.index) continue;
        const odx = other.x - a.x;
        const odz = other.z - a.z;
        const oDist = Math.hypot(odx, odz);
        if (oDist < a.followDistM + 4 && oDist > 0.1) {
          const dot = (odx * fwdX + odz * fwdZ) / oDist;
          if (dot > 0.85) {
            desiredSpeed = Math.min(desiredSpeed, other.speedMs * 0.82);
            if (oDist < a.followDistM) shouldStop = true;
          }
        }
      }

      const target = shouldStop ? 0 : desiredSpeed;
      a.braking = target < a.speedMs - 0.5 || target === 0;
      const isHeavy =
        a.spec.vehicleClass === 'bus' ||
        a.spec.vehicleClass === 'firetruck' ||
        a.spec.vehicleClass === 'garbage_truck';
      const accel = target > a.speedMs ? (isHeavy ? 2.8 : 4.8) : 10.5;
      a.speedMs = THREE.MathUtils.lerp(a.speedMs, target, 1 - Math.exp(-accel * dt));

      a.progress += (a.speedMs * dt) / a.segLength;
      if (a.progress >= 1.0) {
        a.progress -= 1.0;
        const outgoing = graph.adjacency.get(a.toNode.id) ?? [];
        const nonUTurn = outgoing.filter((e) => e.toNodeId !== a.fromNode.id);
        const choices = nonUTurn.length > 0 ? nonUTurn : outgoing;
        if (choices.length > 0) {
          const pick = choices[(a.index + Math.floor(this.lightPhaseTimer * 10)) % choices.length];
          a.fromNode = a.toNode;
          a.toNode = graph.nodesById.get(pick.toNodeId)!;
          a.segment = pick.segment;
          a.segLength = pick.distance || 1;
          a.targetSpeedMs = (pick.segment.speedLimitKmh / 3.6) * a.speedProfileFactor;
        } else {
          const tmp = a.fromNode;
          a.fromNode = a.toNode;
          a.toNode = tmp;
        }
      }

      const dx = a.toNode.x - a.fromNode.x;
      const dz = a.toNode.z - a.fromNode.z;
      const { offsetX, offsetZ } = computeLaneCenterOffset(
        dx,
        dz,
        a.segment.width,
        city.drivingSide,
        a.segment.oneWay
      );
      // Motorcycles & scooters ride slightly toward outer/inner lane edge naturally
      const twoWheelShift =
        a.spec.vehicleClass === 'motorcycle' || a.spec.vehicleClass === 'scooter' ? 0.72 : 1.0;
      a.x = a.fromNode.x + dx * a.progress + offsetX * twoWheelShift;
      a.z = a.fromNode.z + dz * a.progress + offsetZ * twoWheelShift;

      const desiredHeading = Math.atan2(dx, dz);
      let angleDiff = desiredHeading - a.headingRad;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      a.headingRad += angleDiff * Math.min(1, dt * 8);

      // Subtle lean into corners for motorcycles and scooters
      if (a.model?.isTwoWheeler) {
        const targetLean = THREE.MathUtils.clamp(-angleDiff * 0.45, -0.32, 0.32);
        a.leanRad = THREE.MathUtils.lerp(a.leanRad, targetLean, Math.min(1, dt * 8));
      }

      if (a.model) {
        a.model.root.visible = pDist < 190;
        if (a.model.root.visible) {
          a.model.root.position.set(a.x, 0, a.z);
          a.model.root.rotation.set(0, a.headingRad, a.leanRad);

          if (pDist < 95) {
            a.wheelSpin += (a.speedMs / a.spec.wheelRadius) * dt;
            for (const w of a.model.wheels) {
              w.spinMesh.rotation.x = a.wheelSpin;
            }
            updateVehicleLights(a.model, {
              braking: a.braking,
              reversing: false,
              headlightsOn,
              leftSignal: false,
              rightSignal: false,
              blinkPhase,
              damage: a.damage,
            });
          }
        }
      }

      physics.syncTrafficBody(a.index, a.x, 0, a.z, a.headingRad);
    }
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
