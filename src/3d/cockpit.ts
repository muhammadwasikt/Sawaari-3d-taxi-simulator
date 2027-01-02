import { CabinThings, type CabinPlaces } from './cabinThings';
import * as THREE from 'three';
import { speedIn } from '../game/units';
import { CRACK_FROM, crackShows } from './vehicles/crack';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { DamageState, VehicleClass } from '../types';
import { mergeStaticMeshes } from './mergeStatic';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { settleFigures } from './humanBuilder';
import { look } from './look';
import { RearCamera } from './rearCamera';
import { bonnetAt, type VehicleModelInstance } from './vehicleBuilder';
import cabins from './vehicles/cabins.json';
import { WIPE_S, Wipers, type WiperPlan } from './wipers';

type Cabin = Omit<(typeof cabins)['police_sedan'], 'wipers'> & { wipers: WiperPlan };

/** What each class has in front of the driver. Shapes are invented; they only follow the kind of car. */
interface DashStyle {
  gauges: 'twin' | 'triple' | 'digital' | 'single';
  screen: { w: number; h: number; y: number; portrait?: boolean };
  /** Depth of the lip over the gauges, and how upright the front of the dashboard is. */
  hood: number;
  upright: number;
  vents: 'round' | 'slim' | 'tall';
  trim: number;
  soft: number;
  seat: number;
  roof: number;
  grabHandle?: boolean;
}

const STYLES: Record<string, DashStyle> = {
  hatchback: { gauges: 'twin', screen: { w: 0.25, h: 0.156, y: 0.05 }, hood: 0.1, upright: 0.1, vents: 'round', trim: 0x2d3135, soft: 0x23262a, seat: 0x33373d, roof: 0xa9a7a0 },
  sedan: { gauges: 'twin', screen: { w: 0.25, h: 0.156, y: 0.05 }, hood: 0.12, upright: 0.08, vents: 'tall', trim: 0x3f2a1a, soft: 0x2b2723, seat: 0x7a6a54, roof: 0xb9b3a4 },
  taxi_modern: { gauges: 'digital', screen: { w: 0.34, h: 0.2, y: 0.05 }, hood: 0.02, upright: 0.05, vents: 'slim', trim: 0x2f3236, soft: 0x1d1f22, seat: 0x26282c, roof: 0x3a3c40 },
  suv: { gauges: 'digital', screen: { w: 0.3, h: 0.156, y: 0.08 }, hood: 0.07, upright: 0.12, vents: 'slim', trim: 0x2c3034, soft: 0x202226, seat: 0x4b3527, roof: 0x9c9a94 },
  van: { gauges: 'twin', screen: { w: 0.25, h: 0.156, y: 0.05 }, hood: 0.08, upright: 0.2, vents: 'tall', trim: 0x34373b, soft: 0x303337, seat: 0x3a4048, roof: 0xb4b3ae },
  pickup: { gauges: 'twin', screen: { w: 0.25, h: 0.156, y: 0.05 }, hood: 0.1, upright: 0.18, vents: 'tall', trim: 0x2f3235, soft: 0x27292c, seat: 0x35373a, roof: 0xa5a39c, grabHandle: true },
  jeep_4x4: { gauges: 'twin', screen: { w: 0.25, h: 0.156, y: 0.05 }, hood: 0.07, upright: 0.24, vents: 'round', trim: 0x3b3529, soft: 0x24262a, seat: 0x40382c, roof: 0x9b988f, grabHandle: true },
  sport_coupe: { gauges: 'triple', screen: { w: 0.25, h: 0.156, y: 0.05 }, hood: 0.13, upright: 0.03, vents: 'round', trim: 0x4b1416, soft: 0x17181b, seat: 0x1c1d20, roof: 0x232427 },
  tuk_tuk: { gauges: 'single', screen: { w: 0, h: 0, y: 0 }, hood: 0.04, upright: 0.1, vents: 'round', trim: 0x141516, soft: 0x24262a, seat: 0x23262b, roof: 0x2c2a28 },
};

export interface CockpitState {
  dt: number;
  speedKmh: number;
  forwardMs: number;
  steerRad: number;
  revs: number;
  gear: string;
  fuelPercent: number;
  braking: boolean;
  handbrake: boolean;
  left: boolean;
  right: boolean;
  blink: boolean;
  lamps: boolean;
  raining: boolean;
  damage: DamageState;
  /** Text on the taxi meter, already in the city's money. */
  fare: string;
  hired: boolean;
  headMotion: boolean;
  /** Metres to the nearest obstacle on the way backwards. */
  behindM: number | null;
  /** Going backwards, or only just standing after that. */
  backing: boolean;
  /** The player turns the wheel by hand: its angle, clockwise in radians. */
  wheel: { angle: number; held: boolean } | null;
  horn: boolean;
}

/** How much the mirrors may cost: `lean` is for weak phones, with small pictures of what is near. */
export type MirrorLevel = 'live' | 'slow' | 'lean';
const MIRRORS: Record<MirrorLevel, { everyMs: number; inside: [number, number]; outside: [number, number]; farM: number; samples: number }> = {
  live: { everyMs: 0, inside: [512, 146], outside: [288, 192], farM: 220, samples: 4 },
  slow: { everyMs: 48, inside: [320, 92], outside: [176, 118], farM: 160, samples: 4 },
  lean: { everyMs: 98, inside: [224, 64], outside: [120, 80], farM: 70, samples: 0 },
};

const EYE_BACK = 0.17;
const RIM = 0.185;
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);
const _plane = new THREE.Plane();
/** Half the rickshaw's handlebar, and the horn button on it. */
const BAR = 0.26;
const BAR_HORN = { x: 0.165, z: 0.012 };

const canvasOf = (w: number, h: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas.getContext('2d')!;
};
const pictureOf = (ctx: CanvasRenderingContext2D) => {
  const tex = new THREE.CanvasTexture(ctx.canvas);
  // Drawn into again and again
  tex.userData.live = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
};
const FONT = "'Sawari Display', 'Arial Narrow', system-ui, sans-serif";

/**
 * The inside of the player's car as the driver sees it. Built only when the player
 * first chooses this view; the outside of the car is hidden except for its bonnet.
 */
export class Cockpit {
  readonly group = new THREE.Group();
  /** Seat of the driver's eyes, in the car's own axes. */
  readonly eye = new THREE.Vector3();
  /** Reaction of the head to braking, turning and bumps, in metres. */
  readonly head = new THREE.Vector3();
  private headSpeed = new THREE.Vector3();
  private lastForward = 0;

