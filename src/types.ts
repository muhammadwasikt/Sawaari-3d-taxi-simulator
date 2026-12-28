export type GameState = 'loading' | 'title' | 'playing' | 'paused' | 'ride_summary';

export type DrivingSide = 'right' | 'left';

export type VehicleClass =
  | 'hatchback'
  | 'sedan'
  | 'taxi_modern'
  | 'sport_coupe'
  | 'police_sedan'
  | 'jeep_4x4'
  | 'suv'
  | 'van'
  | 'pickup'
  | 'ambulance'
  | 'firetruck'
  | 'garbage_truck'
  | 'art_truck'
  | 'moto_rickshaw'
  | 'bicycle'
  | 'bus'
  | 'tuk_tuk'
  | 'motorcycle'
  | 'scooter';

export type SurfaceType = 'asphalt' | 'wet' | 'shoulder';

export type GraphicsQuality = 'auto' | 'lowest' | 'low' | 'medium' | 'high' | 'ultra';

export type CameraMode = 'chase' | 'inside' | 'hood' | 'far' | 'cinematic';

export type SteeringMode = 'buttons' | 'wheel' | 'tilt';


export type TimeOfDay = 'day' | 'sunset' | 'night';

export type WeatherMode = 'clear' | 'rain';

export type DamageZone = 'front' | 'rear' | 'left' | 'right' | 'windshield';

export interface DamageState {
  front: number; // 0..100 damage
  rear: number;
  left: number;
  right: number;
  windshield: number;
  overallCondition: number; // 100 = pristine, 0 = wrecked
}

export interface VehicleUpgrades {
  engine: number; // 0..3
  handling: number; // 0..3
  armor: number; // 0..3
}

export interface VehicleOwnedState {
  id: string;
  paintHex: string;
  upgrades: VehicleUpgrades;
  damage: DamageState;
}

export interface VehicleSpec {
  id: string;
  name: string;
  vehicleClass: VehicleClass;
  /** Another body for the same class, by file name. */
  model?: string;
  playableTaxi: boolean;
  description: string;
  price: number;
  /** Share of the usual cost of fuel and repairs. */
  thrift?: number;
  unlockLevel: number;
  baseFareMultiplier: number;
  topSpeedKmh: number;
  accelerationForce: number;
  brakeForce: number;
  handlingGrip: number;
  massKg: number;
  maxSteerAngleRad: number;
  wheelbase: number;
  trackWidth: number;
  chassisLength: number;
  chassisWidth: number;
  chassisHeight: number;
  wheelRadius: number;
  wheelWidth: number;
  suspensionRest: number;
  defaultPaintHex: string;
  passengerCapacity: number;
}

export interface RoadNode {
  id: string;
  x: number;
  z: number;
  elevation: number;
  hasTrafficLight: boolean;
  isRoundabout?: boolean;
  label?: string;
  /** How far the junction surface reaches from its centre, metres. */
  radius?: number;
  /** Compass-style angle (atan2(dx, dz)) of the street that shares the first signal phase. */
  signalAxisRad?: number;
  /** Where the pedestrian crossing starts, metres from the centre. */
  crossingAt?: number;
}

export type RoadClass = 'avenue' | 'street' | 'oneway' | 'boulevard' | 'bridge' | 'roundabout';

export interface RoadSegment {
  id: string;
  from: string;
  to: string;
  roadClass: RoadClass;
  lanes: number;
  width: number;
  speedLimitKmh: number;
  oneWay: boolean;
  name: string;
  elevated?: boolean;
  /** Centreline as [x0, z0, x1, z1, ...] from `from` to `to`; a straight line when absent. */
  points?: number[];
  /** 1 (back street) to 6 (trunk road); only set for mapped cities. */
  rank?: number;
}

export type BuildingCategory =
  | 'house'
  | 'apartment'
  | 'commercial'
  | 'shop'
  | 'office'
  | 'hotel'
  | 'parking'
  | 'petrol_station'
  | 'landmark';

export interface BuildingFootprint {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  category: BuildingCategory;
  rotationY: number;
  styleSeed: number;
  name?: string;
}

export interface CityLandmark {
  id: string;
  name: string;
  x: number;
  z: number;
  kind: 'tower' | 'arch' | 'dome' | 'plaza' | 'bridge_gate';
  height: number;
  accentHex: string;
}

export interface CityPalette {
  skyTop: string;
  skyHorizon: string;
  fogColor: string;
  asphalt: string;
  sidewalk: string;
  buildingTones: string[];
  accentColor: string;
  foliageColor: string;
  /** The air over the city: clear, soft and cool, or warm with dust. */
  air?: 'clear' | 'soft' | 'dusty';
}

