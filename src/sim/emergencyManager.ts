import * as THREE from 'three';
import type { TextureBundle } from '../3d/textures';
import {
  buildVehicleModelFromCached,
  loadAndBuildVehicleModel,
  updateVehicleLights,
  type VehicleModelInstance,
} from '../3d/vehicleBuilder';
import { PRISTINE_DAMAGE, TRAFFIC_VEHICLE_SPECS } from '../constants';
import type { CityDefinition, EmergencyStatus, VehicleSpec } from '../types';

export interface EmergencyCallbacks {
  onPoliceFine: (fineAmount: number) => void;
  onPoliceEvaded: () => void;
  onAmbulanceRescued: (pedestrianIndex: number) => void;
  onNotice: (message: string) => void;
}

interface SirenBeacons {
  leftMesh: THREE.Mesh;
  rightMesh: THREE.Mesh;
  leftMat: THREE.MeshBasicMaterial;
  rightMat: THREE.MeshBasicMaterial;
}

interface EmergencyUnit {
  kind: 'police' | 'ambulance';
  model: VehicleModelInstance | null;
  beacons: SirenBeacons | null;
  spec: VehicleSpec;
  x: number;
  z: number;
  headingRad: number;
  speedMs: number;
  wheelSpin: number;
  timer: number;
  departDirX: number;
  departDirZ: number;
}

export interface TriggerAccidentArgs {
  accidentX: number;
  accidentZ: number;
  pedestrianIndex: number;
  playerX: number;
  playerZ: number;
  playerHeadingRad: number;
  city: CityDefinition;
  textures: TextureBundle;
  isSoftwareGl: boolean;
}

function getSpec(vehicleClass: 'police_sedan' | 'ambulance'): VehicleSpec {
  return (
    TRAFFIC_VEHICLE_SPECS.find((s) => s.vehicleClass === vehicleClass) ??
    TRAFFIC_VEHICLE_SPECS[0]
  );
}

function shortestAngleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class EmergencyManager {
  readonly group = new THREE.Group();

  private police: EmergencyUnit | null = null;
  private policeState: 'idle' | 'chasing' | 'departing' = 'idle';
  private policeCloseTimer = 0;
  private policeEvadeTimer = 0;
  private offenseCount = 0;
  private currentFine = 150;

  private ambulance: EmergencyUnit | null = null;
  private ambulanceState: 'idle' | 'en_route' | 'rescuing' | 'departing' = 'idle';
  private injuredPedIndex = -1;
  private accidentX = 0;
  private accidentZ = 0;

  private strobeTime = 0;
  private buildEpoch = 0;
  private beaconGeo = new THREE.BoxGeometry(0.46, 0.16, 0.24);

  triggerAccidentResponse(args: TriggerAccidentArgs, callbacks: EmergencyCallbacks): void {
    const fwdX = Math.sin(args.playerHeadingRad);
    const fwdZ = Math.cos(args.playerHeadingRad);
    const rightX = Math.cos(args.playerHeadingRad);
    const rightZ = -Math.sin(args.playerHeadingRad);

    // 1. Dispatch or escalate Police pursuit
    this.offenseCount++;
    this.currentFine = Math.min(350, 150 + (this.offenseCount - 1) * 50);

    if (!this.police || this.policeState !== 'chasing') {
      this.removeUnit(this.police);
      const policeSpec = getSpec('police_sedan');
      const spawnDist = 34;
      const px = args.playerX - fwdX * spawnDist + rightX * 1.2;
      const pz = args.playerZ - fwdZ * spawnDist + rightZ * 1.2;
      const unit: EmergencyUnit = {
        kind: 'police',
        model: null,
        beacons: null,
        spec: policeSpec,
        x: px,
        z: pz,
        headingRad: args.playerHeadingRad,
        speedMs: 12,
        wheelSpin: 0,
        timer: 0,
        departDirX: -fwdX,
        departDirZ: -fwdZ,
      };
      this.police = unit;
      this.policeState = 'chasing';
      this.policeCloseTimer = 0;
      this.policeEvadeTimer = 0;
      this.attachUnitModel(unit, args.city, args.textures, args.isSoftwareGl, 'PD-911');
      callbacks.onNotice(`Police alerted! Fine risk: $${this.currentFine}`);
    } else {
      // Already chasing — escalate fine on repeat hit
      this.policeEvadeTimer = 0;
      callbacks.onNotice(`Fine increased to $${this.currentFine}!`);
    }

    // 2. Dispatch Ambulance to injured pedestrian
    this.accidentX = args.accidentX;
    this.accidentZ = args.accidentZ;
    this.injuredPedIndex = args.pedestrianIndex;

    if (!this.ambulance || this.ambulanceState === 'departing') {
      this.removeUnit(this.ambulance);
      const ambSpec = getSpec('ambulance');
      // Spawn ambulance ahead or slightly to the side so it drives visibly to the scene
      const ax = args.accidentX + fwdX * 38 - rightX * 4;
      const az = args.accidentZ + fwdZ * 38 - rightZ * 4;
      const heading = Math.atan2(args.accidentX - ax, args.accidentZ - az);
      const unit: EmergencyUnit = {
        kind: 'ambulance',
        model: null,
        beacons: null,
        spec: ambSpec,
        x: ax,
        z: az,
        headingRad: heading,
        speedMs: 10,
        wheelSpin: 0,
        timer: 0,
        departDirX: fwdX,
        departDirZ: fwdZ,
      };
      this.ambulance = unit;
      this.ambulanceState = 'en_route';
      this.attachUnitModel(unit, args.city, args.textures, args.isSoftwareGl, 'EMS-112');
    } else {
      // Redirect active ambulance to latest accident scene
      this.ambulanceState = 'en_route';
      this.ambulance.timer = 0;
    }
  }

  private attachUnitModel(
    unit: EmergencyUnit,
    city: CityDefinition,
    textures: TextureBundle,
    isSoftwareGl: boolean,
    plateText: string
  ): void {
    const epoch = this.buildEpoch;
    const opts = {
      paintHex: unit.spec.defaultPaintHex,
      isTaxi: false,
      plateText: `${city.taxiPlatePrefix}-${plateText}`,
      textures,
      isSoftwareGl,
    };

    const mount = (model: VehicleModelInstance) => {
      if (this.buildEpoch !== epoch || (unit.kind === 'police' ? this.police !== unit : this.ambulance !== unit)) {
        model.dispose();
        return;
      }
      const leftColor = unit.kind === 'police' ? 0xef4444 : 0xef4444;
      const rightColor = unit.kind === 'police' ? 0x3b82f6 : 0xf8fafc;
      const leftMat = new THREE.MeshBasicMaterial({ color: leftColor });
      const rightMat = new THREE.MeshBasicMaterial({ color: rightColor });
      const leftMesh = new THREE.Mesh(this.beaconGeo, leftMat);
      const rightMesh = new THREE.Mesh(this.beaconGeo, rightMat);
      const roofY = unit.spec.chassisHeight + 0.14;
      const zOff = unit.kind === 'ambulance' ? 0.55 : -0.1;
      leftMesh.position.set(-0.34, roofY, zOff);
      rightMesh.position.set(0.34, roofY, zOff);
      model.root.add(leftMesh, rightMesh);
      model.root.position.set(unit.x, 0, unit.z);
      model.root.rotation.set(0, unit.headingRad, 0);
      unit.model = model;
      unit.beacons = { leftMesh, rightMesh, leftMat, rightMat };
      this.group.add(model.root);
    };

    const cached = buildVehicleModelFromCached(unit.spec, opts);
    if (cached) {
      mount(cached);
    } else {
      void loadAndBuildVehicleModel(unit.spec, opts).then(mount);
    }
  }

  update(
    dt: number,
    playerX: number,
    playerZ: number,
    playerSpeedKmh: number,
    headlightsOn: boolean,
    callbacks: EmergencyCallbacks
  ): {
    status: EmergencyStatus;
    sirenActive: boolean;
    sirenProximity01: number;
    strobePhaseSec: number;
  } {
    this.strobeTime += dt;
    const blinkLeft = Math.floor(this.strobeTime * 8) % 2 === 0;
    let policeDist = 999;
    let ambDist = 999;

    // 1. Update Police Unit
    if (this.police) {
      const p = this.police;
      p.timer += dt;
      policeDist = Math.hypot(playerX - p.x, playerZ - p.z);

      if (this.policeState === 'chasing') {
        const dx = playerX - p.x;
        const dz = playerZ - p.z;
        const targetHeading = Math.atan2(dx, dz);
        const diff = shortestAngleDiff(targetHeading, p.headingRad);
        p.headingRad += diff * Math.min(1, dt * 3.4);

        const desiredSpeed = policeDist > 18 ? 25.0 : policeDist > 10 ? 15.0 : Math.max(0, playerSpeedKmh / 3.6 - 1.5);
        p.speedMs += (desiredSpeed - p.speedMs) * Math.min(1, dt * 3.0);
        // Never overlap right inside the player's bumper
        if (policeDist > 6.4) {
          p.x += Math.sin(p.headingRad) * p.speedMs * dt;
          p.z += Math.cos(p.headingRad) * p.speedMs * dt;
        }

        // Catch & fine condition
        if (policeDist < 10.5 && playerSpeedKmh < 26) {
          this.policeCloseTimer += dt * 1.6;
        } else if (policeDist < 12.8) {
          this.policeCloseTimer += dt;
        } else {
          this.policeCloseTimer = Math.max(0, this.policeCloseTimer - dt * 0.6);
        }

        if (this.policeCloseTimer >= 1.9) {
          const fine = this.currentFine;
          this.policeState = 'departing';
          p.timer = 0;
          p.departDirX = -Math.sin(p.headingRad);
          p.departDirZ = -Math.cos(p.headingRad);
          this.offenseCount = Math.max(0, this.offenseCount - 1);
          callbacks.onPoliceFine(fine);
        } else if (policeDist > 115) {
          this.policeEvadeTimer += dt;
          if (this.policeEvadeTimer >= 8.5) {
            this.policeState = 'departing';
            p.timer = 0;
            p.departDirX = -Math.sin(p.headingRad);
            p.departDirZ = -Math.cos(p.headingRad);
            callbacks.onPoliceEvaded();
          }
        } else {
          this.policeEvadeTimer = 0;
          if (p.timer > 60) {
            this.policeState = 'departing';
            p.timer = 0;
            p.departDirX = -Math.sin(p.headingRad);
            p.departDirZ = -Math.cos(p.headingRad);
            callbacks.onPoliceEvaded();
          }
        }
      } else if (this.policeState === 'departing') {
        p.speedMs = 15;
        p.headingRad = Math.atan2(p.departDirX, p.departDirZ);
        p.x += p.departDirX * p.speedMs * dt;
        p.z += p.departDirZ * p.speedMs * dt;
        if (p.timer > 7.5 || policeDist > 140) {
          this.removeUnit(this.police);
          this.police = null;
          this.policeState = 'idle';
        }
      }

      if (this.police) {
        this.syncUnitVisuals(this.police, dt, blinkLeft, headlightsOn, this.policeState === 'chasing');
      }
    }

    // 2. Update Ambulance Unit
    if (this.ambulance) {
      const a = this.ambulance;
      a.timer += dt;
      ambDist = Math.hypot(this.accidentX - a.x, this.accidentZ - a.z);

      if (this.ambulanceState === 'en_route') {
        const dx = this.accidentX - a.x;
        const dz = this.accidentZ - a.z;
        const targetHeading = Math.atan2(dx, dz);
        const diff = shortestAngleDiff(targetHeading, a.headingRad);
        a.headingRad += diff * Math.min(1, dt * 3.8);

        const desiredSpeed = ambDist > 14 ? 19.5 : 8.5;
        a.speedMs += (desiredSpeed - a.speedMs) * Math.min(1, dt * 3.2);
        a.x += Math.sin(a.headingRad) * a.speedMs * dt;
        a.z += Math.cos(a.headingRad) * a.speedMs * dt;

        if (ambDist < 5.5 || a.timer > 22) {
          this.ambulanceState = 'rescuing';
          a.timer = 0;
          a.speedMs = 0;
        }
      } else if (this.ambulanceState === 'rescuing') {
        a.speedMs = 0;
        if (a.timer >= 2.8) {
          const rescuedIdx = this.injuredPedIndex;
          this.injuredPedIndex = -1;
          this.ambulanceState = 'departing';
          a.timer = 0;
          a.departDirX = Math.sin(a.headingRad);
          a.departDirZ = Math.cos(a.headingRad);
          if (rescuedIdx >= 0) {
            callbacks.onAmbulanceRescued(rescuedIdx);
          }
          callbacks.onNotice('Ambulance rescued the injured pedestrian.');
        }
      } else if (this.ambulanceState === 'departing') {
        a.speedMs = 15.5;
        a.x += a.departDirX * a.speedMs * dt;
        a.z += a.departDirZ * a.speedMs * dt;
        const distFromPlayer = Math.hypot(playerX - a.x, playerZ - a.z);
        if (a.timer > 8.5 || distFromPlayer > 145) {
          this.removeUnit(this.ambulance);
          this.ambulance = null;
          this.ambulanceState = 'idle';
        }
      }

      if (this.ambulance) {
        this.syncUnitVisuals(
          this.ambulance,
          dt,
          blinkLeft,
          headlightsOn,
          this.ambulanceState !== 'departing'
        );
      }
    }

    const policeActive = this.policeState === 'chasing';
    const ambulanceActive = this.ambulanceState === 'en_route' || this.ambulanceState === 'rescuing';
    const sirenActive = policeActive || this.ambulanceState === 'en_route';
    const closest = Math.min(
      policeActive ? policeDist : 999,
      this.ambulanceState === 'en_route' ? Math.hypot(playerX - (this.ambulance?.x ?? 999), playerZ - (this.ambulance?.z ?? 999)) : 999
    );
    const sirenProximity01 = sirenActive ? Math.max(0.18, Math.min(1, 1 - closest / 95)) : 0;

    return {
      status: {
        policeActive,
        policeDistanceM: policeActive ? Math.round(policeDist) : 0,
        fineAmount: this.currentFine,
        ambulanceActive,
        ambulanceState: this.ambulanceState,
        ambulanceDistanceM: ambulanceActive ? Math.round(ambDist) : 0,
      },
      sirenActive,
      sirenProximity01,
      strobePhaseSec: this.strobeTime,
    };
  }

  private syncUnitVisuals(
    unit: EmergencyUnit,
    dt: number,
    blinkLeft: boolean,
    headlightsOn: boolean,
    strobeActive: boolean
  ): void {
    if (!unit.model) return;
    unit.model.root.position.set(unit.x, 0, unit.z);
    unit.model.root.rotation.set(0, unit.headingRad, 0);
    unit.wheelSpin += (unit.speedMs / unit.spec.wheelRadius) * dt;
    for (const w of unit.model.wheels) {
      w.spinMesh.rotation.x = unit.wheelSpin;
    }
    updateVehicleLights(unit.model, {
      braking: unit.speedMs < 0.5,
      reversing: false,
      headlightsOn: headlightsOn || strobeActive,
      leftSignal: false,
      rightSignal: false,
      blinkPhase: blinkLeft,
      damage: PRISTINE_DAMAGE,
    });
    if (unit.beacons) {
      if (strobeActive) {
        unit.beacons.leftMat.color.setHex(blinkLeft ? 0xff1f1f : 0x3b0a0a);
        unit.beacons.rightMat.color.setHex(
          blinkLeft
            ? unit.kind === 'police'
              ? 0x0a1c42
              : 0x334155
            : unit.kind === 'police'
              ? 0x2563eb
              : 0xffffff
        );
      } else {
        unit.beacons.leftMat.color.setHex(0x3b0a0a);
        unit.beacons.rightMat.color.setHex(0x1e293b);
      }
    }
  }

  private removeUnit(unit: EmergencyUnit | null): void {
    if (!unit) return;
    if (unit.model) {
      this.group.remove(unit.model.root);
      unit.model.dispose();
    }
    unit.beacons?.leftMat.dispose();
    unit.beacons?.rightMat.dispose();
  }

  clear(): void {
    this.buildEpoch++;
    this.removeUnit(this.police);
    this.removeUnit(this.ambulance);
    this.police = null;
    this.ambulance = null;
    this.policeState = 'idle';
    this.ambulanceState = 'idle';
    this.policeCloseTimer = 0;
    this.policeEvadeTimer = 0;
    this.injuredPedIndex = -1;
  }

  dispose(): void {
    this.clear();
    this.beaconGeo.dispose();
  }
}
