import { Stance } from '../3d/vehicles/stance';
import * as THREE from 'three';
import { Actor } from '../3d/actor';
import { loadAndBuildStaff } from '../3d/humanBuilder';
import { CarFrame } from './scenes/carFrame';
import type { Place } from './scenes/drive';
import { gapBetween, keeps, nearestRoom, toBox, type Box } from './scenes/ground';
import { Stretcher } from '../3d/stretcher';
import { wearGloves } from '../3d/humanBuilder';
import { lying, openSides, rearOf, rearRoom, rescuePlans, stretcherWay, plainWay, type RescuePlan } from './scenes/rescuePlace';
import { choosePlaces, Responder, type Streets } from './scenes/responder';
import type { Watched } from './scenes/shot';
import { citySpec } from './trafficManager';
import { dressOfficer, PoliceStop } from './scenes/policeStop';
import { Rescue, Ward, type Patient } from './scenes/rescue';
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
  /** Lays the injured person where there is room. */
  settle: (pedestrianIndex: number, x: number, z: number) => void;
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
  streets: Streets;
  taxi: Box;
  /** All other vehicles, as far as the two may come from. */
  cars: readonly Box[];
  /** Whether the player could see something appear here. */
  seen: (x: number, z: number) => boolean;
  /** Takes a car off the street that blocks it for good. */
  clearAway: (box: Box) => void;
  /** The player sees the rescue through the camera of the scene. */
  watches: boolean;
  /** A police car on patrol near the taxi, which then belongs to the case. */
  takePolice: () => Box | null;
  /** Moves the taxi away from a wall when the driver could not get out. */
  freeDoor: () => void;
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
  way: Responder;
  wheelSpin: number;
  stance: Stance;
  timer: number;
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

