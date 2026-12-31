import { rest, timed } from '../3d/pace';
import { joinJointed } from '../3d/closedCar';
import { look } from '../3d/look';
import { Stance } from '../3d/vehicles/stance';
import * as THREE from 'three';
import { Actor } from '../3d/actor';
import { loadAndBuildStaff } from '../3d/humanBuilder';
import { CarFrame } from './scenes/carFrame';
import type { Place, Size } from './scenes/drive';
import { atOnce, gapBetween, keeps, nearestRoom, nearestRoomSteps, toBox, type Box } from './scenes/ground';
import { Stretcher } from '../3d/stretcher';
import { wearGloves } from '../3d/humanBuilder';
import { lying, openSides, rearOf, rearRoom, rescuePlans, stretcherWay, plainWay, type RescuePlan, nextPlan } from './scenes/rescuePlace';
import { choosePlaces, chooseSteps, Responder, type Streets } from './scenes/responder';
import { pickShot, type Watched } from './scenes/shot';
import { citySpec } from './trafficManager';
import { dressOfficer } from './scenes/uniform';
import type { Close } from './scenes/handOver';
import { WindowStop } from './scenes/windowStop';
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
  /** The line through the injured person's body, see `PedestrianManager.bodyOf`. */
  bodyOf: (pedestrianIndex: number) => { v: number; y: number }[] | null;
  /** Moves the injured person along with the stretcher. */
  carry: (pedestrianIndex: number, patient: Patient) => void;
  /** Lays the injured person where there is room. */
  settle: (pedestrianIndex: number, x: number, z: number) => void;
  /** Only shaken after all: stands up and walks on. */
  getsUp: (pedestrianIndex: number) => void;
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
  /** Whether a vehicle there would be in the picture, however near it is. */
  shown: (x: number, z: number) => boolean;
  /** The same behind a cut, where it does not matter who sees it. */
  clearForCut: (box: Box) => void;
  /** The player keeps a foot on the pedal. */
  drivesOn: boolean;
  /** A police car on patrol near the taxi, which then belongs to the case. */
  takePolice: (suits: (box: Box) => boolean) => (Box & { speedMs: number }) | null;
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

/** After the hit the taxi comes to a stop; the scene begins at the latest now, or the player has driven on. */
const DECIDE_S = 2.6;
/** Seconds in which the ambulance drives off in the last picture of the rescue. */
const AWAY_S = 1.4;
/** The last stretch on which a vehicle is seen to come: at most this long. */
const COME_M = 17;
/** Without helpers: how long the hurt person is shown, and when the fine is named. */
const BARE_S = 4.8;
const BARE_FINE_S = 2.4;

/** What the player is shown after an accident, one part after the other with a cut between them. */
interface Show {
  /** 'bare' is for a slow device whose helpers are not loaded yet: who was hurt, the words and the fine. */
  part: 'rescue' | 'away' | 'police' | 'bare';
  time: number;
  /** Counts the parts, each of which has a picture of its own. */
  number: number;
}

/** Where a vehicle is `d` metres before the place where it stops, if it comes from `aside` metres to its left. */
function onTheWayIn({ x, z, headingRad: h }: { x: number; z: number; headingRad: number }, d: number, aside: number): { x: number; z: number; headingRad: number } {
  const over = (at: number) => aside * THREE.MathUtils.smoothstep(at, 2.5, 11);
  const [sin, cos] = [Math.sin(h), Math.cos(h)];
  const turn = Math.atan2(over(d) - over(d + 0.2), 0.2);
  return { x: x - sin * d + cos * over(d), z: z - cos * d - sin * over(d), headingRad: h + turn };
}

/** A search that stops now and then, so that no picture has to wait for it. */
interface Job<T> {
  work: Generator<unknown, T>;
  done: boolean;
  value: T | null;
}
interface Ready {
  patient: Box | null;
  plan: RescuePlan | null;
  places: Place[];
  /** The ambulance's way off. */
  /** The last metres of the way in. */
  comes?: { far: number; aside: number };
  leaves?: Parameters<Responder['leave']>[2];
}
/** Without a way: no street leads there, it can only stand there. */
type Arrival<P> = { way: Responder | null; plan: P } | null;
/** So many stops of a search are done in a second. */
const STOPS_A_S = 900;
/** Where nobody waits for the end of it. */
const CALM_STOPS_A_S = 90;
/** For whoever comes along the streets: it must not take longer than the taxi needs to be somewhere else. */
const COME_STOPS_A_S = 320;
/** Longer than this nobody waits for the best place. */
const READY_S = 4;

export class EmergencyManager {
  readonly group = new THREE.Group();

  private police: EmergencyUnit | null = null;
  private policeState: 'idle' | 'chasing' | 'stop_sequence' | 'departing' = 'idle';
  private policeCloseTimer = 0;
  private policeEvadeTimer = 0;
  private offenseCount = 0;
  private currentFine = 150;
  private about: 'person' | 'rules' = 'person';

  private stop: WindowStop | null = null;
  /** Somebody was hit a moment ago, and it is not yet known whether the player stops. */
  /** `stood`: the taxi has stopped for good somewhere, however far away. */
  private pending: { time: number; stood?: boolean } | null = null;
  private show: Show | null = null;
  private skipRequested = false;
  /** The fine of this accident has been paid. */
  private paid = false;
  /** The rescue of this accident is part of what is shown. */
  private whole = false;
  /** The last stretch before the place where a vehicle stands in the scene. */
  private coming: { unit: EmergencyUnit; x: number; z: number; far: number; aside: number; off: boolean } | null = null;
  private policeAt = { x: 0, z: 0 };
  private awayFrom: { x: number; z: number; headingRad: number } | null = null;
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

  /** A scene is on the screen: the taxi stands and nobody drives. */
  isStopSequenceActive(): boolean {
    return this.show !== null;
  }

  /** Somebody was hit just now. Without a foot on the pedal the taxi stops by itself. */
  get justHit(): boolean {
    return this.pending !== null;
  }

  /** Which scene is on the screen. */
  get filming(): 'rescue' | 'police' | null {
    return this.show ? (this.show.part === 'police' ? 'police' : 'rescue') : null;
  }