  private c: Cabin;
  private style: DashStyle;
  private isTuk: boolean;
  private disposables: { dispose(): void }[] = [];
  private wheel = new THREE.Group();
  /** Middle of the wheel, or the button beside the grip; it gives way when pressed. */
  private hub = new THREE.Group();
  private hubRest = 0;
  private byHand = false;
  private turned = 0;
  private press = 0;
  private hands: { hand: THREE.Object3D; grip: THREE.Group; arm: THREE.Group; elbow: THREE.Vector3; angle: number; wrist: THREE.Vector3 }[] = [];
  private needles: { mesh: THREE.Object3D; from: number; to: number; value: (s: CockpitState) => number; shown: number }[] = [];
  private panel!: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; key: string };
  private digits: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; key: string } | null = null;
  private meter!: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; key: string };
  private screen: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; age: number } | null = null;
  private lit: THREE.MeshBasicMaterial[] = [];
  private night: THREE.MeshStandardMaterial[] = [];
  private wipers: Wipers | null = null;
  private sideGlass: THREE.ShaderMaterial | null = null;
  private glass: THREE.ShaderMaterial | null = null;
  private crack: THREE.MeshBasicMaterial;
  private clip = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private outside: { mesh: THREE.Object3D; shown: boolean }[] = [];
  private bonnet: THREE.Material[] = [];
  private mirrors: { plane: THREE.Mesh; target: THREE.WebGLRenderTarget; camera: THREE.PerspectiveCamera; inside: boolean; at: THREE.Vector3; yaw: number; pitch: number }[] = [];
  private mirrorGroup = new THREE.Group();
  private mirrorTurn = 0;
  /** Parts of a low car that would stand before everything the inside mirror should show. */
  private overMirror = new THREE.Group();
  private mirrorMs = 0;
  /** Place of the screen in the dashboard; the rickshaw's is on its handlebar. */
  private screenAt = { at: new THREE.Vector3(), tilt: -0.3, width: 0.13 };
  private rear: RearCamera | null = null;
  private screenFace: THREE.Mesh | null = null;
  private bend: (front: number) => void = () => {};
  private frame = 0;
  private things: CabinThings | null = null;

  constructor(
    vehicleClass: VehicleClass,
    private model: VehicleModelInstance,
    /** 1 when the driver sits on the left, -1 on the right. */
    private side: 1 | -1,
    arms: GLTF,
    crackMap: THREE.Texture,
    private map: () => HTMLCanvasElement | null,
    private miles = false
  ) {
    this.c = (cabins as Record<string, Cabin>)[vehicleClass] ?? cabins.sedan;
    this.style = STYLES[vehicleClass] ?? STYLES.sedan;
    this.isTuk = vehicleClass === 'tuk_tuk';
    this.crack = this.keep(new THREE.MeshBasicMaterial({ map: crackMap, transparent: true, opacity: 0, depthWrite: false }));
    const { c } = this;
    this.eye.set(side * c.seatX, Math.min(c.seatY + 0.76, c.roof - 0.13), c.seats[0] - EYE_BACK - (this.isTuk ? 0.07 : 0));
    this.build(arms);
    this.underBonnet();
    model.chassisGroup.add(this.group);
    this.group.visible = false;
  }

  private keep<T extends { dispose(): void }>(thing: T): T {
    this.disposables.push(thing);
    return thing;
  }

  // ---- Building ----------------------------------------------------------------

  /** A point on the windscreen: u from the right pillar (-1) to the left (1), v from dashboard to roof. */
  private screenPoint(u: number, v: number, out = new THREE.Vector3()): THREE.Vector3 {
    const { c } = this;
    const bow = Math.abs(u) ** 3;
    return out.set(
      u * THREE.MathUtils.lerp(c.baseHalf * 0.93, c.roofHalf * 0.93, v),
      THREE.MathUtils.lerp(c.base + 0.02, c.roofFront - 0.035, v),
      THREE.MathUtils.lerp(c.cowl - 0.03 - bow * 0.3, c.header - bow * 0.1, v)
    );
  }

  private build(arms: GLTF): void {
    const { c, style, side } = this;
    const mat = (color: number, roughness: number, metalness = 0) => this.keep(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
    const M = {
      soft: mat(style.soft, 0.82),
      lower: mat(new THREE.Color(style.soft).multiplyScalar(0.72).getHex(), 0.88),
      // Dark and satin: a light strip across the dashboard shines like a lamp, by day as by night
      trim: mat(style.trim, 0.62),
      gloss: mat(0x08090a, this.isTuk ? 0.9 : 0.5),
      chrome: this.isTuk ? mat(0x2c2f32, 0.7) : mat(0x54585c, 0.5, 0.35),
      seat: mat(style.seat, 0.75),
      roof: mat(new THREE.Color(style.roof).multiplyScalar(0.55).getHex(), 0.95),
      leather: mat(0x141517, 0.55),
      rubber: mat(0x0c0c0d, 0.9),
    };
    // After dark the dials light up what is around them
    for (const m of [M.soft, M.lower, M.leather]) m.emissive.copy(m.color).lerp(new THREE.Color(0x8fa3b8), 0.12);
    this.night = [M.soft, M.lower, M.leather];
    const still = new THREE.Group();
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = still) => {
      const mesh = new THREE.Mesh(this.keep(geometry), material);
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const box = (w: number, h: number, d: number, r: number, m: THREE.Material, at: [number, number, number], turn: [number, number, number] = [0, 0, 0], parent?: THREE.Object3D) => {
      const mesh = add(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.02, h / 2.02, d / 2.02)), m, parent);
      mesh.position.set(...at);
      mesh.rotation.set(...turn);
      return mesh;
    };
    const tube = (points: THREE.Vector3[], r: number, m: THREE.Material, parent?: THREE.Object3D) =>
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), Math.max(6, points.length * 4), r, 8), m, parent);
    const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

    const seatZ = c.seats[0];
    const dx = side * c.seatX;
    const lip = seatZ + 0.6;
    const wheelAt = at(dx, c.wheelY - 0.01, seatZ + 0.37);

    // ---- Windscreen: pillars, header and what lies on the glass
    const line = (u: number, from = -0.05, to = 1) => [0, 0.33, 0.66, 1].map((t) => this.screenPoint(u, from + (to - from) * t));
    if (this.isTuk) {
      this.buildScreenFrame(add);
    } else {
      for (const u of [-1, 1]) {
        const pillar = tube(line(u, -0.12), 0.023, M.lower);
        pillar.scale.x = 1;
        tube(line(u * 0.965, -0.02), 0.012, M.rubber);
      }
      tube([-1, -0.5, 0, 0.5, 1].map((u) => this.screenPoint(u, 1).add(at(0, 0.012, -0.02))), 0.034, M.roof, c.roof < 1.425 ? this.overMirror : undefined);
    }
    const pane = this.keep(new THREE.PlaneGeometry(1, 1, 14, 6));
    const p = pane.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      this.screenPoint(-p.getX(i) * 1.96, p.getY(i) + 0.5, _v);
      p.setXYZ(i, _v.x, _v.y, _v.z - 0.012);
    }
    pane.computeVertexNormals();
    const crack = new THREE.Mesh(pane, this.crack);
    crack.renderOrder = 3;
    this.crack.side = THREE.DoubleSide;
    this.glass = this.keep(rainOnGlass());
    const rain = new THREE.Mesh(pane, this.glass);
    rain.renderOrder = 2;
    this.group.add(crack, rain);
    // Side windows: drops that run down and, the faster one drives, backwards
    if (!this.isTuk) {
      this.sideGlass = this.keep(rainOnSide());
      for (const s of [1, -1]) {
        const [z0, z1, y0, y1] = [c.cowl - 0.2, c.pillar, c.base + 0.01, c.roofFront - 0.05];
        const slope = (c.header - c.cowl) * 0.92;
        const g = this.keep(new THREE.BufferGeometry());
        g.setAttribute('position', new THREE.Float32BufferAttribute([s * c.baseHalf * 0.975, y0, z0, s * c.baseHalf * 0.985, y0, z1, s * c.roofHalf * 0.99, y1, Math.max(z1 + 0.05, z0 + slope), s * c.roofHalf, y1, z1], 3));
        const [wide, high] = [z0 - z1, y1 - y0];
        g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, wide, 0, Math.min(wide - 0.05, -slope), high, wide, high], 2));
        g.setIndex([0, 1, 2, 1, 3, 2]);
        const pane = new THREE.Mesh(g, this.sideGlass);
        pane.renderOrder = 2;
        this.group.add(pane);
      }
    }
    const plan = c.wipers;
    for (const [k, b] of plan.blades.entries()) {
      const wide = b.slide ? { slide: b.slide } : null;
      this.glass.uniforms.uBlade.value[k].set(b.x, b.y, b.long, wide ? wide.slide : 0);
      if (!wide) this.glass.uniforms.uTurn.value[k].set(b.from!, b.to!);
    }
    this.glass.uniforms.uBlades.value = plan.blades.length;
    this.glass.uniforms.uSize.value.set(plan.low, plan.top, plan.high, side);
    this.wipers = new Wipers(plan, side as 1 | -1, (u, v, out) => this.screenPoint(u, v, out), new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.9, side: THREE.DoubleSide }));
    this.group.add(this.wipers.group);

    // ---- Dashboard
    if (this.isTuk) this.buildHandlebar(M, tube, box, at, wheelAt);
    else {
      const top = c.base + 0.035;
      const face = style.upright;
      const profile = [
        [c.cowl + 0.0, top - 0.02], [c.cowl - 0.08, top + 0.005], [lip + 0.16, top + 0.022], [lip + 0.05, top + 0.016], [lip + 0.012, top], [lip, top - 0.03],
        [lip + 0.02, top - 0.07], [lip + 0.05 - face * 0.2, top - 0.2], [lip + 0.03 - face * 0.4, top - 0.3], [lip + 0.12, top - 0.42], [lip + 0.3, top - 0.55], [c.cowl, top - 0.56],
      ];
      const shape = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)));
      const half = c.baseHalf * 0.985;
      const dash = new THREE.ExtrudeGeometry(shape, { depth: half * 2, steps: 24, bevelEnabled: false, curveSegments: 4 });
      dash.rotateY(-Math.PI / 2).translate(half, 0, 0);
      const d = dash.getAttribute('position');
      for (let i = 0; i < d.count; i++) {
        // The corners follow the curve of the windscreen, and the passenger's side steps back a little
        const u = d.getX(i) / half;
        const limit = this.screenPoint(u, 0, _v).z + 0.015;
        const calm = THREE.MathUtils.smoothstep(-u * side, -0.05, 0.35) * 0.05;
        d.setZ(i, Math.min(limit, d.getZ(i) + (d.getZ(i) < lip + 0.14 ? calm : 0)));
      }
      dash.computeVertexNormals();
      add(dash, M.soft);
      // Trim strip and the seam above it
      box(half * 1.94, 0.028, 0.014, 0.006, M.trim, [0, top - 0.115, lip + 0.022 - face * 0.08], [-0.15, 0, 0]);
      // Lower panels, glovebox and its handle
      box(0.46, 0.2, 0.03, 0.02, M.lower, [-side * half * 0.55, top - 0.25, lip + 0.045], [0.1, 0, 0]);
      box(0.12, 0.016, 0.02, 0.006, M.trim, [-side * half * 0.55, top - 0.17, lip + 0.026]);
      if (style.grabHandle) tube([at(-side * (half - 0.45), top - 0.03, lip + 0.02), at(-side * (half - 0.42), top + 0.0, lip - 0.035), at(-side * (half - 0.16), top + 0.0, lip - 0.03), at(-side * (half - 0.12), top - 0.03, lip + 0.03)], 0.013, M.leather);

      // Air vents
      const vent = (x: number, y: number) => {
        const z = lip + 0.02;
        if (style.vents === 'round') {
          const ring = add(new THREE.TorusGeometry(0.042, 0.007, 8, 28), M.trim);
          ring.position.set(x, y, z - 0.004);
          const dark = add(new THREE.CylinderGeometry(0.04, 0.036, 0.02, 24).rotateX(Math.PI / 2), M.gloss);
          dark.position.set(x, y, z + 0.006);
          for (const k of [-1, 0, 1]) box(0.07 - Math.abs(k) * 0.016, 0.004, 0.012, 0.002, M.lower, [x, y + k * 0.018, z - 0.004], [0.4, 0, 0]);
        } else {
          const [w, h, n] = style.vents === 'slim' ? [0.2, 0.034, 2] : [0.115, 0.075, 4];
          box(w + 0.014, h + 0.014, 0.012, 0.01, M.trim, [x, y, z + 0.004]);
          box(w, h, 0.016, 0.006, M.gloss, [x, y, z]);
          for (let k = 0; k < n; k++) box(w * 0.94, 0.004, 0.012, 0.002, M.lower, [x, y + (k - (n - 1) / 2) * (h / n), z - 0.009], [0.4, 0, 0]);
        }
      };
      const ventY = top - 0.062;
      vent(half * 0.9, ventY);
      vent(-half * 0.9, ventY);
      if (style.vents === 'slim') vent(-side * half * 0.42, ventY);
      else for (const k of [-1, 1]) vent(k * 0.075, ventY - 0.005);

      // Centre console and its controls
      box(0.27, 0.36, 0.1, 0.03, M.lower, [0, top - 0.31, lip + 0.05], [-0.18, 0, 0]);
      box(0.24, 0.1, 0.02, 0.01, M.gloss, [0, top - 0.24, lip + 0.0], [-0.18, 0, 0]);
      for (const k of [-1, 0, 1]) {
        const knob = add(new THREE.CylinderGeometry(0.019, 0.021, 0.024, 20).rotateX(Math.PI / 2 - 0.18), M.chrome);
        knob.position.set(k * 0.07, top - 0.245, lip - 0.012);
      }
      box(0.25, 0.2, 0.75, 0.05, M.lower, [0, c.seatY - 0.0, seatZ + 0.2]);
      box(0.05, 0.05, 0.05, 0.02, M.leather, [0, c.seatY + 0.24, seatZ + 0.34]);
      const lever = add(new THREE.CylinderGeometry(0.008, 0.01, 0.14, 10), M.chrome);
      lever.position.set(0, c.seatY + 0.17, seatZ + 0.35);

      this.buildScreen(M, box, add, top, lip);
      this.buildGauges(M, box, add, at(dx, top, lip), wheelAt);
      this.buildDoors(M, box, tube, at);
    }
    this.buildMeter(M, box, this.isTuk ? at(-side * 0.0 - 0.2, c.base + 0.09, c.cowl - 0.2) : at(-side * 0.02, c.base + 0.035 + style.screen.y + style.screen.h * 0.64 + 0.05, lip + 0.07));
    this.buildSeats(M, box);
    if (!this.isTuk) this.buildWheel(M, box, wheelAt);
    this.buildArms(arms, wheelAt);
    this.buildMirrors(M, box, tube, at);
    if (this.isTuk) this.screenAt.at.set(0.0, wheelAt.y + 0.1, wheelAt.z + 0.02);
    this.buildRear();
    this.things = this.keep(new CabinThings(this.placesOf(this.mirrors.find((m) => m.inside)!.at, side, lip)));
    this.group.add(this.things.group);

    for (const geometry of mergeStaticMeshes(still)) this.keep(geometry);
    if (look.plainest) {
      const planes = new Set<THREE.Object3D>([this.hub, ...this.mirrors.map((m) => m.plane)]);
      for (const part of [still, this.mirrorGroup, this.overMirror, this.wheel]) this.joinSolid(part, planes);
    }
    this.group.add(still, this.mirrorGroup, this.overMirror);
    this.group.traverse((o) => {
      o.castShadow = false;
    });
  }

  /** What the driver has brought along, and where it hangs, lies and stands. */
  private placesOf(mirror: THREE.Vector3, side: number, lip: number): CabinPlaces {
    const { c, eye } = this;
    const far = mirror.z - eye.z;
    // The mirror hangs right of the road ahead, whichever side the driver sits on; the charm hangs at its far end
    const hook = mirror.clone().add(new THREE.Vector3(-0.13 * far, -0.055 * far, 0.012));
    if (!this.isTuk) return { hook, eye, licence: new THREE.Vector3(-side * c.baseHalf * 0.5, c.base + 0.092, lip + 0.1), rickshaw: null };
    return {
      hook, eye,
      // The meter stands on the right
      licence: new THREE.Vector3(0.27, c.base + 0.075, c.cowl - 0.17),
      rickshaw: {
        header: Array.from({ length: 17 }, (_, i) => this.screenPoint((i / 8 - 1) * 0.93, 0.985)),
        shelf: { at: new THREE.Vector3(0, c.base + 0.035, c.cowl - 0.16), w: c.baseHalf * 1.4, d: 0.14 },
        panel: { at: new THREE.Vector3(0, c.base - 0.19, c.cowl - 0.166), w: c.baseHalf * 1.66, h: 0.42, lean: 0.2 },
      },
    };
  }

  private buildScreen(M: Materials, box: BoxMaker, add: Adder, top: number, lip: number): void {
    const { w, h, y } = this.style.screen;
    const z = lip - 0.012;
    const cy = top + y + (y > 0.02 ? h * 0.12 : -h * 0.62);
    const tilt = -0.14;
    box(w + 0.018, h + 0.018, 0.016, 0.01, M.gloss, [0, cy, z + 0.01], [tilt, 0, 0]);
    const ctx = canvasOf(384, Math.round((384 * h) / w));
    const tex = this.keep(pictureOf(ctx));
    const mesh = add(new THREE.PlaneGeometry(w, h).rotateY(Math.PI), this.keep(new THREE.MeshBasicMaterial({ map: tex })), this.group);
    mesh.position.set(0, cy, z - 0.0005);
    this.screenFace = mesh;
    mesh.rotation.x = tilt;
    this.lit.push(mesh.material as THREE.MeshBasicMaterial);
    this.screen = { ctx, tex, age: 1 };
    this.screenAt = { at: new THREE.Vector3(0, cy, z - 0.012), tilt, width: w };
  }

  private buildGauges(M: Materials, box: BoxMaker, add: Adder, base: THREE.Vector3, wheelAt: THREE.Vector3): void {
    const { style } = this;
    const digital = style.gauges === 'digital';
    const w = digital ? 0.27 : 0.33;
    const h = digital ? 0.105 : 0.135;
    // The driver reads the gauges through the upper half of the wheel: below the rim, above the hub
    const z = base.z - 0.015;
    const rim = _v.set(0, RIM - 0.02, 0).applyAxisAngle(_x, WHEEL_TILT).add(wheelAt);
    const sight = (rim.y - this.eye.y) / (rim.z - this.eye.z);
    const cy = this.eye.y + sight * (z - this.eye.z) - h / 2;
    const tilt = Math.atan2(cy - this.eye.y, z - this.eye.z) * 0.8;
    const face = new THREE.Group();
    face.position.set(base.x, cy, z);
    face.rotation.x = tilt;
    this.group.add(face);
    box(w + 0.03, h + 0.03, 0.05, 0.02, M.gloss, [0, 0, 0.03], [0, 0, 0], face);
    if (!digital) {
      // Arched lip that keeps the sun off the glass
      const arch = new THREE.Shape();
      const hw = w / 2 + 0.03;
      arch.moveTo(-hw, -h / 2);
      arch.lineTo(-hw, h * 0.18);
      arch.bezierCurveTo(-hw, h * 0.86, hw, h * 0.86, hw, h * 0.18);
      arch.lineTo(hw, -h / 2);
      arch.lineTo(hw - 0.02, -h / 2);
      arch.lineTo(hw - 0.02, h * 0.14);
      arch.bezierCurveTo(hw - 0.02, h * 0.78, -hw + 0.02, h * 0.78, -hw + 0.02, h * 0.14);
      arch.lineTo(-hw + 0.02, -h / 2);
      const hood = add(new THREE.ExtrudeGeometry(arch, { depth: 0.06 + style.hood * 0.6, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2, curveSegments: 14 }), M.soft, face);
      hood.position.z = -0.028;
    }
    const ctx = canvasOf(768, Math.round((768 * h) / w));
    const tex = this.keep(pictureOf(ctx));
    this.panel = { ctx, tex, key: '' };
    const plate = add(new THREE.PlaneGeometry(w, h).rotateY(Math.PI), this.keep(new THREE.MeshBasicMaterial({ map: tex })), face);
    this.lit.push(plate.material as THREE.MeshBasicMaterial);

    const red = this.keep(new THREE.MeshBasicMaterial({ color: digital ? 0xffb21a : 0xff4a2e }));
    this.lit.push(red);
    const needle = (x: number, y: number, length: number, value: (s: CockpitState) => number, from = -2.25, to = 2.25) => {
      const pivot = new THREE.Group();
      // Seen by the driver, the panel's x runs to the left
      pivot.position.set(-x, y, -0.004);
      const tip = add(new THREE.PlaneGeometry(0.0034, length).translate(0, length * 0.42, 0).rotateY(Math.PI), red, pivot);
      tip.position.z = -0.001;
      add(new THREE.CircleGeometry(length * 0.16, 16).rotateY(Math.PI), M.gloss, pivot).position.z = -0.002;
      face.add(pivot);
      this.needles.push({ mesh: pivot, from, to, value, shown: 0 });
    };
    const speed = (s: CockpitState) => (this.miles ? speedIn(s.speedKmh, true) / 120 : s.speedKmh / 200);
    if (style.gauges === 'twin') {
      needle(-w * 0.27, 0, h * 0.4, speed);
      needle(w * 0.27, 0, h * 0.4, (s) => s.revs);
      needle(0, -h * 0.2, h * 0.17, (s) => s.fuelPercent / 100, -1, 1);
    } else if (style.gauges === 'triple') {
      needle(0, 0, h * 0.44, (s) => s.revs);
      needle(-w * 0.34, -h * 0.03, h * 0.32, speed);
      needle(w * 0.34, -h * 0.03, h * 0.32, (s) => s.fuelPercent / 100, -1.6, 1.6);
    }
    if (style.gauges !== 'twin') {
      const dctx = canvasOf(160, 80);
      const dtex = this.keep(pictureOf(dctx));
      this.digits = { ctx: dctx, tex: dtex, key: '' };
      const size = digital ? 0.1 : 0.05;
      const show = add(new THREE.PlaneGeometry(size, size / 2).rotateY(Math.PI), this.keep(new THREE.MeshBasicMaterial({ map: dtex, transparent: true })), face);
      show.position.set(0, digital ? 0.012 : -h * 0.26, -0.003);
      this.lit.push(show.material as THREE.MeshBasicMaterial);
    }
  }

  private buildMeter(M: Materials, box: BoxMaker, at: THREE.Vector3): void {
    const g = new THREE.Group();
    g.position.copy(at);
    // Turned a little towards the driver
    g.rotation.set(-0.12, Math.atan2(at.x - this.eye.x, at.z - this.eye.z), 0);
    this.group.add(g);
    box(0.135, 0.062, 0.05, 0.012, M.gloss, [0, 0, 0.026], [0, 0, 0], g);
    box(0.05, 0.03, 0.04, 0.006, M.lower, [0, -0.042, 0.03], [0, 0, 0], g);
    const ctx = canvasOf(256, 104);
    const tex = this.keep(pictureOf(ctx));
    this.meter = { ctx, tex, key: '' };
    const mesh = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(0.118, 0.048).rotateY(Math.PI)), this.keep(new THREE.MeshBasicMaterial({ map: tex })));
    g.add(mesh);
    this.lit.push(mesh.material as THREE.MeshBasicMaterial);
  }

  private buildDoors(M: Materials, box: BoxMaker, tube: TubeMaker, at: PointMaker): void {
    const { c } = this;
    // A low roof and its visors would fill the inside mirror; there they are left out
    const over = c.roof < 1.425 ? this.overMirror : undefined;
    const rear = c.rearHeader;
    const foot = this.screenPoint(1, 0).z;
    const head = this.screenPoint(1, 1);
    for (const s of [-1, 1]) {
      const x = s * c.baseHalf * 0.95;
      const rx = s * c.roofHalf * 0.95;
      const length = foot + 0.05 - rear;
      const mid = (foot + 0.05 + rear) / 2;
      // Door tops with a soft shoulder, the panel below and an armrest
      box(0.075, 0.05, length, 0.022, M.soft, [x, c.base + 0.0, mid]);
      box(0.03, 0.46, length, 0.012, M.lower, [x + s * 0.012, c.base - 0.24, mid]);
      box(0.09, 0.05, 0.5, 0.022, M.soft, [x - s * 0.03, c.base - 0.22, c.pillar + 0.34]);
      box(0.012, 0.03, 0.3, 0.005, M.trim, [x - s * 0.018, c.base - 0.1, c.pillar + 0.42]);
      box(0.014, 0.022, 0.09, 0.006, M.chrome, [x - s * 0.026, c.base - 0.055, foot - 0.32]);
      // Roof rail, middle pillar with its belt, rear pillar
      tube([head.clone().setX(rx), at(rx, c.roof - 0.045, c.header - 0.35), at(rx, c.roof - 0.05, (c.header + rear) / 2), at(rx, c.roof - 0.075, rear)], 0.03, M.roof);
      tube([at(x, c.base - 0.05, c.pillar), at((x + rx) / 2 + s * 0.01, (c.base + c.roof) / 2, c.pillar - 0.01), at(rx, c.roof - 0.04, c.pillar - 0.02)], 0.042, M.roof);
      tube([at(x * 0.97, c.base - 0.02, c.pillar + 0.05), at((x + rx) / 2 - s * 0.03, (c.base + c.roof) / 2, c.pillar + 0.04), at(rx * 0.95, c.roof - 0.12, c.pillar + 0.03)], 0.012, M.leather);
      tube([at(x * 0.96, c.base - 0.02, c.rearBase + 0.06), at((x + rx) / 2, (c.base + c.roof) / 2 + 0.03, (c.rearBase + rear) / 2), at(rx, c.roof - 0.06, rear)], 0.06, M.roof);
      // Grab handle above the door
      tube([at(rx * 0.95, c.roof - 0.085, c.header - 0.35), at(rx * 0.9, c.roof - 0.12, c.header - 0.39), at(rx * 0.9, c.roof - 0.12, c.header - 0.53), at(rx * 0.95, c.roof - 0.085, c.header - 0.57)], 0.009, M.lower);
      // Sun visor
      box(c.roofHalf * 0.72, 0.014, 0.15, 0.006, M.roof, [s * c.roofHalf * 0.44, c.roofFront - 0.052, c.header - 0.1], [0.12, 0, 0], over);
    }
    const span = c.header - rear;
    box(c.roofHalf * 1.96, 0.03, span + 0.04, 0.012, M.roof, [0, c.roof - 0.018, (c.header + rear) / 2], [Math.atan2(c.roof - c.roofFront, span) * 0.5, 0, 0], over);
    box(0.13, 0.02, 0.09, 0.008, M.lower, [0, c.roof - 0.04, c.header - 0.2], [0, 0, 0], over);
    // Rear window frame and shelf
    tube([at(-c.roofHalf * 0.95, c.roof - 0.07, rear), at(0, c.roof - 0.045, rear - 0.02), at(c.roofHalf * 0.95, c.roof - 0.07, rear)], 0.035, M.roof, over);
    box(c.baseHalf * 1.86, 0.05, 0.32, 0.02, M.soft, [0, c.base - 0.02, c.rearBase + 0.12]);
  }

  private buildSeats(M: Materials, box: BoxMaker): void {
    const { c } = this;
    const [front, ...rest] = c.seats;
    const seat = (x: number, z: number, w: number) => {
      box(w, 0.15, 0.52, 0.06, M.seat, [x, c.seatY, z + 0.04], [-0.12, 0, 0]);
      box(w, 0.62, 0.14, 0.06, M.seat, [x, c.seatY + 0.33, z - 0.26], [-0.24, 0, 0]);
    };
    const rest0 = (x: number, z: number, parent?: THREE.Object3D) => box(0.25, 0.16, 0.1, 0.045, M.seat, [x, c.seatY + 0.73, z - 0.38], [-0.2, 0, 0], parent);
    if (this.isTuk) {
      box(0.46, 0.12, 0.38, 0.05, M.seat, [0, c.seatY + 0.08, front + 0.02]);
      box(1.13, 0.12, 0.44, 0.05, M.seat, [0, c.seatY + 0.08, rest[0] + 0.02]);
      for (let i = 0; i < 10; i++) box(0.108, 0.42, 0.09, 0.035, M.seat, [(i - 4.5) * 0.113, c.seatY + 0.36, rest[0] - 0.26], [-0.16, 0, 0]);
      return;
    }
    for (const s of [-1, 1]) {
      seat(s * c.seatX, front, 0.5);
      rest0(s * c.seatX, front);
    }
    for (const z of rest) {
      seat(0, z, c.baseHalf * 1.55);
      for (const s of [-1, 1]) rest0(s * c.seatX, z, c.roof < 1.425 ? this.overMirror : undefined);
    }
  }

  /** For the plainest step: everything of one plain colour that moves together is one mesh, with its colours in the points. */
  private joinSolid(root: THREE.Object3D, except: ReadonlySet<THREE.Object3D>): void {
    const found: THREE.Mesh[] = [];
    const visit = (o: THREE.Object3D): void => {
      if (except.has(o)) return;
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if ((o as THREE.Mesh).isMesh && m?.isMeshStandardMaterial && !m.map && !m.transparent && !m.vertexColors && m.side === THREE.FrontSide) found.push(o as THREE.Mesh);
      o.children.forEach(visit);
    };
    root.children.forEach(visit);
    if (found.length < 2) return;
    root.updateWorldMatrix(true, true);
    const back = root.matrixWorld.clone().invert();
    const shapes = found.map((mesh) => {
      const m = mesh.material as THREE.MeshStandardMaterial;
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      g.applyMatrix4(_m.copy(back).multiply(mesh.matrixWorld));
      const n = g.getAttribute('position').count;
      const glows = this.night.includes(m) ? 1 : 0;
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => m.color.toArray()[i % 3]), 3));
      g.setAttribute('glows', new THREE.BufferAttribute(new Float32Array(n).fill(glows), 1));
      return g;
    });
    const joined = this.keep(mergeGeometries(shapes)!);
    shapes.forEach((g) => g.dispose());
    if (!this.solid) {
      this.solid = this.keep(new THREE.MeshStandardMaterial({ name: 'cabin', vertexColors: true, roughness: 0.8 }));
      this.solid.onBeforeCompile = (shader) => {
        shader.uniforms.night = this.nightGlow;
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float glows;\nvarying float vGlows;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlows = glows;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float night;\nvarying float vGlows;')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = mix(vColor.rgb, vec3(0.275, 0.366, 0.479), 0.12) * night * vGlows;');
      };
      this.solid.customProgramCacheKey = () => 'cabin';
    }
    for (const mesh of found) mesh.removeFromParent();
    root.add(new THREE.Mesh(joined, this.solid));
  }
  private solid: THREE.MeshStandardMaterial | null = null;
  private readonly nightGlow = { value: 0 };

  private buildWheel(M: Materials, box: BoxMaker, wheelAt: THREE.Vector3): void {
    const holder = new THREE.Group();
    holder.position.copy(wheelAt);
    holder.rotation.x = WHEEL_TILT;
    const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = this.wheel) => {
      const mesh = new THREE.Mesh(this.keep(g), m);
      parent.add(mesh);
      return mesh;
    };
    add(new THREE.TorusGeometry(RIM, 0.0155, 14, 56), M.leather);
    // Airbag cover, a little fuller at the bottom, and three spokes that run into it
    box(0.13, 0.085, 0.03, 0.015, M.leather, [0, -0.004, 0], [0, 0, 0], this.wheel);
    box(0.15, 0.105, 0.03, 0.015, M.leather, [0, -0.004, -0.016], [0, 0, 0], this.hub);
    this.hub.add(this.hornMark(0.05, 0, 0.0, -0.0325));
    for (const s of [-1, 1]) {
      box(0.12, 0.036, 0.022, 0.01, M.leather, [s * 0.115, 0.008, 0], [0, 0, 0], this.wheel);
      box(0.05, 0.024, 0.01, 0.005, M.gloss, [s * 0.1, 0.01, -0.012], [0, 0, 0], this.wheel);
      for (const k of [-1, 1]) box(0.012, 0.008, 0.006, 0.002, M.trim, [s * 0.1 + k * 0.012, 0.01, -0.018], [0, 0, 0], this.wheel);
      box(0.03, 0.09, 0.018, 0.008, M.trim, [s * 0.036, -0.1, 0.002], [0, 0, s * 0.18], this.wheel);
    }
    for (const g of mergeStaticMeshes(this.wheel)) this.keep(g);
    this.wheel.add(this.hub);
    holder.add(this.wheel);
    // Column with the indicator and wiper stalks
    box(0.1, 0.1, 0.22, 0.03, M.lower, [0, -0.012, 0.13], [0, 0, 0], holder);
    for (const s of [-1, 1]) box(0.13, 0.013, 0.013, 0.006, M.lower, [s * 0.125, 0.022, 0.065], [0, 0, s * 0.18], holder);
    this.group.add(holder);
  }

  /** A small white horn, printed on what sounds it. */
  private hornMark(size: number, x: number, y: number, z: number): THREE.Mesh {
    const ctx = canvasOf(96, 96);
    ctx.strokeStyle = ctx.fillStyle = '#dfe3e6';
    ctx.lineWidth = 7;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(18, 40);
    ctx.lineTo(18, 56);
    ctx.lineTo(34, 56);
    ctx.lineTo(56, 72);
    ctx.lineTo(56, 24);
    ctx.lineTo(34, 40);
    ctx.closePath();
    ctx.fill();
    for (const r of [15, 28]) {
      ctx.beginPath();
      ctx.arc(56, 48, r, -0.7, 0.7);
      ctx.stroke();
    }
    const material = this.keep(new THREE.MeshBasicMaterial({ map: this.keep(pictureOf(ctx)), transparent: true, opacity: 0.8, depthWrite: false }));
    // Seen from the driver's side
    const mesh = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(size, size).rotateY(Math.PI)), material);
    mesh.position.set(x, y, z);
    mesh.name = 'horn_mark';
    return mesh;
  }

  /**
   * Where a line of sight meets the wheel, in radii of the rim; x points right for the
   * driver and y down.
   */
  wheelPoint(ray: THREE.Ray): { x: number; y: number } | null {
    const holder = this.wheel.parent!;
    holder.updateWorldMatrix(true, false);
    const normal = _v.set(0, 0, 1).transformDirection(holder.matrixWorld);
    _plane.setFromNormalAndCoplanarPoint(normal, _w.setFromMatrixPosition(holder.matrixWorld));
    const hit = ray.intersectPlane(_plane, _w);
    if (!hit) return null;
    holder.worldToLocal(hit);
    return { x: -hit.x / RIM, y: -hit.y / RIM };
  }

  /**
   * The rickshaw's bar lies almost along the line of sight, so a finger on it is measured
   * on the picture itself: middle, half length and horn button, from 0 to 1 of its width
   * and height.
   */
  barOnScreen(camera: THREE.Camera): { x: number; y: number; half: number; horn: { x: number; y: number } } | null {
    if (!this.isTuk || !this.shown) return null;
    const holder = this.wheel.parent!;
    holder.updateWorldMatrix(true, true);
    const spot = (v: THREE.Vector3) => ({ x: 0.5 + v.project(camera).x / 2, y: 0.5 - v.y / 2 });
    const middle = spot(holder.localToWorld(_v.set(0, 0, 0)));
    const end = spot(holder.localToWorld(_v.set(-BAR, 0, 0)));
    return { ...middle, half: end.x - middle.x, horn: spot(this.hub.getWorldPosition(_v)) };
  }

  /** What is there to touch: the horn, or the rim to steer with. */
  partAt(p: { x: number; y: number }): 'horn' | 'rim' {
    return Math.hypot(p.x, p.y * 1.25) < 0.47 ? 'horn' : 'rim';
  }

  /** Full lock of the bar; the wheel's own depends on the sensitivity. */
  get barLock(): number | null {
    return this.isTuk ? 0.62 : null;
  }

  /** The part of the picture that the wheel fills, from 0 to 1, or null when it is out of sight. */
  wheelOnScreen(camera: THREE.Camera): { left: number; top: number; right: number; bottom: number } | null {
    if (!this.shown) return null;
    const holder = this.wheel.parent!;
    holder.updateWorldMatrix(true, false);
    const bar = this.barOnScreen(camera);
    if (bar) {
      const tall = bar.half * (camera as THREE.PerspectiveCamera).aspect;
      return bar.half < 0.05 ? null : { left: bar.x - bar.half * 1.35, right: bar.x + bar.half * 1.35, top: bar.y - tall * 0.6, bottom: bar.y + tall * 0.6 };
    }
    const box = { left: 2, top: 2, right: -2, bottom: -2 };
    const reach = RIM * 1.17;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      _v.set(Math.cos(a) * reach, Math.sin(a) * reach, 0).applyMatrix4(holder.matrixWorld);
      if (_w.copy(_v).applyMatrix4(camera.matrixWorldInverse).z > -0.05) return null;
      _v.project(camera);
      box.left = Math.min(box.left, 0.5 + _v.x / 2);
      box.right = Math.max(box.right, 0.5 + _v.x / 2);
      box.top = Math.min(box.top, 0.5 - _v.y / 2);
      box.bottom = Math.max(box.bottom, 0.5 - _v.y / 2);
    }
    return box.right < 0.02 || box.left > 0.98 || box.top > 0.98 ? null : box;
  }

  /** The player's own hands do the steering, so the driver's leave the wheel. */
  setByHand(byHand: boolean): void {
    if (this.byHand === byHand) return;
    this.byHand = byHand;
    for (const h of this.hands) h.grip.visible = h.arm.visible = !byHand;
    // A little nearer and higher, where a thumb can reach it
    const holder = this.wheel.parent!;
    holder.userData.rest ??= holder.position.clone();
    holder.position.copy(holder.userData.rest as THREE.Vector3);
    if (byHand) holder.position.add(_v.set(0, this.isTuk ? 0.05 : 0.085, this.isTuk ? -0.05 : -0.055));
  }

  /** The rickshaw steers with a bar; its one dial sits in the middle. */
  private buildHandlebar(M: Materials, tube: TubeMaker, box: BoxMaker, at: PointMaker, wheelAt: THREE.Vector3): void {
    const { c } = this;
    const holder = new THREE.Group();
    // A little higher than on the model, where hands and dial are both in sight
    holder.position.copy(wheelAt).add(at(0, 0.05, 0.09));
    holder.rotation.x = 0.55;
    this.wheel.position.set(0, 0, 0);
    tube([at(-0.3, 0.0, -0.05), at(-0.17, 0.02, 0), at(0, 0.0, 0.03), at(0.17, 0.02, 0), at(0.3, 0.0, -0.05)], 0.013, M.chrome, this.wheel);
    for (const s of [-1, 1]) {
      const grip = new THREE.Mesh(this.keep(new THREE.CapsuleGeometry(0.018, 0.1, 4, 14).rotateZ(Math.PI / 2)), M.rubber);
      grip.position.set(s * 0.255, 0.006, -0.034);
      grip.rotation.y = s * 0.36;
      this.wheel.add(grip);
    }
    box(0.09, 0.06, 0.1, 0.02, M.lower, [0, -0.01, 0.05], [0, 0, 0], this.wheel);
    // Horn button on a clamp beside the left grip
    box(0.05, 0.034, 0.045, 0.01, M.lower, [BAR_HORN.x, 0.016, BAR_HORN.z], [0, 0, 0], this.wheel);
    const button = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(0.017, 0.017, 0.012, 20)), M.trim);
    this.hub.add(button);
    const mark = this.hornMark(0.026, 0, 0, 0);
    mark.rotation.set(Math.PI / 2, 0, 0);
    mark.position.y = 0.0066;
    this.hub.add(mark);
    this.hub.position.set(BAR_HORN.x, 0.05, BAR_HORN.z);
    // Turned towards the driver's eyes
    this.hub.rotation.x = -0.75;
    this.hub.scale.setScalar(1.35);
    this.hubRest = 0.05;
    this.wheel.add(this.hub);
    holder.add(this.wheel);
    this.group.add(holder);
    // Black panel under the windscreen, and the closed sides of the front
    for (const s of [-1, 1]) box(0.02, 0.76, 0.24, 0.01, M.trim, [s * 0.605, 0.62, 0.88]);
    box(c.baseHalf * 1.7, 0.42, 0.05, 0.03, M.trim, [0, c.base - 0.19, c.cowl - 0.14], [-0.2, 0, 0]);
    box(c.baseHalf * 1.4, 0.03, 0.14, 0.012, M.soft, [0, c.base + 0.02, c.cowl - 0.16]);
    const pod = new THREE.Group();
    pod.position.set(0.0, c.base + 0.075, c.cowl - 0.2);
    pod.rotation.x = -0.3;
    this.group.add(pod);
    const w = 0.125;
    const shell = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(w * 0.56, w * 0.5, 0.06, 28).rotateX(Math.PI / 2)), M.gloss);
    shell.position.z = 0.032;
    const ring = new THREE.Mesh(this.keep(new THREE.TorusGeometry(w * 0.54, 0.006, 8, 32)), M.chrome);
    pod.add(shell, ring);
    const ctx = canvasOf(384, 384);
    const tex = this.keep(pictureOf(ctx));
    this.panel = { ctx, tex, key: '' };
    const face = new THREE.Mesh(this.keep(new THREE.CircleGeometry(w * 0.52, 32).rotateY(Math.PI)), this.keep(new THREE.MeshBasicMaterial({ map: tex })));
    pod.add(face);
    const red = this.keep(new THREE.MeshBasicMaterial({ color: 0xff4a2e }));
    this.lit.push(face.material as THREE.MeshBasicMaterial, red);
    const pivot = new THREE.Group();
    pivot.position.z = -0.004;
    pivot.add(new THREE.Mesh(this.keep(new THREE.PlaneGeometry(0.004, w * 0.44).translate(0, w * 0.17, 0).rotateY(Math.PI)), red));
    pod.add(pivot);
    this.needles.push({ mesh: pivot, from: -2.25, to: 2.25, value: (s) => (this.miles ? speedIn(s.speedKmh, true) / 60 : s.speedKmh / 100), shown: 0 });
    // Cloth over hoops; behind the bench it comes down on three sides, to the body
    M.roof.side = THREE.DoubleSide;
    const long = c.header + 0.12 - c.rearHeader;
    const middle = (c.header + 0.12 + c.rearHeader) / 2;
    box(c.roofHalf * 2.08, 0.012, long, 0.005, M.roof, [0, c.roof - 0.015, middle]);
    for (const s of [-1, 1]) {
      box(0.008, 0.1, long, 0.003, M.roof, [s * c.roofHalf * 1.05, c.roof - 0.07, middle]);
      tube([at(s * c.roofHalf, c.roofFront - 0.03, c.header + 0.02), at(s * c.roofHalf, c.roofFront - 0.03, c.rearHeader)], 0.014, M.lower);
      // The posts between driver and passenger and where the hood comes down
      tube([at(s * 0.586, 0.3, c.pillar), at(s * 0.56, 1.5, c.pillar)], 0.015, M.lower);
      tube([at(s * 0.61, 0.98, -0.47), at(s * 0.58, c.roof - 0.21, -0.65)], 0.015, M.lower);
      const sides = this.keep(new THREE.BufferGeometry());
      // Side of the hood with a square left open for its window: [z, y] of the outer edge and of the window
      const [outer, open] = [[[-0.47, 0.97], [-1.33, 0.97], [-1.22, c.roof - 0.05], [-0.67, c.roof - 0.05]], [[-0.82, 1.15], [-1.06, 1.15], [-1.06, 1.38], [-0.82, 1.38]]];
      const strip = [...outer, ...open].map(([z, y]) => [s * (0.612 - 0.05 * Math.max(0, y - 1)), y, z]);
      sides.setAttribute('position', new THREE.Float32BufferAttribute(strip.flat(), 3));
      sides.setIndex([0, 1, 2, 3].flatMap((i) => [i, (i + 1) % 4, 4 + i, 4 + i, (i + 1) % 4, 4 + ((i + 1) % 4)]));
      sides.computeVertexNormals();
      this.group.add(new THREE.Mesh(sides, M.roof));
      // The black body beside the bench
      box(0.03, 0.72, 0.76, 0.02, M.trim, [s * 0.61, 0.62, -0.8]);
    }
    for (const z of [0.4, 0.12, -0.24, -0.6]) tube([at(-c.roofHalf, c.roof - 0.045, z), at(0, c.roof - 0.026, z), at(c.roofHalf, c.roof - 0.045, z)], 0.01, M.lower);
    // Rail between the driver and the bench
    tube([at(-c.baseHalf, 0.93, c.pillar), at(c.baseHalf, 0.93, c.pillar)], 0.014, M.lower);
  }

  /** The rickshaw's windscreen: a painted frame with round corners, in the colour of the car. */
  private buildScreenFrame(add: (geometry: THREE.BufferGeometry, material: THREE.Material) => THREE.Mesh): void {
    const { c } = this;
    let paint = this.model.paintMaterial as THREE.MeshStandardMaterial;
    this.model.chassisGroup.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.name === 'frame_paint') paint = m;
    });
    const colour = this.keep(new THREE.MeshStandardMaterial({ color: paint.color, roughness: 0.4, side: THREE.DoubleSide }));
    const round = <T extends THREE.Path>(path: T, w: number, y0: number, y1: number, r: number, low: number): T => {
      path.moveTo(-w + low, y0);
      path.lineTo(w - low, y0);
      path.quadraticCurveTo(w, y0, w, y0 + low);
      path.lineTo(w, y1 - r);
      path.quadraticCurveTo(w, y1, w - r, y1);
      path.lineTo(-w + r, y1);
      path.quadraticCurveTo(-w, y1, -w, y1 - r);
      path.lineTo(-w, y0 + low);
      path.quadraticCurveTo(-w, y0, -w + low, y0);
      return path;
    };
    // A deep band below the glass, narrow beside it
    const outer = round(new THREE.Shape(), 0.605, c.base - 0.1, c.roofFront + 0.06, 0.12, 0.02);
    outer.holes.push(round(new THREE.Path(), 0.535, c.base + 0.02, c.roofFront - 0.035, 0.075, 0.075));
    const frame = new THREE.ExtrudeGeometry(outer, { depth: 0.03, bevelEnabled: false, curveSegments: 10 });
    const p = frame.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const v = (p.getY(i) - c.base) / (c.roofFront - c.base);
      p.setZ(i, p.getZ(i) - 0.03 + THREE.MathUtils.lerp(c.cowl, c.header, v) - 0.035 * (p.getX(i) / 0.6) ** 2);
    }
    frame.computeVertexNormals();
    add(frame, colour);
    // The painted pillars beside the glass
    const behind = c.cowl - 0.14;
    for (const s of [-1, 1]) {
      const pillar = new THREE.BufferGeometry();
      pillar.setAttribute('position', new THREE.Float32BufferAttribute([s * 0.61, 0.99, behind, s * 0.605, 0.99, c.cowl - 0.05, s * 0.565, c.roofFront, c.header - 0.03, s * 0.575, c.roofFront, behind], 3));
      pillar.setIndex(s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
      pillar.computeVertexNormals();
      add(pillar, colour);
    }
  }

  private buildArms(gltf: GLTF, wheelAt: THREE.Vector3): void {
    const { side, c } = this;
    for (const s of [1, -1]) {
      const scene = gltf.scene.clone(true);
      const hand = scene.getObjectByName('hand')!;
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!m) return;
        // The outfit's stripes would stretch along a bent arm, so the sleeve is plain
        if (m.name === 'sleeve') {
          m.map = null;
          m.color.set(0x26364a);
        } else m.color.setScalar(0.72);
      });
      const wrist = new THREE.Vector3(...(hand.userData.wrist as [number, number, number]));
      const grip = new THREE.Group();
      hand.position.set(0, 0, 0);
      const flip = new THREE.Group();
      flip.scale.x = s;
      flip.add(hand);
      grip.add(flip);
      const arm = new THREE.Group();
      const sleeve = new THREE.Group();
      sleeve.scale.x = s;
      for (const name of ['skin', 'sleeve']) {
        const part = scene.getObjectByName(name);
        if (part) sleeve.add(part);
      }
      arm.add(sleeve);
      this.group.add(grip, arm);
      this.hands.push({
        hand: flip,
        grip,
        arm,
        // Left of the driver is +x
        elbow: new THREE.Vector3(side * c.seatX + s * (this.isTuk ? 0.36 : 0.3), c.seatY + 0.24, c.seats[0] + (this.isTuk ? -0.05 : 0.02)),
        angle: this.isTuk ? 0 : s > 0 ? 0.32 : Math.PI - 0.32,
        wrist: wrist.setX(wrist.x * s),
      });
    }
    this.wheelAt.copy(wheelAt);
  }
  private wheelAt = new THREE.Vector3();

  private buildMirrors(M: Materials, box: BoxMaker, tube: TubeMaker, at: PointMaker): void {
    const { c, side } = this;
    const dark = this.keep(new THREE.MeshStandardMaterial({ color: 0x3a444e, roughness: 0.08, metalness: 0.9 }));
    const make = (pos: THREE.Vector3, w: number, h: number, inside: boolean) => {
      const g = new THREE.Group();
      g.position.copy(pos);
      // Normal halfway between the eye and straight back
      const toEye = _v.copy(this.eye).sub(pos).normalize();
      const normal = _w.copy(toEye).add(new THREE.Vector3(0, inside ? 0 : -0.04, -1).normalize()).normalize();
      g.lookAt(_v.copy(normal).multiplyScalar(-1).add(pos));
      box(w + 0.02, h + 0.02, 0.03, inside ? 0.02 : 0.03, inside ? M.gloss : M.lower, [0, 0, 0.018], [0, 0, 0], g);
      const target = this.keep(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }));
      const geometry = this.keep(new THREE.PlaneGeometry(w, h).rotateY(Math.PI));
      const uv = geometry.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
      const plane = new THREE.Mesh(geometry, dark);
      plane.userData.live = this.keep(new THREE.MeshBasicMaterial({ map: target.texture, color: 0xd8dde2 }));
      plane.userData.dark = dark;
      g.add(plane);
      this.mirrorGroup.add(g);
      const camera = new THREE.PerspectiveCamera(inside ? 17 : 24, w / h, inside ? 0.05 : 0.3, 220);
      // The inside mirror is set so that the driver sees the passenger's face
      const back = pos.z - (c.seats[1] ?? c.seats[0] - 0.85) + 0.1;
      const passenger = { x: -side * (this.isTuk ? 0.2 : c.seatX * 0.92), y: Math.min(c.seatY - 0.15, c.roof - 1.235) + 1.1 };
      // Half way from the middle to the edge of the glass
      const edge = Math.atan(0.5 * Math.tan(THREE.MathUtils.degToRad(17 / 2)) * (w / h));
      const yaw = inside ? -side * Math.max(0, Math.atan2(Math.abs(passenger.x - pos.x), back) - edge) : Math.sign(pos.x) * 0.2;
      const pitch = inside ? THREE.MathUtils.clamp(Math.atan2(passenger.y - pos.y, back) - 0.035, -0.14, 0.05) : -0.05;
      this.mirrors.push({ plane, target, camera, inside, at: pos.clone(), yaw, pitch });
    };
    // Where the player looks: straight ahead and a little down. Placed by angles from there, so that
    // no mirror hides behind the cards and buttons of the game, on whichever side the driver sits
    const inView = (right: number, up: number, deep: number) => this.eye.clone().add(new THREE.Vector3(-Math.tan(right) * deep, Math.tan(up - 0.09) * deep, deep));
    const deep = this.screenPoint(0, 0.8).z - 0.07 - this.eye.z;
    const far = Math.max(0.5, deep);
    // Right of the ride's card, which reaches almost to the middle of a small phone
    // Under the edge of the roof, which in a low car comes far down before the eye
    const roofEdge = Math.atan2(c.roofFront - 0.085 - this.eye.y, Math.max(0.05, c.header - 0.12 - this.eye.z)) + 0.09;
    const top = inView(0.18, this.isTuk ? 0.31 : Math.min(0.31, roofEdge - 0.085), far);
    make(top, 0.345 * far, 0.104 * far, true);
    tube([top.clone().add(at(0, 0.03, 0.03)), top.clone().add(at(0, 0.16, 0.05))], 0.009, M.gloss, this.mirrorGroup);
    for (const s of [side, -side]) {
      const beside = Math.abs(s * (c.baseHalf + 0.1) - this.eye.x);
      // Beside a rickshaw's broad pillars they stand further out
      const angle = this.isTuk ? 0.74 : s !== side ? 0.72 : side > 0 ? 0.53 : 0.4;
      const pos = inView(-s * angle, s === side ? 0.0 : -0.02, beside / Math.tan(angle));
      make(pos, 0.2, 0.14, false);
      tube([pos.clone().add(at(-s * 0.02, -0.06, 0.02)), at(s * c.baseHalf * 0.97, c.base, Math.min(pos.z - 0.02, c.cowl))], 0.014, M.lower, this.mirrorGroup);
    }
  }

  /**
   * A dark sheet that starts under the dashboard, forms the black panel below the windscreen
   * and runs on right under the bonnet and the wings to the nose. With the outside hidden
   * there would be nothing there, and the road would show through the car.
   */
  private underBonnet(): void {
    const { c, model } = this;
    const COLS = 36;
    const ROWS = 44;
    const half = c.baseHalf * 1.3;
    const back = c.cowl - (this.isTuk ? 0.02 : 0.3);
    const nose = c.cowl + 2.2;
    const [dx, dz] = [(half * 2) / COLS, (nose - back) / ROWS];
    const top = new Float32Array((COLS + 1) * (ROWS + 1)).fill(-1);
    const ofBonnet = new Uint8Array(top.length);
    model.chassisGroup.updateWorldMatrix(true, true);
    const home = _m.copy(model.chassisGroup.matrixWorld).invert().clone();
    const rest = new THREE.Matrix4();
    const [a, b, d] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    model.chassisGroup.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || mesh.material !== model.paintMaterial) return;
      const { hoodMesh } = model;
      // The bonnet as it lies when nothing is bent
      if (mesh === hoodMesh) rest.makeTranslation((mesh.userData.basePos as THREE.Vector3) ?? mesh.position).premultiply(_m.copy(home).multiply(mesh.parent!.matrixWorld));
      else rest.copy(home).multiply(mesh.matrixWorld);
      const pos = mesh.geometry.getAttribute('position');
      const { index } = mesh.geometry;
      const count = index ? index.count : pos.count;
      const corner = (i: number, out: THREE.Vector3) => out.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(rest);
      for (let i = 0; i < count; i += 3) {
        corner(i, a);
        corner(i + 1, b);
        corner(i + 2, d);
        if (Math.max(a.z, b.z, d.z) < c.cowl || Math.max(a.y, b.y, d.y) > c.base + 0.25) continue;
        const area = (b.x - a.x) * (d.z - a.z) - (d.x - a.x) * (b.z - a.z);
        if (Math.abs(area) < 1e-9) continue;
        const x0 = Math.max(0, Math.ceil((Math.min(a.x, b.x, d.x) + half) / dx - 0.02));
        const x1 = Math.min(COLS, Math.floor((Math.max(a.x, b.x, d.x) + half) / dx + 0.02));
        const z0 = Math.max(0, Math.ceil((Math.min(a.z, b.z, d.z) - back) / dz - 0.02));
        const z1 = Math.min(ROWS, Math.floor((Math.max(a.z, b.z, d.z) - back) / dz + 0.02));
        for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) {
          const [x, z] = [gx * dx - half, back + gz * dz];
          const u = ((x - a.x) * (d.z - a.z) - (d.x - a.x) * (z - a.z)) / area;
          const v = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / area;
          if (u < -0.02 || v < -0.02 || u + v > 1.02) continue;
          const k = gz * (COLS + 1) + gx;
          const y = a.y + u * (b.y - a.y) + v * (d.y - a.y);
          if (y <= top[k]) continue;
          top[k] = y;
          ofBonnet[k] = mesh === hoodMesh ? 1 : 0;
        }
      }
    });
    const at = (gx: number, gz: number) => top[gz * (COLS + 1) + gx];
    // A hand's breadth further out on both sides: the rounded wings overhang the last point under them
    for (const step of [1, -1]) for (let gz = 0; gz <= ROWS; gz++) {
      let far = 9;
      let last = -1;
      let bonnet = 0;
      for (let gx = step > 0 ? 0 : COLS; gx >= 0 && gx <= COLS; gx += step) {
        const k = gz * (COLS + 1) + gx;
        if (top[k] > 0) {
          [far, last] = [0, top[k]];
          if (ofBonnet[k] === 1) bonnet = 2;
          else if (bonnet > 0 && --bonnet > 0) ofBonnet[k] = 2;
        } else if (last > 0 && ++far <= 3) {
          top[k] = -2 - (last - far * 0.012);
          if (bonnet > 0 && --bonnet > 0) ofBonnet[k] = 2;
        }
      }
      for (let gx = 0; gx <= COLS; gx++) {
        const k = gz * (COLS + 1) + gx;
        if (top[k] < -1.5) top[k] = -2 - top[k];
      }
    }
    // Behind the bonnet the sheet falls to the dashboard; the painted edge there has no height of its own
    const points: number[] = [];
    const uvs: number[] = [];
    for (let gz = 0; gz <= ROWS; gz++) for (let gx = 0; gx <= COLS; gx++) {
      const z = back + gz * dz;
      let first = gz;
      while (first < ROWS && (at(gx, first) < 0 || back + first * dz < c.cowl + 0.07)) first++;
      const edge = at(gx, first) < 0 ? c.base - 0.12 : at(gx, first);
      const dash = c.base - (this.isTuk ? 0.1 : 0.03);
      let y: number;
      if (z < c.cowl + 0.07) y = THREE.MathUtils.lerp(dash, edge - 0.009, THREE.MathUtils.smoothstep(z, c.cowl - 0.12, c.cowl + 0.07));
      else if (at(gx, gz) > 0) y = at(gx, gz) - 0.009;
      // Off the side or past the nose: straight down
      else y = Math.min(edge, c.base) - 0.45;
      points.push(gx * dx - half, y, z);
      uvs.push(gx / COLS, gz / ROWS);
    }
    const faces: number[] = [];
    for (let gz = 0; gz < ROWS; gz++) for (let gx = 0; gx < COLS; gx++) {
      const k = gz * (COLS + 1) + gx;
      faces.push(k, k + COLS + 1, k + 1, k + 1, k + COLS + 1, k + COLS + 2);
    }
    const sheet = this.keep(new THREE.BufferGeometry());
    sheet.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    sheet.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    sheet.setIndex(faces);
    sheet.computeVertexNormals();
    const black = this.keep(new THREE.MeshStandardMaterial({ color: 0x101214, roughness: 0.85, side: THREE.DoubleSide }));
    // The floor and the wall behind the pedals, for a look down
    const floor = c.seatY - (this.isTuk ? 0.245 : 0.32);
    const wall = c.cowl + (this.isTuk ? -0.04 : 0.05);
    const wide = c.baseHalf * (this.isTuk ? 1.06 : 1.02);
    const line: [number, number][] = [[c.base - 0.06, wall], [floor + 0.16, wall], [floor, wall - 0.16], [floor, c.seats[0] - 1.1]];
    const well = this.keep(new THREE.BufferGeometry());
    well.setAttribute('position', new THREE.Float32BufferAttribute(line.flatMap(([y, z]) => [-wide, y, z, wide, y, z]), 3));
    well.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6, 6, 5, 7]);
    well.computeVertexNormals();
    this.group.add(new THREE.Mesh(well, black));

    // A rickshaw's panel is upright: there is no bonnet to look down on
    if (this.isTuk) return;
    const mesh = new THREE.Mesh(sheet, black);
    mesh.name = 'under_bonnet';
    const flat = Float32Array.from(points);
    const pivot = (model.hoodMesh?.userData.basePos as THREE.Vector3 | undefined)?.z ?? c.cowl;
    let bent = 0;
    // A bent bonnet stands up; the dark goes with it, so that nothing is seen below its edge
    this.bend = (front) => {
      const k = Math.min(1, front / 100);
      if (k === bent) return;
      bent = k;
      const pos = sheet.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const { lift: up, tilt } = bonnetAt(k);
        const lift = ofBonnet[i] ? up + Math.sin(tilt) * (flat[i * 3 + 2] - pivot) - k * 0.008 : 0;
        pos.setY(i, flat[i * 3 + 1] + Math.max(0, lift));
      }
      pos.needsUpdate = true;
      sheet.computeVertexNormals();
    };
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  // ---- Showing ---------------------------------------------------------------------

  private lacquer: [number, number, number] | null = null;

  /** Hides the car's outside except for the bonnet, and shows the cabin. */
  setShown(shown: boolean): void {
    if (this.group.visible === shown) return;
    this.group.visible = shown;
    if (shown) {
      const own = new Set<THREE.Object3D>();
      this.group.traverse((o) => own.add(o));
      this.model.chassisGroup.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || own.has(o)) return;
        const material = mesh.material as THREE.Material;
        if (material === this.model.paintMaterial) {
          material.clippingPlanes = [this.clip];
          this.bonnet = [material];
          // Seen flat along it, fresh lacquer throws sun and lamps straight into the driver's eyes
          const paint = this.model.paintMaterial;
          this.lacquer ??= [paint.clearcoat, paint.roughness, paint.envMapIntensity];
          [paint.clearcoat, paint.roughness, paint.envMapIntensity] = [Math.min(0.12, paint.clearcoat), 0.68, 0.35];
        } else {
          this.outside.push({ mesh, shown: mesh.visible });
          mesh.visible = false;
        }
      });
    } else {
      for (const o of this.outside) o.mesh.visible = o.shown;
      this.outside = [];
      for (const m of this.bonnet) m.clippingPlanes = null;
      if (this.lacquer) {
        const paint = this.model.paintMaterial;
        [paint.clearcoat, paint.roughness, paint.envMapIntensity] = this.lacquer;
        this.lacquer = null;
      }
    }
  }

  get shown(): boolean {
    return this.group.visible;
  }

  // ---- Every frame ------------------------------------------------------------------

  update(s: CockpitState): void {
    const { dt } = s;
    this.frame++;
    // Wheel and hands. The hands follow the first part of the turn, then the rim slips through them.
    this.setByHand(s.wheel !== null);
    const own = -s.steerRad * (this.isTuk ? 0.75 : 5.2);
    const wanted = s.wheel && (s.wheel.held || s.wheel.angle !== 0) ? s.wheel.angle : own;
    this.turned += (wanted - this.turned) * (s.wheel?.held ? 1 : 1 - Math.exp(-28 * dt));
    const turn = this.turned;
    this.wheel.rotation.z = this.isTuk ? 0 : turn;
    if (this.isTuk) this.wheel.rotation.y = -turn;
    this.press += ((s.horn ? 1 : 0) - this.press) * Math.min(1, dt * 30);
    if (this.isTuk) this.hub.position.y = this.hubRest - this.press * 0.005;
    else this.hub.position.z = this.press * 0.007;
    const follow = this.isTuk ? 0 : 0.62 * Math.tanh(turn / 0.9);
    const holder = this.wheel.parent!;
    holder.updateMatrix();
    for (const h of this.hands) {
      if (this.isTuk) {
        const sx = Math.sign(h.hand.scale.x);
        _v.set(sx * 0.255, 0.006, -0.034).applyAxisAngle(_up, this.wheel.rotation.y);
        // The bar lies across, so the hand turns a quarter round it
        h.grip.rotation.set(0, this.wheel.rotation.y + sx * 0.36, sx * Math.PI * 0.5);
      } else {
        const a = h.angle + follow;
        _v.set(Math.cos(a) * RIM, Math.sin(a) * RIM, 0);
        h.grip.rotation.set(0, 0, h.hand.scale.x > 0 ? a : a - Math.PI);
      }
      h.grip.updateMatrix();
      h.grip.position.copy(_v);
      h.grip.updateMatrix();
      _m.multiplyMatrices(holder.matrix, h.grip.matrix);
      _m.decompose(h.grip.position, h.grip.quaternion, h.grip.scale);
      // Forearm: from the wrist back to an elbow that hangs beside the seat
      _w.copy(h.wrist).applyMatrix4(_m);
      h.arm.position.copy(_w);
      _v.copy(_w).sub(h.elbow).normalize();
      _m.lookAt(_v, ORIGIN, _up);
      h.arm.quaternion.setFromRotationMatrix(_m);
    }

    for (const n of this.needles) {
      n.shown += (THREE.MathUtils.clamp(n.value(s), 0, 1.04) - n.shown) * Math.min(1, dt * 9);
      n.mesh.rotation.z = n.from + (n.to - n.from) * n.shown;
    }
    this.drawPanel(s);
    this.drawMeter(s);
    if (this.screen && (this.screen.age += dt) > 0.16) this.drawScreen(s);
    this.rear?.update({ on: s.backing, dt, steerRad: s.steerRad, gapM: s.behindM });
    // One screen, not two: the map is gone while the tablet shows the way back
    if (this.screenFace) this.screenFace.visible = !this.rear?.shown;
    const glow = s.lamps ? 0.95 : 1;
    this.nightGlow.value = s.lamps && !s.raining ? 0.16 : s.lamps ? 0.05 : 0.45;
    for (const m of this.night) m.emissiveIntensity = this.nightGlow.value;
    for (const m of this.lit) if (m.map) m.color.setScalar(glow);

    // Rain and wipers
    const glass = this.glass!;
    this.wipers?.update(dt, s.raining);
    glass.uniforms.uTime.value = this.wipers?.time ?? 0;
    glass.uniforms.uAmount.value += ((s.raining ? 1 : 0) - glass.uniforms.uAmount.value) * Math.min(1, dt * 0.8);
    (glass as THREE.Material).visible = glass.uniforms.uAmount.value > 0.02;
    glass.uniforms.uDark.value = s.lamps ? 1 : 0;
    if (this.sideGlass) {
      const { uniforms } = this.sideGlass;
      this.sideGlass.visible = glass.uniforms.uAmount.value > 0.02;
      uniforms.uAmount.value = glass.uniforms.uAmount.value;
      uniforms.uDark.value = glass.uniforms.uDark.value;
      const run = uniforms.uRun.value as THREE.Vector2;
      run.x = (run.x + dt * Math.min(0.5, Math.abs(s.forwardMs) * 0.03)) % 97;
      run.y = (run.y + dt * 0.09) % 97;
    }
    this.bend(s.damage.front);
    const broken = s.damage.windshield;
    this.crack.opacity = crackShows(broken);
    this.crack.visible = broken >= CRACK_FROM;

    // The head gives way to the forces on it, gently and well damped
    const accel = dt > 0 ? THREE.MathUtils.clamp((s.forwardMs - this.lastForward) / dt, -9, 9) : 0;
    this.lastForward = s.forwardMs;
    this.things?.update(dt, s.steerRad * s.forwardMs * Math.abs(s.forwardMs) * 0.35, accel);
    const goal = _v.set(
      s.headMotion ? THREE.MathUtils.clamp(-s.steerRad * s.forwardMs * 0.006, -0.035, 0.035) : 0,
      s.headMotion ? Math.sin(this.frame * 0.9) * Math.min(1, s.speedKmh / 90) * 0.0008 : 0,
      s.headMotion ? THREE.MathUtils.clamp(-accel * 0.006, -0.035, 0.045) : 0
    );
    this.headSpeed.addScaledVector(goal.sub(this.head), dt * 60).multiplyScalar(Math.exp(-13 * dt));
    this.head.addScaledVector(this.headSpeed, Math.min(1, dt * 1));

    // Cut the paint off behind the windscreen
    const m = this.model.chassisGroup.matrixWorld;
    this.clip.normal.set(0, 0, 1);
    this.clip.constant = -(this.c.cowl - 0.02);
    this.clip.applyMatrix4(m);
  }

  private drawPanel(s: CockpitState): void {
    const { ctx, tex } = this.panel;
    const low = s.fuelPercent < 15;
    const hurt = s.damage.overallCondition < 45;
    const key = [s.gear, s.left && s.blink, s.right && s.blink, s.handbrake, low, hurt, s.lamps, this.style.gauges === 'digital' ? Math.round(s.fuelPercent / 4) : 0, this.style.gauges === 'digital' ? Math.round(s.revs * 24) : 0].join();
    if (this.digits) {
      const speed = String(Math.round(speedIn(s.speedKmh, this.miles)));
      if (speed !== this.digits.key) {
        this.digits.key = speed;
        const d = this.digits.ctx;
        d.clearRect(0, 0, 160, 80);
        d.fillStyle = '#f4f1ea';
        d.font = `700 78px ${FONT}`;
        d.textAlign = 'center';
        d.textBaseline = 'middle';
        d.fillText(speed, 80, 44);
        this.digits.tex.needsUpdate = true;
      }
    }
    if (key === this.panel.key) return;
    this.panel.key = key;
    const { width: W, height: H } = ctx.canvas;
    ctx.fillStyle = '#07090b';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ink = s.lamps ? '#ffd9a0' : '#e8e6df';
    const dial = (x: number, y: number, r: number, max: number, step: number, unit: string, redFrom = 2, from = -2.25, to = 2.25) => {
      ctx.strokeStyle = 'rgba(255,255,255,.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, r * 1.04, 0, Math.PI * 2);
      ctx.stroke();
      for (let v = 0; v <= max + 0.001; v += step / 2) {
        const k = v / max;
        const a = from + (to - from) * k;
        const big = Math.abs(v / step - Math.round(v / step)) < 0.01;
        const [sx, sy] = [Math.sin(a), -Math.cos(a)];
        ctx.strokeStyle = k >= redFrom ? '#ff4a2e' : ink;
        ctx.lineWidth = big ? 5 : 2.5;
        ctx.beginPath();
        ctx.moveTo(x + sx * r, y + sy * r);
        ctx.lineTo(x + sx * r * (big ? 0.87 : 0.92), y + sy * r * (big ? 0.87 : 0.92));
        ctx.stroke();
        if (big && r > 70) {
          ctx.fillStyle = ink;
          ctx.font = `600 ${Math.round(r * 0.19)}px ${FONT}`;
          ctx.fillText(String(Math.round(v)), x + sx * r * 0.7, y + sy * r * 0.7);
        }
      }
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.font = `600 ${Math.round(r * 0.15)}px ${FONT}`;
      ctx.fillText(unit, x, y + r * 0.5);
    };
    const gear = (x: number, y: number, size: number) => {
      ctx.fillStyle = '#ffb21a';
      ctx.font = `700 ${size}px ${FONT}`;
      ctx.fillText(s.gear, x, y);
    };
    const lamp = (x: number, y: number, on: boolean, colour: string, draw: () => void) => {
      if (!on) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = ctx.strokeStyle = colour;
      ctx.lineWidth = 4;
      draw();
      ctx.restore();
    };
    const arrow = (dir: 1 | -1) => () => {
      ctx.beginPath();
      ctx.moveTo(dir * 20, 0);
      ctx.lineTo(0, -16);
      ctx.lineTo(0, -7);
      ctx.lineTo(-dir * 18, -7);
      ctx.lineTo(-dir * 18, 7);
      ctx.lineTo(0, 7);
      ctx.lineTo(0, 16);
      ctx.fill();
    };
    const warn = (text: string) => () => {
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = `700 20px ${FONT}`;
      ctx.fillText(text, 0, 1);
    };
    const g = this.style.gauges;
    if (g === 'twin') {
      dial(W * 0.23, H / 2, H * 0.42, this.miles ? 120 : 200, this.miles ? 20 : 40, this.miles ? 'mph' : 'km/h');
      dial(W * 0.77, H / 2, H * 0.42, 7, 1, 'x1000', 0.84);
      dial(W / 2, H * 0.7, H * 0.18, 1, 0.5, 'E      F', 2, -1, 1);
      gear(W / 2, H * 0.3, 74);
    } else if (g === 'triple') {
      dial(W / 2, H / 2, H * 0.46, 8, 1, 'x1000', 0.82);
      dial(W * 0.16, H * 0.53, H * 0.34, this.miles ? 120 : 200, this.miles ? 20 : 40, this.miles ? 'mph' : 'km/h');
      dial(W * 0.84, H * 0.53, H * 0.34, 1, 0.5, 'FUEL', 2, -1.6, 1.6);
      gear(W / 2, H * 0.36, 60);
    } else if (g === 'single') {
      dial(W / 2, H / 2, H * 0.43, this.miles ? 60 : 100, this.miles ? 10 : 20, this.miles ? 'mph' : 'km/h');
      gear(W / 2, H * 0.34, 50);
    } else {
      const bar = (x: number, k: number, colour: string, label: string) => {
        ctx.fillStyle = 'rgba(255,255,255,.12)';
        ctx.fillRect(x, H * 0.18, 16, H * 0.6);
        ctx.fillStyle = colour;
        ctx.fillRect(x, H * (0.78 - 0.6 * Math.min(1, k)), 16, H * 0.6 * Math.min(1, k));
        ctx.fillStyle = 'rgba(255,255,255,.6)';
        ctx.font = `600 26px ${FONT}`;
        ctx.fillText(label, x + 8, H * 0.88);
      };
      bar(W * 0.09, Math.round(s.revs * 24) / 24, '#ffb21a', 'PWR');
      bar(W * 0.88, s.fuelPercent / 100, low ? '#ff4a2e' : '#4fd6a0', 'FUEL');
      ctx.fillStyle = 'rgba(255,255,255,.6)';
      ctx.font = `600 30px ${FONT}`;
      ctx.fillText(this.miles ? 'mph' : 'km/h', W / 2, H * 0.72);
      gear(W * 0.27, H * 0.46, 84);
    }
    const y = g === 'single' ? H * 0.72 : H * 0.1;
    const spread = g === 'single' ? W * 0.13 : g === 'digital' ? W * 0.36 : W * 0.1;
    const mid = W / 2;
    lamp(mid - spread, y, s.left && s.blink, '#3ddc7a', arrow(-1));
    lamp(mid + spread, y, s.right && s.blink, '#3ddc7a', arrow(1));
    lamp(mid - 36, g === 'single' ? H * 0.84 : H * 0.92, s.handbrake, '#ff4a2e', warn('P'));
    lamp(mid, g === 'single' ? H * 0.84 : H * 0.92, hurt, '#ffb21a', warn('!'));
    lamp(mid + 36, g === 'single' ? H * 0.84 : H * 0.92, low, '#ffb21a', warn('F'));
    tex.needsUpdate = true;
  }

  private drawMeter(s: CockpitState): void {
    const key = `${s.hired}${s.fare}`;
    if (key === this.meter.key) return;
    this.meter.key = key;
    const { ctx, tex } = this.meter;
    ctx.fillStyle = '#0a0606';
    ctx.fillRect(0, 0, 256, 104);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `600 24px ${FONT}`;
    ctx.fillStyle = s.hired ? '#ffb21a' : '#3ddc7a';
    ctx.fillText(s.hired ? 'HIRED' : 'FOR HIRE', 14, 20);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ff5a3c';
    ctx.font = `700 ${s.fare.length > 8 ? 46 : 60}px ${FONT}`;
    ctx.fillText(s.fare, 244, 66);
    tex.needsUpdate = true;
  }

  /** The picture behind the car, on a tablet that comes forward while it reverses. */
  private buildRear(): void {
    const { c, side } = this;
    const touch = matchMedia('(pointer: coarse)').matches;
    const spec = this.model.root.userData.size as { halfW: number; halfL: number; wheelbase: number; height: number };
    this.rear = new RearCamera(this.screenAt, () => {
      // Between the buttons for steering and the pedals; with the wheel in the player's hand above it
      const [right, up, width] = this.byHand ? [0.16, 0.03, 0.27] : touch ? [0, -0.17, 0.3] : [side * 0.2, -0.16, 0.27];
      const deep = 0.52;
      return { at: this.eye.clone().add(new THREE.Vector3(-Math.tan(right) * deep, Math.tan(up - 0.09) * deep, deep)), eye: this.eye, width };
    }, spec, FONT);
    void c;
    this.group.add(this.rear.group);
  }

  /** The route map, taken from the game's own small map, and a clock when there is none. */
  private drawScreen(s: CockpitState): void {
    const { ctx, tex } = this.screen!;
    this.screen!.age = 0;
    const { width: W, height: H } = ctx.canvas;
    ctx.fillStyle = '#10151c';
    ctx.fillRect(0, 0, W, H);
    const map = this.map();
    if (map) {
      const size = Math.max(W, H) * 1.06;
      ctx.drawImage(map, W / 2 - size / 2, H / 2 - size * 0.54, size, size);
    }
    ctx.fillStyle = 'rgba(8,10,13,.72)';
    ctx.fillRect(0, 0, W, 34);
    ctx.fillStyle = '#e8e6df';
    ctx.font = `600 24px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('SAWARI NAV', 12, 18);
    ctx.textAlign = 'right';
    ctx.fillText(new Date().toTimeString().slice(0, 5), W - 12, 18);
    void s;
    tex.needsUpdate = true;
  }

  /** What the car's own outside looks like is drawn for a picture from outside, and the cabin is not. */
  private fromOutside(draw: () => void): void {
    this.group.visible = false;
    for (const o of this.outside) o.mesh.visible = o.shown;
    const cut = this.clip.constant;
    this.clip.constant = 1e6;
    draw();
    this.clip.constant = cut;
    this.group.visible = true;
    for (const o of this.outside) o.mesh.visible = false;
  }

  /**
   * Draws the mirrors, one at a time and only those in sight, and the picture of the rear
   * camera instead while the car reverses.
   */
  /** The glass alone: for phones on which every look into a mirror is a jolt. */
  darkMirrors(): void {
    for (const m of this.mirrors) m.plane.material = m.plane.userData.dark as THREE.Material;
  }

  renderMirrors(renderer: THREE.WebGLRenderer, scene: THREE.Scene, eye: THREE.PerspectiveCamera, level: MirrorLevel, around: (draw: () => void) => void, rearOnly = false): void {
    const quality = MIRRORS[level];
    const now = performance.now();
    this.model.chassisGroup.updateWorldMatrix(true, false);
    if (this.rear?.shown) {
      // The tail belongs to the camera's own car and would fill the picture
      const { root } = this.model;
      root.visible = false;
      around(() => this.rear!.render(renderer, scene, this.model.chassisGroup, level === 'lean' ? 256 : level === 'slow' ? 352 : 480, rearOnly ? 700 : quality.everyMs * 0.7));
      root.visible = true;
      if (this.frame % 3) return;
    }
    if (rearOnly) return;
    const inSight = this.mirrors.filter((m) => {
      _v.copy(m.at).applyMatrix4(this.model.chassisGroup.matrixWorld).project(eye);
      return _v.z < 1 && Math.abs(_v.x) < 1.12 && Math.abs(_v.y) < 1.12;
    });
    // One that has no picture yet does not wait for its turn
    const blank = inSight.find((m) => m.plane.material === m.plane.userData.dark);
    if (inSight.length === 0 || (!blank && now - this.mirrorMs < quality.everyMs)) return;
    this.mirrorMs = now;
    const m = blank ?? inSight[this.mirrorTurn++ % inSight.length];
    const [w, h] = m.inside ? quality.inside : quality.outside;
    if (m.target.samples !== quality.samples) {
      m.target.samples = quality.samples;
      m.target.dispose();
    }
    m.target.setSize(w, h);
    const { camera } = m;
    camera.far = quality.farM;
    camera.updateProjectionMatrix();
    camera.position.copy(m.at).add(_v.set(0, m.inside ? 0 : 0.02, m.inside ? 0 : -0.1));
    camera.rotation.set(m.pitch, -m.yaw, 0, 'YXZ');
    camera.updateMatrix();
    camera.matrixAutoUpdate = false;
    camera.matrixWorld.multiplyMatrices(this.model.chassisGroup.matrixWorld, camera.matrix);
    camera.matrixWorldAutoUpdate = false;
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

    this.mirrorGroup.visible = false;
    const tablet = this.rear?.group.visible;
    if (this.rear) this.rear.group.visible = false;
    const { autoUpdate } = renderer.shadowMap;
    renderer.shadowMap.autoUpdate = false;
    const draw = () => {
      renderer.setRenderTarget(m.target);
      // Everything stands where it stood in the last picture; that is good enough here and saves half the work
      const { matrixWorldAutoUpdate } = scene;
      scene.matrixWorldAutoUpdate = level !== 'lean';
      around(() => {
        if (level === 'lean') settleFigures();
        renderer.render(scene, camera);
      });
      scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate;
      renderer.setRenderTarget(null);
    };
    // Outside mirrors see the car's own flank, the inside one sees the cabin
    if (!m.inside) this.fromOutside(draw);
    else {
      for (const h of this.hands) h.grip.visible = h.arm.visible = false;
      this.overMirror.visible = false;
      draw();
      this.overMirror.visible = true;
      for (const h of this.hands) h.grip.visible = h.arm.visible = !this.byHand;
    }
    renderer.shadowMap.autoUpdate = autoUpdate;
    m.plane.material = m.plane.userData.live as THREE.Material;
    if (this.rear) this.rear.group.visible = Boolean(tablet);
    this.mirrorGroup.visible = true;
  }

  dispose(): void {
    this.setShown(false);
    this.wipers?.dispose();
    this.group.removeFromParent();
    this.rear?.dispose();
    this.disposables.forEach((d) => d.dispose());
  }
}

const ORIGIN = new THREE.Vector3();
const _x = new THREE.Vector3(1, 0, 0);
const WHEEL_TILT = 0.38;

type Materials = Record<'soft' | 'lower' | 'trim' | 'gloss' | 'chrome' | 'seat' | 'roof' | 'leather' | 'rubber', THREE.MeshStandardMaterial>;
type BoxMaker = (w: number, h: number, d: number, r: number, m: THREE.Material, at: [number, number, number], turn?: [number, number, number], parent?: THREE.Object3D) => THREE.Mesh;
type TubeMaker = (points: THREE.Vector3[], r: number, m: THREE.Material, parent?: THREE.Object3D) => THREE.Mesh;
type Adder = (g: THREE.BufferGeometry, m: THREE.Material, parent?: THREE.Object3D) => THREE.Mesh;
type PointMaker = (x: number, y: number, z: number) => THREE.Vector3;

/** Drops on a window that no wiper reaches: most of them sit, some run. The places are in metres. */
function rainOnSide(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uAmount: { value: 0 }, uDark: { value: 0 }, uRun: { value: new THREE.Vector2() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
uniform float uAmount, uDark;
uniform vec2 uRun;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float drops(vec2 p, float some) {
  vec2 id = floor(p), f = fract(p) - 0.5;
  float h = hash(id);
  if (h > some) return 0.0;
  vec2 off = vec2(hash(id + 3.1), hash(id + 7.7)) * 0.5 - 0.25;
  float radius = 0.1 + 0.2 * hash(id + 11.3);
  float d = length((f - off) * vec2(1.0, 0.8));
  return smoothstep(radius, radius * 0.7, d) * (0.3 + 0.7 * smoothstep(radius * 0.2, radius, d + (f.y - off.y) * 0.45));
}
void main() {
  float a = max(drops(vUv * 52.0, 0.5), drops(vUv * 27.0 + 5.0, 0.35));
  // Runners: each lane with a pace of its own, a thin trail behind it
  vec2 q = vec2(vUv.x - uRun.x * 0.8, vUv.y);
  float lane = floor(q.x * 30.0), pace = 0.6 + hash(vec2(lane, 1.0)) * 1.8;
  float y = q.y * 3.2 + uRun.y * pace * 3.2 + hash(vec2(lane, 2.0)) * 9.0;
  float k = fract(y), x = fract(q.x * 30.0) - 0.5 + 0.18 * sin(vUv.y * 38.0 + lane);
  float on = step(hash(vec2(lane, floor(y))), 0.4);
  a = max(a, on * (1.0 - smoothstep(0.1, 0.2, abs(x))) * (smoothstep(0.0, 0.03, k) * (1.0 - smoothstep(0.03, 0.5, k)) * 0.6));
  vec3 tint = mix(vec3(0.86, 0.9, 0.94), vec3(0.42, 0.44, 0.5), uDark);
  gl_FragColor = vec4(tint, a * 0.4 * uAmount);
}`,
  });
}

