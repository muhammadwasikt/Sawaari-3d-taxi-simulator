import * as THREE from 'three';
import { Actor } from '../3d/actor';
import { loadAndBuildStaff } from '../3d/humanBuilder';
import { CarFrame } from './scenes/carFrame';
import { citySpec } from './trafficManager';
import { dressOfficer, PoliceStop } from './scenes/policeStop';
import { Rescue, type Patient } from './scenes/rescue';
import type { TextureBundle } from '../3d/textures';
import {
  buildVehicleModelFromCached,
  loadAndBuildVehicleModel,
  updateVehicleLights,
  type VehicleModelInstance,
} from '../3d/vehicleBuilder';
import { PRISTINE_DAMAGE, TRAFFIC_VEHICLE_SPECS } from '../constants';
import type { PhysicsSimulation } from '../physics/vehiclePhysics';
import type { CityDefinition, EmergencyStatus, VehicleSpec } from '../types';

export interface EmergencyCallbacks {
  onPoliceFine: (fineAmount: number) => void;
  onPoliceEvaded: () => void;
  onAmbulanceRescued: (pedestrianIndex: number) => void;
  onNotice: (message: string) => void;
  /** Where the injured person lies; null when nobody is there any more. */
  patientAt: (pedestrianIndex: number) => Patient | null;
  /** Moves the injured person along with the stretcher. */
  carry: (pedestrianIndex: number, patient: Patient) => void;
  /** Somebody who was only shaken stands up again and does not ride along. */
  staysHere: (pedestrianIndex: number) => boolean;
}

/** The taxi and its driver, for the scene at the roadside. */
export interface EmergencyStage {
  car: CarFrame | null;
  driver: Actor | null;
  floor: (x: number, z: number) => number;
  holdWheel: (driver: Actor) => void;
  /** A passenger is half in the car. */
  occupied: boolean;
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
  /** Where an ambulance parks. */
  park?: { x: number; z: number; headingRad: number };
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
  private policeState: 'idle' | 'chasing' | 'stop_sequence' | 'departing' = 'idle';
  private policeCloseTimer = 0;
  private policeEvadeTimer = 0;
  private offenseCount = 0;
  private currentFine = 150;
  private about: 'person' | 'rules' = 'person';

  private stop: PoliceStop | null = null;
  private stopTimer = 0;
  /** The ambulance has had its turn on the screen, or was skipped. */
  private rescueShown = false;
  private officer: { actor: Actor; undress: () => void } | null = null;
  private medics: [Actor, Actor] | null = null;
  private rescue: Rescue | null = null;
  private rescuePatient: Patient | null = null;
  private staffEpoch = 0;
  private textures: TextureBundle | null = null;

  private ambulance: EmergencyUnit | null = null;
  private ambulanceState: 'idle' | 'en_route' | 'rescuing' | 'departing' = 'idle';
  private injuredPedIndex = -1;
  private accidentX = 0;
  private accidentZ = 0;

  private strobeTime = 0;
  private buildEpoch = 0;
  private beaconGeo = new THREE.BoxGeometry(0.46, 0.16, 0.24);

  isStopSequenceActive(): boolean {
    return this.policeState === 'stop_sequence';
  }

  /** The people of the scene that is running, so that traffic keeps clear of them. */
  staff(): { worldX: number; worldZ: number }[] {
    const out: { worldX: number; worldZ: number }[] = [];
    if (this.rescue && this.medics) for (const m of this.medics) out.push({ worldX: m.position.x, worldZ: m.position.z });
    if (this.stop && this.officer) out.push({ worldX: this.officer.actor.position.x, worldZ: this.officer.actor.position.z });
    return out;
  }

  /** What people nearby stop to look at. */
  get attention(): { x: number; z: number } | null {
    return this.ambulanceState === 'en_route' || this.ambulanceState === 'rescuing' ? { x: this.accidentX, z: this.accidentZ } : null;
  }