  /** The people of the scene that is running, so that traffic keeps clear of them. */
  staff(): { worldX: number; worldZ: number }[] {
    const out: { worldX: number; worldZ: number }[] = [];
    if (this.rescue && this.medics) for (const m of this.medics) out.push({ worldX: m.position.x, worldZ: m.position.z });
    if (this.stop && this.officer) out.push({ worldX: this.officer.actor.position.x, worldZ: this.officer.actor.position.z });
    return out;
  }

  /** Officer and paramedics who are to be seen outside a car. */
  get onFoot(): Actor[] {
    if (this.show?.part === 'police' && this.officer) return [this.officer.actor];
    return this.rescue && this.medics ? this.medics : [];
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

  /** One plain line for every moment of it. */
  get stopLine(): string | undefined {
    if (this.pending) return 'youHit';
    if (!this.show) return undefined;
    if (this.show.part === 'police') return this.stop?.line;
    if (this.show.part === 'bare') return this.paid ? 'fineIs' : 'youHit';
    if (this.show.part === 'away') return 'rescued';
    if (this.rescue && this.rescue.arrival < 1) return 'ambulanceComes';
    return this.rescue?.timeline.past('strap') ? 'takenIn' : this.rescue?.timeline.past('care') ? 'lifted' : 'ambulanceHere';
  }

  /** The driver is part of the scene now and not steering. */
  get actsDriver(): boolean {
    return this.stop !== null;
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
    return [this.police, this.ambulance].flatMap((u) => (u?.way.place ? [{ ...u.way.claim, height: u.spec.chassisHeight }] : [])).concat([...this.ambulanceLane, ...this.awayLane, ...this.comingLane].map((b) => ({ ...b, soft: true, height: 2.6 })));
  }

  /** Where a vehicle rolls in: no place for a camera either. */
  private get comingLane(): Box[] {
    if (!this.coming) return [];
    const { unit, x, z, far, aside } = this.coming;
    const at = { x, z, headingRad: this.comingHeading };
    return Array.from({ length: Math.ceil(far / 2) + 1 }, (_, i) => ({ ...onTheWayIn(at, i * 2, aside), halfW: unit.way.size.halfW + 0.3, halfL: unit.way.size.halfL }));
  }

  /** A vehicle is rolling in: whom it hides for a moment is seen again when it has passed. */
  get rollsIn(): boolean {
    return this.coming !== null;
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

  /** Who is to be seen in the picture that is on now, and from which side. */
  get picture(): { people: Watched[]; from: number; near: number; far: number } | null {
    const { show } = this;
    if (!show) return null;
    if (show.part === 'police') return this.stop && (this.stop.outside && this.police ? { ...this.stop.arriving(this.policeAt), near: 5, far: 9 } : { ...this.stop.frame, near: 3.2, far: 5 });
    if (show.part === 'bare') return { people: [{ x: this.accidentX, z: this.accidentZ, head: 0.5, body: 0.3 }], from: Math.atan2(this.taxiAt.x - this.accidentX, this.taxiAt.z - this.accidentZ) + 0.9, near: 3.6, far: 6 };
    if (show.part === 'away' && this.awayFrom) {
      // Beside the street and a little behind, so that it drives out of the picture and not into it
      const { x, z, headingRad: h } = this.awayFrom;
      const at = (d: number, weight: number): Watched => ({ x: x + Math.sin(h) * d, z: z + Math.cos(h) * d, head: 2.7, body: 1.2, weight });
      return { people: [at(-1, 1), at(4, 0.6)], from: h + Math.PI - 0.8, near: 7, far: 13 };
    }
    if (!this.rescue) return null;
    const { phase } = this.rescue;
    return { ...this.rescue.frameOf(phase), near: phase === 'cabs' ? 4.6 : 3.9, far: phase === 'come' ? 11 : phase === 'cabs' ? 8 : phase === 'rear' ? 6 : 6.8 };
  }

  /** The talk at the window, seen from over the bonnet. */
  get close(): Close | null {
    return this.show?.part === 'police' && !this.stop?.outside ? (this.stop?.picture ?? null) : null;
  }

  /** Changes whenever the picture has to cut. */
  get scenePlace(): string {
    return this.show ? `${this.show.number} ${this.show.part} ${this.rescue?.phase ?? ''}${this.stop?.outside ? 'comes' : ''}` : '';
  }

  /** People and both vehicles, ready before anybody needs them. */
  preload(args: Pick<TriggerAccidentArgs, 'city' | 'textures' | 'isSoftwareGl'>, prepare: (root: THREE.Object3D) => Promise<void>): Promise<unknown> {
    this.textures = args.textures;
    const epoch = this.buildEpoch;
    const staff = this.callStaff().then(async () => {
      for (const who of [this.officer?.actor, ...(this.medics ?? [])]) if (who) await prepare(who.rig.root);
    });
    const cars = (async () => {
      for (const kind of ['ambulance', 'police'] as const) {
        const model = await loadAndBuildVehicleModel(this.specOf(kind, args.city.id), this.optionsFor(kind, args));
        if (this.buildEpoch !== epoch || this.stock[kind]) return model.dispose();
        if (look.plainest) await joinJointed(model);
        await prepare(model.root);
        if (this.buildEpoch !== epoch) return model.dispose();
        this.stock[kind] = model;
      }
    })();
    return Promise.allSettled([staff, cars]);
  }

  /** Vehicles that wait to be used, so that nothing is built at the moment of an accident. */
  private stock: Partial<Record<'police' | 'ambulance', VehicleModelInstance>> = {};

  private specOf(kind: 'police' | 'ambulance', cityId: string): VehicleSpec {
    return kind === 'police' ? getSpec('police_sedan') : citySpec(getSpec('ambulance'), cityId);
  }

  private optionsFor(kind: 'police' | 'ambulance', { city, textures, isSoftwareGl }: Pick<TriggerAccidentArgs, 'city' | 'textures' | 'isSoftwareGl'>) {
    return {
      paintHex: this.specOf(kind, city.id).defaultPaintHex,
      isTaxi: false,
      // The officer at the wheel is the one who gets out
      noDriver: true,
      plateText: `${city.taxiPlatePrefix}-${kind === 'police' ? 'PD-911' : 'EMS-112'}`,
      textures,
      isSoftwareGl,
    };
  }

  /** Ends whatever is shown of an accident, or about to be. */
  skipStop(): boolean {
    if (!this.show && !this.pending) return false;
    this.skipRequested = true;
    return true;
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
      this.stretcher = timed('stretcher', () => new Stretcher());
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

    if (this.show) return;
    this.offenseCount++;
    this.about = about;
    this.currentFine = about === 'rules' ? 80 : Math.min(350, 150 + (this.offenseCount - 1) * 50);
    this.paid = false;
    this.call = args;
    if (about === 'person') {
      // Whoever was hurt before this one is not forgotten
      if (this.injuredPedIndex >= 0 && this.injuredPedIndex !== args.pedestrianIndex) this.waiting.push({ index: this.injuredPedIndex, x: this.accidentX, z: this.accidentZ });
      this.waiting = this.waiting.filter((w) => w.index !== args.pedestrianIndex);
      this.accidentX = args.accidentX;
      this.accidentZ = args.accidentZ;
      this.injuredPedIndex = args.pedestrianIndex;
      this.pending = { time: 0 };
      this.ready = this.readyAt = null;
      return;
    }
    this.respond(callbacks);
  }

  /** The player drives on: the police come after the taxi, and an ambulance along the streets. */
  private respond(callbacks: EmergencyCallbacks): void {
    const { about } = this;
    {
      if (!this.police || this.policeState !== 'chasing') {
        this.removeUnit(this.police);
        this.police = null;
        this.policeState = 'chasing';
        // An old search looked round where the taxi was then
        this.arrivals.police = null;
        this.policeCloseTimer = 0;
        this.policeEvadeTimer = 0;
        // After the ambulance, whose way it must not block
        this.policeWait = about === 'rules' ? 0.2 : 0.6;
        this.seenStarts = 0;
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
    const other = this.waiting[0];
    if (other && this.ambulance && this.ambulanceState !== 'idle') {
      this.waiting.push({ index: this.injuredPedIndex, x: this.accidentX, z: this.accidentZ });
      if (this.ambulanceState === 'departing') this.injuredPedIndex = -1;
      else {
        this.waiting.shift();
        [this.injuredPedIndex, this.accidentX, this.accidentZ] = [other.index, other.x, other.z];
      }
      return;
    }

    this.endRescue();
    this.plan = null;
    this.ambulanceState = 'en_route';
    // Until the injured person lies still
    this.ambulanceWait = 0.35;
    this.seenStarts = 0;
    this.ambulanceTries = 0;
  }

  private makeUnit(kind: 'police' | 'ambulance'): EmergencyUnit {
    const spec = this.specOf(kind, this.call!.city.id);
    const unit: EmergencyUnit = { kind, model: null, beacons: null, spec, way: new Responder(sizeOf(spec)), wheelSpin: 0, stance: new Stance(), timer: 0 };
    if (kind === 'police') this.police = unit;
    else this.ambulance = unit;
    this.attachUnitModel(unit);
    return unit;
  }

  private attachUnitModel(unit: EmergencyUnit): void {
    const epoch = this.buildEpoch;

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

    const ready = this.stock[unit.kind];
    delete this.stock[unit.kind];
    const opts = this.optionsFor(unit.kind, this.call!);
    const cached = ready ?? buildVehicleModelFromCached(unit.spec, opts);
    if (cached) {
      mount(cached);
    } else {
      void loadAndBuildVehicleModel(unit.spec, opts).then(mount);
    }
  }

  // ---- On the screen ---------------------------------------------------------------

  /** A search that is spread over pictures. */
  private ready: Job<Ready> | null = null;
  /** Where the taxi was when the search began. */
  private readyAt: { x: number; z: number } | null = null;
  /** Another place for an ambulance that is already on its way. */
  private again: Job<{ plan: RescuePlan; others: Box[] } | null> | null = null;
  private arrivals: { ambulance: Job<Arrival<RescuePlan>> | null; police: Job<Arrival<null>> | null } = { ambulance: null, police: null };

  /** Goes on with a search; true once it has come to its end. */
  private workOn<T>(job: Job<T> | null, dt: number, stopsAS = STOPS_A_S): boolean {
    if (!job) return false;
    // As much for every second, however many pictures it has; beyond the first steps only while they are quick
    const until = performance.now() + 5;
    const most = Math.max(4, Math.ceil(dt * stopsAS));
    for (let n = 0; n < most && !job.done && (n < 10 || performance.now() < until); n++) {
      const { done, value } = job.work.next();
      if (done) Object.assign(job, { done, value });
    }
    return job.done;
  }

  private getReady(part: 'rescue' | 'police', callbacks: EmergencyCallbacks, stage: EmergencyStage): void {
    const { streets, taxi } = stage;
    if (part === 'police') {
      this.ready = { done: false, value: null, work: this.policePlaces(stage) };
      return;
    }
    const lies = callbacks.patientAt(this.injuredPedIndex);
    if (!lies) return;
    // Only at the cut is anybody moved to where the stretcher has room
    const patient = lying(lies.position.x, lies.position.z, lies.yaw);
    const around = [taxi, ...stage.cars, ...this.boxes];
    const size = sizeOf(this.specOf('ambulance', this.call!.city.id));
    const near = stage.cars.filter((c) => Math.hypot(c.x - patient.x, c.z - patient.z) < 40);
    const freeWay = (p: Place | undefined) => (p ? this.freeWayIn(p.box, size, stage, [patient]) : null);
    const work = function* (): Generator<void, Ready> {
      Object.assign(patient, (yield* nearestRoomSteps(streets.ground, patient, around, 0.5, 9, (at) => openSides(streets.ground, at, around).length > 0)) ?? {});
      // Best where nobody stands; otherwise whoever stands there has gone when the picture comes
      const plan = (yield* nextPlan(rescuePlans(streets, patient, size, [taxi, ...near], []))) ?? (yield* nextPlan(rescuePlans(streets, patient, size, [taxi], [])));
      const places = plan ? [plan.place] : yield* chooseSteps(streets, patient, 24, size, [taxi, patient], (p) => Math.hypot(p.box.x - patient.x, p.box.z - patient.z));
      const way = freeWay(places[0]);
      return { patient, plan, places, comes: way ? yield* way : undefined };
    };
    this.ready = { done: false, value: null, work: work() };
  }

  /** Places for the police car near the taxi, the best first. */
  private *policePlaces(stage: EmergencyStage): Generator<void, Ready> {
    const { taxi, streets } = stage;
    const size = sizeOf(getSpec('police_sedan'));
    const others = [taxi, ...stage.cars.filter((c) => gapBetween(c, taxi) < 30)];
    const behind = (b: Box) => (b.x - taxi.x) * Math.sin(taxi.headingRad) + (b.z - taxi.z) * Math.cos(taxi.headingRad);
    const near = (others: Box[]) => chooseSteps(streets, taxi, 24, size, others.map((b) => ({ ...b, halfW: b.halfW + 0.7, halfL: b.halfL + 1 })), (p) => Math.hypot(p.box.x - taxi.x, p.box.z - taxi.z) + (behind(p.box) > 0 ? 6 : 0) + (Math.cos(p.box.headingRad - taxi.headingRad) < 0.5 ? 9 : 0));
    // On full streets whoever stands there has gone when the picture comes
    let places = yield* near(others);
    if (!places.length) places = yield* near([taxi]);
    return { patient: null, plan: null, places };
  }

  /**
   * Goes through the searches of an accident once while the bar still runs. Code that has never run is ten times as
   * slow, and the first accident would make one picture wait for all of it.
   */
  async rehearse(streets: Streets, taxi: Box, cityId: string): Promise<void> {
    const size = sizeOf(this.specOf('ambulance', cityId));
    for (let round = 0; round < 1; round++) {
      const patient = lying(taxi.x + Math.sin(taxi.headingRad) * (7 + round), taxi.z + Math.cos(taxi.headingRad) * (7 + round), round);
      const others = [taxi];
      const work = function* (): Generator<void, void> {
        const plan = yield* nextPlan(rescuePlans(streets, patient, size, others, []));
        if (plan) yield* new Responder(size).comeInSteps(streets, plan.place, others, [], () => false);
      };
      for (const steps = work(); !steps.next().done; ) await rest();
      const people = [patient, taxi].map((b) => ({ x: b.x, z: b.z, head: 1.7, body: 1 }));
      pickShot(people, 2, { ground: streets.ground, boxes: [{ ...taxi, height: 1.5 }] }, { near: 4, far: 7, from: round });
      await rest();
    }
  }

  private stoodS = 0;
  /** Nobody sits in a standing taxi and waits for help or the police: after three seconds the scene begins, wherever that is. */
  private dontWait(dt: number, callbacks: EmergencyCallbacks, stage: EmergencyStage): void {
    const hurt = this.about === 'person' && this.injuredPedIndex >= 0 && this.ambulanceState === 'en_route';
    const waits = (hurt || this.policeState === 'chasing') && this.taxiKmh < 3 && !stage.occupied;
    this.stoodS = waits ? this.stoodS + dt : 0;
    if (this.stoodS > 2.2 && !this.ready) {
      if (hurt) {
        this.arrivals.ambulance = null;
        this.pending = { time: 0.6, stood: true };
        this.readyAt = null;
      } else this.getReady('police', callbacks, stage);
    }
    if (!hurt && this.ready && (this.workOn(this.ready, dt) || this.stoodS > 3.6)) {
      if (waits) this.begin('police', callbacks, stage);
      else this.ready = null;
    }
  }

  /** Everything is put in its place behind a cut: nobody waits for a vehicle to find its way. */
  private begin(part: 'rescue' | 'police', callbacks: EmergencyCallbacks, stage: EmergencyStage): void {
    this.pending = null;
    this.stoodS = 0;
    this.arrivals = { ambulance: null, police: null };
    this.again = null;
    this.skipRequested = false;
    this.whole = part === 'rescue';
    this.show = { part, time: 0, number: 0 };
    if (part === 'police' || !this.startRescue(callbacks, stage)) this.startPolice(callbacks, stage);
  }

  private startRescue(callbacks: EmergencyCallbacks, stage: EmergencyStage): boolean {
    const { medics } = this;
    if (!medics || !this.stretcher) return false;
    // Another ambulance that was on its way for somebody else is not needed any more: that one gets up
    this.endRescue();
    this.removeUnit(this.ambulance);
    this.ambulance = null;
    for (const w of this.waiting) callbacks.getsUp(w.index);
    this.waiting = [];
    // Found while everybody was still rolling out; nothing is searched for at the cut itself
    const ready = this.ready?.value ?? null;
    this.ready = null;
    const patient = ready?.patient ? this.layAt(ready.patient, callbacks) : this.layDown(callbacks, stage);
    if (!patient) return false;
    const plan = ready?.plan ?? null;
    const place = plan?.place ?? ready?.places[0];
    if (!place) return false;
    const unit = this.makeUnit('ambulance');
    this.setDown(unit, place, stage);
    const ward = this.wardOf(unit);
    if (!ward) return false;
    const lies = callbacks.patientAt(this.injuredPedIndex)!;
    const way = plan ?? plainWay(place.box, patient, 1);
    this.plan = { place, way: way.way, alongside: way.alongside, side: way.side };
    this.rescuePatient = lies;
    this.rescue = new Rescue(medics, ward, this.stretcher, lies, stage.floor, true, way.way, way.alongside, () => true, true);
    this.ambulanceState = 'rescuing';
    if (this.stretcher.group.parent !== this.group) this.group.add(this.stretcher.group, this.stretcher.bag);
    this.stretcher.group.visible = this.stretcher.bag.visible = true;
    this.lastStretch(unit, stage, [patient], ready?.comes);
    this.rescue.aside = this.coming?.aside ?? 0;
    this.rescue.update(0);
    callbacks.carry(this.injuredPedIndex, lies);
    this.show = { part: 'rescue', time: 0, number: 1 };
    // The place of the police car, and the ambulance's way off, are looked for during this scene
    const [mover, others, stands] = [unit.way, this.around('ambulance', stage, true), { x: place.box.x, z: place.box.z, headingRad: place.box.headingRad }];
    const police = this.policePlaces(stage);
    this.ready = {
      done: false,
      value: null,
      work: (function* (): Generator<void, Ready> {
        const found = yield* police;
        // Not before it has come to stand
        while (Math.hypot(mover.x - stands.x, mover.z - stands.z) > 0.05) yield;
        return { ...found, leaves: yield* mover.leaveSteps(stage.streets, others) };
      })(),
    };
    return true;
  }

  private startPolice(callbacks: EmergencyCallbacks, stage: EmergencyStage): void {
    const { car, driver, officer } = this.show ? { ...stage, officer: this.officer } : { car: null, driver: null, officer: null };
    if (!car || !driver || !officer) {
      if (!this.whole || !this.show || this.show.number > 0 || !callbacks.patientAt(this.injuredPedIndex)) return this.finish(callbacks, stage);
      this.layDown(callbacks, stage);
      this.show = { part: 'bare', time: 0, number: 1 };
      return;
    }
    // Behind the cut the ambulance is gone; later it could stand in the taxi's way for minutes
    if (this.whole && this.ambulance) {
      this.removeUnit(this.ambulance);
      this.ambulance = null;
      this.ambulanceState = 'idle';
    }
    const unit = this.police ?? this.makeUnit('police');
    const others = [stage.taxi, ...stage.cars.filter((c) => gapBetween(c, stage.taxi) < 30), ...(this.ambulance ? [this.ambulance.way.box, this.ambulance.way.claim] : [])];
    // Nor does anybody stand where the officer will stand
    const [ox, oz] = [car.driverSide * (car.halfW + 0.5), car.besideDriver + 0.62];
    const [os, oc] = [Math.sin(stage.taxi.headingRad), Math.cos(stage.taxi.headingRad)];
    const spot = { x: stage.taxi.x + oc * ox + os * oz, z: stage.taxi.z - os * ox + oc * oz, headingRad: 0, halfW: 0.25, halfL: 0.25 };
    // Nor on the way from the police car behind to the window
    const lane = { x: stage.taxi.x + oc * (ox + car.driverSide * 0.3) - os * 1.6, z: stage.taxi.z - os * (ox + car.driverSide * 0.3) - oc * 1.6, headingRad: stage.taxi.headingRad, halfW: 0.55, halfL: 3.4 };
    for (const c of stage.cars) if (gapBetween(c, spot) < 0.35 || gapBetween(c, lane) < 0.1) stage.clearForCut(c);
    // Behind the taxi if there is room, never where the officer stands
    const found = this.ready?.value?.places ?? atOnce(this.policePlaces(stage)).places;
    this.ready = null;
    const place = found.slice(0, 40).find((p) => others.every((o) => gapBetween(o, p.box) > 1.2)) ?? found[0];
    if (place) {
      for (const c of stage.cars) if (gapBetween(c, place.box) < 0.8) stage.clearForCut(c);
      this.setDown(unit, place, stage);
    } else {
      this.removeUnit(this.police);
      this.police = null;
    }
    this.policeState = 'stop_sequence';
    // Seen to come only where it can stop near the taxi, on the same side of the street
    const unitNow = this.police;
    const near = unitNow?.model && gapBetween(unitNow.way.box, stage.taxi) < 13 && Math.cos(unitNow.way.headingRad - stage.taxi.headingRad) > 0.5;
    const patrol = near ? this.patrolOf(unitNow) : null;
    if (patrol && unitNow) {
      this.policeAt = { x: unitNow.way.x, z: unitNow.way.z };
      this.lastStretch(unitNow, stage, []);
    }
    this.stop = new WindowStop(car, driver, officer.actor, stage.floor, () => this.pay(callbacks), this.about, patrol);
    this.stop.holdWheel = stage.holdWheel;
    this.group.add(this.stop.props);
    this.stop.update(0);
    this.show = { part: 'police', time: 0, number: (this.show?.number ?? 0) + 1 };
  }

  /** How far back the way to this place is free, and how far aside it begins. */
  private *freeWayIn({ x, z, headingRad }: { x: number; z: number; headingRad: number }, size: Size, stage: EmergencyStage, others: Box[]): Generator<void, { far: number; aside: number }> {
    const from = { x, z, headingRad };
    // Out of the next lane if the taxi or the hurt person is in the way
    let best = { far: 0, aside: 0 };
    for (const aside of [0, 2.2, -2.2, 3.2, -3.2]) {
      yield;
      const at = (d: number): Box => ({ ...onTheWayIn(from, d, aside), ...size });
      let far = 0;
      while (far < COME_M && stage.streets.ground.fits(at(far + 0.5), 0.15) && stage.streets.ground.fits(at(far + 1), 0.15) && [stage.taxi, ...others].every((o) => gapBetween(o, at(far + 1)) > 0.2)) far++;
      if (far > best.far + (best.far > 9 ? 3 : 0.5)) best = { far, aside };
    }
    return best;
  }

  /** How much of the street behind its place is free, so that the vehicle can be seen to come and to stop. */
  private lastStretch(unit: EmergencyUnit, stage: EmergencyStage, others: Box[], best = atOnce(this.freeWayIn(unit.way, unit.way.size, stage, others))): void {
    const { x, z, headingRad: h, size } = unit.way;
    const from = { x, z, headingRad: h };
    const { far, aside } = best;
    for (const c of stage.cars) for (let d = 0; d <= far; d += 2) if (gapBetween(c, { ...onTheWayIn(from, d, aside), ...size }) < 0.4) { stage.clearForCut(c); break; }
    this.coming = far > 2 ? { unit, x, z, far, aside, off: false } : null;
    this.comingHeading = h;
  }
  private comingHeading = 0;

  /** Puts the vehicle where it is after a share `k` of the time: it rolls in fast and brakes evenly. */
  private rollIn(k: number, seconds: number): void {
    const { coming } = this;
    if (!coming) return;
    const { unit, x, z, far, aside } = coming;
    const left = far * (1 - Math.min(1, k)) ** 2;
    Object.assign(unit.way, k >= 1 ? { x, z, headingRad: this.comingHeading } : onTheWayIn({ x, z, headingRad: this.comingHeading }, left, aside));
    unit.way.speedMs = k >= 1 ? 0 : (2 * far * (1 - k)) / seconds;
    if (unit.model) {
      unit.model.root.position.x = unit.way.x;
      unit.model.root.position.z = unit.way.z;
      unit.model.root.rotation.y = unit.way.headingRad;
      unit.model.root.updateMatrixWorld(true);
    }
    if (k >= 1) this.coming = null;
  }

  /**
   * The camera has chosen its place by where everybody will stand. Now, before the picture is drawn, whoever is seen
   * to come goes back to where the way in begins: else it would stand at its end for one picture.
   */
  setOff(): void {
    if (!this.coming || this.coming.off) return;
    this.coming.off = true;
    if (this.stop) {
      this.rollIn(this.stop.arrival, 1.17);
      this.stop.update(0);
    } else if (this.rescue) {
      this.rollIn(this.rescue.arrival, 2.5);
      this.rescue.update(0);
    }
  }

  private pay(callbacks: EmergencyCallbacks): void {
    if (this.paid) return;
    this.paid = true;
    this.offenseCount = Math.max(0, this.offenseCount - 1);
    callbacks.onPoliceFine(this.currentFine);
  }

  /** The end of it, played or skipped: everything it stands for has happened, and the road is the player's again. */
  private finish(callbacks: EmergencyCallbacks, stage: EmergencyStage): void {
    const early = this.pending !== null;
    const whole = early || this.whole;
    // The picture cuts back to the road: whoever was there has left behind that cut, and nobody is stuck beside the taxi
    if (this.show) {
      this.removeUnit(this.police);
      this.police = null;
    }
    const gone = this.show !== null && whole && this.ambulance !== null;
    this.pending = null;
    this.whole = false;
    this.show = null;
    this.skipRequested = false;
    this.endStop();
    this.pay(callbacks);
    if (this.police) {
      this.policeState = 'departing';
      this.sendOff(this.police, stage);
    } else this.policeState = 'idle';
    // An ambulance that is at work somewhere else goes on with it
    if (!whole) return;
    if (this.injuredPedIndex >= 0) {
      // Before the ambulance was there nobody can vanish into it: they get up and walk away
      if (early || !this.ambulance) callbacks.getsUp(this.injuredPedIndex);
      else callbacks.onAmbulanceRescued(this.injuredPedIndex);
      this.injuredPedIndex = -1;
    }
    this.endRescue();
    this.plan = null;
    if (gone) {
      this.removeUnit(this.ambulance);
      this.ambulance = null;
    }
    if (this.ambulance) {
      if (this.ambulanceState !== 'departing') {
        this.sendOff(this.ambulance, stage);
        this.ambulance.way.keepM = 2;
      }
      this.ambulanceState = 'departing';
    } else this.ambulanceState = 'idle';
  }

  private play(dt: number, callbacks: EmergencyCallbacks, stage: EmergencyStage): void {
    const show = this.show!;
    show.time += dt;
    if (show.part === 'rescue') this.workOn(this.ready, dt, CALM_STOPS_A_S);
    if (show.part === 'bare') {
      callbacks.patientAt(this.injuredPedIndex);
      if (show.time > BARE_FINE_S) this.pay(callbacks);
      if (show.time > BARE_S) this.finish(callbacks, stage);
      return;
    }
    if (show.part === 'police') {
      if (this.stop && this.coming) this.rollIn(this.stop.arrival, 1.17);
      if (!this.stop || this.stop.update(dt)) this.finish(callbacks, stage);
      return;
    }
    const a = this.ambulance;
    if (!a || !this.rescue) {
      if (!a || show.time > AWAY_S) this.startPolice(callbacks, stage);
      return;
    }
    a.way.speedMs = 0;
    this.rollIn(this.rescue.arrival, 2.5);
    // Keeps them lying there for as long as it takes
    callbacks.patientAt(this.injuredPedIndex);
    if (this.rescuePatient) this.rescuePatient.body = callbacks.bodyOf(this.injuredPedIndex) ?? undefined;
    const over = this.rescue.update(dt);
    callbacks.carry(this.injuredPedIndex, this.rescuePatient!);
    if (!over) return;
    callbacks.onAmbulanceRescued(this.injuredPedIndex);
    this.injuredPedIndex = -1;
    this.endRescue();
    this.plan = null;
    this.awayFrom = { x: a.way.x, z: a.way.z, headingRad: a.way.headingRad };
    this.ambulanceState = 'departing';
    a.timer = 0;
    if (this.ready?.value?.leaves) a.way.leave(stage.streets, [], this.ready.value.leaves);
    else this.sendOff(a, stage);
    a.way.keepM = 2;
    this.show = { part: 'away', time: 0, number: show.number + 1 };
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
    const job = this.arrivals.police;
    if (job) {
      if (this.workOn(job, dt, COME_STOPS_A_S)) this.policeFound(job.value, stage);
      return;
    }
    if ((this.policeWait -= dt) > 0 || !this.call) return;
    this.policeWait = 0.35;
    // Brief head start for the ambulance so police do not block its initial route
    if (this.ambulanceState === 'en_route' && !this.ambulance && this.ambulanceTries < 1) return;
    const { taxi, streets } = stage;
    const others = this.around('police', stage);
    const size = sizeOf(getSpec('police_sedan'));
    // One that is on patrol right here sees it and switches its lights on
    // It goes on from exactly where it is: a street under it is all that is looked for, and without one it stays a car like the others
    let place: Place | undefined;
    const near = this.respawns === 0 ? stage.takePolice((near) => {
      [place] = choosePlaces(streets, near, 8, size, [{ ...taxi, halfW: taxi.halfW + 1.6, halfL: taxi.halfL + 1.6 }, ...stage.cars.filter((c) => Math.hypot(c.x - near.x, c.z - near.z) > 0.5)], (p) => Math.hypot(p.box.x - near.x, p.box.z - near.z) + Math.abs(Math.atan2(Math.sin(p.box.headingRad - near.headingRad), Math.cos(p.box.headingRad - near.headingRad))) * 4);
      return place !== undefined;
    }) : null;
    if (near && place) {
      const unit = this.makeUnit('police');
      unit.way = new Responder(size);
      unit.way.putAt(streets, place);
      Object.assign(unit.way, { place: null, x: near.x, z: near.z, headingRad: near.headingRad, speedMs: near.speedMs });
      // Not in its own way
      stage.cars = stage.cars.filter((c) => Math.hypot(c.x - near.x, c.z - near.z) > 0.5);
      this.policeWait = 0;
      return;
    }
    const behind = { x: taxi.x - Math.sin(taxi.headingRad) * 9, z: taxi.z - Math.cos(taxi.headingRad) * 9 };
    const { respawns, ambulanceLane: lane } = this;
    const work = function* (): Generator<void, Arrival<null>> {
      const places = yield* chooseSteps(streets, behind, 26, size, others, (p) => Math.hypot(p.box.x - behind.x, p.box.z - behind.z) + Math.abs(p.offset) * 2 + (Math.cos(p.box.headingRad - taxi.headingRad) < 0.3 ? 9 : 0));
      const way = new Responder(size);
      let last: Place | null = null;
      let tries = 0;
      for (const place of places) {
        if (last && Math.hypot(last.box.x - place.box.x, last.box.z - place.box.z) < 5) continue;
        last = place;
        // Every new look goes on where the last one gave up
        if (tries++ < (respawns % 5) * 5) continue;
        if (tries > (respawns % 5) * 5 + 6) break;
        if (yield* way.comeInSteps(streets, place, others, stage.cars, stage.seen, lane)) return { way, plan: null };
      }
      return null;
    };
    this.arrivals.police = { done: false, value: null, work: work() };
  }

  /** The search has come to its end. */
  private policeFound(found: Arrival<null>, stage: EmergencyStage): void {
    this.arrivals.police = null;
    if (found && this.startSeen(found, stage)) return;
    if (found) {
      const unit = this.makeUnit('police');
      unit.way = found.way!;
      // It follows the taxi from now on
      unit.way.place = null;
      return;
    }
    // No street leads here
    this.respawns++;
    if (this.ambulanceState !== 'rescuing' && ++this.noWay > 20) {
      this.makeshift.noPolice++;
      this.policeState = 'idle';
    }
  }

  private seenStarts = 0;
  /** The search took some pictures, and the player looks elsewhere by now: a start in his sight is looked for anew, a few times. */
  private startSeen({ way }: { way: Responder | null }, stage: EmergencyStage): boolean {
    return way !== null && stage.seen(way.x, way.z) && this.seenStarts++ < 5;
  }

  private bringAmbulance(dt: number, callbacks: EmergencyCallbacks, stage: EmergencyStage): void {
    const job = this.arrivals.ambulance;
    if (job) {
      if (this.workOn(job, dt, COME_STOPS_A_S)) this.ambulanceFound(job.value, callbacks, stage);
      return;
    }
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
    const round = this.around('ambulance', stage, false, false);
    const others = [...round, ...cars];
    const tries = this.ambulanceTries;
    const size = sizeOf(spec);
    const work = function* (): Generator<void, Arrival<RescuePlan>> {
      const plans = rescuePlans(stage.streets, patient, size, others, failed);
      for (let plan = yield* nextPlan(plans); plan; plan = yield* nextPlan(plans)) {
        const way = new Responder(size);
        if (yield* way.comeInSteps(stage.streets, plan.place, [...others, patient], cars, stage.seen)) return { way, plan };
        failed.push(plan.place);
        if (failed.length > before + 6) break;
      }
      if (tries < 6) return null;
      // No street leads here just now. Somebody who is hurt never waits in vain: it stands there then
      const plan = yield* nextPlan(rescuePlans(stage.streets, patient, size, [...round, ...(tries < 8 ? stage.cars : [])], []));
      return plan && { way: null, plan };
    };
    this.arrivals.ambulance = { done: false, value: null, work: work() };
  }

  private ambulanceFound(found: Arrival<RescuePlan>, callbacks: EmergencyCallbacks, stage: EmergencyStage): void {
    this.arrivals.ambulance = null;
    if (found && this.startSeen(found, stage)) return;
    if (found) {
      this.plan = found.plan;
      const unit = this.makeUnit('ambulance');
      if (!found.way) {
        this.makeshift.noAmbulance++;
        unit.way = new Responder(unit.way.size);
        this.setDown(unit, found.plan.place, stage);
        return;
      }
      // A car nobody sees was not in the reckoning, so it may stand right where this one starts
      for (const c of stage.cars) if (gapBetween(c, found.way.box) < 0.8) stage.clearAway(c);
      unit.way = found.way;
      return;
    }
    // If only the police car leaves no room, the ambulance comes when that is gone
    if (++this.ambulanceTries < 12) return;
    this.makeshift.noAmbulance++;
    this.callOff(callbacks);
  }

  /** Puts a vehicle where it should stand. Whoever is standing there goes elsewhere first. */
  private setDown(unit: EmergencyUnit, place: Place, stage: EmergencyStage): void {
    for (const c of stage.cars) if (gapBetween(c, place.box) < 0.8) (this.show ? stage.clearForCut : stage.clearAway)(c);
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
    return this.layAt(free ? { ...box, ...free } : box, callbacks);
  }

  private layAt(box: Box, callbacks: EmergencyCallbacks): Box {
    const now = callbacks.patientAt(this.injuredPedIndex)?.position;
    if (now && Math.hypot(now.x - box.x, now.z - box.z) > 0.05) callbacks.settle(this.injuredPedIndex, box.x, box.z);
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
    if (this.skipRequested) this.finish(callbacks, stage);
    if (this.pending) {
      this.pending.time += dt;
      callbacks.patientAt(this.injuredPedIndex);
      const { time } = this.pending;
      const here = Math.hypot(playerX - this.accidentX, playerZ - this.accidentZ) < 34;
      // The search for the ambulance's place goes on while the hurt person comes to rest and the taxi rolls out
      const rolled = this.readyAt ? Math.hypot(taxi.x - this.readyAt.x, taxi.z - this.readyAt.z) : 0;
      // What was found for a taxi that has rolled on since is worth nothing: once more, now that it stands
      if (time > 0.35 && (!this.ready || (rolled > 0.8 && playerSpeedKmh < 5))) {
        this.readyAt = { x: taxi.x, z: taxi.z };
        this.getReady('rescue', callbacks, stage);
      }
      const found = this.workOn(this.ready, dt);
      if (playerSpeedKmh < 4 && (here || this.pending.stood) && time > 0.7 && (found || time > READY_S || !this.ready)) this.begin('rescue', callbacks, stage);
      // A foot on the pedal for long, or a taxi that has left: nobody is held back
      else if (!this.pending.stood && ((time > DECIDE_S && stage.drivesOn && playerSpeedKmh > 12) || time > 5 || !here)) {
        this.pending = null;
        this.ready = null;
        this.respond(callbacks);
      }
    } else if (this.show) this.play(dt, callbacks, stage);
    else this.dontWait(dt, callbacks, stage);
    if (this.policeState === 'chasing' && !this.police && !this.pending) this.bringPolice(dt, stage);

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
        // The place where it stops is looked for a moment before the cut
        if (this.policeCloseTimer > 1.1 && !this.pending && !this.show && playerSpeedKmh < 14 && !this.ready) this.getReady('police', callbacks, stage);
        const found = this.policeCloseTimer > 1.1 && this.workOn(this.ready, dt);
        if (this.policeCloseTimer < 0.6 && this.stoodS === 0) this.ready = null;
        if (this.policeCloseTimer >= 1.9 && (found || this.policeCloseTimer > 4) && !stage.occupied && !this.pending && !this.show && playerSpeedKmh < 12) {
          this.begin('police', callbacks, stage);
        } else {
          this.policeEvadeTimer = policeDist > 115 ? this.policeEvadeTimer + dt : 0;
          if (this.policeEvadeTimer >= 8.5 || p.timer > 75) {
            this.sendOff(p, stage);
            this.policeState = 'departing';
            callbacks.onPoliceEvaded();
          }
        }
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
    if (!this.show && !this.pending && this.waiting.length > 0 && this.call && (this.ambulanceState === 'idle' || (this.ambulanceState === 'departing' && this.ambulance))) {
      const next = this.waiting[0];
      [this.injuredPedIndex, this.accidentX, this.accidentZ] = [next.index, next.x, next.z];
      this.plan = null;
      const a = this.ambulance;
      if (!a) {
        this.waiting.shift();
        this.ambulanceState = 'en_route';
        this.ambulanceWait = 0.8;
        this.ambulanceTries = 0;
      } else if (this.again || a.timer < 0.5 || Math.floor(a.timer) !== Math.floor(a.timer - dt)) {
        // From one to the next, as long as a street leads there
        const found = this.replan(a, dt, callbacks, stage);
        if (found) {
          this.waiting.shift();
          this.ambulanceState = 'en_route';
          a.timer = 0;
          this.ambulanceWait = 0.8;
        } else if (found === false) this.injuredPedIndex = -1;
      }
    }
    if (this.ambulanceState === 'en_route' && !this.ambulance && !this.pending) this.bringAmbulance(dt, callbacks, stage);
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
          if (a.way.left > 5 && !this.again && taken.some((o) => gapBetween(o, this.plan!.place.box) < 1.2)) this.replan(a, dt, callbacks, stage);
        } else if (this.again) this.replan(a, dt, callbacks, stage);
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
      } else if (this.ambulanceState === 'rescuing' && !this.whole) {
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
        const over = this.rescue ? this.rescue.update(dt) : a.timer > 8 || !patient;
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
          callbacks.onNotice('rescued');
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
    const policeStopActive = this.show !== null || this.pending !== null;
    const ambulanceActive = this.ambulanceState === 'en_route' && !policeStopActive;
    const ambulanceRuns = this.ambulanceState === 'en_route' || this.ambulanceState === 'departing' || this.coming?.unit === this.ambulance;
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
    if (!police || this.show || !blocker || waitedS < 1.2 || this.yieldS > 0 || gapBetween(blocker, police.way.box) > 0.1) return;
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

  /** Another place for the ambulance that is on its way: null while it is looked for, then whether there is one. */
  private replan(unit: EmergencyUnit, dt: number, callbacks: EmergencyCallbacks, stage: EmergencyStage): boolean | null {
    if (!this.again) {
      const patient = this.layDown(callbacks, stage);
      if (!patient) return false;
      const others = this.around('ambulance', stage, true, false);
      const work = function* (): Generator<void, { plan: RescuePlan; others: Box[] } | null> {
        const failed: Place[] = [];
        const plans = rescuePlans(stage.streets, patient, unit.way.size, others, failed);
        for (let plan = yield* nextPlan(plans); plan && failed.length <= 5; plan = yield* nextPlan(plans)) {
          if (yield* unit.way.reachesSteps(stage.streets, plan.place, [...others, patient])) return { plan, others: [...others, patient] };
          failed.push(plan.place);
        }
        return null;
      };
      this.again = { done: false, value: null, work: work() };
    }
    if (!this.workOn(this.again, dt, COME_STOPS_A_S)) return null;
    const found = this.again.value;
    this.again = null;
    if (!found || !unit.way.goTo(stage.streets, found.plan.place, found.others)) return false;
    this.plan = found.plan;
    return true;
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
    if (kind === 'ambulance' && police && !this.show && unit.way.waitedS > 2 && gapBetween(police.way.box, unit.way.box) < 3 && police.way.arrived) police.way.backUp(9);
    if (unit.way.ready) unit.way.leave(stage.streets, cars);
    const far = Math.hypot(stage.taxi.x - unit.way.x, stage.taxi.z - unit.way.z);
    // One that is stuck beside a standing taxi goes as soon as it is out of the picture
    return (far > 14 && (!stage.seen(unit.way.x, unit.way.z) || far > 170)) || (unit.timer > 6 && far > 5 && !stage.shown(unit.way.x, unit.way.z));
  }

  private endRescue(): void {
    this.coming = null;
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
    if (unit.kind === 'ambulance') {
      this.again = null;
      // Those who ride in it go with it
      for (const m of this.medics ?? []) m.rig.root.visible = false;
      if (this.stretcher) this.stretcher.group.visible = this.stretcher.bag.visible = false;
    }
    if (unit.model) {
      this.group.remove(unit.model.root);
      unit.beacons?.leftMesh.removeFromParent();
      unit.beacons?.rightMesh.removeFromParent();
      if (this.stock[unit.kind]) unit.model.dispose();
      else this.stock[unit.kind] = unit.model;
    }
    unit.beacons?.leftMat.dispose();
    unit.beacons?.rightMat.dispose();
  }

  /** Ends everything that is going on; people and vehicles stay ready for the next time. */
  reset(): void {
    this.endStop();
    this.endRescue();
    if (this.stretcher) this.stretcher.group.visible = this.stretcher.bag.visible = false;
    for (const who of [this.officer?.actor, ...(this.medics ?? [])]) if (who) who.rig.root.visible = false;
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
    this.pending = null;
    this.ready = null;
    this.arrivals = { ambulance: null, police: null };
    this.again = null;
    this.stoodS = 0;
    this.show = null;
    this.skipRequested = false;
  }

  clear(): void {
    this.buildEpoch++;
    this.reset();
    this.staffEpoch = 0;
    this.officer?.undress();
    this.officer?.actor.dispose();
    this.officer = null;
    this.stretcher?.dispose();
    this.stretcher = null;
    this.ward = null;
    this.patrol = null;
    this.medics?.forEach((m) => m.dispose());
    this.medics = null;
    for (const model of Object.values(this.stock)) model.dispose();
    this.stock = {};
  }

  dispose(): void {
    this.clear();
    this.beaconGeo.dispose();
  }
}