/** Drops that gather on the windscreen until a wiper has passed. */
function rainOnGlass(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uAmount: { value: 0 }, uDark: { value: 0 }, uBlade: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uTurn: { value: [new THREE.Vector2(), new THREE.Vector2()] }, uBlades: { value: 0 }, uSize: { value: new THREE.Vector4(1, 1, 1, 1) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
uniform float uTime, uAmount, uDark;
varying vec2 vUv;
uniform vec4 uBlade[2], uSize;
uniform vec2 uTurn[2];
uniform int uBlades;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Seconds since a blade that sweeps up and back last passed this place (0 to 1 of its way)
float since(float k) {
  float up = acos(1.0 - 2.0 * clamp(k, 0.0, 1.0)) / 6.28318 * ${WIPE_S.toFixed(1)};
  return min(mod(uTime - up, ${WIPE_S.toFixed(1)}), mod(uTime + up, ${WIPE_S.toFixed(1)}));
}
void main() {
  // The place on the glass laid flat, in metres, the driver's side positive
  float u = (0.5 - vUv.x) * 1.96;
  vec2 at = vec2(u * uSize.w * mix(uSize.x, uSize.y, vUv.y), vUv.y * uSize.z);
  vec2 p = at;
  float wet = 1.7;
  for (int i = 0; i < 2; i++) {
    if (i >= uBlades) break;
    vec4 b = uBlade[i];
    if (b.w > 0.0) {
      if (abs(at.x) < b.w + 0.02 && at.y > b.y && at.y < b.y + b.z) wet = min(wet, since((at.x + b.w) / (2.0 * b.w)));
      continue;
    }
    vec2 d = at - b.xy;
    float r = length(d), a = atan(d.y, d.x);
    if (r > 0.1 && r < b.z && a > uTurn[i].y && a < uTurn[i].x) wet = min(wet, since((uTurn[i].x - a) / (uTurn[i].x - uTurn[i].y)));
  }
  float a = 0.0;
  for (int layer = 0; layer < 2; layer++) {
    float size = layer == 0 ? 46.0 : 24.0;
    vec2 q = p * size, id = floor(q), f = fract(q) - 0.5;
    float h = hash(id + float(layer) * 17.0);
    vec2 off = vec2(hash(id + 3.1), hash(id + 7.7)) * 0.5 - 0.25;
    float radius = 0.1 + 0.2 * hash(id + 11.3);
    float dist = length((f - off) * vec2(1.0, 0.82));
    float born = step(h * 1.5, wet);
    float drop = smoothstep(radius, radius * 0.72, dist);
    a = max(a, born * drop * (0.25 + 0.75 * smoothstep(radius * 0.2, radius, dist + (f.y - off.y) * 0.45)));
  }
  // The rubber leaves a thin film that dries while new drops come
  a = max(a, 0.16 * smoothstep(0.35, 0.0, wet));
  vec3 tint = mix(vec3(0.86, 0.9, 0.94), vec3(0.42, 0.44, 0.5), uDark);
  // Only on the glass itself, not over the pillars and the dashboard
  a *= smoothstep(0.0, 0.03, vUv.x - 0.035) * smoothstep(0.0, 0.03, 0.965 - vUv.x) * smoothstep(0.03, 0.08, vUv.y);
  gl_FragColor = vec4(tint, a * 0.42 * uAmount);
}`,
  });
}