  /** Units that drive with their siren on. */
  get sirens(): { x: number; z: number; headingRad: number }[] {
    const out: { x: number; z: number; headingRad: number }[] = [];
    if (this.police && this.policeState === 'chasing') out.push(this.police);
    if (this.ambulance && (this.ambulanceState === 'en_route' || this.ambulanceState === 'departing')) out.push(this.ambulance);
    return out;
  }

  get stopLine(): string | undefined {
    return this.policeState !== 'stop_sequence' ? undefined : (this.stop?.line ?? (this.rescue?.timeline.is('load', 'shut') ? 'rescued' : this.stopTimer < 2.2 ? 'sayPolice' : undefined));
  }

  /** The driver is part of the scene now and not steering. */
  get actsDriver(): boolean {
    return this.stop !== null;
  }

  /** Rescue first, then the police: one scene at a time. */
  get showing(): 'rescue' | 'police' {
    return this.policeState === 'stop_sequence' && !this.stop && !this.rescueShown && this.ambulanceNear ? 'rescue' : 'police';
  }

  /** Still at the place of the accident, or only just driving off. */
  private get ambulanceNear(): boolean {
    const a = this.ambulance;
    if (!a) return false;
    if (this.ambulanceState === 'departing') return Math.hypot(a.x - this.accidentX, a.z - this.accidentZ) < 16;
    return Boolean(a.park) && (this.ambulanceState === 'en_route' || this.ambulanceState === 'rescuing');
  }

  /** The camera must not stand inside the ambulance. */
  insideAmbulance(x: number, z: number): boolean {
    const a = this.ambulance;
    if (!a || this.ambulanceState === 'idle') return false;
    const [dx, dz, sin, cos] = [x - a.x, z - a.z, Math.sin(a.headingRad), Math.cos(a.headingRad)];
    return Math.abs(dx * cos - dz * sin) < 1.3 && Math.abs(dx * sin + dz * cos) < 3.2;
  }

  /** The injured person as the middle of a picture, with the side that faces away from the ambulance. */
  get rescueStage(): { x: number; z: number; headingRad: number; side: 1 | -1 } | null {
    const a = this.ambulance?.park;
    if (!a || this.ambulanceState === 'departing') return null;
    const [dx, dz] = [a.x - this.accidentX, a.z - this.accidentZ];
    return { x: this.accidentX, z: this.accidentZ, headingRad: a.headingRad, side: dx * Math.cos(a.headingRad) - dz * Math.sin(a.headingRad) > 0 ? -1 : 1 };
  }

  skipStop(): void {
    if (!this.stop && !this.rescueShown) this.rescueShown = true;
    this.stop?.skip();
  }

  /** Loads the officer and the paramedics while their cars are still on the way. */
  private async callStaff(): Promise<void> {
    const { textures } = this;
    if (!textures || this.staffEpoch > 0) return;
    const epoch = ++this.staffEpoch;
    try {
      const [officer, a, b] = await Promise.all([loadAndBuildStaff('officer', textures), loadAndBuildStaff('medic', textures), loadAndBuildStaff('medic', textures)]);
      if (this.staffEpoch !== epoch) return [officer, a, b].forEach((x) => x.dispose());
      const make = (rig: typeof officer) => {
        const actor = new Actor(rig);
        rig.root.visible = false;
        this.group.add(rig.root);
        return actor;
      };
      const actor = make(officer);
      this.officer = { actor, undress: dressOfficer(actor) };
      this.medics = [make(a), make(b)];
    } catch (err) {
      console.warn('Accident scene without people:', err);
      this.staffEpoch = 0;
    }
  }

