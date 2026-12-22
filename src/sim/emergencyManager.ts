import * as THREE from 'three';
import {
  animateHumanRig,
  buildHumanRig,
  loadAndBuildHumanRig,
  type HumanAnimState,
  type HumanRig,
} from '../3d/humanBuilder';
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

// Positions in the PEOPLE list: the dark suit reads as an officer, the plain shirt as the driver
const OFFICER_MODEL = 4;
const DRIVER_MODEL = 2;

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

export interface StopCameraTarget {
  camX: number;
  camY: number;
  camZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
}

export type PoliceStopPhase =
  | 'none'
  | 'pulling_over'
  | 'officer_exit'
  | 'driver_exit'
  | 'talking'
  | 'paying_fine'
  | 'returning';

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

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(v: number): number {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

export class EmergencyManager {
  readonly group = new THREE.Group();

  private police: EmergencyUnit | null = null;
  private policeState: 'idle' | 'chasing' | 'stop_sequence' | 'departing' = 'idle';
  private policeCloseTimer = 0;
  private policeEvadeTimer = 0;
  private offenseCount = 0;
  private currentFine = 150;

  // Police Stop Cutscene state (Officer exits -> Driver exits -> Talking -> Fine handover -> Return)
  private stopPhase: PoliceStopPhase = 'none';
  private stopTimer = 0;
  private finePaidThisStop = false;
  private stopTaxiX = 0;
  private stopTaxiZ = 0;
  private stopTaxiHeading = 0;
  private stopTextures: TextureBundle | null = null;
  private officerRig: HumanRig | null = null;
  private officerProps: { group: THREE.Group; clipboard: THREE.Mesh; disposables: { dispose: () => void }[] } | null = null;
  private driverRig: HumanRig | null = null;
  private fineBundle: THREE.Group | null = null;
  private fineBundleDisposables: { dispose: () => void }[] = [];
  private officerPhase = 0;
  private driverPhase = 0;
  private stopEpoch = 0;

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

  triggerAccidentResponse(args: TriggerAccidentArgs, callbacks: EmergencyCallbacks): void {
    const fwdX = Math.sin(args.playerHeadingRad);
    const fwdZ = Math.cos(args.playerHeadingRad);
    const leftX = Math.cos(args.playerHeadingRad);
    const leftZ = -Math.sin(args.playerHeadingRad);
    this.stopTextures = args.textures;

    // 1. Dispatch or escalate Police pursuit (do not interrupt an active stop cutscene)
    if (this.policeState !== 'stop_sequence') {
      this.offenseCount++;
      this.currentFine = Math.min(350, 150 + (this.offenseCount - 1) * 50);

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
        callbacks.onNotice(`Police alerted! Fine risk: $${this.currentFine}`);
      } else {
        this.policeEvadeTimer = 0;
        callbacks.onNotice(`Fine increased to $${this.currentFine}!`);
      }
    }

    // 2. Dispatch Ambulance to injured pedestrian
    this.accidentX = args.accidentX;
    this.accidentZ = args.accidentZ;
    this.injuredPedIndex = args.pedestrianIndex;

    if (!this.ambulance || this.ambulanceState === 'departing') {
      this.removeUnit(this.ambulance);
      const ambSpec = getSpec('ambulance');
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

  private beginStopSequence(playerX: number, playerZ: number, playerHeadingRad: number): void {
    this.clearStopActors();
    this.policeState = 'stop_sequence';
    this.stopPhase = 'pulling_over';
    this.stopTimer = 0;
    this.finePaidThisStop = false;
    this.stopTaxiX = playerX;
    this.stopTaxiZ = playerZ;
    this.stopTaxiHeading = playerHeadingRad;
    this.officerPhase = 0;
    this.driverPhase = 0;

    if (this.stopTextures) {
      this.ensureStopActors(this.stopTextures);
    }
  }

  private ensureStopActors(textures: TextureBundle): void {
    const epoch = ++this.stopEpoch;

    // 1. Police Officer Rig (navy uniform + cap + badge + clipboard)
    const syncOfficer = (rig: HumanRig) => {
      if (this.stopEpoch !== epoch || this.policeState !== 'stop_sequence') {
        rig.dispose();
        return;
      }
      this.attachOfficerProps(rig);
      rig.root.visible = false;
      this.officerRig = rig;
      this.group.add(rig.root);
    };
    const officerSync = buildHumanRig(OFFICER_MODEL, textures);
    if (officerSync) syncOfficer(officerSync);
    else void loadAndBuildHumanRig(OFFICER_MODEL, textures).then(syncOfficer);

    // 2. Taxi Driver Rig (warm Sawari amber jacket)
    const syncDriver = (rig: HumanRig) => {
      if (this.stopEpoch !== epoch || this.policeState !== 'stop_sequence') {
        rig.dispose();
        return;
      }
      rig.root.visible = false;
      this.driverRig = rig;
      this.group.add(rig.root);
    };
    const driverSync = buildHumanRig(DRIVER_MODEL, textures);
    if (driverSync) syncDriver(driverSync);
    else void loadAndBuildHumanRig(DRIVER_MODEL, textures).then(syncDriver);

    // 3. Visible Fine Cash Bundle + Citation Slip prop
    this.createFineBundle();
  }

  private attachOfficerProps(rig: HumanRig): void {
    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const box = new THREE.Box3().setFromObject(rig.root);
    const height = Number.isFinite(box.max.y) && box.max.y > 0.8 ? box.max.y : 1.72;

    const props = new THREE.Group();
    const navyMat = track(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45 }));
    const hatMat = track(new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.5 }));
    const goldMat = track(
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.75, roughness: 0.25 })
    );

    // Peaked Police Cap
    const crown = new THREE.Mesh(track(new THREE.CylinderGeometry(0.135, 0.12, 0.095, 14)), hatMat);
    crown.position.set(0, height - 0.02, 0);
    const band = new THREE.Mesh(track(new THREE.CylinderGeometry(0.126, 0.126, 0.026, 14)), navyMat);
    band.position.set(0, height - 0.06, 0);
    const visor = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.018, 0.13)), navyMat);
    visor.position.set(0, height - 0.072, 0.11);
    const capBadge = new THREE.Mesh(track(new THREE.BoxGeometry(0.05, 0.045, 0.02)), goldMat);
    capBadge.position.set(0, height - 0.022, 0.125);
    props.add(crown, band, visor, capBadge);

    // Chest Police Star Badge
    const chestBadge = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.055, 0.02)), goldMat);
    chestBadge.position.set(0.085, height * 0.72, 0.13);
    props.add(chestBadge);

    // Citation Clipboard held in front during talking/fine collection
    const clipMat = track(new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.7 }));
    const paperMat = track(new THREE.MeshBasicMaterial({ color: 0xfef9c3 }));
    const clipboard = new THREE.Mesh(track(new THREE.BoxGeometry(0.2, 0.022, 0.28)), clipMat);
    const paper = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.008, 0.22)), paperMat);
    paper.position.y = 0.013;
    clipboard.add(paper);
    clipboard.position.set(0.18, height * 0.56, 0.34);
    clipboard.rotation.set(-0.35, -0.2, 0);
    clipboard.visible = false;
    props.add(clipboard);

    rig.root.add(props);
    this.officerProps = { group: props, clipboard, disposables };
  }

  private createFineBundle(): void {
    const group = new THREE.Group();
    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const billMat = track(new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.55, emissive: 0x052e16, emissiveIntensity: 0.35 }));
    const bandMat = track(new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.45 }));
    const slipMat = track(new THREE.MeshBasicMaterial({ color: 0xf8fafc }));

    const stack = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.055, 0.14)), billMat);
    const band = new THREE.Mesh(track(new THREE.BoxGeometry(0.065, 0.06, 0.148)), bandMat);
    const slip = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.012, 0.11)), slipMat);
    slip.position.set(0.02, 0.036, 0.01);
    slip.rotation.y = 0.18;

    group.add(stack, band, slip);
    group.visible = false;
    this.group.add(group);
    this.fineBundle = group;
    this.fineBundleDisposables = disposables;
  }

  private clearStopActors(): void {
    this.stopEpoch++;
    if (this.officerRig) {
      this.group.remove(this.officerRig.root);
      this.officerRig.dispose();
      this.officerRig = null;
    }
    if (this.officerProps) {
      this.officerProps.disposables.forEach((d) => d.dispose());
      this.officerProps = null;
    }
    if (this.driverRig) {
      this.group.remove(this.driverRig.root);
      this.driverRig.dispose();
      this.driverRig = null;
    }
    if (this.fineBundle) {
      this.group.remove(this.fineBundle);
      this.fineBundleDisposables.forEach((d) => d.dispose());
      this.fineBundle = null;
      this.fineBundleDisposables = [];
    }
    this.stopPhase = 'none';
    this.stopTimer = 0;
    this.finePaidThisStop = false;
  }

  update(
    dt: number,
    playerX: number,
    playerZ: number,
    playerHeadingRad: number,
    playerSpeedKmh: number,
    headlightsOn: boolean,
    callbacks: EmergencyCallbacks
  ): {
    status: EmergencyStatus;
    sirenActive: boolean;
    sirenProximity01: number;
    strobePhaseSec: number;
    doorOpenAmount: number;
    stopCamera?: StopCameraTarget;
  } {
    this.strobeTime += dt;
    const blinkLeft = Math.floor(this.strobeTime * 8) % 2 === 0;
    let policeDist = 999;
    let ambDist = 999;
    let doorOpenAmount = 0;
    let stopCamera: StopCameraTarget | undefined;
    let stopCaption = '';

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

        if (this.policeCloseTimer >= 1.9) {
          this.beginStopSequence(playerX, playerZ, playerHeadingRad);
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
        const stopRes = this.updateStopSequence(dt, p, playerX, playerZ, playerHeadingRad, callbacks);
        doorOpenAmount = stopRes.doorOpenAmount;
        stopCamera = stopRes.stopCamera;
        stopCaption = stopRes.caption;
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

    const policeChasing = this.policeState === 'chasing';
    const policeStopActive = this.policeState === 'stop_sequence';
    const ambulanceActive = this.ambulanceState === 'en_route' || this.ambulanceState === 'rescuing';
    const sirenActive = policeChasing || this.ambulanceState === 'en_route';
    const closest = Math.min(
      policeChasing ? policeDist : 999,
      this.ambulanceState === 'en_route'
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
        policeStopPhase: policeStopActive ? this.stopPhase : 'none',
        policeStopCaption: policeStopActive ? stopCaption : undefined,
        ambulanceActive,
        ambulanceState: this.ambulanceState,
        ambulanceDistanceM: ambulanceActive ? Math.round(ambDist) : 0,
      },
      sirenActive,
      sirenProximity01,
      strobePhaseSec: this.strobeTime,
      doorOpenAmount,
      stopCamera,
    };
  }

  private updateStopSequence(
    dt: number,
    policeUnit: EmergencyUnit,
    playerX: number,
    playerZ: number,
    playerHeadingRad: number,
    callbacks: EmergencyCallbacks
  ): { doorOpenAmount: number; stopCamera: StopCameraTarget; caption: string } {
    // Keep scene anchor synced to the stopped taxi position
    this.stopTaxiX += (playerX - this.stopTaxiX) * Math.min(1, dt * 8);
    this.stopTaxiZ += (playerZ - this.stopTaxiZ) * Math.min(1, dt * 8);
    this.stopTaxiHeading += shortestAngleDiff(playerHeadingRad, this.stopTaxiHeading) * Math.min(1, dt * 8);

    const h = this.stopTaxiHeading;
    const fwdX = Math.sin(h);
    const fwdZ = Math.cos(h);
    // Vehicle local -X is the right side (matching passengerDoorPivot door_rr & boarding side)
    const rightX = -Math.cos(h);
    const rightZ = Math.sin(h);

    const atLocal = (rightOffset: number, fwdOffset: number) => ({
      x: this.stopTaxiX + rightX * rightOffset + fwdX * fwdOffset,
      z: this.stopTaxiZ + rightZ * rightOffset + fwdZ * fwdOffset,
    });

    // Key staging points beside the taxi and police cruiser
    const policePark = atLocal(0.55, -6.2);
    const officerDoor = atLocal(1.75, -5.6);
    const officerStand = atLocal(2.05, -1.35);
    const driverDoor = atLocal(1.15, -0.3);
    const driverStand = atLocal(2.05, -0.1);

    this.stopTimer += dt;
    let doorOpenAmount = 0;
    let caption = '';

    // Gently glide police cruiser into parked stop position behind taxi
    if (this.stopPhase === 'pulling_over') {
      const a = Math.min(1, dt * 5.0);
      policeUnit.x += (policePark.x - policeUnit.x) * a;
      policeUnit.z += (policePark.z - policeUnit.z) * a;
      policeUnit.headingRad += shortestAngleDiff(h, policeUnit.headingRad) * Math.min(1, dt * 6);
      policeUnit.speedMs *= Math.max(0, 1 - dt * 5);
      caption = 'Police pulled you over! Stopping vehicle...';
      if (this.stopTimer >= 0.9) {
        this.stopPhase = 'officer_exit';
        this.stopTimer = 0;
        policeUnit.x = policePark.x;
        policeUnit.z = policePark.z;
        policeUnit.headingRad = h;
        policeUnit.speedMs = 0;
      }
    } else if (this.stopPhase === 'officer_exit') {
      policeUnit.speedMs = 0;
      const t = smoothstep01(this.stopTimer / 2.0);
      const ox = officerDoor.x + (officerStand.x - officerDoor.x) * t;
      const oz = officerDoor.z + (officerStand.z - officerDoor.z) * t;
      this.placeRig(this.officerRig, ox, oz, Math.atan2(officerStand.x - officerDoor.x, officerStand.z - officerDoor.z), 'walking', dt, true);
      if (this.driverRig) this.driverRig.root.visible = false;
      if (this.officerProps) this.officerProps.clipboard.visible = false;
      if (this.fineBundle) this.fineBundle.visible = false;
      caption = 'Police officer is exiting the patrol car...';
      if (this.stopTimer >= 2.1) {
        this.stopPhase = 'driver_exit';
        this.stopTimer = 0;
      }
    } else if (this.stopPhase === 'driver_exit') {
      doorOpenAmount = 1;
      const t = smoothstep01(this.stopTimer / 1.5);
      const dx = driverDoor.x + (driverStand.x - driverDoor.x) * t;
      const dz = driverDoor.z + (driverStand.z - driverDoor.z) * t;
      const faceToDriver = Math.atan2(dx - officerStand.x, dz - officerStand.z);
      this.placeRig(this.officerRig, officerStand.x, officerStand.z, faceToDriver, 'hailing', dt, false);
      const driverMoveHeading =
        t < 0.78
          ? Math.atan2(driverStand.x - driverDoor.x, driverStand.z - driverDoor.z)
          : Math.atan2(officerStand.x - driverStand.x, officerStand.z - driverStand.z);
      this.placeRig(this.driverRig, dx, dz, driverMoveHeading, t < 0.85 ? 'walking' : 'idle', dt, false);
      if (this.officerProps) this.officerProps.clipboard.visible = true;
      if (this.fineBundle) this.fineBundle.visible = false;
      caption = 'Officer: "Step out of the vehicle, please."';
      if (this.stopTimer >= 1.8) {
        this.stopPhase = 'talking';
        this.stopTimer = 0;
      }
    } else if (this.stopPhase === 'talking') {
      doorOpenAmount = 0.2;
      const officerYaw = Math.atan2(driverStand.x - officerStand.x, driverStand.z - officerStand.z);
      const driverYaw = Math.atan2(officerStand.x - driverStand.x, officerStand.z - driverStand.z);
      const firstHalf = this.stopTimer < 1.5;
      const officerAnim: HumanAnimState = firstHalf
        ? Math.floor(this.stopTimer * 1.4) % 2 === 0
          ? 'hailing'
          : 'idle'
        : 'idle';
      const driverAnim: HumanAnimState = !firstHalf ? 'hailing' : 'idle';
      this.placeRig(this.officerRig, officerStand.x, officerStand.z, officerYaw, officerAnim, dt, false);
      this.placeRig(this.driverRig, driverStand.x, driverStand.z, driverYaw, driverAnim, dt, false);
      if (this.officerRig) {
        this.officerRig.root.rotation.x = firstHalf ? Math.sin(this.stopTimer * 5.2) * 0.035 : 0;
      }
      if (this.driverRig) {
        this.driverRig.root.rotation.x = !firstHalf ? Math.sin(this.stopTimer * 4.8) * 0.04 : 0;
      }
      if (this.officerProps) this.officerProps.clipboard.visible = true;
      if (this.fineBundle) this.fineBundle.visible = false;
      caption = firstHalf
        ? `Officer: "You caused an accident. Fine is $${this.currentFine}."`
        : `Driver: "Sorry officer, here is the $${this.currentFine} fine."`;
      if (this.stopTimer >= 2.8) {
        this.stopPhase = 'paying_fine';
        this.stopTimer = 0;
      }
    } else if (this.stopPhase === 'paying_fine') {
      doorOpenAmount = 0;
      const officerYaw = Math.atan2(driverStand.x - officerStand.x, driverStand.z - officerStand.z);
      const driverYaw = Math.atan2(officerStand.x - driverStand.x, officerStand.z - driverStand.z);
      const p = clamp01(this.stopTimer / 2.2);

      // Lean slightly toward each other during cash handover
      const lean = Math.sin(p * Math.PI) * 0.075;
      this.placeRig(this.officerRig, officerStand.x, officerStand.z, officerYaw, p > 0.55 ? 'hailing' : 'idle', dt, false);
      this.placeRig(this.driverRig, driverStand.x, driverStand.z, driverYaw, p < 0.7 ? 'hailing' : 'idle', dt, false);
      if (this.officerRig) this.officerRig.root.rotation.x = lean;
      if (this.driverRig) this.driverRig.root.rotation.x = lean;
      if (this.officerProps) this.officerProps.clipboard.visible = true;

      // Animate green fine cash bundle passing from Driver hand -> Officer hand
      if (this.fineBundle) {
        this.fineBundle.visible = true;
        const startX = driverStand.x + Math.sin(driverYaw) * 0.34;
        const startZ = driverStand.z + Math.cos(driverYaw) * 0.34;
        const endX = officerStand.x + Math.sin(officerYaw) * 0.34;
        const endZ = officerStand.z + Math.cos(officerYaw) * 0.34;
        const travel = smoothstep01((p - 0.14) / 0.6);
        this.fineBundle.position.set(
          startX + (endX - startX) * travel,
          1.0 + Math.sin(travel * Math.PI) * 0.18,
          startZ + (endZ - startZ) * travel
        );
        this.fineBundle.rotation.set(0.1, officerYaw + travel * 0.6, Math.sin(travel * Math.PI) * 0.15);
      }

      caption = `Paying $${this.currentFine} fine to the police officer...`;

      if (this.stopTimer >= 2.2 && !this.finePaidThisStop) {
        this.finePaidThisStop = true;
        const fine = this.currentFine;
        this.offenseCount = Math.max(0, this.offenseCount - 1);
        callbacks.onPoliceFine(fine);
        this.stopPhase = 'returning';
        this.stopTimer = 0;
      }
    } else if (this.stopPhase === 'returning') {
      if (this.fineBundle) this.fineBundle.visible = false;
      if (this.officerProps) this.officerProps.clipboard.visible = false;
      const t = smoothstep01(this.stopTimer / 1.9);
      doorOpenAmount = t < 0.85 ? 1 : 0;

      // Driver returns into taxi
      const dx = driverStand.x + (driverDoor.x - driverStand.x) * t;
      const dz = driverStand.z + (driverDoor.z - driverStand.z) * t;
      this.placeRig(
        this.driverRig,
        dx,
        dz,
        Math.atan2(driverDoor.x - driverStand.x, driverDoor.z - driverStand.z),
        'walking',
        dt,
        true
      );
      if (this.driverRig && t > 0.92) this.driverRig.root.visible = false;

      // Officer walks back to police cruiser
      const ox = officerStand.x + (officerDoor.x - officerStand.x) * t;
      const oz = officerStand.z + (officerDoor.z - officerStand.z) * t;
      this.placeRig(
        this.officerRig,
        ox,
        oz,
        Math.atan2(officerDoor.x - officerStand.x, officerDoor.z - officerStand.z),
        'walking',
        dt,
        true
      );
      if (this.officerRig && t > 0.95) this.officerRig.root.visible = false;

      caption = 'Fine paid. Officer and driver returning to vehicles...';

      if (this.stopTimer >= 2.05) {
        this.clearStopActors();
        this.policeState = 'departing';
        policeUnit.timer = 0;
        policeUnit.departDirX = fwdX;
        policeUnit.departDirZ = fwdZ;
      }
    }

    // Close-up side-3/4 camera framing taxi, police car, officer, driver, and cash handover
    const camAnchor = atLocal(6.1, 2.3);
    const lookAnchor = atLocal(1.45, -1.05);
    const stopCamera: StopCameraTarget = {
      camX: camAnchor.x,
      camY: 2.05,
      camZ: camAnchor.z,
      lookX: lookAnchor.x,
      lookY: 1.05,
      lookZ: lookAnchor.z,
    };

    return { doorOpenAmount, stopCamera, caption };
  }

  private placeRig(
    rig: HumanRig | null,
    x: number,
    z: number,
    yawRad: number,
    anim: HumanAnimState,
    dt: number,
    isOfficerWalker: boolean
  ): void {
    if (!rig) return;
    rig.root.visible = true;
    rig.root.position.set(x, 0, z);
    rig.root.rotation.set(0, yawRad, 0);
    if (isOfficerWalker) this.officerPhase += dt * 4.5;
    else this.driverPhase += dt * 3.0;
    animateHumanRig(rig, anim, isOfficerWalker ? this.officerPhase : this.driverPhase, dt);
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
    this.clearStopActors();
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