const sizeOf = (spec: VehicleSpec) => ({ halfW: spec.chassisWidth / 2, halfL: spec.chassisLength / 2 });
/** People keep this from the taxi's side while they talk. */
const TALK_M = 0.95;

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
  private skipRequested = false;
  private officer: { actor: Actor; undress: () => void } | null = null;
  private medics: [Actor, Actor] | null = null;
  private stretcher: Stretcher | null = null;
  private ward: Ward | null = null;
  private rescue: Rescue | null = null;
  private rescuePatient: Patient | null = null;
  private staffEpoch = 0;
  private textures: TextureBundle | null = null;

  private ambulance: EmergencyUnit | null = null;
  private ambulanceState: 'idle' | 'en_route' | 'rescuing' | 'departing' = 'idle';
  private injuredPedIndex = -1;
  /** Others who were hurt and wait for their turn. */
  private waiting: { index: number; x: number; z: number }[] = [];
  private accidentX = 0;
  private accidentZ = 0;
  private call: TriggerAccidentArgs | null = null;
  private plan: RescuePlan | null = null;
  private taxiAt = { x: 0, z: 0 };
  private taxi: Box | null = null;
  private floor: EmergencyStage['floor'] = () => 0;
  private taxiKmh = 0;
  /** Until the next look for a way or a place. */
  private policeWait = 0;
  private ambulanceWait = 0;
  private tries = 0;
  private respawns = 0;
  /** Looks for a way that found none, with the rescue over. */
  private noWay = 0;
  /** So long the police car stays back to let the ambulance through. */
  private yieldS = 0;
  /** Since the rescue is over. */
  private aloneS = 0;
  private ambulanceTries = 0;
  private failed: Place[] = [];
  private lostS = 0;
  private officerFrom: [number, number] = [0, 0];
  /** How often there was no good way and a vehicle was put in its place; a check counts them. */
  readonly makeshift = { police: 0, noPolice: 0, noAmbulance: 0 };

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

  /** Where help is needed or on its way: the streets there are kept a little emptier. */
  get place(): { x: number; z: number } | null {
    return this.call || this.ambulanceState !== 'idle' ? { x: this.accidentX, z: this.accidentZ } : null;
  }

  /** What people nearby stop to look at. */
  get attention(): { x: number; z: number } | null {
    return this.ambulanceState === 'en_route' || this.ambulanceState === 'rescuing' ? { x: this.accidentX, z: this.accidentZ } : null;
  }

  /** Units that drive with their siren on. */
  get sirens(): { x: number; z: number; headingRad: number }[] {
    const out: { x: number; z: number; headingRad: number }[] = [];
    if (this.police && this.policeState === 'chasing') out.push(this.police.way);
    if (this.ambulance && (this.ambulanceState === 'en_route' || this.ambulanceState === 'departing')) out.push(this.ambulance.way);
    return out;
  }

  get stopLine(): string | undefined {
    return this.policeState !== 'stop_sequence' ? undefined : (this.stop?.line ?? (this.rescue?.timeline.is('load', 'climb', 'shut') ? 'rescued' : this.stopTimer < 2.2 && !this.helping ? 'sayPolice' : undefined));
  }

  /** The driver is part of the scene now and not steering. */
  get actsDriver(): boolean {
    return this.stop !== null;
  }

  /** Rescue first, then the police: one scene at a time. */
  get showing(): 'rescue' | 'police' {
    return this.policeState === 'stop_sequence' && !this.stop && !this.rescueShown && this.ambulanceNear && this.inSight ? 'rescue' : 'police';
  }

  /** Still at the place of the accident, or only just driving off. */
  private get ambulanceNear(): boolean {
    const a = this.ambulance;
    if (!a) return false;
    if (this.ambulanceState === 'departing') return Math.hypot(a.way.x - this.accidentX, a.way.z - this.accidentZ) < 16;
    return this.ambulanceState === 'en_route' || this.ambulanceState === 'rescuing';
  }

  /** The two vehicles as they stand now. */
  get boxes(): Box[] {
    return [this.police, this.ambulance].flatMap((u) => (u ? [{ ...u.way.box, height: u.spec.chassisHeight }] : []));
  }

  /** The places they are on their way to. */
  get claims(): Box[] {
    return [this.police, this.ambulance].flatMap((u) => (u?.way.place ? [{ ...u.way.claim, height: u.spec.chassisHeight }] : [])).concat([...this.ambulanceLane, ...this.awayLane].map((b) => ({ ...b, soft: true, height: 2.6 })));
  }

  /** Where the ambulance will pass when it drives off: no place for a camera. */
  private get awayLane(): Box[] {
    const way = this.ambulance?.way;
    if (!way || this.ambulanceState === 'en_route' || !way.arrived && this.ambulanceState === 'rescuing') return [];
    const { x, z, headingRad: h, size } = way;
    const on = this.ambulanceState === 'departing' ? way.lane.slice(0, 12) : [];
    return [...on, { x: x + Math.sin(h) * 8, z: z + Math.cos(h) * 8, headingRad: h, halfW: size.halfW + 0.5, halfL: 8 + size.halfL }];
  }

  /** Far from the taxi there is nothing to show: the streets there may not even be drawn. */
  private get inSight(): boolean {
    return Math.hypot(this.taxiAt.x - this.accidentX, this.taxiAt.z - this.accidentZ) < 40;
  }

  /** People are at work at the place of the accident, or about to be. */
  get atWork(): boolean {
    return this.plan !== null && this.inSight && (this.ambulanceState === 'rescuing' || (this.ambulanceState === 'en_route' && (this.ambulance?.way.left ?? 99) < 14));
  }

  /** What traffic has to keep clear of: the vehicles, and the ground on which people work. */
  get keepOut(): Box[] {
    // A moving one also needs what lies just ahead of it
    const out = [this.police, this.ambulance].flatMap((u) => {
      if (!u) return [];
      const { way } = u;
      const more = way.reversing ? 0 : way.speedMs * 0.45;
      return [{ ...way.box, x: way.x + Math.sin(way.headingRad) * more, z: way.z + Math.cos(way.headingRad) * more, halfL: way.size.halfL + more }];
    });
    if (this.plan && (this.ambulanceState === 'rescuing' || (this.ambulanceState === 'en_route' && (this.ambulance?.way.left ?? 99) < 12))) {
      out.push(rearRoom(this.plan.place.box));
      for (const p of this.plan.way) out.push({ ...p, headingRad: 0, halfW: 0.8, halfL: 0.8 });
    }
    return out;
  }

  /** Who is to be seen in a scene, at the places where they will be. */
  cast(kind: 'rescue' | 'police', car: CarFrame): Watched[] {
    if (kind === 'rescue') {
      if (this.rescue) return this.rescue.frameOf(this.rescue.phase).people;
      const { plan } = this;
      if (!plan) return [];
      const patient = this.rescuePatient?.position ?? { x: this.accidentX, z: this.accidentZ };
      // Until the ambulance is about to arrive there is only the injured person to look at
      if (!this.arrives) return [{ x: patient.x, z: patient.z, head: 0.4, body: 0.25 }];
      const rear = rearOf(plan.place.box, 1.2);
      const beside = plan.way[plan.way.length - 1];
      const other = { x: 2 * patient.x - beside.x, z: 2 * patient.z - beside.z };
      return [
        { x: patient.x, z: patient.z, head: 0.35, body: 0.25 },
        { ...beside, head: 1.35, body: 0.7 },
        { ...other, head: 1.2, body: 0.7 },
        { ...rear, head: 1.6, body: 1, weight: 0.8 },
      ];
    }
    const v = new THREE.Vector3();
    if (this.stop?.apart && this.officer && this.patrol) {
      // At the police car: he and his door, and where he goes
      const { x, z } = this.officer.actor.position;
      this.patrol.model.root.localToWorld(v.set(this.patrol.driverSide * (this.patrol.halfW + 0.5), 0, this.patrol.driverSeat.z + 0.9));
      return [{ x, z, head: 1.5, body: 1 }, { x: v.x, z: v.z, head: 1.5, body: 0.9, weight: 0.7 }];
    }
    const s = car.driverSide * (car.halfW + TALK_M);
    return [car.driverSeat.z - 0.26, car.driverSeat.z - 1.28].map((z) => {
      car.model.root.localToWorld(v.set(s, 0, z));
      return { x: v.x, z: v.z, head: 1.6, body: 0.55 };
    });
  }

  /** Counts how often the police car was set down for the scene: the picture has to cut then. */
  moved = 0;

  /** Changes when the picture has to move from the police car to the taxi or back. */
  get scenePlace(): string {
    if (this.rescue && !this.stop) return `rescue ${this.rescue.phase} ${this.rescue.cuts}`;
    if (!this.stop && this.ambulanceState === 'en_route' && this.plan) return this.arrives ? 'arrival' : 'waiting';
    return this.stop?.apart ? 'police car' : 'taxi';
  }

  private get arrives(): boolean {
    return this.ambulanceState !== 'en_route' || (this.ambulance?.way.left ?? 99) < 16;
  }

  /** The side from which this part of the rescue is best seen. */
  get wish(): { from: number; near: number; far: number } | undefined {
    return this.rescue ? { from: this.rescue.frameOf(this.rescue.phase).from, near: 3.9, far: 6.8 } : undefined;
  }

  /** Who is out of a car now, where they are. */
  castNow(kind: 'rescue' | 'police', driver: Actor | null): Watched[] {
    const standing = (a: Actor): Watched => ({ x: a.position.x, z: a.position.z, head: 1.55, body: 1 });
    if (kind === 'rescue') {
      if (!this.rescue || !this.medics || !this.rescuePatient) return [];
      // Each part has its people in the picture; only something that drives in between asks for another place
      return this.rescue.frameOf(this.rescue.phase).people;
    }
    if (!this.stop || !this.officer) return [];
    const out = [standing(this.officer.actor)];
    if (driver && !this.stop.timeline.is('halt', 'exitOpen', 'exitLegs', 'exitRise', 'come', 'look', 'greet', 'ask', 'open', 'swing', 'sit', 'legs', 'shut', 'go', 'backRise', 'backLegs', 'backShut')) out.push(standing(driver));
    return out;
  }

  preloadStaff(textures: TextureBundle): void {
    this.textures = textures;
    void this.callStaff();
  }

  skipStop(): void {
    if (this.stop) {
      this.stop.skip();
      return;
    }
    this.rescueShown = true;
    if (this.policeState === 'stop_sequence') this.skipRequested = true;
  }

  /** Loads the officer and the paramedics while their cars are still on the way. */
  private async callStaff(): Promise<void> {
    const { textures } = this;
    if (!textures || this.staffEpoch > 0) return;
    const epoch = ++this.staffEpoch;
    try {
      const [officer, a, b] = await Promise.all([loadAndBuildStaff('officer', textures), loadAndBuildStaff('medic', textures), loadAndBuildStaff('medic_b', textures)]);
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
      this.medics.forEach((m) => wearGloves(m.rig.root));
      this.stretcher = new Stretcher();
    } catch (err) {
      console.warn('Accident scene without people:', err);
      this.staffEpoch = 0;
    }
  }

  /** `about` 'rules' brings only the police, for somebody who will not hear a warning. */
  triggerAccidentResponse(args: TriggerAccidentArgs, callbacks: EmergencyCallbacks, about: 'person' | 'rules' = 'person'): void {
    if (about === 'rules' && this.policeState !== 'idle' && this.policeState !== 'departing') return;
    this.textures = args.textures;
    void this.callStaff();

    // 1. Dispatch or escalate Police pursuit (do not interrupt an active stop cutscene)
    if (this.policeState !== 'stop_sequence') {
      this.offenseCount++;
      this.about = about;
      this.currentFine = about === 'rules' ? 80 : Math.min(350, 150 + (this.offenseCount - 1) * 50);

      this.call = args;
      if (!this.police || this.policeState !== 'chasing') {
        this.removeUnit(this.police);
        this.police = null;
        this.policeState = 'chasing';
        this.policeCloseTimer = 0;
        this.policeEvadeTimer = 0;
        // After the ambulance, whose way it must not block
        this.policeWait = about === 'rules' ? 0.2 : 0.6;
        this.lostS = 0;
        this.respawns = 0;
        this.noWay = 0;
        this.yieldS = 0;
        callbacks.onNotice('policeAlerted');
      } else {
        this.policeEvadeTimer = 0;
        callbacks.onNotice('fineHigher');
      }
    }

    if (about === 'rules') return;

    // Help is already at work for somebody else: this one is next, by the same ambulance
    if (args.pedestrianIndex >= 0 && this.injuredPedIndex >= 0 && this.injuredPedIndex !== args.pedestrianIndex && (this.ambulanceState === 'en_route' || this.ambulanceState === 'rescuing')) {
      if (!this.waiting.some((w) => w.index === args.pedestrianIndex)) this.waiting.push({ index: args.pedestrianIndex, x: args.accidentX, z: args.accidentZ });
      callbacks.onNotice('ambulanceToo');
      return;
    }
    if (this.ambulanceState === 'departing' && args.pedestrianIndex >= 0) {
      this.waiting.push({ index: args.pedestrianIndex, x: args.accidentX, z: args.accidentZ });
      return;
    }

    // 2. Dispatch Ambulance to injured pedestrian
    this.accidentX = args.accidentX;
    this.accidentZ = args.accidentZ;
    this.injuredPedIndex = args.pedestrianIndex;

    this.call = args;
    this.endRescue();
    this.plan = null;
    this.ambulanceState = 'en_route';
    // Until the injured person lies still
    this.ambulanceWait = 0.35;
    this.ambulanceTries = 0;
  }

  private makeUnit(kind: 'police' | 'ambulance'): EmergencyUnit {
    const { city, textures, isSoftwareGl } = this.call!;
    const spec = kind === 'police' ? getSpec('police_sedan') : citySpec(getSpec('ambulance'), city.id);
    const unit: EmergencyUnit = { kind, model: null, beacons: null, spec, way: new Responder(sizeOf(spec)), wheelSpin: 0, stance: new Stance(), timer: 0 };
    if (kind === 'police') this.police = unit;
    else this.ambulance = unit;
    this.attachUnitModel(unit, city, textures, isSoftwareGl, kind === 'police' ? 'PD-911' : 'EMS-112');
    return unit;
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
      // The officer at the wheel is the one who gets out
      noDriver: true,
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
      model.root.position.set(unit.way.x, 0, unit.way.z);
      model.root.rotation.set(0, unit.way.headingRad, 0);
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

  private beginStopSequence(stage: EmergencyStage): void {
    this.endStop();
    stage.freeDoor();
    this.policeWait = 0;
    this.tries = 0;
    this.policeState = 'stop_sequence';
    this.stopTimer = 0;
    this.aloneS = 0;
    this.rescueShown = false;
    this.skipRequested = false;
  }

  private endStop(): void {
    this.stop?.dispose();
    this.stop = null;
    if (this.officer) this.officer.actor.rig.root.visible = false;
  }

  // ---- Coming, standing and leaving ------------------------------------------------

  private get ambulanceLane(): Box[] {
    return this.ambulanceState === 'en_route' ? (this.ambulance?.way.lane ?? []) : [];
  }

  /** The rescue comes first; until it is over the police wait. */
  private get helping(): boolean {
    // Until the doors are shut there is only one thing to look at
    if (this.rescue) return !this.rescue.timeline.past('shut');
    // An ambulance that cannot get out of a dead end does not keep the player waiting
    if (this.ambulanceState === 'departing' && (this.ambulance?.timer ?? 0) > 14) return false;
    if (this.inSight && (this.ambulanceNear || this.ambulanceState === 'en_route')) return true;
    return Boolean(this.ambulance && this.police && gapBetween(this.ambulance.way.box, this.police.way.box) < 6);
  }

  /** Everything that stands in the way of one of the two. */
  private around(unit: 'police' | 'ambulance', stage: EmergencyStage, parked = false, patient = true): Box[] {
    // Room to the taxi: it is neither pushed nor shut in. For the talk at the window the police come closer
    const wide = unit === 'ambulance' ? (this.ambulanceTries < 3 ? 5 : 0) : this.policeState === 'chasing' && (this.police?.way.waitedS ?? 0) < 2 ? 3.5 : 0;
    const out: Box[] = [{ ...stage.taxi, halfL: stage.taxi.halfL + wide, halfW: stage.taxi.halfW + Math.min(0.5, wide) }];
    const other = unit === 'police' ? this.ambulance : this.police;
    // The other one needs room to open its doors and to get away again
    if (other) for (const b of [other.way.box, other.way.claim]) out.push(unit === 'police' ? { ...b, halfW: b.halfW + 1.25, halfL: b.halfL + 1.25 } : b);
    if (this.plan && this.ambulanceState !== 'departing' && this.ambulanceState !== 'idle') {
      if (unit === 'police') {
        out.push(this.plan.place.box, rearRoom(this.plan.place.box));
        for (const p of this.plan.way) out.push({ ...p, headingRad: 0, halfW: 0.6, halfL: 0.6, soft: true });
      }
    }
    if (patient && this.injuredPedIndex >= 0 && this.ambulanceState !== 'departing') out.push({ ...lying(this.accidentX, this.accidentZ, 0), halfW: 1.2, halfL: 1.2, soft: true });
    // Cars that stand now may stand for long
    if (parked) out.push(...stage.cars);
    return out;
  }

  private bringPolice(dt: number, stage: EmergencyStage): void {
    if ((this.policeWait -= dt) > 0 || !this.call) return;
    this.policeWait = 0.35;
    // Brief head start for the ambulance so police do not block its initial route
    if (this.ambulanceState === 'en_route' && !this.ambulance && this.ambulanceTries < 1) return;
    const { taxi, streets } = stage;
    const others = this.around('police', stage);
    const size = sizeOf(getSpec('police_sedan'));
    // One that is on patrol right here sees it and switches its lights on
    const near = this.respawns === 0 ? stage.takePolice() : null;
    if (near) {
      const [place] = choosePlaces(streets, near, 8, size, [{ ...taxi, halfW: taxi.halfW + 1.6, halfL: taxi.halfL + 1.6 }, ...stage.cars.filter((c) => Math.hypot(c.x - near.x, c.z - near.z) > 0.5)], (p) => Math.hypot(p.box.x - near.x, p.box.z - near.z) + Math.abs(Math.atan2(Math.sin(p.box.headingRad - near.headingRad), Math.cos(p.box.headingRad - near.headingRad))) * 4);
      if (place) {
        const unit = this.makeUnit('police');
        unit.way = new Responder(size);
        unit.way.putAt(streets, place);
        unit.way.place = null;
        return;
      }
    }
    const behind = { x: taxi.x - Math.sin(taxi.headingRad) * 9, z: taxi.z - Math.cos(taxi.headingRad) * 9 };
    const places = choosePlaces(streets, behind, 26, size, others, (p) => Math.hypot(p.box.x - behind.x, p.box.z - behind.z) + Math.abs(p.offset) * 2 + (Math.cos(p.box.headingRad - taxi.headingRad) < 0.3 ? 9 : 0));
    const lane = this.ambulanceLane;
    const way = new Responder(size);
    let last: Place | null = null;
    let tries = 0;
    for (const place of places) {
      if (last && Math.hypot(last.box.x - place.box.x, last.box.z - place.box.z) < 5) continue;
      last = place;
      // Every new look goes on where the last one gave up
      if (tries++ < (this.respawns % 5) * 5) continue;
      if (tries > (this.respawns % 5) * 5 + 6) break;
      if (!way.comeFromAfar(streets, place, others, stage.cars, stage.seen, lane)) continue;
      const unit = this.makeUnit('police');
      unit.way = way;
      // It follows the taxi from now on
      way.place = null;
      return;
    }
    // No street leads here
    this.respawns++;
    if (!this.helping && ++this.noWay > 20) {
      this.makeshift.noPolice++;
      this.policeState = 'idle';
    }
  }

  private bringAmbulance(dt: number, callbacks: EmergencyCallbacks, stage: EmergencyStage): void {
    if ((this.ambulanceWait -= dt) > 0 || !this.call) return;
    this.ambulanceWait = 0.45;
    const patient = this.layDown(callbacks, stage);
    if (!patient) return this.callOff(callbacks);
    const spec = citySpec(getSpec('ambulance'), this.call.city.id);
    // What failed a moment ago is not tried again at once
    if (this.ambulanceTries % 3 === 0) this.failed = [];
    const { failed } = this;
    const before = failed.length;
    // On full streets: whoever stands in the way unseen can be sent elsewhere, and in the end whoever is not right there
    const cars = this.ambulanceTries < 3 ? stage.cars : stage.cars.filter((c) => (this.ambulanceTries < 6 ? stage.seen(c.x, c.z) : Math.hypot(c.x - patient.x, c.z - patient.z) < 13));
    const others = [...this.around('ambulance', stage, false, false), ...cars];
    for (const plan of rescuePlans(stage.streets, patient, sizeOf(spec), others, failed)) {
      const way = new Responder(sizeOf(spec));
      if (way.comeFromAfar(stage.streets, plan.place, [...others, patient], cars, stage.seen)) {
        this.plan = plan;
        // A car nobody sees was not in the reckoning, so it may stand right where this one starts
        for (const c of stage.cars) if (gapBetween(c, way.box) < 0.8) stage.clearAway(c);
        this.makeUnit('ambulance').way = way;
        return;
      }
      failed.push(plan.place);
      if (failed.length > before + 6) break;
    }
    // If only the police car leaves no room, the ambulance comes when that is gone
    if (++this.ambulanceTries <= 6) return;
    // No street leads here just now. Somebody who is hurt never waits in vain: it stands there then, if possible where nobody is looking
    const plans = [...rescuePlans(stage.streets, patient, sizeOf(spec), [...this.around('ambulance', stage, false, false), ...stage.cars], [])];
    const plan = plans.find((p) => !stage.seen(p.place.box.x, p.place.box.z)) ?? plans[0] ?? [...rescuePlans(stage.streets, patient, sizeOf(spec), this.around('ambulance', stage, false, false), [])][0];
    if (!plan && this.ambulanceTries < 12) return;
    this.makeshift.noAmbulance++;
    if (!plan) return this.callOff(callbacks);
    this.plan = plan;
    const unit = this.makeUnit('ambulance');
    unit.way = new Responder(sizeOf(spec));
    this.setDown(unit, plan.place, stage);
  }

  /** Puts a vehicle where it should stand. Whoever is standing there goes elsewhere first. */
  private setDown(unit: EmergencyUnit, place: Place, stage: EmergencyStage): void {
    for (const c of stage.cars) if (gapBetween(c, place.box) < 0.8) stage.clearAway(c);
    unit.way.putAt(stage.streets, place);
    if (!unit.model) return;
    // At once, not with the next picture: the camera asks this very moment where doors and people are
    unit.model.root.position.set(unit.way.x, unit.model.root.position.y, unit.way.z);
    unit.model.root.rotation.set(0, unit.way.headingRad, 0);
    unit.model.root.updateMatrixWorld(true);
  }

  /** The injured person, moved out from under a car or out of a wall if need be. */
  private layDown(callbacks: EmergencyCallbacks, stage: EmergencyStage): Box | null {
    const patient = callbacks.patientAt(this.injuredPedIndex);
    if (!patient) return null;
    const box = lying(patient.position.x, patient.position.z, patient.yaw);
    // With room beside them for the stretcher and those who help
    const around = [stage.taxi, ...stage.cars, ...this.boxes];
    const free = nearestRoom(stage.streets.ground, box, around, 0.5, 9, (at) => openSides(stage.streets.ground, at, around).length > 0);
    if (free && Math.hypot(free.x - box.x, free.z - box.z) > 0.05) {
      callbacks.settle(this.injuredPedIndex, free.x, free.z);
      Object.assign(box, free);
    }
    [this.accidentX, this.accidentZ] = [box.x, box.z];
    return box;
  }

  /** Nobody to help any more, or no way to them: they get up by themselves. */
  private callOff(callbacks: EmergencyCallbacks): void {
    if (this.injuredPedIndex >= 0) callbacks.onAmbulanceRescued(this.injuredPedIndex);
    this.injuredPedIndex = -1;
    this.removeUnit(this.ambulance);
    this.ambulance = null;
    this.plan = null;
    this.ambulanceState = 'idle';
  }

  /** Where the officer gets out of the police car, and whether the way to the taxi's window is free. */
  private officerDoor(box: Box, car: CarFrame): { x: number; z: number } {
    const s = car.driverSide * (box.halfW + 0.6);
    const [sin, cos] = [Math.sin(box.headingRad), Math.cos(box.headingRad)];
    return { x: box.x + cos * s + sin * 0.4, z: box.z - sin * s + cos * 0.4 };
  }

  /** What the way of the officer costs from a place of the police car; null when it is no place. */
  private officerWay(box: Box, car: CarFrame, stage: EmergencyStage): number | null {
    const { ground } = stage.streets;
    const door = this.officerDoor(box, car);
    if (!ground.clear(door.x, door.z, 0.3)) return null;
    const v = new THREE.Vector3(car.driverSide * (car.halfW + TALK_M), 0, car.driverSeat.z);
    car.model.root.localToWorld(v);
    const far = Math.hypot(v.x - door.x, v.z - door.z);
    let blocked = 0;
    const others = [...this.around('police', stage), ...stage.cars].filter((b) => b !== stage.taxi);
    const n = Math.ceil(far / 0.5);
    for (let i = 1; i < n; i++) {
      const [x, z] = [door.x + ((v.x - door.x) * i) / n, door.z + ((v.z - door.z) * i) / n];
      if (!ground.clear(x, z, 0.25) || others.some((o) => toBox(o, x, z) < 0.25)) blocked++;
      if (toBox(stage.taxi, x, z) < 0.05) blocked += 0.15;
    }
    if (blocked >= 2) return null;
    return far + blocked * 4;
  }

  private putNear(unit: EmergencyUnit, car: CarFrame, stage: EmergencyStage): void {
    const others = [...this.around('police', stage), ...stage.cars];
    for (const reach of [17, 32]) {
      const [place] = choosePlaces(stage.streets, stage.taxi, reach, unit.way.size, others, (p) => this.officerWay(p.box, car, stage) ?? (reach > 17 ? 100 + Math.hypot(p.box.x - stage.taxi.x, p.box.z - stage.taxi.z) + (stage.seen(p.box.x, p.box.z) ? 60 : 0) : null));
      if (!place) continue;
      // Better a little further off than set down before the player's eyes
      if (reach === 17 && stage.seen(place.box.x, place.box.z) && choosePlaces(stage.streets, stage.taxi, 32, unit.way.size, others, (p) => (stage.seen(p.box.x, p.box.z) ? null : Math.hypot(p.box.x - stage.taxi.x, p.box.z - stage.taxi.z))).length > 0) continue;
      this.makeshift.police++;
      this.moved++;
      this.setDown(unit, place, stage);
      return;
    }
  }

  /** Drives the police car to a place from which the officer can walk to the driver. */
  private parkPolice(unit: EmergencyUnit, car: CarFrame, stage: EmergencyStage): boolean {
    const { taxi, streets } = stage;
    const others = [...this.around('police', stage), ...stage.cars.filter((c) => gapBetween(c, taxi) < 18)];
    const behind = (b: Box) => (b.x - taxi.x) * Math.sin(taxi.headingRad) + (b.z - taxi.z) * Math.cos(taxi.headingRad);
    const rate = (box: Box) => {
      const far = this.officerWay(box, car, stage);
      if (far === null) return null;
      return Math.abs(far - 5) + (behind(box) > 0 ? 3 : 0) + (Math.cos(box.headingRad - taxi.headingRad) < 0.5 ? 2 : 0);
    };
    const places = choosePlaces(streets, taxi, 17, unit.way.size, others, (p) => {
      const s = rate(p.box);
      return s === null ? null : s + streets.ground.offRoad(p.box) * 12;
    });
    const still = unit.way.arrived;
    let round: { place: Place; far: number } | null = null;
    let last: Place | null = null;
    let tries = 0;
    // The ambulance has to get past, unless there is nowhere else
    const lane = this.ambulanceLane;
    const inLane = (b: Box) => lane.some((l) => gapBetween(l, b) < 0.1);
    for (const place of places) {
      if (inLane(place.box) || (last && Math.hypot(last.box.x - place.box.x, last.box.z - place.box.z) < 1.4)) continue;
      last = place;
      if (tries++ < (this.tries % 4) * 8) continue;
      if (tries > (this.tries % 4) * 8 + 10) break;
      if (!unit.way.goTo(streets, place, others)) continue;
      if (unit.way.left < 45) return true;
      if (!round || unit.way.left < round.far) round = { place, far: unit.way.left };
      unit.way.place = null;
    }
    // It may be standing well already
    if (still && !inLane(unit.way.box) && rate(unit.way.box) !== null && others.every((o) => keeps(unit.way.box, o, 1.55))) {
      unit.way.halt();
      return true;
    }
    // Once round the block is better than not at all
    if (round && unit.way.goTo(streets, round.place, others)) return true;
    if (this.helping) {
      // No place while the ambulance stands there. Only out of its way, and a new look afterwards
      if (inLane(unit.way.box)) unit.way.backUp(12);
      return false;
    }
    if (++this.tries === 2) unit.way.backUp(9);
    if (this.tries < 7 || stage.seen(unit.way.x, unit.way.z)) return false;
    // Never before the player's eyes; if there is no such place the scene begins with a cut
    const hidden = places.find((p) => !stage.seen(p.box.x, p.box.z));
    if (!hidden) return false;
    this.makeshift.police++;
    unit.way.putAt(streets, hidden);
    return true;
  }

  update(
    dt: number,
    playerX: number,
    playerZ: number,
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
    this.taxiAt = { x: playerX, z: playerZ };
    this.taxi = stage.taxi;
    this.floor = stage.floor;
    this.drivingSide = stage.streets.graph.drivingSide;
    this.taxiKmh = playerSpeedKmh;
    const blinkLeft = Math.floor(this.strobeTime * 8) % 2 === 0;
    let policeDist = 999;
    let ambDist = 999;

    const { taxi } = stage;
    if (this.policeState === 'chasing' && !this.police) this.bringPolice(dt, stage);

    // 1. Update Police Unit
    if (this.police) {
      const p = this.police;
      p.timer += dt;
      policeDist = Math.hypot(playerX - p.way.x, playerZ - p.way.z);

      if (this.policeState === 'chasing') {
        const others = this.around('police', stage);
        const top = policeDist > 18 ? 25 : policeDist > 10 ? 15 : Math.max(3, playerSpeedKmh / 3.6 + 1);
        this.yieldS = Math.max(0, this.yieldS - dt);
        if ((this.policeWait -= dt) <= 0 && this.yieldS <= 0) {
          this.policeWait = 0.9;
          if (p.way.chase(stage.streets, taxi, others)) this.lostS = 0;
          else this.lostS += 0.9;
        }
        const lets = this.yieldS <= 0 && p.way.enters(this.ambulanceLane);
        if (!p.way.advance(dt, lets ? 0 : top, [...others, ...stage.cars]) && this.yieldS <= 0) {
          if (p.way.goRound(stage.streets, others)) p.way.chase(stage.streets, taxi, [...others, ...stage.cars]);
        }
        // Out of sight and without a way: another car takes over nearer by
        this.unblock(p, stage);
        const late = p.timer > (playerSpeedKmh < 5 ? 8 : 28) && policeDist > 45;
        if ((this.lostS > 5 || late) && policeDist > 34 && !stage.seen(p.way.x, p.way.z) && this.respawns < 6) {
          this.respawns++;
          this.removeUnit(this.police);
          this.police = null;
          this.policeWait = 0;
          this.lostS = 0;
        }

        // Whoever slows down with the police behind him is let stop
        const waits = (playerSpeedKmh < 15 && (p.way.arrived || lets) && policeDist < 22) || (playerSpeedKmh < 5 && (((p.way.arrived || lets) && policeDist < 40) || (p.timer > 14 && policeDist < 26) || p.timer > 34));
        if ((policeDist < 10.5 && playerSpeedKmh < 26) || waits) {
          this.policeCloseTimer += dt * 1.6;
        } else if (policeDist < 12.8) {
          this.policeCloseTimer += dt;
        } else {
          this.policeCloseTimer = Math.max(0, this.policeCloseTimer - dt * 0.6);
        }

        // Not while somebody is getting in or out, or saying goodbye
        if (this.policeCloseTimer >= 1.9 && !stage.occupied) {
          this.beginStopSequence(stage);
        } else {
          this.policeEvadeTimer = policeDist > 115 ? this.policeEvadeTimer + dt : 0;
          if (this.policeEvadeTimer >= 8.5 || p.timer > 75) {
            this.sendOff(p, stage);
            this.policeState = 'departing';
            callbacks.onPoliceEvaded();
          }
        }
      } else if (this.policeState === 'stop_sequence') {
        this.updateStop(dt, p, callbacks, stage);
      } else if (this.policeState === 'departing' && this.driveOff(dt, p, 'police', stage)) {
        this.removeUnit(this.police);
        this.police = null;
        this.policeState = 'idle';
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
    // Nobody who is hurt gets up or is forgotten, wherever the taxi is by now
    for (const w of this.waiting) callbacks.patientAt(w.index);
    if (this.waiting.length > 0 && this.call && (this.ambulanceState === 'idle' || (this.ambulanceState === 'departing' && this.ambulance))) {
      const next = this.waiting[0];
      [this.injuredPedIndex, this.accidentX, this.accidentZ] = [next.index, next.x, next.z];
      this.plan = null;
      const a = this.ambulance;
      if (!a) {
        this.waiting.shift();
        this.ambulanceState = 'en_route';
        this.ambulanceWait = 0.8;
        this.ambulanceTries = 0;
      } else if (a.timer < 0.5 || Math.floor(a.timer) !== Math.floor(a.timer - dt)) {
        // From one to the next, as long as a street leads there
        this.replan(a, callbacks, stage);
        if (this.plan) {
          this.waiting.shift();
          this.ambulanceState = 'en_route';
          a.timer = 0;
          this.ambulanceWait = 0.8;
        } else this.injuredPedIndex = -1;
      }
    }
    if (this.ambulanceState === 'en_route' && !this.ambulance) this.bringAmbulance(dt, callbacks, stage);
    if (this.ambulance) {
      const a = this.ambulance;
      a.timer += dt;
      ambDist = Math.hypot(this.accidentX - a.way.x, this.accidentZ - a.way.z);

      if (this.ambulanceState === 'en_route') {
        const others = this.around('ambulance', stage);
        if (!a.way.advance(dt, 19, [...others, ...stage.cars])) a.way.goRound(stage.streets, [...others, ...stage.cars]);
        // Somebody has taken the place, or the taxi has moved into it
        if ((this.ambulanceWait -= dt) <= 0 && this.plan) {
          this.ambulanceWait = 0.7;
          const taken = [taxi, ...(this.police ? [this.police.way.box] : []), ...stage.cars.filter((c) => a.way.left < 16 && gapBetween(c, a.way.box) > 0)];
          if (a.way.left > 5 && taken.some((o) => gapBetween(o, this.plan!.place.box) < 1.2)) this.replan(a, callbacks, stage);
        }
        this.unblock(a, stage);
        this.letThrough(a, stage);
        if (!a.way.arrived && a.way.waitedS > 4 && this.ambulanceWait > 0.6 && this.fromHere(a, callbacks, stage)) a.way.halt();
        if (a.way.arrived) {
          this.ambulanceState = 'rescuing';
          a.timer = 0;
          this.layDown(callbacks, stage);
        } else if (a.timer > 18 && this.plan && (a.timer > 24 || !(stage.seen(a.way.x, a.way.z) || stage.seen(this.plan.place.box.x, this.plan.place.box.z)))) {
          // Stuck for good: the last stretch is left out, if possible while nobody looks
          this.makeshift.noAmbulance++;
          this.setDown(a, this.plan.place, stage);
          a.timer = 0;
        } else if (a.timer > 40) this.callOff(callbacks);
      } else if (this.ambulanceState === 'rescuing') {
        a.way.speedMs = 0;
        const patient = callbacks.patientAt(this.injuredPedIndex);
        if (!this.rescue && this.medics && this.wardOf(a) && patient && a.timer < 8 && a.timer > 0.15) {
          const stays = callbacks.staysHere(this.injuredPedIndex);
          const lies = lying(patient.position.x, patient.position.z, patient.yaw);
          const others = this.around('ambulance', stage, true, false);
          const found = stretcherWay(stage.streets.ground, a.way.box, lies, others);
          // Somebody in the way may move on in a moment
          if (found || a.timer > 2) {
            const way = found ?? plainWay(a.way.box, lies, this.plan?.side ?? 1);
            this.plan = { place: a.way.place ?? this.plan!.place, ...way };
            const { ground } = stage.streets;
            const ward = this.wardOf(a)!;
            ward.frame.around = { ground, others: () => others.filter((o) => !o.soft) };
            const near = [...others, a.way.box].filter((o) => !o.soft && Math.hypot(o.x - lies.x, o.z - lies.z) < 25);
            this.rescue = new Rescue(this.medics, ward, this.stretcher!, patient, stage.floor, !stays, way.way, way.alongside, (x, z) => ground.clear(x, z, 0.24) && near.every((o) => toBox(o, x, z) > 0.26));
            this.rescuePatient = patient;
          }
        }
        const over = this.rescue ? this.rescue.update(dt, stage.watches) : a.timer > 8 || !patient;
        if (this.rescue && this.rescuePatient && !callbacks.staysHere(this.injuredPedIndex)) callbacks.carry(this.injuredPedIndex, this.rescuePatient);
        if (over) {
          const rescuedIdx = this.injuredPedIndex;
          this.endRescue();
          this.injuredPedIndex = -1;
          this.plan = null;
          this.sendOff(a, stage);
          this.ambulanceState = 'departing';
          a.way.keepM = 2;
          if (rescuedIdx >= 0) callbacks.onAmbulanceRescued(rescuedIdx);
          if (this.policeState !== 'stop_sequence') callbacks.onNotice('rescued');
        }
      } else if (this.ambulanceState === 'departing' && this.driveOff(dt, a, 'ambulance', stage)) {
        this.removeUnit(this.ambulance);
        this.ambulance = null;
        this.ambulanceState = 'idle';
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
        ? Math.hypot(playerX - (this.ambulance?.way.x ?? 999), playerZ - (this.ambulance?.way.z ?? 999))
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

  /** The police car stands in the way of the ambulance: it goes back, or comes again later. */
  private letThrough(ambulance: EmergencyUnit, stage: EmergencyStage): void {
    const { police } = this;
    const { blocker, waitedS } = ambulance.way;
    if (!police || this.stop || !blocker || waitedS < 1.2 || this.yieldS > 0 || gapBetween(blocker, police.way.box) > 0.1) return;
    this.yieldS = 3;
    if (waitedS < 5 && police.way.backUp(14)) return;
    if (waitedS < 8 && stage.seen(police.way.x, police.way.z)) return;
    this.removeUnit(this.police);
    this.police = null;
    this.policeState = 'chasing';
    this.policeCloseTimer = 0;
    this.policeWait = 2;
  }

  /** A car in the way that nobody looks at goes elsewhere soon, any other after a while. */
  private unblock(unit: EmergencyUnit, stage: EmergencyStage): void {
    const { blocker, waitedS } = unit.way;
    const hurries = unit === this.police && this.policeState === 'chasing';
    if (!blocker || waitedS < (hurries ? 0.8 : 1.8)) return;
    if (waitedS > (hurries ? 2.5 : 4.5) || !stage.seen(blocker.x, blocker.z)) stage.clearAway(blocker);
  }

  /** Stuck in the street, but near enough: they walk from there. */
  private fromHere(unit: EmergencyUnit, callbacks: EmergencyCallbacks, stage: EmergencyStage): boolean {
    const patient = callbacks.patientAt(this.injuredPedIndex);
    if (!patient || Math.hypot(patient.position.x - unit.way.x, patient.position.z - unit.way.z) > 20) return false;
    const { box } = unit.way;
    const others = this.around('ambulance', stage, true, false);
    if (others.some((o) => !keeps(box, o, 1.55)) || !stage.streets.ground.fits(rearRoom(box), 0)) return false;
    return stretcherWay(stage.streets.ground, box, lying(patient.position.x, patient.position.z, patient.yaw), others) !== null;
  }

  /** Another place for the ambulance that is on its way. */
  private replan(unit: EmergencyUnit, callbacks: EmergencyCallbacks, stage: EmergencyStage): void {
    const patient = this.layDown(callbacks, stage);
    if (!patient) return;
    const others = this.around('ambulance', stage, true, false);
    const failed: Place[] = [];
    for (const plan of rescuePlans(stage.streets, patient, unit.way.size, others, failed)) {
      if (unit.way.goTo(stage.streets, plan.place, [...others, patient])) {
        this.plan = plan;
        return;
      }
      failed.push(plan.place);
      if (failed.length > 5) return;
    }
  }

  private sendOff(unit: EmergencyUnit, stage: EmergencyStage): void {
    unit.timer = 0;
    unit.way.leave(stage.streets, this.around(unit.kind, stage, true));
  }

  /** True when it is gone: far enough along the street, and out of sight. */
  private driveOff(dt: number, unit: EmergencyUnit, kind: 'police' | 'ambulance', stage: EmergencyStage): boolean {
    const cars = [...this.around(kind, stage), ...stage.cars];
    if (!unit.way.advance(dt, 15, cars)) unit.way.goRound(stage.streets, cars);
    this.unblock(unit, stage);
    // The police car stands too close for the ambulance to get out
    const { police } = this;
    if (kind === 'ambulance' && police && !this.stop && unit.way.waitedS > 2 && gapBetween(police.way.box, unit.way.box) < 3 && police.way.arrived) police.way.backUp(9);
    if (unit.way.ready) unit.way.leave(stage.streets, cars);
    const far = Math.hypot(stage.taxi.x - unit.way.x, stage.taxi.z - unit.way.z);
    return far > 30 && (!stage.seen(unit.way.x, unit.way.z) || far > 140 || (unit.way.arrived && far > 60)) || unit.timer > 45;
  }

  private updateStop(dt: number, unit: EmergencyUnit, callbacks: EmergencyCallbacks, stage: EmergencyStage): void {
    const { car, driver, floor } = stage;
    this.stopTimer += dt;
    if (this.skipRequested && !this.stop) {
      this.skipRequested = false;
      this.offenseCount = Math.max(0, this.offenseCount - 1);
      callbacks.onPoliceFine(this.currentFine);
      this.leaveStop(unit, stage);
      return;
    }
    if (!this.stop) {
      const cars = [...this.around('police', stage), ...stage.cars];
      // First to a stop, then to a place where it can stay
      if (car && (this.policeWait -= dt) <= 0 && this.yieldS <= 0 && !unit.way.place && !(unit.way.reversing && !unit.way.arrived)) {
        this.policeWait = 0.5;
        if (this.parkPolice(unit, car, stage)) unit.way.place ??= { edge: null!, along: 0, offset: 0, box: unit.way.box };
      }
      this.unblock(unit, stage);
      this.yieldS = Math.max(0, this.yieldS - dt);
      const lets = this.yieldS <= 0 && unit.way.enters(this.ambulanceLane);
      if (!unit.way.advance(dt, lets ? 0 : 9, cars) && this.yieldS <= 0 && unit.way.goRound(stage.streets, cars) && this.stopTimer > 6) unit.way.place = null;
      this.aloneS = this.helping ? 0 : this.aloneS + dt;
      if (this.stopTimer < 0.8 || (this.helping && !this.rescueShown && this.stopTimer < 28)) return;
      if ((!unit.way.place || !unit.way.arrived) && this.aloneS < 10) return;
      this.rescueShown = true;
      // Nobody walks half a street to the taxi: a car that found no way near is put where it should
      // stand. If the way on foot is free the officer rather walks a little further.
      const off = Math.hypot(unit.way.x - stage.taxi.x, unit.way.z - stage.taxi.z);
      if (car && off > 25 && (off > 40 || this.officerWay(unit.way.box, car, stage) === null)) this.putNear(unit, car, stage);
      const pay = () => {
        this.offenseCount = Math.max(0, this.offenseCount - 1);
        callbacks.onPoliceFine(this.currentFine);
      };
      unit.way.speedMs = 0;
      if (car && driver && this.officer) {
        const door = this.officerDoor(unit.way.box, car);
        const local = car.local(new THREE.Vector3(door.x, 0, door.z), new THREE.Vector3());
        this.officerFrom = [local.x, local.z];
        this.officer.actor.rig.root.visible = true;
        this.stop = new PoliceStop(car, driver, this.officer.actor, this.officerFrom, this.patrolOf(unit), floor, pay, this.about);
        this.stop.holdWheel = stage.holdWheel;
        this.group.add(this.stop.props);
        this.stop.update(0);
      } else if (this.aloneS > 12) {
        // Nobody could be loaded, so the fine is settled without a scene
        pay();
        this.leaveStop(unit, stage);
      }
      return;
    }
    if (this.stop.update(dt)) this.leaveStop(unit, stage);
  }

  private leaveStop(unit: EmergencyUnit, stage: EmergencyStage): void {
    this.endStop();
    this.policeState = 'departing';
    this.sendOff(unit, stage);
  }

  private endRescue(): void {
    this.rescue = null;
    this.rescuePatient = null;
  }

  /** The ambulance as people move around and inside it. */
  private wardOf(unit: EmergencyUnit): Ward | null {
    if (!unit.model || unit.kind !== 'ambulance' || !this.stretcher) return null;
    if (this.ward?.frame.model !== unit.model) this.ward = new Ward(new CarFrame(unit.model, unit.spec, this.drivingSide));
    return this.ward;
  }

  /** On the way one drives and the other sits beside the empty bed; afterwards beside the patient. */
  private seatMedics(unit: EmergencyUnit, dt: number): void {
    const { medics, stretcher } = this;
    if (!medics || !stretcher || unit !== this.ambulance) return;
    const ward = this.wardOf(unit);
    if (!ward) return;
    if (stretcher.group.parent !== this.group) this.group.add(stretcher.group, stretcher.bag);
    const near = Math.hypot(unit.way.x - this.taxiAt.x, unit.way.z - this.taxiAt.z) < 80;
    stretcher.group.visible = stretcher.bag.visible = near;
    if (this.rescue) return;
    for (const m of medics) m.rig.root.visible = near;
    if (!near) return;
    const [a, b] = medics;
    ward.swing(0);
    ward.hold(stretcher);
    // Whoever has been fetched lies under the blanket
    stretcher.cover(this.ambulanceState === 'departing' ? 1 : 0);
    stretcher.group.updateWorldMatrix(true, false);
    stretcher.group.localToWorld(stretcher.bag.position.set(0, 0, this.ambulanceState === 'departing' ? 0.86 : 0.5));
    stretcher.bag.rotation.copy(stretcher.group.rotation);
    ward.sit(a);
    ward.frame.seat(b, ward.frame.driverSeat);
    b.play({ sit: 1 }).lookAt(null).bend(0);
    const pivot = unit.model!.steeringWheelPivot;
    if (pivot) {
      pivot.updateWorldMatrix(true, false);
      for (const s of ['l', 'r'] as const) b.reach(s, pivot.localToWorld(new THREE.Vector3(s === 'l' ? 0.17 : -0.17, 0.03, -0.02)));
    }
    a.reach('l', null).reach('r', null).lookAt(null);
    b.rig.shadowDisc.visible = false;
    for (const m of medics) m.update(dt);
  }

  /** The police car as people move around it. */
  private patrolOf(unit: EmergencyUnit): CarFrame | null {
    if (!unit.model) return null;
    if (this.patrol?.model !== unit.model) this.patrol = new CarFrame(unit.model, unit.spec, this.drivingSide);
    return this.patrol;
  }
  private patrol: CarFrame | null = null;
  private drivingSide: 'left' | 'right' = 'right';

  /** The officer sits in his car until he gets out, and again when he drives off. */
  private seatOfficer(unit: EmergencyUnit, dt: number): void {
    const who = this.officer?.actor;
    if (!who || unit !== this.police || this.stop) return;
    const patrol = this.patrolOf(unit);
    const near = Math.hypot(unit.way.x - this.taxiAt.x, unit.way.z - this.taxiAt.z) < 70;
    who.rig.root.visible = near && patrol !== null;
    if (!near || !patrol) return;
    patrol.seat(who, patrol.driverSeat);
    who.play({ sit: 1 }).lookAt(null).bend(0).speak(false).palm('l', 0).palm('r', 0);
    const pivot = unit.model!.steeringWheelPivot;
    if (pivot) {
      pivot.updateWorldMatrix(true, false);
      for (const s of ['l', 'r'] as const) who.reach(s, pivot.localToWorld(new THREE.Vector3(s === 'l' ? 0.17 : -0.17, 0.03, -0.02)));
    }
    who.rig.shadowDisc.visible = false;
    who.update(dt);
  }

  private syncUnitVisuals(
    unit: EmergencyUnit,
    dt: number,
    blinkLeft: boolean,
    headlightsOn: boolean,
    strobeActive: boolean
  ): void {
    if (!unit.model) return;
    const { way } = unit;
    unit.stance.settle(unit.model, way.x, way.z, way.headingRad, this.floor, dt, way.speedMs);
    if (unit.kind === 'police') this.seatOfficer(unit, dt);
    else this.seatMedics(unit, dt);
    unit.wheelSpin += ((way.reversing ? -1 : 1) * way.speedMs / unit.spec.wheelRadius) * dt;
    for (const w of unit.model.wheels) {
      w.spinMesh.rotation.x = unit.wheelSpin;
    }
    updateVehicleLights(unit.model, {
      braking: way.speedMs < 0.5,
      reversing: way.reversing && way.speedMs > 0.2,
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

  /** The taxi cannot drive through the two; they themselves keep to their way. */
  resolveSolidCollisions(
    physics: PhysicsSimulation,
    onImpact?: (kind: 'police' | 'ambulance', impactSpeed: number, contactX: number, contactZ: number) => void
  ): void {
    for (const unit of [this.police, this.ambulance]) {
      if (!unit) continue;
      // A taxi that stands is never pushed: the other one stops and separates cleanly if overlapping
      if (this.taxi && this.taxiKmh < 6) {
        const gap = gapBetween(unit.way.box, this.taxi);
        if (gap < 0.3) unit.way.speedMs = 0;
        if (gap < -0.02) {
          const dx = unit.way.x - this.taxi.x;
          const dz = unit.way.z - this.taxi.z;
          const len = Math.hypot(dx, dz) || 1;
          const push = Math.min(0.45, -gap + 0.03);
          unit.way.nudge((dx / len) * push, (dz / len) * push);
        }
        continue;
      }
      const { x, z, headingRad, speedMs } = unit.way;
      const res = physics.resolveVehicleObstacleCollision(
        x,
        z,
        headingRad,
        unit.spec.chassisWidth * 0.47,
        unit.spec.chassisLength * 0.47,
        Math.sin(headingRad) * speedMs,
        Math.cos(headingRad) * speedMs
      );
      if (!res.collided) continue;
      unit.way.nudge(res.pushObsX, res.pushObsZ);
      unit.way.speedMs *= 0.35;
      onImpact?.(unit.kind, res.impactSpeed, res.contactX, res.contactZ);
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
    this.stretcher?.dispose();
    this.stretcher = null;
    this.ward = null;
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
    this.waiting = [];
    this.plan = null;
    this.call = null;
    this.rescueShown = false;
    this.skipRequested = false;
  }

  dispose(): void {
    this.clear();
    this.beaconGeo.dispose();
  }
}
