import { Banknotes } from '../3d/banknotes';
import { Crowd } from '../3d/crowd';
import { ClosedCar } from '../3d/closedCar';
import { withoutHidden } from '../3d/hidden';
import { loadSkyPhoto, skyKey, skyKnown, skyPhoto } from '../3d/skyPhoto';
import { Stance } from '../3d/vehicles/stance';
import { HandSteering, lockAt, steerFor } from './steering';
import { TurnGuide } from './turnGuide';
import { look, WetGlints, withoutShine } from '../3d/look';
import { freeWay } from './scenes/chase';
import { Orbit } from './scenes/orbit';
import { Puffs } from '../3d/puffs';
import { spinOf } from './knock';
import { slimTextures } from '../3d/slimTextures';
import { graphicsChip, isSoftware, letGo, openGraphics, type Graphics } from '../start/graphics';
import { isLight } from '../start/light';
import type { View } from './nearby';
import { signLimitKmh, usesMiles } from '../game/units';
import { roadPlace, TrafficRules, type Offence, type RoadPlace } from './trafficRules';
import { Ground, nearestRoom, toBox, type Box } from './scenes/ground';
import { sirenGraph } from './scenes/drive';
import type { Streets } from './scenes/responder';
import { pickShot, sees, shareSeen, type ShotWorld } from './scenes/shot';
import type { LoadStep } from '../ui/loader';
import { FrameWatch } from './frameWatch';
import * as THREE from 'three';
import { RainFx } from '../3d/rainFx';
import { Wipers } from '../3d/wipers';
import { askFor, assetLoader } from '../3d/assetLoader';
import { asset, hasTouch } from '../config/paths';
import { PEOPLE } from '../data/people';
import { Atmosphere, darknessAt, LAMPS_FROM } from '../3d/atmosphere';
import { NightLights } from '../3d/nightLights';
import type { PostPipeline } from '../3d/postPipeline';
import { loadSurfacePhotos } from '../3d/surfacePhotos';
import { Between, breathe, rest, span, takeBuilt, beforeDriving, isBeforeDriving, slice } from '../3d/pace';
import { createTextureBundle, type TextureBundle } from '../3d/textures';
import type { Cockpit, CockpitState, MirrorLevel } from '../3d/cockpit';
import { Actor } from '../3d/actor';
import { loadAndBuildHumanRig, FootShadows } from '../3d/humanBuilder';
import { CarFrame } from './scenes/carFrame';
import { AdaptiveQuality, streetsOf, type QualityStep, type QualityTier } from './adaptiveQuality';
import { lastStep, rememberQuality, startingQuality } from '../game/saveManager';
import {
  setDriverSide,
  applyVehicleDamageVisuals,
  bendOn,
  isBending,
  buildVehicleModelFromCached,
  loadAndBuildVehicleModel,
  updateVehicleLights,
  type VehicleModelInstance,
} from '../3d/vehicleBuilder';
import { buildMappedCity } from '../3d/mappedCity';
import { buildCityWorld, type BuildingColliderBox, type CityWorldResult } from '../3d/worldBuilder';
import { SoundEngine } from '../audio/soundEngine';
import { BodyMotion } from '../3d/vehicles/bodyMotion';
import { mirrorIndoors, moveMirror } from '../3d/vehicles/streetMirror';
import { setPlainMetal, setVehicleConditions } from '../3d/vehicles/vehicleMaterials';
import { PRISTINE_DAMAGE, VEHICLE_CATALOG } from '../constants';
import { buildCityGeography, getCityDefinition } from '../data/cities';
import {
  buildRoadGraph,
  detectSurfaceType,
  findNearestLanePose,
  findSpawnPose,
  type RoadGraph,
} from '../game/navigation';
import { HIT_MS, personKnock, PhysicsSimulation, STEPS, type CollisionImpactEvent, type VehicleControlInput } from '../physics/vehiclePhysics';
import { EmergencyManager, type EmergencyCallbacks } from '../sim/emergencyManager';
import { JobManager } from '../sim/jobManager';
import { PedestrianManager } from '../sim/pedestrianManager';
import { firstBodies, TrafficManager } from '../sim/trafficManager';
import { KIT_RULES } from '../3d/kitRules';
import { Showroom } from '../3d/showroom';
import { stageSize, toStage } from '../ui/viewport';
import type {
  CityDefinition,
  CityGeographyData,
  DamageState,
  EmergencyStatus,
  FareBreakdown,
  GameSettings,
  GameState,
  PlayerSaveData,
  SurfaceType,
  TelemetrySnapshot,
  VehicleSpec,
} from '../types';

const _raycaster = new THREE.Raycaster();

type SceneKind = 'police' | 'rescue' | 'window';

export interface EngineCallbacks {
  onStateChange: (state: GameState) => void;
  onTelemetry: (telemetry: TelemetrySnapshot) => void;
  onRideCompleted: (fare: FareBreakdown) => void;
  /** A rule was broken: a word, a small fine in credits, or the police. */
  /** `fineNext`: the same again costs money. */
  onRule: (kind: 'warn' | 'fine' | 'police', offence: Offence, fine: number, fineNext: boolean) => void;
  /** The fuel gauge has gone into the red. */
  onFuelLow: () => void;
  onDamageChanged: (damage: DamageState, impactIntensity: number) => void;
  onPriorityDelta: (delta: number, reason: 'accept' | 'decline' | 'expired') => void;
  onLoadStep: (step: LoadStep) => void;
  /** The phone refused memory; it is asked again. */
  onWait: (waits: boolean) => void;
  /** The graphics were lost and have not come back. */
  onGraphicsGone: () => void;
  onPauseRequested: () => void;
  onAccident?: (message: string) => void;
  /** The waiting passenger wants nothing more to do with this taxi. */
  onRideOff?: () => void;
  onPoliceFine?: (amount: number) => void;
  onEmergencyNotice?: (message: string) => void;
  onCameraMode?: (mode: GameSettings['cameraMode']) => void;
}

const PARTICLE_COUNT = 72;
const PARTICLE_COLOURS = [0xdfeef2, 0xb9d4dc, 0xf4f7f8, 0x2a2d31, 0xffb347, 0x9fc3cd, 0xe2e5e7].map((c) => new THREE.Color(c));
/** Half the side of the shadow area, which lies ahead of the camera. */
const SHADOW_HALF_M = 58;
/** Credits for a broken rule. */
const RULE_FINE = 15;

/** Lets the browser show what has changed before the next long piece of work. */
const nextPaint = () => new Promise<void>((done) => {
  // A hidden page gets no pictures
  const timer = window.setTimeout(done, 80);
  requestAnimationFrame(() => window.setTimeout(() => {
    window.clearTimeout(timer);
    done();
  }, 0));
});

/** The rear camera stays on for so long after the last movement backwards. */
const BACKING_S = 3;

/** Angle between two ways of looking, in radians. */
const angleBetween = (eyeA: THREE.Vector3, aimA: THREE.Vector3, eyeB: THREE.Vector3, aimB: THREE.Vector3): number => aimA.clone().sub(eyeA).angleTo(aimB.clone().sub(eyeB));

/** Changing the shader costs a weak processor more than drawing: what wears the same one goes one after the other, leaves last. */
function byShader(a: THREE.RenderItem, b: THREE.RenderItem): number {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  const [m, n] = [a.material, b.material];
  if (m !== n) {
    const holes = Number(m.alphaTest > 0) - Number(n.alphaTest > 0);
    if (holes) return holes;
    const program = shaderOf(m) - shaderOf(n);
    return program || (m as unknown as { id: number }).id - (n as unknown as { id: number }).id;
  }
  return a.z - b.z || a.id - b.id;
}
const shaders = new WeakMap<THREE.Material, number>();
const shaderNames = new Map<string, number>();
/** A number for materials that will most likely share a shader; only the order hangs on it. */
function shaderOf(m: THREE.Material): number {
  let n = shaders.get(m);
  if (n === undefined) {
    const p = m as THREE.MeshStandardMaterial;
    const name = [m.type, Boolean(p.map), Boolean(p.emissiveMap), Boolean(p.normalMap), m.vertexColors, m.side, m.customProgramCacheKey()].join();
    if (!shaderNames.has(name)) shaderNames.set(name, shaderNames.size);
    shaders.set(m, (n = shaderNames.get(name)!));
  }
  return n;
}

export class SawariGameEngine {
  private container: HTMLElement;
  private canvasEl: HTMLCanvasElement;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;

  private atmosphere!: Atmosphere;
  private nightLights!: NightLights;
  private post: PostPipeline | null = null;
  private postWanted = false;
  private textures: TextureBundle | null = null;
  private cityWorld: CityWorldResult | null = null;
  private playerModel: VehicleModelInstance | null = null;
  private playerSpawnEpoch = 0;
  private stance = new Stance();
  private glints: WetGlints | null = null;
  private bodyMotion = new BodyMotion();
  private baseFov = 62;

  private physics = new PhysicsSimulation();
  private traffic = new TrafficManager();
  private pedestrians = new PedestrianManager();
  private emergency = new EmergencyManager();
  private lastEmergencyStatus: EmergencyStatus | undefined;
  readonly jobs = new JobManager();
  readonly sound: SoundEngine;

  private currentCity!: CityDefinition;
  private currentGeo!: CityGeographyData;
  private roadGraph!: RoadGraph;
  private buildingColliders: BuildingColliderBox[] = [];

  private gameState: GameState = 'loading';
  private settings: GameSettings;
  private saveData: PlayerSaveData;
  private callbacks: EngineCallbacks;
  private garagePreviewActive = false;
  private showroom: Showroom | null = null;

  // Input state
  private keysHeld = new Set<string>();
  private touchInput: VehicleControlInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  /** From the wheel or the tilted phone, -1 (right) to 1 (left). */
  private analogSteer = 0;
  /** Arrows and keys reach full lock after a moment. */
  private handSteering = new HandSteering();
  private turnGuide = new TurnGuide();
  private hardOverS = 0;
  private afterHitS = 0;
  private handWheel: { angle: number; held: boolean } | null = null;
  private hornHeld = false;

  // Camera & Juice state
  private camPos = new THREE.Vector3(0, 5, -10);
  private camTarget = new THREE.Vector3(0, 1, 0);
  private titleOrbitAngle = 0;
  private titleAngle: number | null = null;
  private hitstopTimer = 0;
  private trauma = 0;
  private fuelPercent = 100;
  /** Milliseconds that somebody has really driven; the clock of offers and rides. */
  private playMs = 1;
  private fuelWarned = false;
  private rules = new TrafficRules();
  private place: RoadPlace | null = null;
  private personSeenSec = 0;
  private distanceAccumM = 0;
  private lastSurfaceType: SurfaceType = 'asphalt';
  private lastPlayerX = 0;
  private lastPlayerZ = 0;

  // Pooled impact/smoke particles (zero GC in render loop)
  private particleMesh!: THREE.InstancedMesh;
  private particlePositions = new Float32Array(PARTICLE_COUNT * 3);
  private particleVelocities = new Float32Array(PARTICLE_COUNT * 3);
  private particleLife = new Float32Array(PARTICLE_COUNT);
  private particleNext = 0;
  private puffs: Puffs | null = null;

  // Pooled rain particles
  private rain = new RainFx();

  // Frame telemetry & FPS
  private lastTimeMs = 0;
  private lastTelemetryMs = 0;
  private fpsEstimate = 60;
  private lastEmergencyTouchS = -Infinity;
  private isMobileHardware =
    typeof window !== 'undefined' &&
    hasTouch() &&
    window.innerWidth < 900;
  private softwareGlTimerId = 0;
  private disposed = false;
  private cockpit: Cockpit | null = null;
  private cockpitLoading = false;
  private cockpitState: CockpitState | null = null;
  private look = { yaw: 0, pitch: 0, held: -1, x: 0, y: 0 };
  /** The taxi as people move around it, and the person at its wheel. */
  private carFrame: CarFrame | null = null;
  private driver: Actor | null = null;
  private driverEpoch = 0;
  /** Camera place and aim of the running scene, in the world. */
  private shot: { kind: SceneKind } | null = null;
  /** The blades on the taxi's windscreen, seen from outside. */
  private wipers: Wipers | null = null;
  /** How long the running picture has hidden too much, and how long ago it was chosen. */
  private shotDark = 0;
  /** Forward speed one step ago. */
  private rolledMs = 0;
  private protestMs = -1e9;
  private doorToldMs = -1e9;
  private shotAge = 0;
  /** Where the taxi stood when the picture was chosen. */
  private shotTaxi = { x: 0, z: 0 };
  private streets: Streets | null = null;
  private sceneBusy = false;
  private standingShade: boolean | null = null;
  private shadeStale = true;
  private speck: THREE.WebGLRenderTarget | null = null;
  /** Sees nothing: only the shadows of that pass are wanted. */
  private speckMaterial = new THREE.MeshBasicMaterial();
  private speckCamera = new THREE.PerspectiveCamera(1, 1, 0.01, 0.02);
  /** Seconds since the current scene began. */
  private sceneTime = 0;
  /** The fare is paid and the passenger is saying goodbye; the result waits for this. */
  private farewell: { left: number } | null = null;
  private applied: GameSettings;
  private lastForwardMs = 0;
  /** The small map of the interface, shown on the screen in the car. */
  mapSource: () => HTMLCanvasElement | null = () => null;
  private adaptive!: AdaptiveQuality;
  private smallTextures = false;
  /** Most pixels in one picture, for devices with little memory. */
  private pictureLimit = Infinity;
  private contextLost = false;
  private contextsLost = 0;
  readonly watch = new FrameWatch();
  private goodView = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  private shaderFaults: string[] = [];
  private frameMsShown = 16;
  /** While a city is being built its roads and its traffic do not belong together. */
  private cityLoading = false;
  /** Cheaper stand-ins for the city's surfaces on the lightest quality. */
  private flatMaterials = new Map<THREE.MeshStandardMaterial, THREE.MeshLambertMaterial>();

  // Scratch math helpers (zero allocation in loop)
  private _dummy = new THREE.Object3D();
  private _v1 = new THREE.Vector3();
  private _v2 = new THREE.Vector3();
  private _fwd = new THREE.Vector3();
  private _euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(
    container: HTMLElement,
    saveData: PlayerSaveData,
    settings: GameSettings,
    callbacks: EngineCallbacks,
    sound: SoundEngine,
    private graphics: Graphics
  ) {
    this.container = container;
    this.saveData = saveData;
    this.settings = settings;
    this.applied = { ...settings };
    this.callbacks = callbacks;
    this.sound = sound;
    const start = startingQuality();
    this.jobs.clock = () => this.playMs;
    this.adaptive = new AdaptiveQuality(start, this.light ? 'low' : start === 'high' ? 'high' : this.isMobileHardware ? 'medium' : 'high', this.light, lastStep());
    this.lightTier = this.tier;
    this.smallTextures = this.tier === 'low' || this.tier === 'lowest';
    assetLoader.smallTextures = this.smallTextures;
    assetLoader.light = this.tier === 'lowest';
    this.physics.stepSeconds = this.smallTextures ? STEPS.coarse : STEPS.fine;
    this.pictureLimit = this.tier === 'lowest' ? 2 ** 17 : this.tier === 'low' ? 2 ** 19 : Infinity;

    // SwiftShader, llvmpipe, headless Chromium
    this.isSoftwareGl = isSoftware(graphicsChip());

    this.canvasEl = graphics.canvas;
    this.hangCanvas();
    this.bindEvents();
  }

  private hangCanvas(): void {
    this.canvasEl.id = 'sawari-canvas';
    this.container.appendChild(this.canvasEl);
    this.canvasEl.addEventListener('webglcontextlost', this.onContextLost);
    this.canvasEl.addEventListener('webglcontextrestored', this.onContextRestored);
    this.canvasEl.addEventListener('pointerdown', this.onLookDown);
  }

  /** The graphics may be lost again before the renderer has them. Then another canvas is asked for, as at first. */
  private async makeRenderer(): Promise<THREE.WebGLRenderer> {
    for (let attempt = 0; ; attempt++) {
      const gl = this.canvasEl.getContext('webgl2');
      for (let i = 0; i < 20 && gl?.isContextLost(); i++) await new Promise((go) => window.setTimeout(go, 100));
      let fault: unknown = null;
      if (gl && !gl.isContextLost()) {
        try {
          return new THREE.WebGLRenderer({
            canvas: this.canvasEl,
            // Smooth edges cost little on the chips of phones, and they cannot be switched on later
            antialias: this.graphics.antialias,
            powerPreference: this.graphics.power,
          });
        } catch (err) {
          fault = err;
        }
      }
      if (attempt >= 5) throw fault ?? new Error('WebGL was lost six times before it could be used');
      this.canvasEl.removeEventListener('webglcontextlost', this.onContextLost);
      this.canvasEl.removeEventListener('webglcontextrestored', this.onContextRestored);
      letGo(this.canvasEl);
      window.clearInterval(this.goneTimer);
      this.canvasEl.remove();
      this.contextLost = false;
      this.graphics = await openGraphics((waits) => this.callbacks.onWait(waits));
      this.canvasEl = this.graphics.canvas;
      this.hangCanvas();
    }
  }

  async initialize(cityId: string, geoOverride?: CityGeographyData): Promise<void> {
    // What comes over the network is asked for at once, while the renderer is being set up
    const spec = this.getVehicleSpec(this.saveData.selectedVehicleId);
    const models = assetLoader.preloadEssentialAssets(spec.vehicleClass);
    const physics = this.physics.init();
    models.catch(() => {});
    physics.catch(() => {});
    beforeDriving(true);
    // The city waits for these; what the streets need afterwards comes behind them
    const first = this.firstSkies();
    if (look.hd) askFor(asset('assets/light/leaves.webp'), 'image', 'high');

    this.renderer = await this.makeRenderer();
    const stage = stageSize();
    this.renderer.setSize(stage.width, stage.height);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera();
    this.scene.add(this.camera);

    const initAspect = stage.width / Math.max(1, stage.height);
    this.baseFov = initAspect < 1 ? Math.min(82, 62 + (1 - initAspect) * 38) : 62;
    this.camera.fov = this.baseFov;
    this.camera.near = 0.25;
    this.camera.far = 2000;
    this.camera.aspect = initAspect;
    this.camera.updateProjectionMatrix();

    this.renderer.debug.onShaderError = (gl, _program, vertex, fragment) => {
      const text = `${gl.getShaderInfoLog(vertex) ?? ''} ${gl.getShaderInfoLog(fragment) ?? ''}`.trim();
      console.error('THREE.WebGLProgram: Shader Error', text);
      this.shaderFaults.push(text.slice(0, 90));
    };
    // Asking every program for its messages makes the first picture wait; `lookForFaults` asks once, later
    this.renderer.debug.checkShaderErrors = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // The film curve of three.js with a little more colour, see `safeSky` and its neighbours
    this.renderer.toneMapping = THREE.CustomToneMapping;
    this.renderer.localClippingEnabled = true;
    this.renderer.setOpaqueSort(byShader);
    this.applyQualityToRenderer();
    await breathe();

    this.setupSceneLightsAndPools();

    this.callbacks.onLoadStep('car');
    await physics;
    await models;

    void first.then(() => assetLoader.askAhead(this.tier === 'lowest' ? 3 : PEOPLE.length, firstBodies(cityId), KIT_RULES[cityId] && this.tier !== 'lowest' ? [`assets/kits/${KIT_RULES[cityId].file}.glb`] : []));

    await nextPaint();
    this.callbacks.onLoadStep('streets');
    await nextPaint();
    await this.loadCity(cityId, geoOverride);

    slimTextures(this.scene, this.pictureLimit, Object.values(this.textures!));
    this.callbacks.onLoadStep('light');
    await nextPaint();
    if (!this.isSoftwareGl) {
      // Out of the page meanwhile: a canvas that changes makes the page wait for the chip, and the building with it
      const { style } = this.renderer.domElement;
      style.display = 'none';
      try {
        const seen = span('first look', this.firstLook()).catch((err) => console.warn('The city was not drawn ahead:', err));
        await span('people shaders', this.compilePeople());
        await this.waitForStreets();
        await seen;
      } finally {
        style.display = '';
      }
      await span('last shaders', this.renderer.compileAsync(this.scene, this.camera));
    }
    beforeDriving(false);
    // Four pictures of the sky, a quarter of a second each on a weak phone, for a change that may never come
    if (look.hd && this.tier !== 'lowest') void this.loadOtherSkies();
    window.setTimeout(this.lookForFaults, 6000);

    this.lastTimeMs = performance.now();
    if (this.isSoftwareGl) {
      // Unpaced CPU WebGL would starve the UI, so software rendering gets its own loop
      this.startSoftwareGlLoop();
    } else {
      this.renderer.setAnimationLoop(this.renderFrame);
    }
  }