  /** `about` 'rules' brings only the police, for somebody who will not hear a warning. */
  triggerAccidentResponse(args: TriggerAccidentArgs, callbacks: EmergencyCallbacks, about: 'person' | 'rules' = 'person'): void {
    if (about === 'rules' && this.policeState !== 'idle' && this.policeState !== 'departing') return;
    const fwdX = Math.sin(args.playerHeadingRad);
    const fwdZ = Math.cos(args.playerHeadingRad);
    const leftX = Math.cos(args.playerHeadingRad);
    const leftZ = -Math.sin(args.playerHeadingRad);
    this.textures = args.textures;
    void this.callStaff();

    // 1. Dispatch or escalate Police pursuit (do not interrupt an active stop cutscene)
    if (this.policeState !== 'stop_sequence') {
      this.offenseCount++;
      this.about = about;
      this.currentFine = about === 'rules' ? 80 : Math.min(350, 150 + (this.offenseCount - 1) * 50);

      if (!this.police || this.policeState !== 'chasing') {
        this.removeUnit(this.police);
        const policeSpec = getSpec('police_sedan');
        const spawnDist = 34;
        const px = args.playerX - fwdX * spawnDist + leftX * 1.2;
        const pz = args.playerZ - fwdZ * spawnDist + leftZ * 1.2;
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
        callbacks.onNotice('policeAlerted');
      } else {
        this.policeEvadeTimer = 0;
        callbacks.onNotice('fineHigher');
      }
    }

    if (about === 'rules') return;

    // 2. Dispatch Ambulance to injured pedestrian
    this.accidentX = args.accidentX;
    this.accidentZ = args.accidentZ;
    this.injuredPedIndex = args.pedestrianIndex;

    if (!this.ambulance || this.ambulanceState === 'departing') {
      this.removeUnit(this.ambulance);
      const ambSpec = citySpec(getSpec('ambulance'), args.city.id);
      const ax = args.accidentX + fwdX * 38 - leftX * 4;
      const az = args.accidentZ + fwdZ * 38 - leftZ * 4;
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
      const leftColor = 0xef4444;
      const rightColor = unit.kind === 'police' ? 0x3b82f6 : 0xf8fafc;
      const leftMat = new THREE.MeshBasicMaterial({ color: leftColor });
      const rightMat = new THREE.MeshBasicMaterial({ color: rightColor });
      const leftMesh = new THREE.Mesh(this.beaconGeo, leftMat);
      const rightMesh = new THREE.Mesh(this.beaconGeo, rightMat);
      const roofY = unit.spec.chassisHeight + 0.14;
      const zOff = unit.kind === 'ambulance' ? 0.55 : -0.1;
      leftMesh.position.set(-0.34, roofY, zOff);
      rightMesh.position.set(0.34, roofY, zOff);
      // Models with their own light bar flash that instead
      if (!model.lightbarRedMat) model.root.add(leftMesh, rightMesh);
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

  private beginStopSequence(): void {
    this.endStop();
    this.policeState = 'stop_sequence';
    this.stopTimer = 0;
    this.rescueShown = false;
  }

  private endStop(): void {
    this.stop?.dispose();
    this.stop = null;
    if (this.officer) this.officer.actor.rig.root.visible = false;
  }

  /** Beside the patient with the rear doors level with them, on the side that is road. */
  private parkBy(patient: { x: number; z: number }, fromX: number, fromZ: number, halfLength: number, floor: EmergencyStage['floor']): { x: number; z: number; headingRad: number } {
    const headingRad = Math.atan2(patient.x - fromX, patient.z - fromZ);
    const [fx, fz] = [Math.sin(headingRad), Math.cos(headingRad)];
    const at = (side: number) => ({ x: patient.x + fz * side * 2.9 + fx * (halfLength + 1.6), z: patient.z - fx * side * 2.9 + fz * (halfLength + 1.6), headingRad });
    return [1, -1].map(at).find((p) => floor(p.x, p.z) < 0.1) ?? at(1);
  }

  update(
    dt: number,
    playerX: number,
    playerZ: number,
    playerHeadingRad: number,
    playerSpeedKmh: number,
    headlightsOn: boolean,
    callbacks: EmergencyCallbacks,
    stage: EmergencyStage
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

        const desiredSpeed =
          policeDist > 18 ? 25.0 : policeDist > 10 ? 15.0 : Math.max(0, playerSpeedKmh / 3.6 - 1.5);
        p.speedMs += (desiredSpeed - p.speedMs) * Math.min(1, dt * 3.0);
        if (policeDist > 6.4) {
          p.x += Math.sin(p.headingRad) * p.speedMs * dt;
          p.z += Math.cos(p.headingRad) * p.speedMs * dt;
        }

        if (policeDist < 10.5 && playerSpeedKmh < 26) {
          this.policeCloseTimer += dt * 1.6;
        } else if (policeDist < 12.8) {
          this.policeCloseTimer += dt;
        } else {
          this.policeCloseTimer = Math.max(0, this.policeCloseTimer - dt * 0.6);
        }

        // Not while somebody is getting in or out, or saying goodbye
        if (this.policeCloseTimer >= 1.9 && !stage.occupied) {
          this.beginStopSequence();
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
      } else if (this.policeState === 'stop_sequence') {
        this.updateStop(dt, p, playerX, playerZ, playerHeadingRad, callbacks, stage);
      } else if (this.policeState === 'departing') {
        p.speedMs = Math.min(15, 2 + p.timer * 6);
        p.headingRad = Math.atan2(p.departDirX, p.departDirZ);
        p.x += p.departDirX * p.speedMs * dt;
        p.z += p.departDirZ * p.speedMs * dt;
        if (p.timer < 1.3 && stage.car) {
          // Pulls out past the taxi first
          const out = stage.car.driverSide * 2.9 * dt;
          p.x += p.departDirZ * out;
          p.z -= p.departDirX * out;
        }
        if (p.timer > 7.5 || policeDist > 140) {
          this.removeUnit(this.police);
          this.police = null;
          this.policeState = 'idle';
        }
      }

      if (this.police) {
        this.syncUnitVisuals(
          this.police,
          dt,
          blinkLeft,
          headlightsOn,
          this.policeState === 'chasing' || this.policeState === 'stop_sequence'
        );
      }
    }

    // 2. Update Ambulance Unit
    if (this.ambulance) {
      const a = this.ambulance;
      a.timer += dt;
      ambDist = Math.hypot(this.accidentX - a.x, this.accidentZ - a.z);

      if (this.ambulanceState === 'en_route') {
        const patient = callbacks.patientAt(this.injuredPedIndex)?.position ?? { x: this.accidentX, z: this.accidentZ };
        a.park ??= this.parkBy(patient, a.x, a.z, a.spec.chassisLength / 2, stage.floor);
        const dx = a.park.x - a.x;
        const dz = a.park.z - a.z;
        const left = Math.hypot(dx, dz);
        // Straightens up over the last metres
        const targetHeading = left > 7 ? Math.atan2(dx, dz) : a.park.headingRad;
        a.headingRad += shortestAngleDiff(targetHeading, a.headingRad) * Math.min(1, dt * 3.8);
        const desiredSpeed = Math.min(19.5, 1.2 + left * 1.5);
        a.speedMs += (desiredSpeed - a.speedMs) * Math.min(1, dt * 4);
        const step = Math.min(left, a.speedMs * dt);
        if (left > 0.01) {
          a.x += (dx / left) * step;
          a.z += (dz / left) * step;
        }
        if (left < 0.4 || a.timer > 22) {
          this.ambulanceState = 'rescuing';
          a.timer = 0;
          a.speedMs = 0;
        }
      } else if (this.ambulanceState === 'rescuing') {
        a.speedMs = 0;
        const patient = callbacks.patientAt(this.injuredPedIndex);
        if (!this.rescue && this.medics && patient && a.timer < 6) {
          const stays = callbacks.staysHere(this.injuredPedIndex);
          this.rescue = new Rescue(this.medics, { x: a.x, z: a.z, headingRad: a.headingRad, halfLength: a.spec.chassisLength / 2 }, patient, stage.floor, !stays, (amount) => this.openRear(a, amount));
          this.rescuePatient = patient;
          this.group.add(this.rescue.group);
        }
        const over = this.rescue ? this.rescue.update(dt) : a.timer > 6 || !patient;
        if (this.rescue && this.rescuePatient && !callbacks.staysHere(this.injuredPedIndex)) callbacks.carry(this.injuredPedIndex, this.rescuePatient);
        if (over) {
          const rescuedIdx = this.injuredPedIndex;
          this.endRescue();
          this.injuredPedIndex = -1;
          this.ambulanceState = 'departing';
          a.timer = 0;
          a.departDirX = Math.sin(a.headingRad);
          a.departDirZ = Math.cos(a.headingRad);
          if (rescuedIdx >= 0) callbacks.onAmbulanceRescued(rescuedIdx);
          if (this.policeState !== 'stop_sequence') callbacks.onNotice('rescued');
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
          true
        );
      }
    }

    const policeChasing = this.policeState === 'chasing';
    const policeStopActive = this.policeState === 'stop_sequence';
    const ambulanceActive = this.ambulanceState === 'en_route';
    const ambulanceRuns = this.ambulanceState === 'en_route' || this.ambulanceState === 'departing';
    const sirenActive = policeChasing || ambulanceRuns;
    const closest = Math.min(
      policeChasing ? policeDist : 999,
      ambulanceRuns
        ? Math.hypot(playerX - (this.ambulance?.x ?? 999), playerZ - (this.ambulance?.z ?? 999))
        : 999
    );
    const sirenProximity01 = sirenActive ? Math.max(0.18, Math.min(1, 1 - closest / 95)) : 0;

    return {
      status: {
        policeActive: policeChasing,
        policeDistanceM: policeChasing ? Math.round(policeDist) : 0,
        fineAmount: this.currentFine,
        policeStopActive,
        policeStopCaption: this.stopLine,
        ambulanceActive,
        ambulanceState: this.ambulanceState,
        ambulanceDistanceM: ambulanceActive ? Math.round(ambDist) : 0,
      },
      sirenActive,
      sirenProximity01,
      strobePhaseSec: this.strobeTime,
    };
  }

  private updateStop(
    dt: number,
    unit: EmergencyUnit,
    playerX: number,
    playerZ: number,
    headingRad: number,
    callbacks: EmergencyCallbacks,
    stage: EmergencyStage
  ): void {
    const { car, driver, floor } = stage;
    this.stopTimer += dt;
    // Glides in behind the taxi
    const side = car?.driverSide ?? 1;
    const gap = unit.spec.chassisLength / 2 + (car?.halfL ?? 2.2) + 1.8;
    const [fx, fz] = [Math.sin(headingRad), Math.cos(headingRad)];
    if (!this.stop) {
      const k = Math.min(1, dt * 4);
      unit.x += (playerX - fx * gap + fz * side * 0.35 - unit.x) * k;
      unit.z += (playerZ - fz * gap - fx * side * 0.35 - unit.z) * k;
      unit.headingRad += shortestAngleDiff(headingRad, unit.headingRad) * Math.min(1, dt * 5);
      unit.speedMs *= Math.max(0, 1 - dt * 4);
      const helping = this.ambulanceNear || this.ambulanceState === 'en_route';
      if (this.stopTimer < 1.4 || (helping && !this.rescueShown && this.stopTimer < 24)) return;
      this.rescueShown = true;
      const pay = () => {
        this.offenseCount = Math.max(0, this.offenseCount - 1);
        callbacks.onPoliceFine(this.currentFine);
      };
      unit.speedMs = 0;
      if (car && driver && this.officer) {
        const door: [number, number] = [side * (unit.spec.chassisWidth / 2 + 0.75), -gap + 0.45];
        this.officer.actor.rig.root.visible = true;
        this.stop = new PoliceStop(car, driver, this.officer.actor, door, floor, pay, this.about);
        this.stop.holdWheel = stage.holdWheel;
        this.group.add(this.stop.props);
      } else if (this.stopTimer > 26) {
        // Nobody could be loaded, so the fine is settled without a scene
        pay();
        this.leaveStop(unit, fx, fz);
      }
      return;
    }
    if (this.stop.update(dt)) this.leaveStop(unit, fx, fz);
  }

  private leaveStop(unit: EmergencyUnit, dirX: number, dirZ: number): void {
    this.endStop();
    this.policeState = 'departing';
    unit.timer = 0;
    // Out into the lane first, so as not to drive through the taxi
    unit.departDirX = dirX;
    unit.departDirZ = dirZ;
  }

  private endRescue(): void {
    this.rescue?.dispose();
    this.rescue = null;
    this.rescuePatient = null;
    for (const m of this.medics ?? []) m.rig.root.visible = false;
  }

  private openRear(unit: EmergencyUnit, amount: number): void {
    for (const name of ['rear_door_l', 'rear_door_r']) {
      const door = unit.model?.chassisGroup.getObjectByName(name);
      if (door) door.rotation.y = Math.sign(door.position.x) * amount * 1.9;
    }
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
    if (!strobeActive) {
      for (const mat of [unit.model.lightbarRedMat, unit.model.lightbarBlueMat]) if (mat) mat.emissiveIntensity = 0.1;
    }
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

  /**
   * Solid bumper-to-bumper collision resolution so police cruiser and ambulance
   * never pass through the player's taxi or through each other.
   */
  resolveSolidCollisions(
    physics: PhysicsSimulation,
    onImpact?: (kind: 'police' | 'ambulance', impactSpeed: number, contactX: number, contactZ: number) => void
  ): void {
    const checkPlayerVsUnit = (unit: EmergencyUnit | null) => {
      if (!unit) return;
      const vx = Math.sin(unit.headingRad) * unit.speedMs;
      const vz = Math.cos(unit.headingRad) * unit.speedMs;
      const res = physics.resolveVehicleObstacleCollision(
        unit.x,
        unit.z,
        unit.headingRad,
        unit.spec.chassisWidth * 0.47,
        unit.spec.chassisLength * 0.47,
        vx,
        vz
      );
      if (res.collided) {
        unit.x += res.pushObsX;
        unit.z += res.pushObsZ;
        unit.speedMs *= 0.35;
        if (unit.model) {
          unit.model.root.position.set(unit.x, 0, unit.z);
        }
        if (res.impactSpeed > 2.2) {
          onImpact?.(unit.kind, res.impactSpeed, res.contactX, res.contactZ);
        }
      }
    };

    checkPlayerVsUnit(this.police);
    checkPlayerVsUnit(this.ambulance);

    // Keep police cruiser & ambulance physically separated from each other too
    if (this.police && this.ambulance) {
      const dx = this.police.x - this.ambulance.x;
      const dz = this.police.z - this.ambulance.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const minSep =
        Math.max(this.police.spec.chassisWidth, this.police.spec.chassisLength) * 0.52 +
        Math.max(this.ambulance.spec.chassisWidth, this.ambulance.spec.chassisLength) * 0.52;
      if (dist < minSep) {
        const push = (minSep - dist) * 0.5;
        const nx = dx / dist;
        const nz = dz / dist;
        this.police.x += nx * push;
        this.police.z += nz * push;
        this.ambulance.x -= nx * push;
        this.ambulance.z -= nz * push;
        this.police.model?.root.position.set(this.police.x, 0, this.police.z);
        this.ambulance.model?.root.position.set(this.ambulance.x, 0, this.ambulance.z);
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
    this.endStop();
    this.endRescue();
    this.staffEpoch = 0;
    this.officer?.undress();
    this.officer?.actor.dispose();
    this.officer = null;
    this.medics?.forEach((m) => m.dispose());
    this.medics = null;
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