export interface CityGeographyData {
  version: number;
  cityId: string;
  boundsRadius: number;
  roundaboutCenter?: { x: number; z: number; radius: number };
  bridgeSegmentIds?: string[];
  nodes: RoadNode[];
  segments: RoadSegment[];
  buildings: BuildingFootprint[];
  landmarks: CityLandmark[];
  checksum: string;
  /** Present when the city is built from real map data instead of the generator. */
  map?: CityMapFile;
}

/** Polygon rings as [x0, z0, x1, z1, ...] in decimetres; the first ring is the outline, the rest are holes. */
export type MapPolygon = number[][];

/** Compact city file written by scripts/build-city-data.mjs. Lengths are decimetres. */
export interface CityMapFile {
  format: 1;
  city: string;
  release: string;
  licence: string;
  /** Half the width of the playable square, metres. */
  half: number;
  /** Ground tile size, metres. */
  tile: number;
  names: string[];
  /** x, z, radius, has signals, main street angle, label */
  nodes: [number, number, number, 0 | 1, number, string][];
  /** from, to, rank 1-6, width, one-way, km/h, name index, centreline */
  roads: [number, number, number, number, 0 | 1, number, number, number[]][];
  /** width, centreline */
  viaducts: [number, number[]][];
  tiles: { t: [number, number]; r: MapPolygon[]; l: MapPolygon[]; w?: MapPolygon[]; g?: MapPolygon[] }[];
  /** use, seed, height, underside, stands on the ground, outline */
  buildings: [number, number, number, number, 0 | 1, number[]][];
}

export interface CityDefinition {
  id: string;
  name: string;
  country: string;
  regionLabel: string;
  coordinates: { lat: number; lon: number };
  drivingSide: DrivingSide;
  currencySymbol: string;
  currencyCode: string;
  currencyRate: number;
  bundledOffline: boolean;
  estimatedSizeKb: number;
  description: string;
  trafficDensityFactor: number;
  pedestrianDensityFactor: number;
  palette: CityPalette;
  pedestrianOutfitColors: string[];
  taxiPlatePrefix: string;
  sourceAttribution: string;
}

export type JobLifecycleState =
  | 'IDLE'
  | 'OFFERED'
  | 'EN_ROUTE_PICKUP'
  | 'BOARDING'
  | 'EN_ROUTE_DROPOFF'
  | 'EXITING'
  | 'COMPLETED'
  | 'CANCELLED';

export interface PassengerJob {
  id: string;
  passengerName: string;
  passengerSeed: number;
  pickupNodeId: string;
  /** The stop is on the road from this junction to `pickupNodeId`. */
  pickupViaNodeId?: string;
  pickupX: number;
  pickupZ: number;
  /** Where the passenger stands on the pavement. */
  pickupKerbX: number;
  pickupKerbZ: number;
  /** Direction a taxi faces when it stops here legally. */
  pickupHeadingRad: number;
  pickupLabel: string;
  dropoffNodeId: string;
  dropoffViaNodeId?: string;
  dropoffX: number;
  dropoffZ: number;
  dropoffKerbX: number;
  dropoffKerbZ: number;
  dropoffHeadingRad: number;
  dropoffLabel: string;
  routeNodeIds: string[];
  estimatedDistanceM: number;
  baseFare: number;
  timeBonusThresholdSec: number;
  vipMultiplier: number;
  state: JobLifecycleState;
  acceptedAtMs: number;
  pickedUpAtMs: number;
  satisfaction: number; // 0..100
  collisionsDuringRide: number;
  hardBrakesDuringRide: number;
  expiresAtMs?: number;
  totalOfferDurationMs?: number;
}

export interface DispatchOfferView {
  job: PassengerJob;
  secondsRemaining: number;
  totalSeconds: number;
  progressRatio: number;
}

export type TurnManeuver =
  | 'straight'
  | 'left'
  | 'right'
  | 'slight_left'
  | 'slight_right'
  | 'uturn'
  | 'roundabout'
  | 'arrive';

export interface TurnInstruction {
  maneuver: TurnManeuver;
  instructionText: string;
  streetName: string;
  distanceToTurnM: number;
  remainingDistanceM: number;
  recalculated: boolean;
  wrongWay?: boolean;
}