  /**
   * The city is drawn once behind the loading picture, so that the chip works on it while the processor builds
   * cars and people; one after the other, the first picture alone would keep the player waiting.
   */
  private async firstLook(): Promise<void> {
    if (this.light) return;
    const lit = this.timeOfDayNow();
    if (look.plainest) withoutShine(this.scene);
    await this.renderer.compileAsync(this.scene, this.camera);
    await this.warmUp();
    await breathe();
    if (this.disposed || this.contextLost) return;
    // Drive was pressed meanwhile: the evening light of the menu is no longer wanted
    if (this.timeOfDayNow() !== lit) this.applyAtmosphere();
    this.drawScene();
  }

  /**
   * Hands pictures and shapes to the graphics chip one after the other. The first picture of the
   * game would otherwise do all of that at once, and the menu in front of it would stand still.
   */
  private async warmUp(): Promise<void> {
    // Somebody who waits to drive is served best by the picture itself
    if (this.light || this.firstState() === 'playing') return;
    const pictures = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      const { material } = o as THREE.Mesh;
      for (const m of Array.isArray(material) ? material : material ? [material] : []) {
        for (const value of Object.values(m)) if ((value as THREE.Texture | null)?.isTexture && !(value as THREE.Texture).isRenderTargetTexture) pictures.add(value as THREE.Texture);
      }
    });
    for (const picture of pictures) {
      await rest();
      if (this.disposed || this.contextLost || this.firstState() === 'playing') return;
      this.renderer.initTexture(picture);
    }
    if (!this.cityWorld || this.post) return;
    // The shadow picture first: whatever is drawn without one reads from a picture of the wrong kind
    await breathe();
    this.drawStandingShade();
    await breathe();
    // Pieces of the city, drawn as a speck behind the loading picture
    const { worldGroup } = this.cityWorld;
    const pieces = worldGroup.children.filter((o) => o.visible);
    const others = this.scene.children.filter((o) => o.visible && o !== worldGroup && !(o as THREE.Light).isLight && o !== this.nightLights.root);
    const view = this.renderer.getViewport(new THREE.Vector4());
    const { autoUpdate } = this.renderer.shadowMap;
    for (let i = 0; i < pieces.length; i += 6) {
      await breathe();
      // Whoever has pressed Drive is served best by the picture itself
      if (this.disposed || this.contextLost || this.firstState() === 'playing') break;
      // Cars and people are being built in between, so everything stands as it was after each piece
      const some = new Set(pieces.slice(i, i + 6));
      const hidden = [...others, ...pieces].filter((o) => o.visible && !some.has(o));
      for (const o of hidden) o.visible = false;
      this.renderer.setViewport(0, 0, 2, 2);
      this.renderer.shadowMap.autoUpdate = autoUpdate && i === 0;
      this.renderer.render(this.scene, this.camera);
      this.renderer.setViewport(view);
      this.renderer.shadowMap.autoUpdate = autoUpdate;
      for (const o of hidden) o.visible = true;
    }
    await breathe();
  }

  private renderFrame = (screenMs?: number): void => {
    if (this.disposed || this.contextLost || this.cityLoading || this.gameState === 'loading') return;
    // The screen's own clock ticks evenly; the moment this is called does not
    const started = performance.now();
    const now = screenMs !== undefined && Math.abs(screenMs - started) < 250 ? screenMs : started;
    // A little early is fine: the next screen refresh would be much too late
    if (this.thirty && !this.emptied && now - this.lastTimeMs < 1000 / 30 - 5) return;
    const frameMs = now - this.lastTimeMs;
    this.measureFrame(frameMs, now);
    this.advanceFrame(now);
    const worked = performance.now();
    this.drawScene();
    if (this.showsPace) this.noteWorst(frameMs, now, worked - started, performance.now() - worked);
    const { times } = this.pace;
    times[this.pace.at] = frameMs;
    this.pace.at = (this.pace.at + 1) % times.length;
    this.pace.simMs += (worked - started - this.pace.simMs) * 0.05;
    this.pace.drawMs += (performance.now() - worked - this.pace.drawMs) * 0.05;
    for (const done of this.afterPicture.splice(0)) done();
  };

  /** A new size empties the canvas: then the next picture is not left out, or the page would show through for a moment. */
  private emptied = false;
  private sizePicture(): void {
    const ratio = this.getTargetPixelRatio();
    if (Math.abs(this.renderer.getPixelRatio() - ratio) < 0.001) return;
    this.renderer.setPixelRatio(ratio);
    this.emptied = true;
  }

  /** Thirty pictures a second, by the player's wish or because more would come unevenly. */
  private get thirty(): boolean {
    return this.settings.limitFps || (this.settings.graphicsQuality === 'auto' && this.adaptive.steady);
  }

  /** The last pictures and what they cost, for the small box that `?fps=1` shows. */
  private readonly pace = { times: new Float32Array(90), at: 0, simMs: 0, drawMs: 0 };

  private showsPace = false;
  /** The slowest picture of each of the last ten seconds, and what went on in it. */
  private worsts: { sec: number; at: number; ms: number; text: string; from: number; to: number }[] = [];
  private held = { textures: 0, geometries: 0, programs: 0 };
  /** The work of the picture before: a long wait before this one was caused there or between the two. */
  private before = { sim: 0, draw: 0, text: '', done: 0 };
  private between: Between | null = null;
  /** Milliseconds of the parts of the game in this picture, and in the middle of the last ones. */
  private laps: Record<string, number> = {};
  private lapsMean: Record<string, number> = {};
  private lapAt = 0;

  /** What was done since the last call belongs to this part of the game; only while somebody looks. */
  private lap(part: string): void {
    if (!this.showsPace) return;
    const now = performance.now();
    if (part) this.laps[part] = (this.laps[part] ?? 0) + now - this.lapAt;
    this.lapAt = now;
  }

  private noteWorst(frameMs: number, now: number, sim: number, draw: number): void {
    const { memory, programs } = this.renderer.info;
    const is = { textures: memory.textures, geometries: memory.geometries, programs: programs?.length ?? 0 };
    const more = (['programs', 'textures', 'geometries'] as const).flatMap((k) => (is[k] > this.held[k] ? [`+${is[k] - this.held[k]} ${k}`] : []));
    this.held = is;
    this.between!.look();
    const longest = Object.entries(this.laps).sort((a, b) => b[1] - a[1])[0];
    for (const k of new Set([...Object.keys(this.laps), ...Object.keys(this.lapsMean)])) this.lapsMean[k] = (this.lapsMean[k] ?? this.laps[k] ?? 0) * 0.95 + (this.laps[k] ?? 0) * 0.05;
    this.laps = {};
    const built = [...more, takeBuilt(), this.between!.freed > 1 ? `-${this.between!.freed.toFixed(0)} MB` : ''].filter(Boolean).join(', ');
    const sec = Math.floor(now / 1000);
    if (frameMs < 2000) {
      const { before } = this;
      const other = Math.max(0, frameMs - before.sim - before.draw);
      const entry = { sec, at: now, ms: frameMs, from: before.done, to: now, text: `game ${before.sim.toFixed(0)}, picture ${before.draw.toFixed(0)}, else ${other.toFixed(0)}${before.text || built ? ` | ${[before.text, built].filter(Boolean).join(', ')}` : ''}` };
      const last = this.worsts.at(-1);
      if (last?.sec !== sec) this.worsts.push(entry);
      else if (last.ms < frameMs) this.worsts[this.worsts.length - 1] = entry;
      while (this.worsts[0] && this.worsts[0].sec < sec - 10) this.worsts.shift();
    }
    this.before = { sim, draw, text: [longest && longest[1] > 25 ? `${longest[0]} ${Math.round(longest[1])}` : '', built].filter(Boolean).join(', '), done: performance.now() };
  }

  paceLines(): string[] {
    this.showsPace = true;
    this.between ??= new Between();
    const slow = [...this.worsts].sort((a, b) => b.ms - a.ms).slice(0, 3);
    const sorted = [...this.pace.times].filter((t) => t > 0 && t < 2000).sort((a, b) => a - b);
    const part = (k: number) => Math.round(sorted[Math.floor((sorted.length - 1) * k)] ?? 0);
    const { simMs, drawMs } = this.pace;
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const { tier, scale, streets } = this.quality;
    const { calls, triangles } = this.renderer.info.render;
    const { width, height } = this.renderer.domElement;
    const laps = Object.entries(this.lapsMean).sort((a, b) => b[1] - a[1]).map(([name, ms]) => `${name} ${ms.toFixed(ms < 10 ? 1 : 0)}`);
    return [
      `${sorted.length ? Math.round((1000 * sorted.length) / sorted.reduce((s, t) => s + t, 0)) : 0} fps${this.thirty ? ' (30)' : ''}  middle ${part(0.5)}  95% ${part(0.95)}  slowest ${part(1)} ms`,
      `game ${simMs.toFixed(0)}  picture ${drawMs.toFixed(0)} ms (processor)  ${this.physics.lastSteps} car steps`,
      ` ${laps.slice(0, 5).join('  ')}`,
      ` ${laps.slice(5, 10).join('  ')}`,
      `${this.settings.cameraMode}  build ${document.querySelector<HTMLMetaElement>('meta[name=build]')?.content ?? '-'}`,
      `${this.settings.graphicsQuality === 'auto' ? 'auto ' : ''}${tier} ${scale}/${streets}  ${width}x${height}  ${calls} calls  ${Math.round(triangles / 1000)}k tri  ${this.renderer.info.programs?.length ?? 0} prog  ${this.renderer.info.memory.textures} tex`,
      `${this.traffic.getTrafficPositions().length} cars  ${this.pedestrians.getWalkers().filter((w) => !w.resting).length} people  ${this.adaptive.history.at(-1) ?? ''}`,
      ...slow.map((w) => {
        const what = this.between!.during(w.from, w.to);
        return `${Math.round(w.ms)} ms: ${w.text}${what ? ` | ${what}` : ''}`.slice(0, 84);
      }),
      String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).slice(0, 60),
    ];
  }

  private afterPicture: (() => void)[] = [];

  /** Resolves when the next picture of the game has been drawn. The very first takes long on a slow phone. */
  nextPicture(): Promise<void> {
    return new Promise((done) => {
      this.afterPicture.push(done);
    });
  }

  /** Gets a new model's shaders and pictures ready before it is shown, one model per frame at most. */
  /**
   * Walkers bend at their bones, drivers of other cars are one stiff shape: two shaders for the same surface.
   * Both are made before the first picture; the second would otherwise come when the first car is near, with a jolt.
   */
  private async compilePeople(): Promise<void> {
    const rig = await loadAndBuildHumanRig(0, this.textures!).catch(() => null);
    if (!rig || this.disposed) return rig?.dispose();
    const both = new THREE.Group();
    both.add(rig.root);
    if (look.plainest) withoutShine(both);
    rig.root.traverse((o) => {
      const skin = o as THREE.SkinnedMesh;
      if (!skin.isSkinnedMesh) return;
      const stiff = new THREE.Mesh(skin.geometry, skin.material);
      stiff.castShadow = stiff.receiveShadow = true;
      both.add(stiff);
    });
    await this.renderer.compileAsync(both, this.camera, this.scene);
    rig.dispose();
  }

  private emergencyReady: Promise<unknown> = Promise.resolve();

  /** Whoever is near, and those who come to an accident, are built while the bar still runs; on a slow line no longer than this. */
  private async waitForStreets(): Promise<void> {
    await span('own car', this.closedCar?.ready() ?? Promise.resolve());
    // A search for places as after an accident, so that the browser has fast code for it; on a weak phone that takes seconds
    if (this.streets && !look.plainest) await span('rehearsal', this.emergency.rehearse(this.streets, this.taxiBox(this.lastPlayerX, this.lastPlayerZ, this.getPlayerHeadingRad()), this.currentCity.id)).catch(() => {});
    const wait = (work: Promise<unknown>, ms: number) => Promise.race([work.catch(() => {}), new Promise((go) => window.setTimeout(go, ms))]);
    // On the plainest step there is little to build, and nothing may be left for later
    await wait(Promise.all([span('ambulance', this.emergencyReady), span('people', this.pedestrians.ready), ...(this.traffic.onlyFar ? [] : [this.traffic.ready])]), this.tier === 'lowest' ? 45000 : 6000);
  }

  private prepareModel = async (root: THREE.Object3D): Promise<void> => {
    if (!isBeforeDriving()) await new Promise<void>((resolve) => window.setTimeout(resolve, 30));
    slimTextures(root, this.pictureLimit);
    if (look.plainest) withoutShine(root);
    if (this.disposed || this.isSoftwareGl || this.contextLost) return;
    // Most figures and cars use the shaders of the ones before them: then there is nothing to wait for
    const known = this.renderer.info.programs?.length ?? 0;
    this.renderer.compile(root, this.camera, this.scene);
    if ((this.renderer.info.programs?.length ?? 0) > known) await this.renderer.compileAsync(root, this.camera, this.scene);
  };

  /** The title and the first drive have theirs when the light is set; the others come later. */
  private async firstSkies(): Promise<void> {
    if (!look.hd) return;
    const { weather, timeOfDay } = this.settings;
    await Promise.all([loadSkyPhoto(skyKey(this.timeOfDayNow(), weather), this.lightTier === 'lowest'), loadSkyPhoto(skyKey(timeOfDay, weather), this.lightTier === 'lowest')]);
  }

  /** The sky of the light that is set now, when it was not there from the start; on the plainest step only that one is fetched. */
  private async loadThisSky(): Promise<void> {
    const key = skyKey(this.timeOfDayNow(), this.settings.weather);
    const seenOnly = this.lightTier === 'lowest';
    const there = () => (seenOnly ? skyKnown(key) : skyPhoto(key) !== null);
    if (!look.hd || there()) return;
    await loadSkyPhoto(key, seenOnly).catch(() => {});
    if (!this.disposed && there() && key === skyKey(this.timeOfDayNow(), this.settings.weather)) this.applyAtmosphere();
  }

  private async loadOtherSkies(): Promise<void> {
    const first = skyKey(this.settings.timeOfDay, this.settings.weather);
    for (const key of ['day', 'dusk', 'rain', 'night'] as const) {
      await slice();
      await loadSkyPhoto(key);
      if (this.disposed) return;
      // The weather may have changed to this one while it was not there
      if (key === skyKey(this.timeOfDayNow(), this.settings.weather) && key !== first) this.applyAtmosphere();
    }
  }

  /** Programs that a graphics chip would not take, for the box of `?fps=1`; by now all of the first ones are finished. */
  private lookForFaults = (): void => {
    if (this.disposed || this.contextLost) return;
    const gl = this.renderer.getContext();
    for (const { program, name } of this.renderer.info.programs ?? []) {
      if (gl.getProgramParameter(program as unknown as WebGLProgram, gl.LINK_STATUS)) continue;
      const text = `${name}: ${gl.getProgramInfoLog(program as unknown as WebGLProgram) ?? ''}`.trim();
      console.error('A shader was not taken:', text);
      this.shaderFaults.push(text.slice(0, 90));
    }
  };

  private setPlainSurfaces(plain: boolean): void {
    this.cityWorld?.worldGroup.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const rich = (mesh.userData.rich ?? mesh.material) as THREE.MeshStandardMaterial;
      if (!rich.isMeshStandardMaterial || rich.userData.keep) return;
      if (!plain) {
        mesh.material = rich;
        return;
      }
      mesh.userData.rich = rich;
      let flat = this.flatMaterials.get(rich);
      if (!flat) this.flatMaterials.set(rich, (flat = new THREE.MeshLambertMaterial({ name: rich.name })));
      const { map, emissiveMap, alphaTest, side, transparent, opacity, vertexColors, depthWrite, polygonOffset, polygonOffsetFactor, polygonOffsetUnits, alphaToCoverage, emissiveIntensity } = rich;
      Object.assign(flat, { map, emissiveMap, alphaTest, side, transparent, opacity, vertexColors, depthWrite, polygonOffset, polygonOffsetFactor, polygonOffsetUnits, alphaToCoverage, emissiveIntensity });
      if (rich.userData.layered) [flat.onBeforeCompile, flat.customProgramCacheKey] = [rich.onBeforeCompile, rich.customProgramCacheKey];
      flat.color.copy(rich.color);
      flat.emissive.copy(rich.emissive);
      mesh.material = flat;
    });
    if (plain) return;
    for (const m of this.flatMaterials.values()) m.dispose();
    this.flatMaterials.clear();
  }

  /** Phones may take the graphics memory away at any time, mostly while the game is in the background. */
  private onContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.contextsLost++;
    this.waitForGraphics();
    this.pausedByLoss = this.gameState === 'playing' && this.playMs < 10000;
    if (this.gameState === 'playing') this.setGameState('paused');
  };
  /** The drive had only just begun, so it goes on by itself. */
  private pausedByLoss = false;

  /** A phone short of memory may never give them back. Only the time in which somebody is looking counts. */
  private waitForGraphics(): void {
    window.clearInterval(this.goneTimer);
    let seconds = 0;
    this.goneTimer = window.setInterval(() => {
      if (!this.contextLost || this.disposed) return window.clearInterval(this.goneTimer);
      if (document.hidden || ++seconds < 5) return;
      window.clearInterval(this.goneTimer);
      this.callbacks.onGraphicsGone();
    }, 1000);
  }
  private goneTimer = 0;

  private onContextRestored = (): void => {
    // The renderer has to hear about it first
    window.setTimeout(this.rebuildGraphics, 0);
  };

  private rebuildGraphics = (): void => {
    if (this.disposed) return;
    // three.js uploads pictures and shapes again by itself; what was drawn on the card has to be made anew
    this.contextLost = false;
    this.atmosphere?.forgetReflections();
    this.shadeStale = true;
    this.post?.dispose();
    this.post = null;
    this.applyQualityToRenderer();
    this.applyAtmosphere();
    this.adaptive.pause(performance.now());
    if (this.pausedByLoss && this.gameState === 'paused') this.setGameState('playing');
    this.pausedByLoss = false;
  };

  /**
   * On the light steps the houses and trees of the whole city cast their shadows once, into one
   * picture that then stands still. It costs nothing while driving, and the city is lit there
   * in the same way as on the rich steps, where the shadows of cars and people move along.
   */
  private setShadowKind(standing: boolean): void {
    const { sun } = this.atmosphere;
    const size = this.isSoftwareGl ? 512 : standing ? (this.lightTier === 'lowest' ? 1024 : 2048) : this.isMobileHardware || this.lightTier !== 'high' ? 1024 : 2048;
    const half = standing ? (this.currentCity ? this.cityHalf : 600) : SHADOW_HALF_M;
    const { shadow } = sun;
    if (this.standingShade === standing && shadow.mapSize.x === size && shadow.camera.right === half) return;
    this.standingShade = this.atmosphere.standing = standing;
    shadow.mapSize.set(size, size);
    shadow.map?.dispose();
    shadow.map = null;
    if (standing) {
      // As three.js makes it, but with a third of the memory: nothing reads its colours, and this depth is fine enough
      shadow.map = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedShortType) });
      Object.assign(shadow.map.depthTexture!, { name: 'standing.shadowMap', format: THREE.DepthFormat, compareFunction: THREE.LessEqualCompare, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    }
    Object.assign(shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 5, far: standing ? half * 3 + 200 : 340 });
    shadow.camera.updateProjectionMatrix();
    shadow.bias = standing ? -0.0002 : -0.0005;
    shadow.normalBias = standing ? 0.35 : 0.03;
    shadow.radius = standing ? 0 : 1;
    shadow.autoUpdate = !standing;
    this.shadeStale = true;
  }

  /** Draws the standing shadows, without anything that moves. */
  private drawStandingShade(): void {
    if (!this.standingShade || !this.shadeStale || !this.cityWorld || this.isSoftwareGl) return;
    this.shadeStale = false;
    const { sun } = this.atmosphere;
    this.atmosphere.standOver(this.cityHalf);
    const hidden: THREE.Object3D[] = [];
    for (const o of this.scene.children) if (o !== this.cityWorld.worldGroup && !(o as THREE.Light).isLight && o !== sun.target && o.visible) hidden.push(o);
    const shown: THREE.Object3D[] = [];
    // Streets far away are left out of the picture just now, but they cast a shadow all the same
    this.cityWorld.worldGroup.traverse((o) => {
      if (!o.visible) shown.push(o);
    });
    for (const o of hidden) o.visible = false;
    for (const o of shown) o.visible = true;
    this.cityWorld.wholeCity?.(true);
    const speck = (this.speck ??= new THREE.WebGLRenderTarget(4, 4));
    sun.shadow.needsUpdate = true;
    this.renderer.setRenderTarget(speck);
    // Only the shadows are wanted; with their own surfaces every shader would be built once more for this
    this.scene.overrideMaterial = this.speckMaterial;
    this.renderer.render(this.scene, this.speckCamera);
    this.scene.overrideMaterial = null;
    this.renderer.setRenderTarget(null);
    for (const o of hidden) o.visible = true;
    for (const o of shown) o.visible = false;
    this.cityWorld.wholeCity?.(false);
  }

  /** The shadow area covers what the camera sees, with a little behind it for the mirrors. */
  private shadeAhead(dt = 0): void {
    if (this.standingShade) return;
    this.camera.getWorldDirection(this._fwd).setY(0).normalize();
    const reach = SHADOW_HALF_M * 0.62;
    this.atmosphere.shadeAround(this.camera.position.x + this._fwd.x * reach, 0, this.camera.position.z + this._fwd.z * reach);
  }

  /** What a picture sent from a phone should tell. */
  statusLines(): string[] {
    const { tier, scale, streets } = this.quality;
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const { calls, triangles } = this.renderer.info.render;
    return [
      `${this.settings.graphicsQuality === 'auto' ? 'auto ' : ''}${tier} ${scale}/${streets} light ${this.lightTier} ${this.atmosphere.reflects ? 'env on' : 'env off'}${this.atmosphere.reflectionsBroken ? ' BROKEN' : ''} shadows ${this.atmosphere.shadows ? 'on' : 'off'}`,
      `${this.frameMsShown.toFixed(0)} ms, ${calls} calls, ${Math.round(triangles / 1000)}k, ratio ${this.renderer.getPixelRatio().toFixed(2)}, lost ${this.contextsLost}, shader faults ${this.shaderFaults.length}`,
      String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
      `${this.renderer.domElement.width}x${this.renderer.domElement.height} of ${Math.round(stageSize().width * devicePixelRatio)}x${Math.round(stageSize().height * devicePixelRatio)}`,
      ...this.watch.lines,
      ...this.adaptive.history,
      ...this.shaderFaults.slice(-2),
    ];
  }

  private drawScene(): void {
    this.emptied = false;
    if (this.garagePreviewActive && this.showroom) {
      const exposure = this.renderer.toneMappingExposure;
      this.renderer.toneMappingExposure = 0.95;
      mirrorIndoors(true);
      this.renderer.render(this.showroom.scene, this.showroom.camera);
      mirrorIndoors(false);
      this.renderer.toneMappingExposure = exposure;
      return;
    }
    // Lights go where the car is drawn in this very picture: one frame late, at speed and on a slow
    // device, the headlights would shine inside the cabin
    this.updateNightLights(this.lightsDt, this.getVehicleSpec(this.saveData.selectedVehicleId));
    this.lightsDt = 0;
    const ratio = this.getTargetPixelRatio();
    if (Math.abs(this.renderer.getPixelRatio() - ratio) > 0.001) {
      this.renderer.setPixelRatio(ratio);
      this.post?.resize(this.renderer);
    }
    // The mirrors borrow the shadows of the last picture; without any yet they would come out white
    const { sun } = this.atmosphere;
    // The first step of all: no mirrors. One look into them takes a weak chip as long as two pictures of the road. Only the camera behind is there
    const none = this.tier === 'lowest' && this.quality.scale <= 0.5;
    if (none && this.cockpit) this.cockpit.darkMirrors();
    if (this.cockpit?.shown && !this.isBare && (!sun.castShadow || sun.shadow.map)) this.cockpit.renderMirrors(this.renderer, this.scene, this.camera, this.mirrorLevel, this.aroundMirror, none);
    this.mendCamera();
    bendOn();
    // In a scene one looks at those inside, through real panes
    this.closedCar?.update(!this.cockpit?.shown && !(this.sceneBusy && this.tier === 'lowest') && !(this.playerModel && isBending(this.playerModel)));
    // With the panes that hide them, and not one picture later
    if (this.gameState === 'playing') this.showDriver();
    if (this.wipers) {
      // The rickshaw's one blade runs from side to side and stands at the edge of the glass; in dry weather its own wiper is there instead
      const dry = this.barWiper !== null && this.wipers.time === 0 && !this.cockpit?.shown;
      this.wipers.group.visible = !dry && (this.tier !== 'lowest' || Boolean(this.cockpit?.shown));
      if (this.barWiper) this.barWiper.visible = !this.wipers.group.visible;
    }
    this.footShadows?.update();
    this.crowd?.update(this.camera, Boolean(this.cockpit?.shown));
    this.drawStandingShade();
    if (this.post) this.post.render(0);
    else if (look.plainest) withoutHidden(() => this.renderer.render(this.scene, this.camera));
    else this.renderer.render(this.scene, this.camera);
    const { tier, scale, streets } = this.quality;
    if (this.gameState === 'playing' && !this.post) this.watch.after(this.renderer, performance.now(), `${tier} ${scale}/${streets}`);
    else this.watch.forget();
  }

  /** Weak phones see only what is near in their mirrors. */
  private aroundMirror = (draw: () => void): void => {
    const { cityWorld } = this;
    // The streaks on the wet road are laid out for the driver's eye, not for a mirror
    const streaks = this.glints?.mesh;
    const shown = Boolean(streaks?.visible);
    if (streaks) streaks.visible = false;
    if (this.mirrorLevel !== 'lean' || !cityWorld?.whileThin) draw();
    else {
      const far = this.pedestrians.hideBeyond(25, this.lastPlayerX, this.lastPlayerZ);
      cityWorld.whileThin(this.lastPlayerX, this.lastPlayerZ, draw);
      for (const o of far) o.visible = true;
    }
    // Back for the picture itself: without them the road ahead blinked with every look into a mirror
    if (streaks) streaks.visible = shown;
  };

  /** With one bad number in its place the camera would see nothing at all; the last good place serves for that picture. */
  private mendCamera(): void {
    const { position, quaternion } = this.camera;
    const good = (...v: number[]) => v.every(Number.isFinite);
    if (good(...position.toArray(), ...quaternion.toArray(), this.camera.fov)) {
      this.goodView.position.copy(position);
      this.goodView.quaternion.copy(quaternion);
      return;
    }
    this.watch.note('camera', performance.now(), this.quality.tier);
    position.copy(this.goodView.position);
    quaternion.copy(this.goodView.quaternion);
    this.camPos.copy(position);
    this.camTarget.copy(position).add(this._v1.set(0, 0, 1).applyQuaternion(quaternion).multiplyScalar(-8));
  }

  private setupSceneLightsAndPools(): void {
    this.atmosphere = new Atmosphere(this.renderer, this.scene);
    this.atmosphere.small = this.smallTextures;
    this.nightLights = new NightLights(this.scene);
    this.atmosphere.onBroken = () => this.applyAtmosphere();
    const sun = this.atmosphere.sun;
    sun.castShadow = this.atmosphere.shadows = !this.isSoftwareGl;
    this.setShadowKind(this.lightTier === 'low' || this.lightTier === 'lowest');

    // Pooled particle mesh (sparks/smoke)
    this.puffs = new Puffs();
    this.scene.add(this.puffs.group);
    const pGeo = new THREE.TetrahedronGeometry(0.1);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_COUNT);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this._dummy.position.set(0, -100, 0);
      this._dummy.scale.setScalar(0);
      this._dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this._dummy.matrix);
    }

    // Pooled rain mesh
    this.scene.add(this.rain.group);

    this.scene.add(this.traffic.group);
    this.scene.add(this.pedestrians.group);
    this.scene.add(this.emergency.group);
  }

  /** The city that stands, or is being built. */
  get cityId(): string {
    return this.currentCity.id;
  }

  private cityWork: Promise<unknown> = Promise.resolve();
  private cityWanted = '';

  /** One city after the other: two at once would pull each other's pictures away. Of several the last one is built. */
  loadCity(cityId: string, geoOverride?: CityGeographyData): Promise<void> {
    this.cityWanted = cityId;
    const work = this.cityWork.then(() => (this.cityWanted === cityId ? this.buildAlone(cityId, geoOverride) : undefined));
    this.cityWork = work.catch(() => {});
    return work;
  }

  private async buildAlone(cityId: string, geoOverride?: CityGeographyData): Promise<void> {
    this.cityLoading = true;
    try {
      await this.buildCity(cityId, geoOverride);
    } finally {
      this.cityLoading = false;
      this.lastTimeMs = performance.now();
    }
  }

  private async buildCity(cityId: string, geoOverride?: CityGeographyData): Promise<void> {
    const photos = await loadSurfacePhotos();
    const skies = this.firstSkies();
    if (this.disposed) return;
    this.currentCity = getCityDefinition(cityId);
    this.jobs.cityId = cityId;
    Banknotes.city = cityId;
    this.currentGeo = geoOverride ?? buildCityGeography(cityId);
    this.roadGraph = buildRoadGraph(this.currentGeo);
    setDriverSide(this.currentCity.drivingSide === 'left' ? 'right' : 'left');

    // Clear old city world & textures
    if (this.cityWorld) {
      this.scene.remove(this.cityWorld.worldGroup);
      this.cityWorld.dispose();
      this.cityWorld = null;
    }
    this.textures?.dispose();

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.flatMaterials.clear();
    await breathe();
    look.lean = this.smallTextures;
    look.plainest = this.tier === 'lowest';
    this.textures = await createTextureBundle(
      maxAniso,
      this.currentCity.palette.asphalt,
      this.currentCity.palette.sidewalk,
      this.currentCity.palette.buildingTones,
      photos,
      this.smallTextures
    );
    this.footShadows?.dispose();
    this.footShadows = new FootShadows(this.textures.contactShadowMap);
    this.scene.add(this.footShadows.mesh);
    this.crowd?.dispose();
    this.crowd = null;
    if (this.smallTextures) this.pedestrians.group.add((this.crowd = new Crowd()).group);
    this.pedestrians.crowdOf = this.crowd;
    await breathe();
    if (this.disposed) return;

    this.cityWorld = this.currentGeo.map
      ? await buildMappedCity(this.currentCity, this.currentGeo, this.textures, maxAniso)
      : buildCityWorld(this.currentCity, this.currentGeo, this.textures);
    this.buildingColliders = this.cityWorld.buildingColliders;
    this.scene.add(this.cityWorld.worldGroup);
    await breathe();

    const { cityWorld } = this;
    this.streets = {
      graph: sirenGraph(this.roadGraph),
      ground: new Ground({
        isRoad: (x, z) => cityWorld.isRoad?.(x, z) ?? true,
        inSquares: cityWorld.inSquares,
        isSolid: (x, z) => (cityWorld.isInsideBuilding?.(x, z) ?? false) || (cityWorld.isOutOfBounds?.(x, z) ?? false),
        posts: cityWorld.staticColliders.flatMap((c) => (c.kind === 'cylinder' ? [{ x: c.x, z: c.z, radius: c.radius ?? 0.2 }] : [])),
        crowns: cityWorld.treeCrowns,
        furniture: cityWorld.furniture,
      }),
    };
    const { ground } = this.streets;
    this.pedestrians.ground = cityWorld.furniture ? ground : null;
    this.pedestrians.goodsM = this.saveData.selectedCityId === 'cairo_nile' ? 2 : 0;
    this.pedestrians.seats = cityWorld.seats ?? [];
    this.traffic.ground = ground;
    this.traffic.parked = cityWorld.parked ?? [];
    this.traffic.floor = this.floorAt;
    this.pedestrians.onProtest = () => {
      if (this.playMs - this.protestMs < 6000) return;
      this.protestMs = this.playMs;
      this.callbacks.onEmergencyNotice?.('heyYou');
    };
    this.jobs.spread = true;
    this.jobs.isClear = (x, z) => ground.clear(x, z, 0.35);

    await this.physics.buildCityColliders(
      this.buildingColliders,
      this.currentGeo.boundsRadius,
      this.cityWorld.staticColliders
    );
    await breathe();
    this.nightLights.setLampHeads(this.cityWorld.lampHeads, this.cityWorld.groundFirst);
    // The sun stands behind the taxi's shoulder at the start: light on the road and on one row of houses
    const start = findSpawnPose(this.roadGraph, this.cityWorld.isInsideBuilding);
    // In the evening, and on the title, it shines into the taxi's face
    this.atmosphere.eveningAzimuth = start.headingRad + (this.currentCity.drivingSide === 'right' ? 0.75 : -0.75);
    this.atmosphere.sunAzimuth = start.headingRad + Math.PI + (this.currentCity.drivingSide === 'right' ? 0.22 : -0.22);
    this.atmosphere.trialTurn = this.currentCity.drivingSide === 'right' ? 0.03 : -0.03;
    // The low sun stands at the end of the street, so that it still reaches the road between the houses
    await skies;
    if (this.disposed) return;
    if (look.next) this.atmosphere.eveningAzimuth = start.headingRad + (this.currentCity.drivingSide === 'right' ? 0.05 : -0.05);
    this.applyAtmosphere();
    const dress = (): void => {
      if (this.disposed || this.cityWorld !== cityWorld) return;
      void cityWorld.loadDetail?.().then(
        () => this.applyAtmosphere(),
        (err) => {
          console.warn('The streets stay plain for now:', err);
          window.setTimeout(dress, 15000);
        }
      );
    };
    cityWorld.onDetailWanted = dress;
    dress();

    this.callbacks.onLoadStep('traffic');
    await nextPaint();
    // Seen from where the drive begins; the first picture has not been drawn yet
    // First of all those who come to an accident: without them there is nothing to see of it
    this.sceneClock = 0;
    this.pedestrians.live = false;
    this.emergency.clear();
    this.emergencyReady = this.emergency.preload({ city: this.currentCity, textures: this.textures!, isSoftwareGl: this.isSoftwareGl }, this.prepareModel);
    this.fillStreets({ x: start.x, z: start.z, headingRad: start.headingRad, seen: () => false });

    this.lastEmergencyStatus = undefined;
    this.sound.updateSiren(false, 0, 0);
    await this.spawnPlayerAtStart(true);
    if (this.settings.cameraMode === 'inside') await this.loadCockpit();
    this.jobs.resetShift();
    this.pedestrians.clearPassengerRig();
    this.pedestrians.hideRouteGuide();
    this.jobs.scheduleNextAutoOffer(this.playMs, 1200);
  }

  /** Cars and people for the chosen traffic, round the place that `view` describes. */
  private fillStreets(view: View): void {
    if (!this.currentCity || !this.roadGraph || !this.textures) return;
    this.traffic.view = this.pedestrians.view = view;
    const level = { low: 0.6, normal: 1, busy: 1.4 }[this.settings.traffic];
    this.traffic.build(this.currentCity, this.roadGraph, this.textures, this.physics, level * this.settings.trafficDensity * this.currentCity.trafficDensityFactor, this.isSoftwareGl, this.prepareModel);
    this.pedestrians.build(this.currentCity, this.roadGraph, this.textures, level * this.settings.pedestrianDensity * this.currentCity.pedestrianDensityFactor, this.physics, this.prepareModel);
  }

  async spawnPlayerAtStart(rebuildModel = false): Promise<void> {
    const pose = findSpawnPose(this.roadGraph, this.cityWorld?.isInsideBuilding);
    if (!(await this.placePlayerVehicle(pose, rebuildModel))) return;
    // Snap chase camera cleanly behind player facing forward
    const fwdX = Math.sin(pose.headingRad);
    const fwdZ = Math.cos(pose.headingRad);
    this.camPos.set(pose.x - fwdX * 7.0, 2.95, pose.z - fwdZ * 7.0);
    this.camTarget.set(pose.x + fwdX * 6.5, 1.25, pose.z + fwdZ * 6.5);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    this.emergency.reset();
    this.lastEmergencyStatus = undefined;
    this.sound.updateSiren(false, 0, 0);
    this.fuelPercent = 100;
    this.fuelWarned = false;
    this.endScenes();
  }

  /** A new start leaves nothing of the last ride: no goodbye, no bill to come, no passenger. */
  private endScenes(): void {
    this.rules.newRide();
    this.rules.forgive();
    this.farewell = null;
    this.sceneBusy = false;
    this.sceneTime = 0;
    this.shot = null;
    this.setHorn(false);
    this.pedestrians.clearPassengerRig();
  }

  private get cityHalf(): number {
    return this.currentGeo ? this.currentGeo.boundsRadius + 130 : 600;
  }

  get fuel(): number {
    return this.fuelPercent;
  }

  fillUp(percent: number): void {
    this.fuelPercent = Math.min(100, this.fuelPercent + percent);
    this.fuelWarned = false;
    this.lastTelemetryMs = 0;
  }

  /** Another car's body until the player's own has come through; everything else is already that of the own one. */
  private async buildCarOrStandIn(spec: VehicleSpec, options: Parameters<typeof loadAndBuildVehicleModel>[1]): Promise<VehicleModelInstance> {
    const own = spec.model ?? spec.vehicleClass;
    const body = await assetLoader.loadCarOrStandIn(own);
    if (body === own) return loadAndBuildVehicleModel(spec, options);
    void assetLoader.loadVehicleGLB(own).then(() => {
      const swap = (): void => {
        if (this.disposed || this.saveData.selectedVehicleId !== spec.id || !this.playerModel) return;
        // Not while somebody drives or a passenger sits in it
        if (this.cityLoading || this.isRideActive() || this.speedKmh > 2) window.setTimeout(swap, 2000);
        else void this.placePlayerVehicle({ x: this.lastPlayerX, z: this.lastPlayerZ, headingRad: this.getPlayerHeadingRad() }, true);
      };
      swap();
    });
    return loadAndBuildVehicleModel(VEHICLE_CATALOG.find((v) => v.vehicleClass === body)!, options);
  }

  /** Puts the selected vehicle on the road. Returns false when a newer request replaced this one. */
  private async placePlayerVehicle(
    { x: spawnX, z: spawnZ, headingRad }: { x: number; z: number; headingRad: number },
    rebuildModel: boolean
  ): Promise<boolean> {
    const epoch = ++this.playerSpawnEpoch;
    const vehicleId = this.saveData.selectedVehicleId;
    const spec = this.getVehicleSpec(vehicleId);
    const owned = this.saveData.ownedVehicles[vehicleId];

    if (rebuildModel || !this.playerModel) {
      const modelOptions = {
        paintHex: owned?.paintHex ?? spec.defaultPaintHex,
        isTaxi: true,
        noDriver: true,
        plateText: this.getPlateText(),
        textures: this.textures!,
        isSoftwareGl: this.isSoftwareGl,
      };
      const built =
        buildVehicleModelFromCached(spec, modelOptions) ??
        (await this.buildCarOrStandIn(spec, modelOptions));
      if (this.disposed || this.playerSpawnEpoch !== epoch) {
        built.dispose();
        return false;
      }
      if (this.playerModel) {
        this.dropCockpit();
        this.scene.remove(this.playerModel.root);
        this.playerModel.dispose();
      }
      if (look.plainest) withoutShine(built.root);
      this.playerModel = built;
      void this.manCar();
      this.scene.add(this.playerModel.root);
    }

    this.bodyMotion.reset();
    this.stance.reset();
    this.physics.spawnPlayerVehicle(
      spec,
      owned?.upgrades ?? { engine: 0, handling: 0, armor: 0 },
      spawnX,
      spawnZ,
      headingRad
    );
    this.lastPlayerX = spawnX;
    this.lastPlayerZ = spawnZ;

    if (this.playerModel) {
      this.playerModel.root.position.set(spawnX, 0.02, spawnZ);
      this.playerModel.root.rotation.set(0, headingRad, 0);

      if (owned) {
        this.playerModel.paintMaterial.color.set(owned.paintHex);
        applyVehicleDamageVisuals(this.playerModel, owned.damage, spec);
      }
    }

    return true;
  }

  /** True from accepting a ride until the passenger has paid. */
  isRideActive(): boolean {
    return this.jobs.activeJob !== null;
  }

  refreshPlayerAppearance(saveData: PlayerSaveData): void {
    const prevId = this.saveData.selectedVehicleId;
    this.saveData = saveData;
    const newId = saveData.selectedVehicleId;
    const spec = this.getVehicleSpec(newId);
    const owned = saveData.ownedVehicles[newId];

    if (prevId !== newId) {
      // A new car takes the place of the old one, wherever the player is
      const at = this.playerModel?.root.position;
      if (at) void this.placePlayerVehicle({ x: at.x, z: at.z, headingRad: this.getPlayerHeadingRad() }, true);
      else void this.spawnPlayerAtStart(true);
    } else if (this.playerModel && owned) {
      this.playerModel.paintMaterial.color.set(owned.paintHex);
      applyVehicleDamageVisuals(this.playerModel, owned.damage, spec);
      this.physics.updateVehicleUpgrades(owned.upgrades);
    }
  }

  updateSettings(next: GameSettings): void {
    // The menus change the object the game already holds, so what was applied last is kept apart
    const { graphicsQuality: prevQuality, timeOfDay: prevTime, weather: prevWeather, traffic: prevTraffic } = this.applied;
    this.applied = { ...next };
    this.settings = next;
    this.sound.updateSettings(next);

    if (prevQuality !== next.graphicsQuality) {
      this.lightTier = this.tier;
      this.applyQualityToRenderer();
    }
    // Cars and people of an accident stay as they are; the next city follows the choice
    if (prevTraffic !== next.traffic && this.traffic.view && this.gameState !== 'loading' && this.emergency.boxes.length === 0 && !this.sceneBusy) this.fillStreets(this.traffic.view);
    if (prevTime !== next.timeOfDay || prevWeather !== next.weather || prevQuality !== next.graphicsQuality) {
      this.applyAtmosphere();
    }
  }

  /** The car has been taken out of the player's hands. */
  inPoliceOrRescueScene(): boolean {
    return this.emergency.isStopSequenceActive();
  }

  setGameState(nextState: GameState): void {
    const light = this.timeOfDayNow();
    this.gameState = nextState;
    if (nextState === 'title') this.titleAngle = null;
    if (this.timeOfDayNow() !== light) this.applyAtmosphere();
    if (nextState !== 'title' && this.camera?.view) this.camera.clearViewOffset();
    document.body.dataset.state = nextState;
    this.keysHeld.clear();
    this.touchInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    if (nextState !== 'playing') {
      this.sound.updateEngine(0, false);
      this.sound.updateSiren(false, 0, 0);
    }
    this.callbacks.onStateChange(nextState);
    if (nextState === 'playing') {
      if (!this.jobs.activeJob && !this.jobs.pendingDispatchOffer) {
        this.jobs.scheduleNextAutoOffer(this.playMs, 950);
      }
      // Snap chase camera squarely behind player when entering drive mode from title/menu
      if (this.playerModel) {
        const p = this.playerModel.root.position;
        this._fwd.set(0, 0, 1).applyQuaternion(this.playerModel.root.quaternion);
        this._fwd.y = 0;
        if (this._fwd.lengthSq() > 0.0001) this._fwd.normalize();
        const dist = (this.settings.cameraMode === 'far' ? 10.2 : 7.0) * this.settings.cameraDistance;
        const h = this.settings.cameraMode === 'far' ? 4.4 : 2.95;
        this.camPos.set(p.x - this._fwd.x * dist, p.y + h, p.z - this._fwd.z * dist);
        this.camTarget.set(p.x + this._fwd.x * 6.5, p.y + 1.25, p.z + this._fwd.z * 6.5);
        this.camera.position.copy(this.camPos);
        this.camera.lookAt(this.camTarget);
      }
      this.lastTelemetryMs = 0;
      this.stepSimulation(0.016, performance.now());
    } else if (nextState === 'title') {
      this.lastTelemetryMs = 0;
      this.stepSimulation(0.016, performance.now());
    }
  }

  setGaragePreviewMode(active: boolean): void {
    this.garagePreviewActive = active;
    if (active && !this.showroom && this.textures) this.showroom = new Showroom(this.renderer, this.textures, this.isSoftwareGl);
    if (!active && this.showroom) {
      this.showroom.dispose();
      this.showroom = null;
    }
  }

  getShowroom(): Showroom | null {
    return this.showroom;
  }

  getPlateText(): string {
    return `${this.currentCity.taxiPlatePrefix}-742`;
  }

  setTouchInput(partial: Partial<VehicleControlInput>): void {
    this.touchInput = { ...this.touchInput, ...partial };
  }

  /** `right` runs from -1, full left, to 1, full right. */
  setAnalogSteer(right: number): void {
    this.analogSteer = THREE.MathUtils.clamp(-right, -1, 1);
  }

  /** The wheel that the player holds, or null when the driver steers. */
  setHandWheel(wheel: { angle: number; held: boolean } | null): void {
    this.handWheel = wheel;
  }

  setHorn(on: boolean): void {
    if (this.hornHeld === on) return;
    this.hornHeld = on;
    this.sound.holdHorn(on);
  }

  /** Where the steering wheel of the inside view lies on the stage, from 0 to 1. */
  cabinWheel(): { left: number; top: number; right: number; bottom: number } | null {
    return this.cockpit?.wheelOnScreen(this.camera) ?? null;
  }

  /** The point of that wheel under a finger, in radii of its rim, and what is there. */
  cabinWheelAt(clientX: number, clientY: number): { x: number; y: number; part: 'horn' | 'rim' } | null {
    if (!this.cockpit?.shown) return null;
    const at = toStage(clientX, clientY);
    const { width, height } = stageSize();
    const bar = this.cockpit.barOnScreen(this.camera);
    if (bar) {
      const half = bar.half * width;
      const near = Math.hypot(at.x - bar.horn.x * width, at.y - bar.horn.y * height) < half * 0.17;
      return { x: (at.x - bar.x * width) / half, y: (at.y - bar.y * height) / half, part: near ? 'horn' : 'rim' };
    }
    _raycaster.setFromCamera(new THREE.Vector2((at.x / width) * 2 - 1, 1 - (at.y / height) * 2), this.camera);
    const p = this.cockpit.wheelPoint(_raycaster.ray);
    return p && { ...p, part: this.cockpit.partAt(p) };
  }

  /** Full lock of a handlebar, or null for a wheel. */
  get barLock(): number | null {
    return this.cockpit?.shown ? this.cockpit.barLock : null;
  }

  get speedKmh(): number {
    return Math.abs(this.lastForwardMs) * 3.6;
  }

  cycleCameraMode(): void {
    const order: GameSettings['cameraMode'][] = ['chase', 'inside', 'far', 'hood', 'cinematic'];
    const idx = order.indexOf(this.settings.cameraMode);
    this.settings.cameraMode = order[(idx + 1) % order.length];
    this.callbacks.onCameraMode?.(this.settings.cameraMode);
  }

  /** Headlights come on at dusk, at night and in rain. */
  private get lightsOn(): boolean {
    return this.atmosphere.darkness > 0.2;
  }

  private getPlayerHeadingRad(): number {
    if (!this.playerModel) return 0;
    this._euler.setFromQuaternion(this.playerModel.root.quaternion, 'YXZ');
    return this._euler.y;
  }

  acceptDispatchOffer(): boolean {
    const res = this.jobs.acceptPendingDispatch(
      this.roadGraph,
      this.lastPlayerX,
      this.lastPlayerZ,
      this.playMs,
      this.getPlayerHeadingRad()
    );
    if (res.job) {
      this.sound.playChime('pickup');
      this.callbacks.onPriorityDelta(res.priorityDelta, 'accept');
      this.lastTelemetryMs = 0;
      return true;
    }
    return false;
  }

  declineDispatchOffer(): boolean {
    const res = this.jobs.declinePendingDispatch();
    if (res.declined) {
      this.sound.playChime('click');
      this.callbacks.onPriorityDelta(res.priorityDelta, 'decline');
      this.lastTelemetryMs = 0;
      return true;
    }
    return false;
  }

  acceptJob(jobId: string): boolean {
    const job = this.jobs.acceptJob(
      jobId,
      this.roadGraph,
      this.lastPlayerX,
      this.lastPlayerZ,
      this.playMs,
      this.getPlayerHeadingRad()
    );
    if (job) {
      this.sound.playChime('pickup');
      this.lastTelemetryMs = 0;
      return true;
    }
    return false;
  }

  cancelJob(): void {
    this.jobs.cancelActiveJob();
    this.pedestrians.clearPassengerRig();
    this.pedestrians.hideRouteGuide();
    this.lastTelemetryMs = 0;
  }

  refreshJobOffers(): void {
    if (this.jobs.activeJob) return;
    if (!this.jobs.pendingDispatchOffer) {
      this.jobs.scheduleNextAutoOffer(this.playMs, 50);
    }
    this.lastTelemetryMs = 0;
  }

  private getTargetPixelRatio(): number {
    if (this.isSoftwareGl || this.light) return 1;
    const rawDpr = window.devicePixelRatio || 1;
    const q = this.tier;
    if (look.hd) {
      const most = q === 'lowest' ? 1.25 : q === 'low' ? 2 : q === 'medium' ? 2.25 : 2.5;
      return Math.max(Math.min(q === 'lowest' ? (this.quality.scale <= 0.5 ? 0.85 : 1) : 1.25, rawDpr), Math.min(rawDpr, most) * this.quality.scale);
    }
    const base =
      q === 'lowest'
        ? Math.min(rawDpr, 1.25)
        : q === 'low'
        ? Math.min(rawDpr, 1.5)
        : q === 'medium'
          ? Math.min(rawDpr, 1.75)
          : Math.min(rawDpr, 2);
    // The very first step may go a little below the points of the page, where every pixel counts
    return Math.max(Math.min(q === 'lowest' && this.quality.scale <= 0.5 ? 0.85 : 1, rawDpr), base * this.quality.scale);
  }

  private getActiveChunkRadius(): number {
    return this.tier === 'lowest' ? 0 : this.tier === 'low' ? 1 : 2;
  }

  /** The quality in use: the player's choice, or the one automatic mode has settled on. */
  private get tier(): QualityTier {
    return this.quality.tier;
  }

  /**
   * The quality that light, shadows and surfaces follow. It stands still while somebody drives:
   * only size, traffic and street parts change then, never the way the city is lit.
   */
  private lightTier: QualityTier = 'medium';

  /** In a menu or behind the bill the light may catch up with the quality. */
  private settleLight(): void {
    if (this.lightTier === this.tier) return;
    this.lightTier = this.tier;
    this.applyQualityToRenderer();
    this.applyAtmosphere();
  }

  /** A light start, see src/start/light.ts. */
  private get light(): boolean {
    return isLight() || this.graphics.scarce;
  }

  /** A light start that has not yet risen: neither mirrors nor whole models of other cars. */
  private get isBare(): boolean {
    return this.light && this.tier === 'lowest';
  }

  private get quality(): QualityStep {
    const chosen = this.settings.graphicsQuality;
    if (chosen !== 'auto' && !this.light) return { tier: chosen, scale: chosen === 'lowest' ? 0.84 : 1, streets: streetsOf(chosen) };
    return this.adaptive.step;
  }

  /** Feeds automatic quality with real driving frames only. */
  private measureFrame(frameMs: number, nowMs: number): void {
    if ((this.settings.graphicsQuality !== 'auto' && !this.light) || this.isSoftwareGl) return;
    if (this.gameState !== 'playing' || this.garagePreviewActive || frameMs > 1000) {
      if (this.adaptive.rest(nowMs)) this.applyQualityToRenderer();
      this.settleLight();
      this.adaptive.pause(nowMs);
      return;
    }
    this.frameMsShown += (frameMs - this.frameMsShown) * 0.05;
    // Below ten pictures a second the taxi is worked out in longer steps too
    if (this.tier === 'lowest' && this.frameMsShown > 95) this.physics.stepSeconds = STEPS.long;
    else if (this.frameMsShown < 75) this.physics.stepSeconds = this.smallTextures ? STEPS.coarse : STEPS.fine;
    const before = this.tier;
    if (!this.adaptive.sample(frameMs, nowMs, this.thirty)) return;
    if (!this.light) rememberQuality(this.tier, this.adaptive.number);
    if (this.tier === before) {
      this.renderer.setPixelRatio(this.getTargetPixelRatio());
      this.post?.resize(this.renderer);
    } else {
      this.applyQualityToRenderer();
      this.applyAtmosphere();
    }
  }

  /** Effects run on high and ultra only; ambient occlusion also needs a desktop-class GPU. */
  private syncPostPipeline(): void {
    const q = this.tier;
    this.postWanted = !this.isSoftwareGl && (q === 'high' || q === 'ultra');
    if (!this.postWanted) {
      this.post?.dispose();
      this.post = null;
      return;
    }
    if (this.post) {
      this.post.resize(this.renderer);
      return;
    }
    void import('../3d/postPipeline')
      .then(({ PostPipeline }) => {
        if (!this.postWanted || this.post || this.disposed) return;
        this.post = new PostPipeline(this.renderer, this.scene, this.camera, !this.isMobileHardware);
        this.post.setDarkness(this.atmosphere?.darkness ?? 0);
      })
      .catch((err) => console.warn('Visual effects are unavailable:', err));
  }

  private applyQualityToRenderer(): void {
    if (!this.renderer) return;
    const q = this.tier;
    this.sizePicture();

    const allowShadows = !this.isSoftwareGl;
    this.physics.hasFurniture = this.quality.streets > 0;
    this.pedestrians.seatsShown = this.quality.streets > 0;
    this.traffic.sparse = this.pedestrians.sparse = q === 'lowest';
    // The same few on all of the plainest steps, so that none has to be built when one changes to another
    this.traffic.crowd = (q === 'lowest' ? 0.32 : (this.quality.crowd ?? 1)) * (this.isBare ? 0.6 : 1);
    // On the plainest step other cars are always what they look like from some way off: nothing to build, three draw calls for all
    this.traffic.onlyFar = q === 'lowest';
    this.pedestrians.crowd = (q === 'lowest' ? 0.28 : (this.quality.crowd ?? 1)) * (q === 'lowest' ? 1 : q === 'low' ? 0.8 : 1) * (this.isBare ? 0.6 : 1);
    this.pedestrians.haste = q === 'lowest' ? 2.4 : q === 'low' ? 1.4 : 1;
    this.renderer.shadowMap.enabled = allowShadows;
    // Only this one: three.js no longer has the soft kind, and asking for it leaves streets undrawn, a white void
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    if (this.atmosphere) {
      this.atmosphere.sun.castShadow = this.atmosphere.shadows = allowShadows;
      this.setShadowKind(this.lightTier === 'low' || this.lightTier === 'lowest');
      this.configureLamps();
    }

    if (this.camera) {
      const nextFar = q === 'low' || q === 'lowest' ? 1000 : q === 'medium' ? 1500 : 2000;
      if (this.camera.far !== nextFar) {
        this.camera.far = nextFar;
        this.camera.updateProjectionMatrix();
      }
    }

    this.rain.setAmount(q === 'lowest' ? { streaks: 180, splashes: 0, spray: 0.2 } : q === 'low' ? { streaks: 320, splashes: 160, spray: 0.4 } : q === 'medium' ? { streaks: 600, splashes: 400, spray: 0.8 } : { streaks: 900, splashes: 700, spray: 1 });
    this.syncPostPipeline();
  }

  /** What will be shown once the city stands, so that it is lit and its shaders are built for that. */
  firstState: () => GameState = () => 'title';

  /** The title shows the city in evening light; driving uses the time the player chose. */
  private timeOfDayNow(): GameSettings['timeOfDay'] {
    return (this.gameState === 'loading' ? this.firstState() : this.gameState) === 'title' && this.settings.timeOfDay === 'day' ? 'sunset' : this.settings.timeOfDay;
  }

  private applyAtmosphere(): void {
    if (!this.scene || !this.currentCity) return;
    const { weather } = this.settings;
    const lowest = this.lightTier === 'lowest';
    this.atmosphere.plainLight = lowest;
    setPlainMetal(lowest);
    this.atmosphere.lampless = lowest || this.lightTier === 'low';
    this.atmosphere.viewRangeM = lowest ? 300 : this.lightTier === 'low' ? 560 : Infinity;
    const timeOfDay = this.timeOfDayNow();
    this.atmosphere.apply(timeOfDay, weather, this.currentCity.palette);
    if (this.gameState !== 'loading') void this.loadThisSky();
    this.shadeStale = true;
    this.atmosphere.follow(this.lastPlayerX, 0, this.lastPlayerZ);
    if (this.camera) this.shadeAhead();
    const { darkness } = this.atmosphere;
    this.cityWorld?.setConditions({ wet: weather === 'rain', darkness });
    this.setPlainSurfaces(lowest);
    if (this.crowd) this.crowd.plain = lowest;
    setVehicleConditions(weather === 'rain', this.lightsOn);
    this.traffic.plain = lowest;
    this.cityWorld?.setStreetDetail?.(this.quality.streets);
    this.traffic.parkedMost = 40;
    this.traffic.detailRangeM = lowest ? 11 : this.tier === 'low' ? 20 : 36;
    this.configureLamps();
    this.post?.setDarkness(darkness);

    this.rain.visible = this.settings.weather === 'rain';
  }

  /** The evening of the title is painted if the drive after it is by day: the same shaders then serve for both. */
  private configureLamps(): void {
    const { timeOfDay, weather } = this.settings;
    const painted = this.currentCity ? darknessAt(timeOfDay, weather, this.currentCity.palette) <= LAMPS_FROM : false;
    this.nightLights.configure(this.lightTier, this.atmosphere.darkness, this.isSoftwareGl, painted);
  }

  private getVehicleSpec(id: string): VehicleSpec {
    return VEHICLE_CATALOG.find((v) => v.id === id) ?? VEHICLE_CATALOG[0];
  }

  private gatherControlInput(dt: number): VehicleControlInput {
    const kb = this.settings.keyBindings;
    const throttleKey = this.keysHeld.has(kb.accelerate) || this.keysHeld.has('ArrowUp');
    const brakeKey = this.keysHeld.has(kb.brake) || this.keysHeld.has('ArrowDown');
    const leftKey = this.keysHeld.has(kb.steerLeft) || this.keysHeld.has('ArrowLeft');
    const rightKey = this.keysHeld.has(kb.steerRight) || this.keysHeld.has('ArrowRight');
    const handbrakeKey = this.keysHeld.has(kb.handbrake);

    const keySteer = (leftKey ? 1 : 0) - (rightKey ? 1 : 0);
    const sens = THREE.MathUtils.clamp(this.settings.steeringSensitivity, 0.55, 1.75);
    const wanted = THREE.MathUtils.clamp(keySteer + this.touchInput.steer, -1, 1);
    const spec = this.getVehicleSpec(this.saveData.selectedVehicleId);
    const job = this.jobs.activeJob;
    const [tx, tz] = !job ? [Infinity, Infinity] : job.state === 'EN_ROUTE_PICKUP' ? [job.pickupX, job.pickupZ] : [job.dropoffX, job.dropoffZ];
    // Not where the taxi is to stop at the kerb, and never beside a wheel or a tilted phone
    const helps = this.analogSteer === 0 && !this.handWheel && this.settings.steeringMode !== 'tilt' && !brakeKey && this.touchInput.brake < 0.1 && Math.hypot(tx - this.lastPlayerX, tz - this.lastPlayerZ) > 28;
    const demand = THREE.MathUtils.clamp(wanted + this.analogSteer, -1, 1);
    const reversing = this.lastForwardMs < -0.5 || brakeKey && this.lastForwardMs < 1;
    // Whoever has just hit something keeps the line; no help steers then
    this.afterHitS = Math.max(0, this.afterHitS - dt);
    if (this.afterHitS > 0) this.turnGuide.reset();
    const turn = this.playerModel && this.afterHitS <= 0 && !reversing && !handbrakeKey && !this.touchInput.handbrake
      ? this.turnGuide.step({ dt, wanted: demand, x: this.lastPlayerX, z: this.lastPlayerZ, headingRad: this.getPlayerHeadingRad(), speedMs: this.lastForwardMs, route: this.jobs.activeJob?.routeNodeIds ?? [] }, this.roadGraph)
      : { bend: null, mostMs: null };
    const steered = this.handSteering.step({
      dt, wanted, speedMs: this.lastForwardMs, sensitivity: sens, maxAngleRad: spec.maxSteerAngleRad, wheelbase: spec.wheelbase, lane: helps && this.afterHitS <= 0 ? this.place?.lane ?? null : null,
    });
    // A wheel or a tilted phone can ask for the whole lock at any speed; more than the tyres hold is of no use
    const lock = Math.min(1, lockAt(this.lastForwardMs, spec.maxSteerAngleRad, spec.wheelbase) * 1.4);
    let steerCombined = THREE.MathUtils.clamp(steered + THREE.MathUtils.clamp(this.analogSteer, -lock, lock), -1, 1);
    let mostMs = turn.mostMs;
    if (turn.bend !== null) {
      steerCombined = steerFor(turn.bend, this.lastForwardMs, spec.maxSteerAngleRad, spec.wheelbase);
      // Goes on from here when the turn is done
      if (wanted !== 0) this.handSteering.steer = steerCombined;
    } else {
      // Anywhere else, too, somebody who holds the steering hard over wants to get round and not to lift the foot
      this.hardOverS = Math.abs(demand) > 0.6 && !this.place?.lane ? this.hardOverS + dt : 0;
      if (this.hardOverS > 0.35) mostMs = 6.4;
    }

    return {
      throttle: Math.max(throttleKey ? 1 : 0, this.touchInput.throttle),
      brake: Math.max(brakeKey ? 1 : 0, this.touchInput.brake),
      steer: steerCombined,
      mostMs,
      handbrake: handbrakeKey || this.touchInput.handbrake,
    };
  }

  private startSoftwareGlLoop(): void {
    if (this.disposed || !this.isSoftwareGl) return;
    this.stopSoftwareGlLoop();

    const tick = () => {
      if (this.disposed) return;
      this.renderFrame();
      this.afterDrawSoftwareGl(() => {
        if (!this.disposed) {
          this.softwareGlTimerId = window.requestAnimationFrame(tick);
        }
      });
    };

    this.softwareGlTimerId = window.requestAnimationFrame(tick);
  }

  private stopSoftwareGlLoop(): void {
    if (this.softwareGlTimerId) {
      window.clearTimeout(this.softwareGlTimerId);
      window.cancelAnimationFrame(this.softwareGlTimerId);
      this.softwareGlTimerId = 0;
    }
  }

  private afterDrawSoftwareGl(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.softwareGlTimerId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.softwareGlTimerId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.softwareGlTimerId = window.setTimeout(cb, 80);
      }
    };
    this.softwareGlTimerId = window.setTimeout(poll, 5);
  }

  private advanceFrame(nowMs: number): void {
    const rawDt = Math.max(0.001, (nowMs - this.lastTimeMs) / 1000);
    this.lastTimeMs = nowMs;
    // Real time also on a slow phone: a long picture is worked out in short steps, never stretched
    const dt = Math.min(rawDt, 0.25);
    this.fpsEstimate = THREE.MathUtils.lerp(this.fpsEstimate, 1 / rawDt, 0.08);
    // The world takes one step for a picture, however long that is: with more of them a slow picture would make the
    // next one slower still. Only the taxi itself is worked out in short steps, inside the physics.
    this.pictureDt = dt;
    this.lastStep = true;
    this.stepSimulation(dt, nowMs);
    this.pictureDt = 0;
  }

  /** False in all but the last of the short steps that make up one picture. */
  private lastStep = true;
  /** Seconds this picture stands for, or 0 where every step is a picture. */
  private pictureDt = 0;

  private lightsDt = 0;

  private updateNightLights(dt: number, spec: VehicleSpec): void {
    const p = this.playerModel?.root.position;
    if (!p) return;
    this.nightLights.update(
      dt,
      {
        x: p.x,
        y: p.y,
        z: p.z,
        headingRad: this.getPlayerHeadingRad(),
        halfLength: spec.chassisLength / 2,
        halfWidth: spec.chassisWidth / 2,
      },
      this.traffic.getTrafficColliders()
    );
    this.atmosphere.setLampGlow(this.nightLights.glow, Math.min(1, dt * 2.5));
  }

  private stepSimulation(dt: number, nowMs: number): void {
    if (!this.roadGraph || !this.currentCity) return;
    const spec = this.getVehicleSpec(this.saveData.selectedVehicleId);
    this.lightsDt += dt;
    const owned = this.saveData.ownedVehicles[spec.id];

    // Update pooled particles & camera shake even during hitstop
    this.updateParticles(dt);
    this.puffs?.update(dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.85);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return;
    }

    const playerPos = this.playerModel?.root.position ?? this._v1.set(this.lastPlayerX, 0, this.lastPlayerZ);

    // Pause / Ride summary stops physics simulation
    if (this.gameState === 'paused' || this.gameState === 'ride_summary') {
      if (this.garagePreviewActive) this.updateShowroom(dt);
      else if (this.gameState === 'ride_summary') {
        // Behind the bill the passenger walks on
        this.pedestrians.syncPassengerForJob(null, dt, playerPos, { car: this.carFrame, driver: this.driver, floor: this.floorAt, speedMs: 0, accel: 0, sideAccel: 0, bumped: false });
      }
      return;
    }

    // Garage 3D preview mode (available from Title or Pause menu)
    if (this.garagePreviewActive) {
      this.updateShowroom(dt);
      return;
    }

    // Title screen: live world flyover + ambient traffic & pedestrians
    if (this.gameState === 'title') {
      this.camera.getWorldDirection(this._v2);
      this.traffic.view = this.pedestrians.view = { x: playerPos.x, z: playerPos.z, headingRad: Math.atan2(this._v2.x, this._v2.z), seen: this.seenByPlayer };
      this.traffic.update(
        dt,
        this.roadGraph,
        this.physics,
        this.cityWorld?.trafficLights ?? [],
        playerPos,
        this.lightsOn,
        [...this.pedestrians.getWalkers(), ...this.emergency.staff()]
      );
      this.pedestrians.raining = this.settings.weather === 'rain';
      this.pedestrians.updateSidewalkWalkers(dt, this.roadGraph, playerPos, 0);
      this.pedestrians.finishRain(dt);
      this.updateInsideCamera(dt, false);
      this.updateTitleCamera(dt, playerPos, spec);
      this.camera.updateMatrixWorld(true);
      this.cityWorld?.updateStreaming(playerPos.x, playerPos.z, this.camera, this.getActiveChunkRadius());
      return;
    }

    if (this.gameState !== 'playing') return;
    this.lap('');
    // Offers and ride times stand still while the player can do nothing about them
    if (!this.sceneBusy && !this.farewell && !this.emergency.isStopSequenceActive()) this.playMs += dt * 1000;

    // 1. Surface & Physics Step
    const raining = this.settings.weather === 'rain';
    const onRoad = this.cityWorld?.isRoad?.(this.lastPlayerX, this.lastPlayerZ);
    const surfaceType: SurfaceType =
      onRoad === undefined
        ? detectSurfaceType(this.roadGraph, this.lastPlayerX, this.lastPlayerZ, raining)
        : !onRoad
          ? 'shoulder'
          : raining
            ? 'wet'
            : 'asphalt';
    this.lastSurfaceType = surfaceType;
    const conditionPercent = owned?.damage.overallCondition ?? 100;
    const lateralBias = 0;

    const input = this.emergency.isStopSequenceActive() || this.sceneBusy || this.farewell
      ? { throttle: 0, brake: Math.abs(this.lastForwardMs) > 0.6 ? 1 : 0, steer: 0, handbrake: true }
      : this.gatherControlInput(dt);
    // Somebody was hit: without a foot on the pedal the taxi comes to a stop by itself
    if (this.emergency.justHit && input.throttle < 0.05) Object.assign(input, { brake: Math.abs(this.lastForwardMs) > 0.6 ? 1 : 0, handbrake: true });
    // A broken sensor must not reach the physics
    for (const k of ['throttle', 'brake', 'steer'] as const) if (!Number.isFinite(input[k])) input[k] = 0;
    // Nearly empty the car only limps, but it never stands still for good
    if (this.fuelPercent < 3 && this.speedKmh > 28) input.throttle = 0;
    // Without a foot on the pedals a car that stands does not creep, not even with a wheel on the kerb
    if (this.emergency.isStopSequenceActive() || (input.throttle < 0.02 && input.brake < 0.02)) this.physics.holdStill(this.emergency.isStopSequenceActive() ? 0.8 : 0.2);
    else this.physics.letGo();
    const phys = this.physics.step(dt, input, surfaceType, conditionPercent, lateralBias);
    this.lastPlayerX = phys.position.x;
    this.lastPlayerZ = phys.position.z;
    this.lap('physics');

    if (this.playerModel) {
      const tilt = this._euler.setFromQuaternion(phys.quaternion, 'YXZ');
      const [dive, yaw, lean] = [tilt.x, tilt.y, tilt.z];
      this.stance.settle(this.playerModel, phys.position.x, phys.position.z, yaw, this.floorAt, dt, phys.forwardSpeedMs);

      for (let i = 0; i < this.playerModel.wheels.length; i++) {
        const w = this.playerModel.wheels[i];
        if (w.isFront) {
          w.steerPivot.rotation.y = phys.steerAngleRad;
        }
        w.spinMesh.rotation.x = phys.wheelSpinRad;
      }

      // Body moving on its springs; the wheels stay on the road
      this.bodyMotion.update(dt, phys.forwardSpeedMs, this.getPlayerHeadingRad(), surfaceType === 'shoulder' ? 1 : 0.12);
      const chassis = this.playerModel.chassisGroup;
      chassis.rotation.x = this.bodyMotion.pitch + dive;
      chassis.rotation.z = this.bodyMotion.roll + lean;
      chassis.position.y = this.bodyMotion.heave;

      const fare = this.runningFare();
      const backing = this.isBacking(dt, phys.gear, phys.forwardSpeedMs, input);
      this.cockpitState = {
        dt,
        speedKmh: phys.speedKmh,
        forwardMs: phys.forwardSpeedMs,
        steerRad: phys.steerAngleRad,
        revs: phys.rpmNormalized,
        gear: phys.gear,
        fuelPercent: this.fuelPercent,
        braking: input.brake > 0.05,
        handbrake: input.handbrake,
        left: input.steer > 0.35 || this.emergency.isStopSequenceActive(),
        right: input.steer < -0.35 || this.emergency.isStopSequenceActive(),
        blink: Math.floor(nowMs / 360) % 2 === 0,
        lamps: this.lightsOn,
        raining: this.settings.weather === 'rain',
        damage: owned?.damage ?? PRISTINE_DAMAGE,
        fare: fare ?? '0',
        hired: fare !== null,
        wheel: this.handWheel,
        horn: this.hornHeld,
        headMotion: this.settings.headMotion && !this.calm.matches,
        backing,
        behindM: backing ? this.lookBehind(dt, spec, phys.steerAngleRad) : null,
      };

      if (this.playerModel.steeringWheelPivot) {
        const baseZ = (this.playerModel.steeringWheelPivot.userData.baseRotZ as number | undefined) ?? 0;
        this.playerModel.steeringWheelPivot.rotation.z = baseZ - phys.steerAngleRad * 4.2;
      }

      // Brake/Reverse/Turn lights
      const blinkPhase = Math.floor(nowMs / 360) % 2 === 0;
      const dmg = owned?.damage ?? {
        front: 0,
        rear: 0,
        left: 0,
        right: 0,
        windshield: 0,
        overallCondition: 100,
      };
      // Hazard lights beside an accident and at a police stop
      const near = this.emergency.attention;
      const hazard = this.emergency.isStopSequenceActive() || Boolean(near && Math.hypot(near.x - phys.position.x, near.z - phys.position.z) < 25 && phys.speedKmh < 8);
      updateVehicleLights(this.playerModel, {
        braking: input.brake > 0.05 || input.handbrake,
        reversing: phys.forwardSpeedMs < -0.4,
        headlightsOn: this.lightsOn,
        leftSignal: input.steer > 0.35 || hazard,
        rightSignal: input.steer < -0.35 || hazard,
        blinkPhase,
        damage: dmg,
      });

    }

    // Track distance & fuel consumption
    const frameDist = (phys.speedKmh / 3.6) * dt;
    this.distanceAccumM += frameDist;
    this.fuelPercent = Math.max(0, this.fuelPercent - frameDist * 0.006 * (spec.thrift ?? 1));
    if (this.fuelPercent < 15 && !this.fuelWarned) {
      this.fuelWarned = true;
      this.callbacks.onFuelLow();
    }

    // 2. Handle Collision Impacts & Visible Damage
    // A knock pushes the car about; what follows is not the driver's choice
    if (phys.impacts.length > 0) this.rules.knocked(4);
    if (phys.impacts.length > 0 && owned) {
      for (const imp of phys.impacts) {
        let effectPoint = imp.worldPoint;
        if (imp.isPedestrian) {
          // Somebody who walked into a car that stands, or lies there already, is no accident
          if (Math.max(Math.abs(phys.forwardSpeedMs), Math.abs(this.rolledMs)) <= HIT_MS) continue;
          const hitPt = this.pedestrians.handlePedestrianImpact(imp.pedestrianIndex!, phys.position.x, phys.position.z, phys.forwardSpeedMs, this.physics);
          if (!hitPt) continue;
          effectPoint = hitPt;
          this.handlePedestrianAccidentResponse(imp.pedestrianIndex!, hitPt.x, hitPt.z, phys.position.x, phys.position.z, this.getPlayerHeadingRad());
          this.physics.applyPedestrianImpactDamping(0.74);
          this.callbacks.onAccident?.('Accident! Pedestrian hit.');
        }
        if (imp.push) this.giveWay(imp, spec);
        const updatedDamage = this.physics.applyDamageFromImpact(owned.damage, imp);
        owned.damage = updatedDamage;
        if (this.playerModel) {
          applyVehicleDamageVisuals(this.playerModel, updatedDamage, spec, true);
        }
        this.jobs.recordCollisionDuringRide(imp.intensity);
        this.sound.playCollision(imp.intensity);
        this.spawnCollisionParticles(effectPoint, Math.min(26, Math.round(imp.intensity * 1.6)), !imp.isPedestrian && imp.intensity > 7);
        if (!imp.isPedestrian) {
          const along = imp.zone === 'front' ? 1 : imp.zone === 'rear' ? -1 : 0;
          this.bodyMotion.kick(along, imp.zone === 'left' ? 1 : imp.zone === 'right' ? -1 : 0, imp.intensity);
          if (imp.intensity > 9) this.sound.playGlass(imp.intensity);
        }
        this.trauma = Math.min(1, this.trauma + Math.min(0.85, imp.intensity / 18));
        if (imp.intensity > 6.5) {
          this.hitstopTimer = 0.02;
        }
        this.callbacks.onDamageChanged(updatedDamage, imp.intensity);
      }
    }

    this.lap('taxi');
    // 3. Sound Engine RPM
    if (this.lastStep) {
      this.sound.updateEngine(phys.rpmNormalized, true, input.throttle, phys.gear);
      this.sound.updateRoad(Math.abs(phys.forwardSpeedMs), surfaceType);
      this.sound.updateRain(raining);
      const v = Math.abs(phys.forwardSpeedMs);
      // Braked hard from some speed, on the handbrake, or carried wide in a bend
      this.sound.updateSkid(THREE.MathUtils.clamp(this.physics.slip * 0.45 + (v > 4 ? (input.handbrake ? 0.7 : Math.max(0, input.brake - 0.8) * 2.2 * Math.min(1, (v - 4) / 9)) : 0), 0, 1), surfaceType);
      this.sound.updateCity(0.4 + 0.6 * Math.min(1, this.settings.trafficDensity));
    }

    this.lap('sound');
    // 4. World Streaming, Sun Shadow Anchor, Rain
    if (this.lastStep) {
      const whole = this.pictureDt || dt;
      this.cityWorld?.setAllRound?.(Boolean(this.cockpit?.shown));
      this.atmosphere.follow(phys.position.x, 0, phys.position.z);
      this.atmosphere.bounce(this.getPlayerHeadingRad(), Math.min(1, whole * 0.8));
      moveMirror(phys.position.x, phys.position.z, this.getPlayerHeadingRad(), whole);
      this.shadeAhead(whole);
      if (raining) this.updateRain(whole, phys.forwardSpeedMs);
      this.wipers?.update(whole, raining);
    }

    // 5. Traffic, Pedestrians, Auto-Dispatch, Turn-by-Turn Navigation & Route Chevrons
    this._euler.setFromQuaternion(phys.quaternion, 'YXZ');
    const playerHeading = this._euler.y;

    this.lap('light');
    // Nobody drives or walks through the lens of a scene
    const lens = this.shot ? { x: this.camera.position.x, z: this.camera.position.z } : null;
    this.traffic.quiet = this.emergency.place;
    this.traffic.eye = this.camera.position;
    this.traffic.view = this.pedestrians.view = { x: phys.position.x, z: phys.position.z, headingRad: playerHeading, seen: this.seenByPlayer };
    const playerBox = this.taxiBox(phys.position.x, phys.position.z, playerHeading);
    this.traffic.update(
      dt,
      this.roadGraph,
      this.physics,
      this.cityWorld?.trafficLights ?? [],
      phys.position,
      this.lightsOn,
      [...this.pedestrians.getWalkers(), ...this.emergency.staff()],
      this.emergency.sirens,
      lens ? [...this.emergency.keepOut, { ...lens, headingRad: 0, halfW: 1.2, halfL: 1.2 }] : this.emergency.keepOut,
      playerBox
    );
    this.lap('traffic');
    this.watchRules(dt, phys.position.x, phys.position.z, playerHeading, phys.speedKmh, phys.forwardSpeedMs);
    this.pedestrians.bystanders = [
      ...(lens ? [lens] : []),
      ...this.emergency.staff().map((p) => ({ x: p.worldX, z: p.worldZ })),
      ...(this.driver && this.emergency.isStopSequenceActive() && this.emergency.actsDriver ? [{ x: this.driver.position.x, z: this.driver.position.z }] : []),
    ];
    this.pedestrians.updateSidewalkWalkers(
      dt,
      this.roadGraph,
      phys.position,
      phys.speedKmh,
      this.physics,
      // They walk round everything that stands, the taxi and the vehicles of an accident too
      [
        ...this.traffic.getTrafficColliders(),
        ...this.emergency.boxes.map((b) => ({ x: b.x, z: b.z, headingRad: b.headingRad, halfWidth: b.halfW, halfLength: b.halfL, speedMs: 0 })),
        {
          x: phys.position.x, z: phys.position.z, headingRad: playerHeading, halfWidth: spec.chassisWidth / 2, halfLength: spec.chassisLength / 2,
          speedMs: Math.abs(phys.forwardSpeedMs), backwards: phys.forwardSpeedMs < 0, going: Math.abs(phys.forwardSpeedMs) > 0.7, isPlayer: true,
        },
      ]
    );

    // Somebody who walks into a car that stands is not run over
    const rolls = Math.max(Math.abs(phys.forwardSpeedMs), Math.abs(this.rolledMs)) > HIT_MS;
    this.rolledMs = phys.forwardSpeedMs;
    const overlapHit = rolls && this.pedestrians.checkPlayerOverlap(
      phys.position.x,
      phys.position.z,
      playerHeading,
      spec.chassisWidth / 2,
      spec.chassisLength / 2,
      phys.forwardSpeedMs,
      this.physics
    );
    if (overlapHit && owned) {
      const pedIntensity = personKnock(phys.forwardSpeedMs);
      const pedImpact = {
        intensity: pedIntensity,
        zone: 'front' as const,
        worldPoint: overlapHit.worldPoint,
        isTraffic: false,
        trafficVehicleIndex: -1,
        isPedestrian: true,
        pedestrianIndex: overlapHit.pedestrianIndex,
      };
      const updatedDamage = this.physics.applyDamageFromImpact(owned.damage, pedImpact);
      owned.damage = updatedDamage;
      if (this.playerModel) {
        applyVehicleDamageVisuals(this.playerModel, updatedDamage, spec, true);
      }
      this.physics.applyPedestrianImpactDamping(0.76);
      this.jobs.recordCollisionDuringRide(pedIntensity);
      this.sound.playCollision(pedIntensity);
      this.spawnCollisionParticles(overlapHit.worldPoint, 10);
      this.trauma = Math.min(1, this.trauma + 0.42);
      this.hitstopTimer = 0.015;
      this.callbacks.onDamageChanged(updatedDamage, pedIntensity);
      this.callbacks.onAccident?.('Accident! Pedestrian hit.');
      this.handlePedestrianAccidentResponse(
        overlapHit.pedestrianIndex,
        overlapHit.worldPoint.x,
        overlapHit.worldPoint.z,
        phys.position.x,
        phys.position.z,
        playerHeading
      );
    }

    this.lap('people');
    // Scenes are told step by step: none may be skipped
    const beats = this.sceneBusy || this.emergency.place ? Math.max(1, Math.ceil(dt * 10 - 0.01)) : 1;
    let emergencyUpdate!: ReturnType<EmergencyManager['update']>;
    for (let k = 0; k < beats; k++) emergencyUpdate = this.emergency.update(
      dt / beats,
      phys.position.x,
      phys.position.z,
      phys.speedKmh,
      this.lightsOn,
      this.getEmergencyCallbacks(),
      { streets: this.streets!, taxi: playerBox, cars: this.carsNear(phys.position.x, phys.position.z, 190), seen: this.seenByPlayer, shown: (x, z) => this.seenByPlayer(x, z, 170, 6), clearAway: this.clearAway, clearForCut: this.clearForCut, drivesOn: input.throttle > 0.05, takePolice: (suits) => this.traffic.takePolice(phys.position.x, phys.position.z, 75, this.roadGraph, suits), car: this.carFrame, driver: this.driver, floor: this.floorAt, holdWheel: this.holdWheel, occupied: this.farewell !== null || /BOARDING|EXITING/.test(this.jobs.activeJob?.state ?? '') }
    );
    this.pedestrians.attention = this.emergency.attention;
    this.lastEmergencyStatus = emergencyUpdate.status;
    this.emergency.resolveSolidCollisions(this.physics, (_kind, impactSpeed, cx, cz) => {
      // The same rule as for everything else: a touch counts once, and only faster than a walk
      const fresh = this.physics.seconds - this.lastEmergencyTouchS > 1;
      this.lastEmergencyTouchS = this.physics.seconds;
      if (impactSpeed < (fresh ? 1.4 : 3.5)) return;
      const intensity = Math.min(14, impactSpeed * 1.12);
      const [tx, tz] = [cx - phys.position.x, cz - phys.position.z];
      const ahead = tx * Math.sin(playerHeading) + tz * Math.cos(playerHeading);
      const left = tx * Math.cos(playerHeading) - tz * Math.sin(playerHeading);
      if (owned) {
        const updatedDamage = this.physics.applyDamageFromImpact(owned.damage, {
          intensity,
          zone: Math.abs(ahead) >= Math.abs(left) ? (ahead >= 0 ? 'front' : 'rear') : left >= 0 ? 'left' : 'right',
          worldPoint: this._v1.set(cx, 0.7, cz),
          isTraffic: true,
          trafficVehicleIndex: -1,
        });
        owned.damage = updatedDamage;
        if (this.playerModel) {
          applyVehicleDamageVisuals(this.playerModel, updatedDamage, spec, true);
        }
        this.callbacks.onDamageChanged(updatedDamage, intensity);
      }
      this.jobs.recordCollisionDuringRide(intensity);
      this.sound.playCollision(intensity);
      this.spawnCollisionParticles(this._v1.set(cx, 0.7, cz), 10);
      this.trauma = Math.min(1, this.trauma + Math.min(0.65, intensity / 18));
    });
    this.sound.updateSiren(
      emergencyUpdate.sirenActive,
      emergencyUpdate.strobePhaseSec,
      emergencyUpdate.sirenProximity01
    );

    this.lap('emergency');
    if (this.pedestrians.passengerDown) this.jobs.holdOffers(4000);
    const autoDispatch = this.jobs.tickAutoDispatch({
      graph: this.roadGraph,
      playerX: phys.position.x,
      playerZ: phys.position.z,
      nowMs: this.playMs,
    });
    if (autoDispatch.event === 'offer_dispatched') {
      this.sound.playChime('click');
      this.lastTelemetryMs = 0;
    } else if (autoDispatch.event === 'offer_expired') {
      this.callbacks.onPriorityDelta(autoDispatch.priorityDelta, 'expired');
      this.lastTelemetryMs = 0;
    }

    const navInstruction = this.jobs.updateNavigation(
      this.roadGraph,
      phys.position.x,
      phys.position.z,
      playerHeading,
      this.currentCity.drivingSide
    );
    if (
      this.jobs.activeJob &&
      (this.jobs.activeJob.state === 'EN_ROUTE_PICKUP' ||
        this.jobs.activeJob.state === 'EN_ROUTE_DROPOFF')
    ) {
      this.pedestrians.updateRouteGuide(
        this.roadGraph,
        this.jobs.activeRouteNodeIds,
        this.jobs.activeJob.state === 'EN_ROUTE_PICKUP',
        dt,
        phys.position.x,
        phys.position.z
      );
    } else {
      this.pedestrians.hideRouteGuide();
    }

    this.lap('offers');
    const ending = this.jobs.activeJob;
    const passengerStage = {
      car: this.carFrame,
      driver: this.driver,
      floor: this.floorAt,
      speedMs: phys.speedKmh / 3.6,
      accel: dt > 0 ? (phys.forwardSpeedMs - this.lastForwardMs) / dt : 0,
      sideAccel: phys.forwardSpeedMs * phys.steerAngleRad * 1.6,
      bumped: this.trauma > 0.25,
    };
    const passengerSync = this.pedestrians.syncPassengerForJob(ending, dt, phys.position, passengerStage, this.physics);
    this.pedestrians.raining = raining;
    this.pedestrians.live = this.sceneClock > 5;
    this.sceneClock += dt;
    this.pedestrians.onDuty = this.emergency.onFoot;
    this.pedestrians.finishRain(dt);
    this.lastForwardMs = phys.forwardSpeedMs;
    const stopping = this.emergency.isStopSequenceActive();
    this.sceneBusy = passengerSync.busy || stopping;
    this.sceneTime = this.sceneBusy || this.farewell ? this.sceneTime + dt : 0;
    this.updateDriver(dt, (stopping && this.emergency.actsDriver) || Boolean(this.pedestrians.window?.actsDriver));

    this.jobs.cleanDrive = this.rules.clean;
    const jobProgress = this.jobs.updateProgress({
      playerX: phys.position.x,
      playerZ: phys.position.z,
      // While the police are at the window nobody gets in or out
      speedKmh: stopping ? 99 : phys.speedKmh,
      simplifiedBoarding: this.settings.simplifiedBoarding,
      doorBlocked: this.isDoorBlocked(),
      boardingAnimDone: passengerSync.boardingDone,
      exitingAnimDone: passengerSync.exitingDone,
      vehicleSpec: spec,
      graph: this.roadGraph,
    });

    if (jobProgress.event === 'door_blocked' && phys.speedKmh < 2 && this.playMs - this.doorToldMs > 7000) {
      this.doorToldMs = this.playMs;
      this.callbacks.onEmergencyNotice?.('doorBlocked');
    }
    if (jobProgress.event === 'picked_up' || jobProgress.event === 'completed') this.rules.newRide();
    if (jobProgress.event === 'picked_up') {
      this.sound.playChime('pickup');
      this.lastTelemetryMs = 0;
    } else if (jobProgress.event === 'completed' && jobProgress.fare) {
      this.sound.playChime('fare');
      this.pedestrians.hideRouteGuide();
      // The money is in the wallet now; the bill is shown after the goodbye
      this.callbacks.onRideCompleted(jobProgress.fare);
      // They have waved already
      this.farewell = { left: 0.25 };
      if (this.settings.simplifiedBoarding && ending) this.pedestrians.letOut(ending, passengerStage);
    }
    if (this.farewell && (this.farewell.left -= dt) <= 0) {
      this.farewell = null;
      this.setGameState('ride_summary');
      return;
    }

    this.lap('ride');
    // 6. Chase Camera or Police Stop Close-up Camera (with Building Wall Pull-in)
    this.kerbView = passengerSync.busy || this.farewell !== null;
    const mode = this.settings.cameraMode;
    this.cameraDt += dt;
    const atWindow = passengerSync.busy && this.pedestrians.window?.picture && mode !== 'inside' && mode !== 'hood';
    if (this.updateSceneCamera(dt, this.emergency.filming ?? (atWindow ? 'window' : null))) this.cameraDt = 0;
    else if (this.lastStep) {
      this.updateDrivingCamera(this.cameraDt, phys.position, phys.quaternion, phys.speedKmh, spec);
      this.cameraDt = 0;
    }
    this.emergency.setOff();
    // After the camera has its place: what is left out must fit this picture, not the last one
    this.camera.updateMatrixWorld(true);
    if (look.next && this.lastStep) {
      if (!this.glints) this.scene.add((this.glints = new WetGlints()).mesh);
      const wet = this.settings.weather === 'rain' && this.tier !== 'lowest';
      this.glints.update(this.camera.position, this.cityWorld?.lampHeads ?? [], this.cityWorld?.signLights ?? [], wet ? this.atmosphere.darkness : 0);
    }
    if (this.lastStep) this.cityWorld?.updateStreaming(
      phys.position.x,
      phys.position.z,
      this.camera,
      this.getActiveChunkRadius()
    );

    this.lap('camera');
    // 7. Throttled Telemetry Dispatch (~15Hz)
    if (nowMs - this.lastTelemetryMs >= (this.tier === 'lowest' ? 190 : 65)) {
      this.lastTelemetryMs = nowMs;
      const activeJob = this.jobs.activeJob;
      let nearestDist = 0;
      if (activeJob) {
        const tx =
          activeJob.state === 'EN_ROUTE_PICKUP' ? activeJob.pickupX : activeJob.dropoffX;
        const tz =
          activeJob.state === 'EN_ROUTE_PICKUP' ? activeJob.pickupZ : activeJob.dropoffZ;
        nearestDist = Math.round(Math.hypot(tx - phys.position.x, tz - phys.position.z));
      }

      this.callbacks.onTelemetry({
        speedKmh: Math.round(phys.speedKmh),
        gear: phys.gear,
        rpmNormalized: phys.rpmNormalized,
        steeringAngleRad: phys.steerAngleRad,
        surfaceType: this.lastSurfaceType,
        conditionPercent: owned?.damage.overallCondition ?? 100,
        damage: owned?.damage ?? {
          front: 0,
          rear: 0,
          left: 0,
          right: 0,
          windshield: 0,
          overallCondition: 100,
        },
        playerX: phys.position.x,
        playerZ: phys.position.z,
        playerHeadingRad: playerHeading,
        fuelPercent: Math.round(this.fuelPercent),
        playMs: this.playMs,
        road: this.place && { limitKmh: this.place.limitKmh, signal: this.place.toLine !== null && this.place.toLine > -1 && this.place.toLine < 75 ? this.place.signal : null },
        activeJob: activeJob ? { ...activeJob } : null,
        activeRouteNodeIds: [...this.jobs.activeRouteNodeIds],
        navInstruction,
        pendingDispatchOffer: this.jobs.getPendingOfferView(this.playMs),
        driverPriority: this.saveData.driverPriority,
        availableJobs: [...this.jobs.availableJobs],
        nearestDistToTargetM: nearestDist,
        fpsEstimate: Math.round(this.fpsEstimate),
        // While somebody is being helped and the taxi stands, pedals and map make room; a touch or a key brings them back
        scene: this.sceneBusy || this.farewell !== null,
        skippable: this.sceneBusy || this.farewell !== null || this.emergency.justHit,
        emergencyStatus: this.lastEmergencyStatus,
      });
    }
    this.lap('hud');
  }

  /**
   * What the taxi has hit gives way as its weight allows: vehicles are pushed, two wheels fall, and
   * light things on the pavement are knocked over.
   */
  private giveWay(imp: CollisionImpactEvent, spec: VehicleSpec): void {
    const { nx, nz, vx, vz } = imp.push!;
    const { x, z } = imp.worldPoint;
    const taxi = { x: this.lastPlayerX, z: this.lastPlayerZ };
    if (imp.isTraffic) {
      const after = this.traffic.crash(imp.trafficVehicleIndex, { ...taxi, vx, vz, massKg: spec.massKg + 160 }, nx, nz, { x, z });
      if (!after) return;
      if (after.light) {
        // A bicycle or scooter takes a little speed off a car and does not turn it
        const was = Math.hypot(vx, vz) || 1;
        const k = Math.max(0.6, Math.min(1, (after.vx * vx + after.vz * vz) / (was * was)));
        this.physics.holdLine(vx * k, vz * k);
        this.afterHitS = 1.5;
      } else if (after.closing > 1.5) {
        const off = (x - taxi.x) * nz - (z - taxi.z) * nx;
        this.physics.carryOn(after.vx, after.vz, spinOf(Math.hypot(after.vx - vx, after.vz - vz), -off, spec.chassisLength) * 0.5);
      }
      // What the taxi itself felt: a scooter hardly slows it
      imp.intensity = Math.max(1.6, Math.hypot(after.vx - vx, after.vz - vz) * 1.12);
      if (after.rider) {
        const index = this.pedestrians.casualty(after.rider.x, after.rider.z, after.rider.vx, after.rider.vz);
        if (index >= 0) {
          this.handlePedestrianAccidentResponse(index, after.rider.x, after.rider.z, taxi.x, taxi.z, this.getPlayerHeadingRad());
          this.callbacks.onAccident?.('Accident! Rider hit.');
        }
      }
      return;
    }
    const thing = Math.hypot(vx, vz) > 2.2 ? this.cityWorld?.knockOver?.(x, z, Math.atan2(vx, vz)) : null;
    if (!thing) return;
    this.streets?.ground.remove(thing);
    this.physics.removeSmall(thing.x, thing.z);
    this.physics.holdLine(vx * 0.93, vz * 0.93);
    this.afterHitS = 0.8;
    imp.intensity = Math.min(imp.intensity, 2.6);
  }

  private getEmergencyCallbacks(): EmergencyCallbacks {
    return {
      onPoliceFine: (fine) => {
        this.sound.playFineAlert();
        this.sound.updateSiren(false, 0, 0);
        this.callbacks.onPoliceFine?.(fine);
      },
      onPoliceEvaded: () => {
        this.callbacks.onEmergencyNotice?.('evaded');
      },
      getsUp: (index) => this.pedestrians.getsUp(index),
      onAmbulanceRescued: (pedestrianIndex) => {
        this.pedestrians.evacuatePedestrianToAmbulance(pedestrianIndex, this.roadGraph);
      },
      bodyOf: (index) => this.pedestrians.bodyOf(index),
      patientAt: (index) => {
        // Nobody gets up while help is on its way, however long that takes
        this.pedestrians.holdInjuredPedestrian(index);
        return this.pedestrians.patientAt(index);
      },
      settle: (index, x, z) => this.pedestrians.settle(index, x, z),
      carry: (index, patient) => this.pedestrians.carry(index, patient),
      staysHere: (index) => this.pedestrians.staysHere(index),
      onNotice: (message) => {
        this.callbacks.onEmergencyNotice?.(message);
      },
    };
  }

  private handlePedestrianAccidentResponse(
    pedestrianIndex: number,
    accidentX: number,
    accidentZ: number,
    playerX: number,
    playerZ: number,
    playerHeadingRad: number
  ): void {
    this.pedestrians.reveal(pedestrianIndex);
    this.pedestrians.holdInjuredPedestrian(pedestrianIndex);
    // Whoever was hit, or saw it, does not get in as if nothing had happened
    const job = this.jobs.activeJob;
    if (job?.state === 'EN_ROUTE_PICKUP' && (pedestrianIndex === this.pedestrians.getWalkers().length || Math.hypot(job.pickupKerbX - accidentX, job.pickupKerbZ - accidentZ) < 45)) {
      this.jobs.cancelActiveJob();
      this.callbacks.onRideOff?.();
    }
    this.jobs.holdOffers(20000);
    if (!this.textures || !this.currentCity) return;
    this.emergency.triggerAccidentResponse(
      {
        accidentX,
        accidentZ,
        pedestrianIndex,
        playerX,
        playerZ,
        playerHeadingRad,
        city: this.currentCity,
        textures: this.textures,
        isSoftwareGl: this.isSoftwareGl,
      },
      this.getEmergencyCallbacks()
    );
  }

  private get mirrorLevel(): MirrorLevel {
    if (this.tier === 'low' || this.tier === 'lowest') return 'lean';
    if (this.isSoftwareGl) return 'slow';
    return this.tier === 'medium' ? 'slow' : 'live';
  }

  /** What the meter in the taxi shows during a ride; the final price also counts tips and fees. */
  private runningFare(): string | null {
    const job = this.jobs.activeJob;
    if (!job || job.pickedUpAtMs <= 0) return null;
    const total = Math.max(1, job.estimatedDistanceM);
    const left = Math.min(total, Math.hypot(job.dropoffX - this.lastPlayerX, job.dropoffZ - this.lastPlayerZ));
    const { currencySymbol, currencyRate } = this.currentCity;
    return `${currencySymbol}${Math.round(job.baseFare * job.vipMultiplier * currencyRate * (1 - 0.65 * (left / total))).toLocaleString('en-US')}`;
  }

  private backingS = 0;
  private pushesS = 0;

  /**
   * Whether the driver is busy going backwards. That is still so while the taxi stands between two
   * moves, or has come up against something with the pedal down, though the gear reads N then: just
   * when one wants to see how close it is. The accelerator ends it at once.
   */
  private isBacking(dt: number, gear: string, forwardMs: number, input: VehicleControlInput): boolean {
    const pedal = input.brake > 0.05 && !input.handbrake;
    this.pushesS = pedal && Math.abs(forwardMs) < 0.5 ? this.pushesS + dt : 0;
    if (input.throttle > 0.05) this.backingS = 0;
    else if (gear === 'R' || this.pushesS > 0.6 || (pedal && this.backingS > 0 && forwardMs < 0.5)) this.backingS = BACKING_S;
    else this.backingS = Math.max(0, this.backingS - dt);
    return this.backingS > 0;
  }

  private behindM: number | null = null;
  private behindWait = 0;
  private beepWait = 0;

  /** How far the taxi can go backwards the way it is steered; from the driver's seat it beeps the quicker the less that is. */
  private lookBehind(dt: number, spec: VehicleSpec, steerRad: number): number | null {
    if ((this.behindWait -= dt) <= 0) {
      this.behindWait = 0.1;
      this.behindM = this.freeBehind(spec, steerRad);
    }
    this.beepWait -= dt;
    if (this.behindM !== null && this.behindM < 2.6 && this.beepWait <= 0 && this.cockpit?.shown) {
      this.beepWait = 0.1 + Math.max(0, this.behindM - 0.3) * 0.24;
      this.sound.playParkingBeep(this.behindM < 0.7);
    }
    return this.behindM;
  }

  private freeBehind(spec: VehicleSpec, steerRad: number): number | null {
    const { streets } = this;
    if (!streets) return null;
    const [x, z, h] = [this.lastPlayerX, this.lastPlayerZ, this.getPlayerHeadingRad()];
    const [halfW, halfL, base] = [spec.chassisWidth / 2, spec.chassisLength / 2, spec.wheelbase];
    const turn = Math.tan(steerRad) / base;
    const boxes = [...this.carsNear(x, z, 12), ...this.emergency.boxes];
    const people = this.pedestrians.getWalkers().filter((w) => Math.hypot(w.worldX - x, w.worldZ - z) < 9);
    const posts = streets.ground.postsNear(x, z, 9);
    const [sin, cos] = [Math.sin(h), Math.cos(h)];
    for (let s = 0; s <= 3.6; s += 0.1) {
      const a = -s * turn;
      const [ax, az] = Math.abs(turn) < 1e-4 ? [0, -s] : [(1 - Math.cos(a)) / turn, Math.sin(a) / turn];
      for (let k = -1; k <= 1; k += 0.25) {
        const [lx, lz] = [ax + Math.cos(a) * k * halfW - Math.sin(a) * (halfL - base / 2), az - base / 2 - Math.sin(a) * k * halfW - Math.cos(a) * (halfL - base / 2)];
        const [px, pz] = [x + cos * lx + sin * lz, z - sin * lx + cos * lz];
        if (streets.ground.isSolid(px, pz) || boxes.some((b) => toBox(b, px, pz) < 0.08) || posts.some((p) => Math.hypot(p.x - px, p.z - pz) < p.radius + 0.12) || people.some((w) => Math.hypot(w.worldX - px, w.worldZ - pz) < 0.4)) return s;
      }
    }
    return null;
  }

  /** Builds the inside of the current car the first time it is wanted. */
  private async loadCockpit(): Promise<void> {
    const model = this.playerModel;
    if (this.cockpitLoading || !model || !this.textures) return;
    this.cockpitLoading = true;
    try {
      const [{ Cockpit }, arms] = await Promise.all([import('../3d/cockpit'), assetLoader.loadDriverArms()]);
      if (this.disposed || this.playerModel !== model) return;
      const spec = this.getVehicleSpec(this.saveData.selectedVehicleId);
      const side = this.currentCity.drivingSide === 'left' ? -1 : 1;
      this.cockpit?.dispose();
      model.root.userData.size = { halfW: spec.chassisWidth / 2, halfL: spec.chassisLength / 2, wheelbase: spec.wheelbase, height: spec.chassisHeight };
      this.cockpit = new Cockpit(spec.vehicleClass, model, side, arms, this.textures.windshieldCrackMap, () => this.mapSource(), usesMiles(this.currentCity.id));
    } catch (err) {
      console.warn('The inside view is unavailable:', err);
      this.settings.cameraMode = 'chase';
      this.callbacks.onCameraMode?.('chase');
    } finally {
      this.cockpitLoading = false;
    }
  }

  /** Seats the driver and learns where the doors and seats of a new car are. */
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private driverDt = 0;
  /** `?debug=1&parts=1`: always the parts themselves, for tests that move them and draw on their own. */
  private readonly onlyParts = new URLSearchParams(location.search).has('parts');
  private closedCar: ClosedCar | null = null;
  private footShadows: FootShadows | null = null;
  private crowd: Crowd | null = null;

  private async manCar(): Promise<void> {
    const model = this.playerModel;
    if (!model || !this.textures) return;
    this.shot = null;
    this.carFrame = new CarFrame(model, this.getVehicleSpec(this.saveData.selectedVehicleId), this.currentCity.drivingSide);
    this.carFrame.onWindow = () => this.sound.playWindow();
    this.carFrame.onDoor = (shuts) => this.sound.playDoor(shuts);
    this.sound.setVehicle(this.carFrame.spec.vehicleClass);
    this.rain.setCar(model.chassisGroup, this.carFrame.cabin);
    const rest = model.root.getObjectByName('wipers_rest');
    this.wipers?.dispose();
    this.wipers = null;
    if (rest || this.carFrame.spec.vehicleClass === 'tuk_tuk') {
      const { cabin, driverSide } = this.carFrame;
      if (rest) rest.visible = this.carFrame.spec.vehicleClass === 'tuk_tuk';
      this.barWiper = this.carFrame.spec.vehicleClass === 'tuk_tuk' ? rest ?? null : null;
      this.wipers = new Wipers(cabin.wipers, driverSide, Wipers.outside(model.chassisGroup, cabin), new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.8, side: THREE.DoubleSide }));
      this.wipers.group.name = 'wipers';
      model.chassisGroup.add(this.wipers.group);
    }
    if (look.plainest) withoutShine(model.root);
    this.closedCar?.dispose();
    this.closedCar = this.onlyParts ? null : new ClosedCar(model, () => this.tier === 'lowest');
    if (this.streets) this.carFrame.around = { ground: this.streets.ground, others: () => [...this.carsNear(this.lastPlayerX, this.lastPlayerZ, 25), ...this.emergency.boxes, ...this.pedestrians.standing(this.lastPlayerX, this.lastPlayerZ, 25)] };
    // At once in the new seat, not in the next picture the driver is due
    this.driverDt = 1;
    if (this.driver) return;
    const epoch = ++this.driverEpoch;
    const rig = await loadAndBuildHumanRig(0, this.textures);
    if (this.disposed || this.driverEpoch !== epoch) return rig.dispose();
    if (look.plainest) withoutShine(rig.root);
    this.driver = new Actor(rig, 'sit');
    this.scene.add(rig.root);
  }

  private barWiper: THREE.Object3D | null = null;

  /** Hands on the rim, which slips through them after the first part of a turn. */
  private holdWheel = (driver: Actor): void => {
    const pivot = this.playerModel?.steeringWheelPivot;
    if (!pivot) return;
    const bar = this.getVehicleSpec(this.saveData.selectedVehicleId).vehicleClass === 'tuk_tuk';
    const turn = pivot.rotation.z - ((pivot.userData.baseRotZ as number | undefined) ?? 0);
    const follow = 0.95 * Math.tanh(turn / 1.15) - turn;
    // The player has the wheel, so the driver's hands rest on the knees
    if (this.handWheel && this.carFrame && !this.sceneBusy) {
      const { x, y, z } = this.carFrame.driverSeat;
      for (const side of ['l', 'r'] as const) driver.reach(side, this.carFrame.world(x + (side === 'l' ? 0.13 : -0.13), y + 0.17, z + 0.3, this._v2));
      return;
    }
    for (const side of ['l', 'r'] as const) {
      const a = (side === 'l' ? 0.35 : Math.PI - 0.35) + follow;
      // The grips of the rickshaw's bar
      if (bar) this._v2.set(side === 'l' ? 0.3 : -0.3, -0.055, -0.14);
      else this._v2.set(Math.cos(a) * 0.18, Math.sin(a) * 0.18, 0.008);
      driver.reach(side, pivot.localToWorld(this._v2));
    }
  };

  private showDriver(): void {
    if (this.driver) this.driver.rig.root.visible = !this.cockpit?.shown && !(this.closedCar?.opaque && !this.sceneBusy);
  }

  private updateDriver(dt: number, busy: boolean): void {
    const { driver, carFrame } = this;
    if (!driver || !carFrame) return;
    this.showDriver();
    driver.rig.setDistance(this.shot || this.camera.position.distanceTo(driver.position) < 5 ? 0 : 30);
    driver.rig.shadowDisc.visible = false;
    if (busy) return;
    // Seen from behind through a pane: on a weak device every third step is enough for hands on a wheel, and none behind dark panes
    this.driverDt += dt;
    if (this.smallTextures && !this.shot && !this.sceneBusy && (!driver.rig.root.visible || this.driverDt < (this.tier === 'lowest' ? 0.3 : 0.09))) {
      carFrame.sit(driver, 'driver');
      driver.follow();
      return;
    }
    // Also while a passenger gets in or out: until a scene moves the driver, the hands belong on the wheel
    this.holdWheel(driver);
    driver.lookAt(null);
    carFrame.sit(driver, 'driver');
    driver.play({ sit: 1 }).bend(0.1);
    driver.update(this.driverDt);
    this.driverDt = 0;
  }

  private floorAt = (x: number, z: number): number => (this.cityWorld?.isRoad?.(x, z) ?? false ? 0.02 : 0.14);

  /** Ends the short scene that is playing; what it stands for still happens. */
  skipScene(): boolean {
    if (this.farewell) {
      this.farewell.left = 0;
      return true;
    }
    if (this.emergency.skipStop()) return true;
    if (!this.sceneBusy) return false;
    this.pedestrians.skipScene();
    return true;
  }

  /** A tree, a post or a wall is where the passenger would stand beside the car. */
  private isDoorBlocked(): boolean {
    const { carFrame: car, streets } = this;
    const job = this.jobs.activeJob;
    if (!car || !streets || !job || !/EN_ROUTE/.test(job.state)) return false;
    const leaves = job.state === 'EN_ROUTE_DROPOFF';
    const [tx, tz] = leaves ? [job.dropoffX, job.dropoffZ] : [job.pickupX, job.pickupZ];
    if (Math.hypot(tx - this.lastPlayerX, tz - this.lastPlayerZ) > 8) return false;
    const rear = car.rearDoor ? (car.rearDoor.rear + car.rearDoor.front) / 2 : car.rearSeat.z;
    const spots = [[0.52, rear - 0.35], [0.4, rear + 0.1], ...(leaves ? [[0.45, car.besideDriver + 0.32]] : [])];
    return spots.some(([out, along]) => {
      const p = car.model.root.localToWorld(this._v1.set(car.kerb * (car.halfW + out), 0, along));
      return !streets.ground.clear(p.x, p.z, 0.27);
    });
  }

  private taxiBox(x: number, z: number, headingRad: number): Box {
    const spec = this.getVehicleSpec(this.saveData.selectedVehicleId);
    return { x, z, headingRad, halfW: spec.chassisWidth / 2, halfL: spec.chassisLength / 2, height: spec.chassisHeight };
  }

  /** The traffic round a point. */
  private carsNear(x: number, z: number, reach = 60): Box[] {
    return this.traffic.boxesNear(x, z, reach);
  }

  /** A car leaves the street only where nobody can see that, however far off it is. */
  private clearAway = (box: Box): void => {
    if (!this.seenByPlayer(box.x, box.z, 400)) this.traffic.clearAway(box, this.roadGraph);
  };

  private clearForCut = (box: Box): void => this.traffic.clearAway(box, this.roadGraph);

  /** Whether the player would notice something that appears here. */
  private seenByPlayer = (x: number, z: number, reach = 170, always = 22): boolean => {
    const { x: cx, y: cy, z: cz } = this.camera.position;
    const far = Math.hypot(x - cx, z - cz);
    if (far < always) return true;
    if (far > reach) return false;
    this.camera.getWorldDirection(this._v1);
    const ahead = ((x - cx) * this._v1.x + (z - cz) * this._v1.z) / (far * (Math.hypot(this._v1.x, this._v1.z) || 1));
    // The field of view with room for a whole vehicle
    if (ahead < Math.cos(Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect) + 5 / far)) return false;
    void cy;
    // Only houses are in the way: over water and beyond the fences at the edge of the map one can see
    const n = Math.ceil(far / 1);
    for (let i = 1; i < n; i++) if (this.cityWorld?.isInsideBuilding?.(cx + ((x - cx) * i) / n, cz + ((z - cz) * i) / n)) return false;
    return true;
  };

  /** The picture of an accident, one place for each part of it. Between them it cuts and never flies. */
  private updateSceneCamera(dt: number, kind: SceneKind | null): boolean {
    const picture = kind && this.settings.shortScenes && this.streets && this.carFrame && kind !== 'window' ? this.emergency.picture : null;
    // Behind a cut nobody sees the glass change
    this.carFrame?.clearGlass(kind === 'window' || kind === 'police');
    const fixed = !this.settings.shortScenes ? null : kind === 'window' ? this.pedestrians.window?.picture : kind === 'police' ? this.emergency.close : null;
    if (fixed) {
      if (!this.shot || this.shotPlace !== kind) this.cutTo(kind!, fixed.eye, fixed.aim, fixed.fov);
      this.shotPlace = kind!;
      this.shotAge += dt;
      this.updateInsideCamera(dt, false);
      this.camera.position.copy(this.camPos.copy(fixed.eye));
      this.camera.lookAt(this.camTarget.copy(fixed.aim));
      return true;
    }
    if (!kind || !picture) {
      if (this.shot) this.snapChase = true;
      this.shot = null;
      return false;
    }
    this.shotAge += dt;
    const { aspect } = this.camera;
    const place = this.emergency.scenePlace;
    const world = this.shotWorld();
    let pick = !this.shot || this.shotPlace !== place;
    if (!pick && this.shot) {
      // A car that has driven in between: another place, not a wait
      this.shotDark = shareSeen({ eye: this.camPos, aim: this.camTarget, fov: this.camera.fov }, picture.people, aspect, world) < 0.5 && !this.emergency.rollsIn ? this.shotDark + dt : 0;
      pick = this.shotDark > 0.6 && this.shotAge > 1.4;
    }
    if (pick) {
      world.boxes = [...world.boxes, ...this.emergency.claims];
      const { eye, aim, fov } = pickShot(picture.people, aspect, world, { ...picture, last: this.shot ? { eye: this.camPos, aim: this.camTarget } : null });
      const from = new THREE.Vector3(eye.x, eye.y, eye.z);
      const to = new THREE.Vector3(aim.x, aim.y, aim.z);
      // A cut to nearly the same place looks like a jolt: then the old picture stays, if it shows them all
      const jolt = this.shot && this.shotPlace !== kind && from.distanceTo(this.camPos) < 4 && angleBetween(from, to, this.camPos, this.camTarget) < 0.52;
      const stays = jolt && shareSeen({ eye: this.camPos, aim: this.camTarget, fov: this.camera.fov }, picture.people, aspect, world) > 0.6;
      this.shotPlace = place;
      if (stays) this.shotDark = 0;
      else this.cutTo(kind, from, to, fov);
    }
    this.updateInsideCamera(dt, false);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    return true;
  }

  private shotWorld(): ShotWorld {
    const [x, z] = [this.lastPlayerX, this.lastPlayerZ];
    const car = this.carFrame;
    const taxi = car ? [{ x, z, headingRad: car.heading, halfW: car.halfW, halfL: car.halfL, height: car.cabin.roof }] : [];
    return { ground: this.streets!.ground, boxes: [...taxi, ...this.emergency.boxes, ...this.carsNear(x, z), ...this.pedestrians.standing(x, z, 30).map((p) => ({ ...p, halfW: 0.25, halfL: 0.25 }))] };
  }

  private cutTo(kind: SceneKind, from: THREE.Vector3, to: THREE.Vector3, fov: number): void {
    this.shot = { kind };
    this.shotDark = 0;
    this.shotAge = 0;
    this.camPos.copy(from);
    this.camTarget.copy(to);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private shotPlace = '';
  /** The driving camera is at its place at once after a scene, without a flight. */
  private snapChase = false;
  /** Seconds driven in this city. */
  private sceneClock = 0;
  /** Somebody gets in or out: the driving camera moves a little to the kerb. */
  private kerbView = false;
  private kerbTurn = 0;

  private dropCockpit(): void {
    this.cockpit?.dispose();
    this.cockpit = null;
  }

  /** The view from the driver's seat. Returns false while another camera is in charge. */
  private updateInsideCamera(dt: number, wanted: boolean): boolean {
    const model = this.playerModel;
    if (wanted && !this.cockpit) void this.loadCockpit();
    const cockpit = this.cockpit;
    const active = Boolean(wanted && cockpit && model && this.cockpitState);
    cockpit?.setShown(active);
    this.sound.setInside(active);
    if (document.body.dataset.view !== (active ? 'inside' : 'outside')) {
      document.body.dataset.view = active ? 'inside' : 'outside';
      this.camera.near = active ? 0.1 : 0.25;
      this.camera.updateProjectionMatrix();
      this.look.yaw = this.look.pitch = 0;
      if (!active && this.camera.view && this.gameState !== 'title') this.camera.clearViewOffset();
    }
    if (!active || !cockpit || !model) return false;
    // Also in the very first picture from inside
    if (this.driver) this.driver.rig.root.visible = false;
    model.root.updateWorldMatrix(true, true);
    cockpit.update(this.cockpitState!);

    // Look around with a drag; let go and the eyes return to the road
    const { look } = this;
    const side = Math.sign(cockpit.eye.x) || 1;
    if (look.held < 0) {
      const ease = 1 - Math.exp(-5 * dt);
      // Whoever stands at a window is looked at, without the player's doing
      const at = this.emergency.actsDriver ? this.carFrame?.driverSide : this.pedestrians.window?.actsDriver ? this.carFrame?.kerb : 0;
      look.yaw += ((at ?? 0) * (at === this.carFrame?.driverSide ? 0.95 : 1.05) - look.yaw) * ease;
      look.pitch += (0 - look.pitch) * ease;
    }
    // Portrait windows need a taller view; very wide ones a flatter one
    const fov = THREE.MathUtils.clamp((Math.atan(Math.tan(0.79) / this.camera.aspect) * 360) / Math.PI, 48, 66);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    // The wheel moves towards the thumb on the left, away from the pedals
    const { width, height } = stageSize();
    if (this.handWheel) {
      const shift = Math.round(width * 0.1);
      if (this.camera.view?.offsetX !== shift || this.camera.view.fullWidth !== width) this.camera.setViewOffset(width, height, shift, 0, width, height);
    } else if (this.camera.view) this.camera.clearViewOffset();
    // The car leans and dives; the driver's eyes take up half of it
    const back = Math.min(1, Math.abs(look.yaw) / 1.6);
    this._v1.copy(cockpit.eye).add(cockpit.head);
    this._v1.x -= side * 0.16 * back;
    this._v1.z += 0.1 * back;
    model.chassisGroup.localToWorld(this._v1);
    this.camera.position.copy(this._v1);
    const tilt = this._euler.setFromQuaternion(model.root.quaternion, 'YXZ');
    const heading = tilt.y;
    const lean = (tilt.z + model.chassisGroup.rotation.z) * 0.5;
    const dive = (tilt.x + model.chassisGroup.rotation.x) * 0.5;
    this.camera.rotation.set(look.pitch - (this.handWheel ? 0.17 : 0.09) - dive, heading + Math.PI + look.yaw, -lean, 'YXZ');
    return true;
  }

  private onLookDown = (e: PointerEvent): void => {
    if (!this.cockpit?.shown || this.look.held >= 0) return;
    const at = toStage(e.clientX, e.clientY);
    Object.assign(this.look, { held: e.pointerId, x: at.x, y: at.y });
  };

  private onLookMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.look.held) return;
    const at = toStage(e.clientX, e.clientY);
    const k = 2.6 / Math.max(400, stageSize().width);
    // As if turning the head: the view goes where the finger pulls it from
    this.look.yaw = THREE.MathUtils.clamp(this.look.yaw + (at.x - this.look.x) * k, -2.6, 2.6);
    this.look.pitch = THREE.MathUtils.clamp(this.look.pitch + (at.y - this.look.y) * k, -0.6, 0.45);
    this.look.x = at.x;
    this.look.y = at.y;
  };

  private onLookUp = (e: PointerEvent): void => {
    if (e.pointerId === this.look.held) this.look.held = -1;
  };

  private updateDrivingCamera(
    dt: number,
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
    speedKmh: number,
    spec: VehicleSpec
  ): void {
    // Forward direction (+Z in vehicle local space)
    this._fwd.set(0, 0, 1).applyQuaternion(quat);
    this._fwd.y = 0;
    if (this._fwd.lengthSq() > 0.0001) this._fwd.normalize();

    // The view opens up a little with speed
    const wanted = this.baseFov + 3 * THREE.MathUtils.smoothstep(speedKmh, 25, 130);
    const fov = THREE.MathUtils.lerp(this.camera.fov, wanted, 1 - Math.exp(-0.8 * dt));
    if (Math.abs(fov - this.camera.fov) > 0.005) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    const mode = this.settings.cameraMode;
    if (this.updateInsideCamera(dt, mode === 'inside')) return;
    const distScale = this.settings.cameraDistance;

    if (mode === 'hood') {
      // Above the foot of the windscreen; a van's is far in front
      const cabin = this.carFrame?.cabin;
      this._v1.copy(pos).addScaledVector(this._fwd, Math.max(spec.chassisLength * 0.25, (cabin?.cowl ?? 0) + 0.02));
      this._v1.y = pos.y + Math.min(spec.chassisHeight * 0.85, (cabin?.base ?? 9) + 0.45);
      this.camera.position.copy(this._v1);
      this._v2.copy(pos).addScaledVector(this._fwd, 18);
      this._v2.y = pos.y + 1.0;
      this.camera.lookAt(this._v2);
      return;
    }

    // Twelve degrees are a metre and a half: enough to see the door, too little to feel like a flight
    const turn = -(this.carFrame?.kerb ?? 0) * 0.21;
    if (!this.kerbView) this.kerbFree = null;
    // Only where the way there is free: beside a post or a stand it stays where it is
    else this.kerbFree ??= this.freeForKerb(pos, Math.atan2(this._fwd.x, this._fwd.z) + turn, mode === 'far' ? 9.2 : mode === 'cinematic' ? 7.8 : 6, (mode === 'far' ? 4.4 : mode === 'cinematic' ? 3.8 : 2.95) - 0.75);
    this.kerbTurn += ((this.kerbFree ? turn : 0) - this.kerbTurn) * (1 - Math.exp(-2.2 * dt));
    const aspectPullback = this.camera.aspect < 0.85 ? 1.15 : 1.0;
    const [reach, rise] = mode === 'far' ? [10.8, 0.3] : mode === 'cinematic' ? [9.2, 0.28] : [7.6, 0.24];
    const inside = this.cityWorld?.isInsideBuilding;
    const ground = this.streets?.ground;
    const far = reach * distScale * aspectPullback;
    const v = Math.abs(speedKmh) / 3.6;
    this.orbit.update({
      car: pos,
      headingRad: Math.atan2(this._fwd.x, this._fwd.z) + this.kerbTurn,
      reach: Math.max(5, far),
      rise,
      speedMs: v,
      rate: this.settings.cameraSensitivity,
      dt,
      cut: this.snapChase || this.orbitAt.distanceTo(pos) > 9,
      roof: Math.max(2, spec.chassisHeight + 0.45),
      isWall: (x, z) => inside?.(x, z) ?? false,
      boxes: [...this.carsNear(pos.x, pos.z, far + 8), ...this.emergency.boxes, ...(ground?.thingsNear(pos.x, pos.z, far + 3) ?? [])].filter((b) => (b.height ?? 1.5) > 1.6),
      posts: ground?.postsNear(pos.x, pos.z, far + v + 2) ?? [],
      crowns: ground?.crownsNear(pos.x, pos.z, far + v + 4) ?? [],
    });
    this.snapChase = false;
    this.orbitAt.copy(pos);
    this.camPos.copy(this.orbit.eye);
    this.camTarget.copy(this.orbit.aim);
    this.camera.position.copy(this.camPos);
    // Five centimetres at most, and none where every picture counts
    if (this.trauma > 0.01 && !look.plainest) {
      const shake = this.trauma * this.trauma * 0.1;
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake;
    }
    this.camera.lookAt(this.camTarget);
  }

  /** Whether nothing solid stands on the way from above the taxi to a place behind it. */
  private freeForKerb(pos: THREE.Vector3, heading: number, back: number, height: number): boolean {
    const inside = this.cityWorld?.isInsideBuilding;
    const ground = this.streets?.ground;
    const scale = this.settings.cameraDistance;
    const [x, z] = [pos.x - Math.sin(heading) * back * scale, pos.z - Math.cos(heading) * back * scale];
    if (ground && ground.postsNear(x, z, 1.2).length > 0) return false;
    const boxes = [...this.carsNear(pos.x, pos.z, 18), ...(ground?.thingsNear(pos.x, pos.z, 11).filter((b) => (b.height ?? 0) > 1.2) ?? [])];
    return freeWay({ x: pos.x, y: pos.y + 2, z: pos.z }, { x, y: pos.y + height, z }, { isWall: (px, pz) => inside?.(px, pz) ?? false, boxes, people: [], ground: pos.y }) > 0.98;
  }

  /** Whether the camera may go to the kerb side for the one who gets in or out; asked once for each. */
  private kerbFree: boolean | null = null;

  /** Seconds since the driving camera was last moved; it moves once in a picture. */
  private cameraDt = 0;
  private orbit = new Orbit();
  /** Where the taxi was when the camera was last set. */
  private orbitAt = new THREE.Vector3(1e5, 0, 0);

  /** The taxi as the hero of the title screen, moved aside so the menu does not cover it. */
  private updateTitleCamera(dt: number, pos: THREE.Vector3, spec: VehicleSpec): void {
    this.titleOrbitAngle += dt;
    const { width, height } = stageSize();
    const upright = width < height;
    const sway = Math.sin(this.titleOrbitAngle * 0.13);
    this.titleAngle ??= this.findTitleAngle(pos);
    const angle = this.titleAngle + sway * 0.12;
    let distance = (upright ? 8.4 : 5.4) + spec.chassisLength * 0.35;
    const inside = this.cityWorld?.isInsideBuilding;
    while (inside && distance > 5 && inside(pos.x + Math.sin(angle) * distance, pos.z + Math.cos(angle) * distance)) distance -= 0.4;
    this.camera.position.set(pos.x + Math.sin(angle) * distance, pos.y + 1.25 + sway * 0.15, pos.z + Math.cos(angle) * distance);
    this.camera.lookAt(pos.x, pos.y + (upright ? 0.9 : 1.05), pos.z);
    const x = upright ? 0 : -width * 0.17;
    const y = upright ? height * 0.13 : -height * 0.05;
    this.camera.setViewOffset(width, height, x, y, width, height);
  }

  /** Looks for the view past the front of the taxi with the longest open street behind it. */
  private findTitleAngle(pos: THREE.Vector3): number {
    const heading = this.getPlayerHeadingRad();
    const inside = this.cityWorld?.isInsideBuilding;
    let best = heading + 0.5;
    let depth = -Infinity;
    for (let offset = 0.26; inside && offset <= 0.95; offset += 0.05) {
      const angle = heading + offset;
      // The right part of the picture, beside the menu, matters most
      let open = 0;
      for (const spread of [-0.05, -0.2, -0.35]) {
        const a = angle + spread;
        let d = 4;
        while (d < 220 && !inside(pos.x - Math.sin(a) * d, pos.z - Math.cos(a) * d)) d += 4;
        open += d;
      }
      open -= this.postsBeforeTaxi(pos, angle) * 200;
      if (open > depth) [depth, best] = [open, angle];
    }
    return best;
  }

  /** Trees and posts that would stand large in the picture, between the camera and the taxi. */
  private postsBeforeTaxi(pos: THREE.Vector3, angle: number): number {
    const reach = 5.4 + 1.6;
    let count = 0;
    for (const c of this.cityWorld?.staticColliders ?? []) {
      if (c.kind !== 'cylinder') continue;
      const dx = c.x - pos.x;
      const dz = c.z - pos.z;
      const ahead = dx * Math.sin(angle) + dz * Math.cos(angle);
      if (ahead < -1 || ahead > reach) continue;
      const aside = Math.abs(dx * Math.cos(angle) - dz * Math.sin(angle));
      if (aside < 2.4 + (reach - ahead) * 0.75) count++;
    }
    return count;
  }

  /** 1 when the menu is on the left, -1 when it is on the right. */
  private updateShowroom(dt: number): void {
    const { width, height } = stageSize();
    this.showroom?.update(dt, width, height);
  }

  private spawnCollisionParticles(origin: THREE.Vector3, count: number, hard = false): void {
    if (hard) this.puffs?.burst(origin, Math.min(8, Math.round(count / 3)));
    for (let i = 0; i < count; i++) {
      const idx = this.particleNext;
      this.particleNext = (this.particleNext + 1) % PARTICLE_COUNT;
      this.particlePositions[idx * 3] = origin.x + (Math.random() - 0.5) * 1.2;
      this.particlePositions[idx * 3 + 1] = origin.y + 0.5 + Math.random() * 0.5;
      this.particlePositions[idx * 3 + 2] = origin.z + (Math.random() - 0.5) * 1.2;
      this.particleVelocities[idx * 3] = (Math.random() - 0.5) * 9;
      this.particleVelocities[idx * 3 + 1] = 2 + Math.random() * 5;
      this.particleVelocities[idx * 3 + 2] = (Math.random() - 0.5) * 9;
      this.particleLife[idx] = 0.55 + Math.random() * 0.5;
      // Splinters of glass and lamps, and a few sparks
      this.particleMesh.setColorAt(idx, PARTICLE_COLOURS[idx % PARTICLE_COLOURS.length]);
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateParticles(dt: number): void {
    let anyUpdated = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      if (this.particleLife[i] <= 0) continue;
      anyUpdated = true;
      this.particleLife[i] -= dt;
      this.particleVelocities[i * 3 + 1] -= 12 * dt;
      this.particlePositions[i * 3] += this.particleVelocities[i * 3] * dt;
      this.particlePositions[i * 3 + 1] = Math.max(
        0.05,
        this.particlePositions[i * 3 + 1] + this.particleVelocities[i * 3 + 1] * dt
      );
      this.particlePositions[i * 3 + 2] += this.particleVelocities[i * 3 + 2] * dt;

      // Never a disc across the windscreen: small on the screen, and none inside the car
      const [px, py, pz] = this.particlePositions.subarray(i * 3, i * 3 + 3);
      const away = this.camera.position.distanceTo(this._v2.set(px, py, pz));
      const s = this.cockpit?.shown && away < 2.6 ? 0 : THREE.MathUtils.clamp(this.particleLife[i] * 1.6, 0, away * 0.055);
      this._dummy.position.set(
        this.particlePositions[i * 3],
        this.particlePositions[i * 3 + 1],
        this.particlePositions[i * 3 + 2]
      );
      this._dummy.scale.setScalar(s);
      this._dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (anyUpdated) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updateRain(dt: number, speedMs: number): void {
    const wheels = this.playerModel?.wheels ?? [];
    let n = 0;
    for (const w of wheels) if (!w.isFront || Math.abs(speedMs) > 14) w.steerPivot.getWorldPosition(this.wheelSpots[n++]);
    const heading = this.getPlayerHeadingRad();
    const { position, fov } = this.camera;
    this.rain.update(dt, position, this.renderer.domElement.height, fov, this.atmosphere.darkness, this.wheelSpots.slice(0, n), { x: Math.sin(heading) * speedMs, z: Math.cos(heading) * speedMs });
  }
  private readonly wheelSpots = [0, 1, 2, 3].map(() => new THREE.Vector3());

  getCityContext(): { city: CityDefinition; geo: CityGeographyData; graph: RoadGraph } {
    return { city: this.currentCity, geo: this.currentGeo, graph: this.roadGraph };
  }

  getTrafficPositions(): { x: number; z: number }[] {
    return this.traffic.getTrafficPositions();
  }

  warpToActiveJobTargetForTest(): boolean {
    const job = this.jobs.activeJob;
    if (!job || !this.roadGraph) return false;
    if (job.state !== 'EN_ROUTE_PICKUP' && job.state !== 'EN_ROUTE_DROPOFF') {
      return false;
    }
    const isPickup = job.state === 'EN_ROUTE_PICKUP';
    const targetX = isPickup ? job.pickupX : job.dropoffX;
    const targetZ = isPickup ? job.pickupZ : job.dropoffZ;
    const headingRad = isPickup ? job.pickupHeadingRad : job.dropoffHeadingRad;
    this.physics.resetVehicleUpright(targetX, targetZ, headingRad);
    this.lastPlayerX = targetX;
    this.lastPlayerZ = targetZ;
    if (this.playerModel) {
      this.playerModel.root.position.set(targetX, 0.04, targetZ);
      this.playerModel.root.rotation.set(0, headingRad, 0);
    }
    const fwdX = Math.sin(headingRad);
    const fwdZ = Math.cos(headingRad);
    this.camPos.set(targetX - fwdX * 6.5, 2.75, targetZ - fwdZ * 6.5);
    this.camTarget.set(targetX + fwdX * 4.5, 1.15, targetZ + fwdZ * 4.5);
    this.camera?.position.copy(this.camPos);
    this.camera?.lookAt(this.camTarget);
    this.lastTelemetryMs = 0;
    return true;
  }

  getDebugInfo(): Record<string, unknown> {
    const p = this.playerModel?.root.position;
    const q = this.playerModel?.root.quaternion;
    return {
      gameState: this.gameState,
      cityId: this.currentCity?.id ?? null,
      vehicleId: this.saveData.selectedVehicleId,
      activeJobState: this.jobs.activeJob?.state ?? null,
      doorAngleRad: this.playerModel
        ? Math.round(this.playerModel.passengerDoorPivot.rotation.y * 1000) / 1000
        : 0,
      isSoftwareGl: this.isSoftwareGl,
      surfaceType: this.lastSurfaceType,
      driverPriority: this.saveData.driverPriority,
      cameraPos: this.camera
        ? [
            Math.round(this.camera.position.x * 100) / 100,
            Math.round(this.camera.position.y * 100) / 100,
            Math.round(this.camera.position.z * 100) / 100,
          ]
        : null,
      playerPos: p
        ? [
            Math.round(p.x * 100) / 100,
            Math.round(p.y * 100) / 100,
            Math.round(p.z * 100) / 100,
          ]
        : null,
      playerQuat: q
        ? [
            Math.round(q.x * 100) / 100,
            Math.round(q.y * 100) / 100,
            Math.round(q.z * 100) / 100,
            Math.round(q.w * 100) / 100,
          ]
        : null,
      fpsEstimate: Math.round(this.fpsEstimate),
    };
  }

  /** Compares the player's driving with the signs and signals of the street. */
  private watchRules(dt: number, x: number, z: number, heading: number, speedKmh: number, forwardMs: number): void {
    const place = roadPlace(this.roadGraph, this.traffic.signals, x, z, heading, 3 + Math.max(0, forwardMs) * 0.55);
    const miles = usesMiles(this.currentCity.id);
    if (place) place.limitKmh = signLimitKmh(place.limitKmh, miles);
    this.place = place;
    const [fx, fz] = [Math.sin(heading), Math.cos(heading)];
    const before = (px: number, pz: number, far: number, wide: number) => {
      const [dx, dz] = [px - x, pz - z];
      const ahead = dx * fx + dz * fz;
      return ahead > 0.5 && ahead < far && Math.abs(dx * fz - dz * fx) < wide;
    };
    const street = this.cityWorld?.isRoad;
    const walking = (far: number, wide: number) => Boolean(street) && this.pedestrians.getWalkers().some((w) => before(w.worldX, w.worldZ, far, wide) && street!(w.worldX, w.worldZ));
    // Somebody who steps out right in front of the car is nobody's fault
    this.personSeenSec = walking(28, 2.4) ? this.personSeenSec + dt : 0;
    const job = this.jobs.activeJob;
    const target = job && (job.state === 'EN_ROUTE_PICKUP' ? [job.pickupX, job.pickupZ] : [job.dropoffX, job.dropoffZ]);
    const event = this.rules.update({
      dt,
      speedKmh: forwardMs > 0 ? speedKmh : 0,
      place,
      onPavement: this.lastSurfaceType === 'shoulder',
      personAhead: this.personSeenSec > 1.4 && walking(6.5, 1.3),
      excused: this.sceneBusy || this.farewell !== null || this.emergency.sirens.some((s) => Math.hypot(s.x - x, s.z - z) < 40 && (s.x - x) * fx + (s.z - z) * fz < 0),
      hindered:
        this.trauma > 0.15 ||
        // Round something that stands in the lane, or drawing up to the kerb for a passenger
        this.traffic.getTrafficColliders().some((c) => c.speedMs < 1.5 && before(c.x, c.z, 24, 3.2)) ||
        Boolean(target && Math.hypot(target[0] - x, target[1] - z) < 16),
    });
    if (!event) return;
    const firstRide = this.saveData.totalRidesCompleted === 0;
    // In the first ride only a second red light costs money
    const gentle = this.settings.trafficRules === 'warn' || (firstRide && event.offence !== 'red');
    const kind = gentle ? 'warn' : firstRide && event.kind === 'police' ? 'fine' : event.kind;
    if (kind !== 'warn') this.jobs.recordOffence();
    this.callbacks.onRule(kind, event.offence, kind === 'fine' ? RULE_FINE : 0, !gentle);
    if (kind === 'police' && this.textures) {
      this.emergency.triggerAccidentResponse(
        { accidentX: x, accidentZ: z, pedestrianIndex: -1, playerX: x, playerZ: z, playerHeadingRad: heading, city: this.currentCity, textures: this.textures, isSoftwareGl: this.isSoftwareGl },
        this.getEmergencyCallbacks(),
        'rules'
      );
    }
  }

  /** Puts a stuck or overturned taxi back on the nearest lane. */
  returnToRoad(): void {
    this.rules.forgive();
    const pos = this.playerModel?.root.position;
    if (!pos) return;
    const heading = this.getPlayerHeadingRad();
    const lane = findNearestLanePose(this.roadGraph, pos.x, pos.z, heading, this.jobs.activeRouteNodeIds?.[0]);
    this.bodyMotion.reset();
    this.stance.reset();
    this.physics.resetVehicleUpright(lane?.x ?? pos.x, lane?.z ?? pos.z, lane?.headingRad ?? heading);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.gameState === 'title') {
      if (e.code === 'Enter' || e.code === 'Space') {
        const activeModal = document.querySelector('[data-modal-open="true"]');
        // A focused menu entry handles the key itself
        if (!activeModal && !document.activeElement?.closest('button, a')) {
          e.preventDefault();
          const startBtn = document.querySelector<HTMLElement>('[data-start="true"]');
          startBtn?.click();
        }
      }
      return;
    }

    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.gameState === 'playing' || this.gameState === 'paused') {
        e.preventDefault();
        this.callbacks.onPauseRequested();
      }
      return;
    }

    if (this.gameState !== 'playing') return;
    // A brief guard ignores a key still held at braking while keeping Skip responsive
    if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat && (this.sceneTime > 0.3 || this.emergency.justHit) && this.skipScene()) {
      e.preventDefault();
      return;
    }

    if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space'
    ) {
      e.preventDefault();
    }

    this.sound.unlock();
    this.keysHeld.add(e.code);

    if (e.code === this.settings.keyBindings.camera) {
      this.cycleCameraMode();
    } else if (e.code === this.settings.keyBindings.horn) {
      this.sound.playHorn();
    } else if (e.code === 'KeyR') {
      this.returnToRoad();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keysHeld.delete(e.code);
  };

  private onBlur = () => {
    this.setHorn(false);
    this.keysHeld.clear();
    this.touchInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.analogSteer = 0;
  };

  private onVisibilityChange = () => {
    if (document.hidden) {
      this.onBlur();
      // Behind another app nothing runs on: no ride, no engine sound
      if (this.gameState === 'playing') this.callbacks.onPauseRequested();
      this.sound.sleep();
    } else this.sound.wake();
  };

  private onResize = () => {
    const { width: w, height: h } = stageSize();
    if (w <= 0 || h <= 0 || !this.camera || !this.renderer) return;
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.baseFov = aspect < 1 ? Math.min(82, 62 + (1 - aspect) * 38) : 62;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.setSize(w, h);
    this.post?.resize(this.renderer);
    // A new size empties the picture, and the next frame may be left out by the frame limit
    if (!this.disposed && !this.contextLost && !this.cityLoading && this.gameState !== 'loading') this.drawScene();
  };

  private onOrientationChange = () => {
    this.onResize();
    window.setTimeout(this.onResize, 140);
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('pointermove', this.onLookMove);
    window.addEventListener('pointerup', this.onLookUp);
    window.addEventListener('pointercancel', this.onLookUp);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onOrientationChange);
    window.addEventListener('sawari:stage', this.onResize);
  }

  /** The page is going: its share of the graphics memory is free for the next one at once. */
  letGraphicsGo(): void {
    this.disposed = true;
    this.renderer?.setAnimationLoop(null);
    this.canvasEl.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  }

  dispose(): void {
    this.disposed = true;
    this.stopSoftwareGlLoop();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('pointermove', this.onLookMove);
    window.removeEventListener('pointerup', this.onLookUp);
    window.removeEventListener('pointercancel', this.onLookUp);
    this.dropCockpit();
    this.driver?.dispose();
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    window.removeEventListener('sawari:stage', this.onResize);

    this.traffic.dispose();
    this.pedestrians.dispose();
    this.emergency.dispose();
    this.cityWorld?.dispose();
    this.playerModel?.dispose();
    this.textures?.dispose();
    this.atmosphere?.dispose();
    this.showroom?.dispose();
    this.nightLights?.dispose();
    this.postWanted = false;
    this.post?.dispose();
    this.sound.dispose();
    this.renderer?.setAnimationLoop(null);
    this.renderer?.dispose();
  }
}