export interface FareBreakdown {
  jobId: string;
  passengerName: string;
  pickupLabel: string;
  dropoffLabel: string;
  distanceM: number;
  durationSec: number;
  baseFare: number;
  tipBonus: number;
  /** For a ride without a broken rule; missing in rides from before. */
  cleanBonus?: number;
  damagePenalty: number;
  grossFare: number;
  driverShare: number; // 85%
  platformFee: number; // 15%
  satisfaction: number;
  xpEarned: number;
  timestamp: number;
}

export interface WalletTransaction {
  id: string;
  type: 'ride_fare' | 'vehicle_purchase' | 'upgrade' | 'repair' | 'fuel' | 'accident_penalty' | 'traffic_fine';
  label: string;
  amount: number;
  timestamp: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  target: number;
  rewardCredits: number;
}

/** What a day at the wheel brought and cost, in credits, all of them positive. Vehicles and upgrades are not in it. */
export interface DayBook {
  /** The day it is about, as in `dailyDateKey`. */
  date: string;
  rides: number;
  fares: number;
  tips: number;
  /** For clean drives and finished missions. */
  bonuses: number;
  /** Taken off fares for knocks. */
  damage: number;
  platform: number;
  fuel: number;
  repairs: number;
  fines: number;
}

export interface PlayerSaveData {
  schemaVersion: number;
  playerName: string;
  wallet: number;
  xp: number;
  level: number;
  driverPriority: number;
  dailyEarnings: number;
  dailyTarget: number;
  dailyDateKey: string;
  totalRidesCompleted: number;
  totalDistanceM: number;
  averageSatisfaction: number;
  selectedCityId: string;
  selectedVehicleId: string;
  /** The last vehicle that was not a rickshaw: it takes over outside Cairo. */
  lastCarId?: string;
  ownedVehicles: Record<string, VehicleOwnedState>;
  unlockedAchievements: string[];
  rideHistory: FareBreakdown[];
  transactions: WalletTransaction[];
  /** Missing in saves from before the 28th of December 2026 and until the first sum of a day. */
  day?: DayBook;
  lastSavedAt: number;
}

export interface GameSettings {
  graphicsQuality: GraphicsQuality;
  /** Draws at most 30 frames a second, to save battery and heat. */
  limitFps: boolean;
  masterVolume: number;
  sfxVolume: number;
  engineVolume: number;
  cameraMode: CameraMode;
  cameraDistance: number;
  /** The driver's head gives way to braking and turning in the inside view. */
  headMotion: boolean;
  cameraSensitivity: number;
  steeringMode: SteeringMode;
  steeringSensitivity: number;
  tiltCalibrationOffset: number;
  /** How full the streets are; the two numbers below are for tests. */
  traffic: 'low' | 'normal' | 'busy';
  trafficDensity: number;
  pedestrianDensity: number;
  timeOfDay: TimeOfDay;
  weather: WeatherMode;
  /** Fines for broken rules, or only a word. */
  trafficRules: 'full' | 'warn';
  simplifiedBoarding: boolean;
  /** The camera shows boarding, paying and the police stop from the side. */
  shortScenes: boolean;
  keyBindings: {
    accelerate: string;
    brake: string;
    steerLeft: string;
    steerRight: string;
    handbrake: string;
    horn: string;
    camera: string;
  };
}

export interface EmergencyStatus {
  policeActive: boolean;
  policeDistanceM: number;
  fineAmount: number;
  policeStopActive?: boolean;
  /** Text key of what is being said, or of what is going on. */
  policeStopCaption?: string;
  ambulanceActive: boolean;
  ambulanceState: 'idle' | 'en_route' | 'rescuing' | 'departing';
  ambulanceDistanceM: number;
}

export interface TelemetrySnapshot {
  speedKmh: number;
  gear: string;
  rpmNormalized: number;
  steeringAngleRad: number;
  surfaceType: SurfaceType;
  conditionPercent: number;
  damage: DamageState;
  playerX: number;
  playerZ: number;
  playerHeadingRad: number;
  fuelPercent: number;
  activeJob: PassengerJob | null;
  activeRouteNodeIds: string[];
  navInstruction: TurnInstruction | null;
  pendingDispatchOffer: DispatchOfferView | null;
  /** What the street asks for: limit in km/h and the signal ahead. */
  road: { limitKmh: number; signal: 'green' | 'amber' | 'red' | null } | null;
  /** The game's own clock, see `JobManager.clock`. */
  playMs: number;
  driverPriority: number;
  availableJobs: PassengerJob[];
  nearestDistToTargetM: number;
  fpsEstimate: number;
  /** A short scene is playing that a tap can end. */
  scene: boolean;
  /** Something is going on that the Skip button ends. */
  skippable: boolean;
  emergencyStatus?: EmergencyStatus;
}
