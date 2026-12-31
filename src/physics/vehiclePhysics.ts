import { blockOf, outlineOf } from './outline';
import { rest } from '../3d/pace';
import RAPIER from '@dimforge/rapier3d-simd-compat';
import * as THREE from 'three';
import type { BuildingColliderBox, StaticColliderSpec } from '../3d/worldBuilder';
import { computeOverallCondition } from '../game/economy';
import type { DamageState, DamageZone, SurfaceType, VehicleSpec, VehicleUpgrades } from '../types';

export interface VehicleControlInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  /** Before and in a turn: the car holds itself to this speed although the gas is held, m/s. */
  mostMs?: number | null;
}

export interface CollisionImpactEvent {
  intensity: number; // m/s delta
  zone: DamageZone;
  worldPoint: THREE.Vector3;
  isTraffic: boolean;
  trafficVehicleIndex: number;
  /** Into the surface that was touched, and the taxi's speed just before. */
  push?: { nx: number; nz: number; vx: number; vz: number };
  isPedestrian?: boolean;
  pedestrianIndex?: number;
}

/** One physics step. Slow frames take several, up to the limit; below that rate the game itself slows. */
const STEP_S = 1 / 60;
/** Weak devices take half as many, and those with fewer than ten pictures a second a third. */
export const STEPS = { fine: STEP_S, coarse: 1 / 30, long: 1 / 20 };
/** No picture is worked out for longer than this; the engine counts no longer ones either. */
const MAX_S = 0.25;
/** Walls of houses further off than this take no part. */
const WALL_RANGE_M = 32;
/** Posts, cars and people further from the taxi than this cannot touch it and are left out. */
const ACTIVE_RANGE_M = 32;
const CAR_RANGE_M = 36;
const PERSON_RANGE_M = 24;
/** Nothing covers more than this within one picture; what does has been set down there. */
const SET_DOWN_M = 6;
/** Slower than this, about 5 km/h, a touch does no harm. */
const LIGHT_MS = 1.4;
/** From this on the tyres lose their hold for a moment, and the car turns off what it hit. */
const STUN_MS = 5;
/** Edges of the car, so that it does not catch on the joints between houses. */
const ROUND_M = 0.05;
/** While something is being touched, only a real blow counts again. */
const AGAIN_MS = 3.5;
const SAME_TOUCH_S = 1;
/** Kerbs are 14 cm high; everything that can be hit is higher. */
const KERB_TOP_M = 0.3;

/** Slower than this the car only pushes somebody aside: 5 km/h. */
export const HIT_MS = 1.4;

/** A person hurts the car less than a wall does; the bonnet and the windscreen show the speed. */
export const personKnock = (speedMs: number): number => Math.max(4.5, Math.min(16, Math.abs(speedMs) * 0.85));

/** Radians a second that a blow from another car turns the taxi at most: the driver keeps hold of the wheel. */
const MOST_SPIN = 0.7;

/** Backwards no car goes faster than this: 22 km/h. */
const REVERSE_MOST_MS = 6.2;

/** Hardest braking and hardest cornering, in metres a second squared. A car on the road does 8 to 10; more is for keys, which know no half. */
const BRAKES_MOST = 14.5;
const TYRES_MOST = 15;

export class PhysicsSimulation {
  /** What engine or brake give just now, a kilo. */
  private pull = 0;
  /** Metres a second at which the tyres slide sideways, beyond what they do in any bend. */
  slip = 0;
  private stepDebt = 0;
  /** How the taxi drove before the last step; what is drawn lies between that and now. */
  private before = { forward: 0, steer: 0, spin: 0 };
  private posts: { desc: RAPIER.ColliderDesc; collider: RAPIER.Collider | null; x: number; z: number; reach: number; small?: boolean; gone?: boolean }[] = [];
  private parked = new Set<RAPIER.RigidBody>();
  private postsAt = new THREE.Vector3(Infinity, 0, 0);
  private lastSpeedMs = 0;
  private ray: RAPIER.Ray | null = null;
  private _beforePos = new THREE.Vector3();
  private _beforeQuat = new THREE.Quaternion();
  private world!: RAPIER.World;
  private eventQueue!: RAPIER.EventQueue;
  private playerBody!: RAPIER.RigidBody;
  private playerCollider!: RAPIER.Collider;
  private playerMirrors: RAPIER.Collider | null = null;
  private staticColliders: RAPIER.Collider[] = [];
  private trafficBodies: RAPIER.RigidBody[] = [];
  private trafficColliderMap = new Map<number, number>(); // collider handle -> traffic index
  private pedestrianBodies: RAPIER.RigidBody[] = [];
  private pedestrianColliderMap = new Map<number, number>(); // collider handle -> pedestrian index
  private initialized = false;

  private spec!: VehicleSpec;
  private upgrades: VehicleUpgrades = { engine: 0, handling: 0, armor: 0 };
  private steerAngle = 0;
  private wheelSpinRad = 0;
  private prevWheelCompressions = [0, 0, 0, 0];
  private prevForwardSpeed = 0;
  /** Seconds the physics has run; it stands still in a pause. */
  private simS = 0;
  get seconds(): number {
    return this.simS;
  }
  private lastKnockS = -Infinity;
  private lastKnockMs = 0;
  private stunnedUntil = -Infinity;
  /** When something was last touched: one of the cars by its number, everything that stands as -1. */
  private touched = new Map<number, number>();
  private personHitAt = new Map<number, number>();
  /** Where cars and people are to be at the end of the next frame. */
  private bound = new Map<RAPIER.RigidBody, { x: number; y: number; z: number; headingRad: number | null }>();

  // Scratch vectors to avoid per-frame GC allocations
  private _pos = new THREE.Vector3();
  private _quat = new THREE.Quaternion();
  private _outPos = new THREE.Vector3();
  private _outQuat = new THREE.Quaternion();
  private _trafficQuat = new THREE.Quaternion();
  private _trafficUp = new THREE.Vector3(0, 1, 0);
  private _vel = new THREE.Vector3();
  private _fwd = new THREE.Vector3();
  private _right = new THREE.Vector3();
  private _up = new THREE.Vector3();
  private _localVel = new THREE.Vector3();
  private _euler = new THREE.Euler(0, 0, 0, 'YXZ');

  /** Short steps of the car in the last picture, for `?fps=1`. */
  lastSteps = 0;
  private easing = 0;
  private stepS = STEP_S;
  set stepSeconds(seconds: number) {
    this.stepS = seconds;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.eventQueue = new RAPIER.EventQueue(true);
    this.initialized = true;
  }

  async buildCityColliders(
    buildings: BuildingColliderBox[],
    boundsRadius: number,
    staticSpecs: StaticColliderSpec[] = []
  ): Promise<void> {
    // Remove previous static colliders
    for (const c of this.staticColliders) {
      this.world.removeCollider(c, true);
    }
    this.staticColliders = [];
    this.walls = [];
    for (const p of this.posts) if (p.collider) this.world.removeCollider(p.collider, true);
    this.posts = [];
    this.postsAt.set(Infinity, 0, 0);

    // Ground plane slab aligned with top of road asphalt meshes (y = +0.02)
    const groundDesc = RAPIER.ColliderDesc.cuboid(boundsRadius * 2.5, 0.5, boundsRadius * 2.5)
      .setTranslation(0, -0.48, 0)
      .setFriction(0.0)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0.04);
    this.staticColliders.push(this.world.createCollider(groundDesc));

    if (staticSpecs.length > 0) {
      const tmpQuat = new THREE.Quaternion();
      const upAxis = new THREE.Vector3(0, 1, 0);
      for (const s of staticSpecs) {
        await rest();
        let desc: RAPIER.ColliderDesc;
        if (s.kind === 'trimesh') {
          desc = RAPIER.ColliderDesc.trimesh(
            s.vertices!,
            s.indices!,
            RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES
          );
        } else if (s.kind === 'cylinder') {
          desc = RAPIER.ColliderDesc.cylinder(
            Math.max(0.05, s.halfHeight ?? 1),
            Math.max(0.08, s.radius ?? 0.25)
          ).setTranslation(s.x, s.y, s.z);
        } else {
          desc = RAPIER.ColliderDesc.cuboid(
            Math.max(0.05, s.hx ?? 0.5),
            Math.max(0.04, s.hy ?? 0.5),
            Math.max(0.05, s.hz ?? 0.5)
          ).setTranslation(s.x, s.y, s.z);
          if (s.rotY) {
            tmpQuat.setFromAxisAngle(upAxis, s.rotY);
            desc.setRotation({ x: tmpQuat.x, y: tmpQuat.y, z: tmpQuat.z, w: tmpQuat.w });
          }
        }
        desc.setFriction(s.friction ?? 0.2).setRestitution(s.restitution ?? 0.14);
        if (s.kind === 'trimesh') {
          const wall = { collider: null as RAPIER.Collider | null, desc, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
          for (let i = 0; i < s.vertices!.length; i += 3) {
            wall.x0 = Math.min(wall.x0, s.vertices![i]);
            wall.x1 = Math.max(wall.x1, s.vertices![i]);
            wall.z0 = Math.min(wall.z0, s.vertices![i + 2]);
            wall.z1 = Math.max(wall.z1, s.vertices![i + 2]);
          }
          // Made one after the other where the taxi comes: all of them at once take a weak phone two seconds
          if (this.stepS === STEP_S) this.staticColliders.push((wall.collider = this.world.createCollider(desc)));
          this.walls.push(wall);
        }
        // Thousands of things stand in a city. They exist for the physics only while the taxi is near
        else this.posts.push({ desc, collider: null, x: s.x, z: s.z, reach: ACTIVE_RANGE_M + Math.hypot(s.hx ?? 0, s.hz ?? 0), small: s.small });
      }
    } else {
      for (const b of buildings) {
        const hw = (b.maxX - b.minX) / 2;
        const hd = (b.maxZ - b.minZ) / 2;
        const hh = Math.max(4, b.height / 2);
        const cx = (b.minX + b.maxX) / 2;
        const cz = (b.minZ + b.maxZ) / 2;
        const desc = RAPIER.ColliderDesc.cuboid(hw, hh, hd)
          .setTranslation(cx, hh, cz)
          .setFriction(0.2)
          .setRestitution(0.16);
        this.staticColliders.push(this.world.createCollider(desc));
      }
    }

    // Perimeter safety barriers outside city boundary so player cannot drive off edge of world
    const wallDist = boundsRadius + 10;
    const wallLen = boundsRadius * 2 + 40;
    const walls = [
      { x: 0, z: -wallDist, hx: wallLen / 2, hz: 2 },
      { x: 0, z: wallDist, hx: wallLen / 2, hz: 2 },
      { x: -wallDist, z: 0, hx: 2, hz: wallLen / 2 },
      { x: wallDist, z: 0, hx: 2, hz: wallLen / 2 },
    ];
    for (const w of walls) {
      const desc = RAPIER.ColliderDesc.cuboid(w.hx, 5, w.hz)
        .setTranslation(w.x, 2.5, w.z)
        .setRestitution(0.18);
      this.staticColliders.push(this.world.createCollider(desc));
    }
  }

  spawnPlayerVehicle(
    spec: VehicleSpec,
    upgrades: VehicleUpgrades,
    x: number,
    z: number,
    headingRad: number
  ): void {
    this.spec = spec;
    this.upgrades = { ...upgrades };
    if (this.playerBody) {
      this.world.removeRigidBody(this.playerBody);
    }

    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), headingRad);
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, 0.03, z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(0.12)
      .setAngularDamping(0.35)
      .setAdditionalMass(spec.massKg * 0.15)
      .setCcdEnabled(true);

    this.playerBody = this.world.createRigidBody(bodyDesc);

    // Lift chassis collider off the asphalt slightly so 4-corner wheel springs carry the car smoothly
    const groundClearance = Math.max(0.14, Math.min(0.24, spec.wheelRadius * 0.48));
    const halfBodyH = Math.max(0.28, (spec.chassisHeight - groundClearance) * 0.5);
    const { body, mirrors } = outlineOf(spec);
    const colliderDesc = RAPIER.ColliderDesc.roundConvexHull(blockOf(body, groundClearance, groundClearance + halfBodyH * 2, ROUND_M), ROUND_M)!
      .setFriction(0.0)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0.12)
      .setDensity(1.2)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);

    this.playerCollider = this.world.createCollider(colliderDesc, this.playerBody);
    this.playerMirrors = mirrors && this.world.createCollider(
      RAPIER.ColliderDesc.convexHull(blockOf(mirrors.outline, mirrors.from, mirrors.to))!.setFriction(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0.05).setDensity(0),
      this.playerBody
    );
    this.steerAngle = 0;
    this.wheelSpinRad = 0;
    this.before = { forward: 0, steer: 0, spin: 0 };
    this.prevForwardSpeed = 0;
    this.prevWheelCompressions = [
      spec.suspensionRest * 0.4,
      spec.suspensionRest * 0.4,
      spec.suspensionRest * 0.4,
      spec.suspensionRest * 0.4,
    ];
    this.touched.clear();
    this._pos.set(x, 0.03, z);
    this.stepDebt = 0;
    this.lastSpeedMs = 0;
    this.asleep = false;
    this.letGo();
  }

  updateVehicleUpgrades(upgrades: VehicleUpgrades): void {
    this.upgrades = { ...upgrades };
  }

  registerTrafficColliders(specs: VehicleSpec[]): void {
    for (const body of this.trafficBodies) {
      this.parked.delete(body);
      this.leaving.delete(body);
      this.bound.delete(body);
      this.world.removeRigidBody(body);
    }
    this.trafficBodies = [];
    this.trafficColliderMap.clear();

    specs.forEach((s, idx) => {
      const desc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0);
      const body = this.world.createRigidBody(desc);
      const { body: shape, mirrors } = outlineOf(s);
      const blocks = [blockOf(shape, 0.12, s.chassisHeight * 0.85), ...(mirrors ? [blockOf(mirrors.outline, mirrors.from, mirrors.to)] : [])];
      for (const block of blocks) {
        const colDesc = RAPIER.ColliderDesc.convexHull(block)!.setFriction(0.2).setRestitution(0.18).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
        this.trafficColliderMap.set(this.world.createCollider(colDesc, body).handle, idx);
      }
      this.trafficBodies.push(body);
    });
  }

  syncTrafficBody(index: number, x: number, y: number, z: number, headingRad: number): void {
    const body = this.trafficBodies[index];
    if (!body) return;
    if (this.wake(body, x, y, z, CAR_RANGE_M)) this.bound.set(body, { x, y, z, headingRad });
  }

  registerPedestrianColliders(count: number): void {
    for (const body of this.pedestrianBodies) {
      this.parked.delete(body);
      this.leaving.delete(body);
      this.bound.delete(body);
      this.world.removeRigidBody(body);
    }
    this.pedestrianBodies = [];
    this.pedestrianColliderMap.clear();

    for (let idx = 0; idx < count; idx++) {
      const desc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0);
      const body = this.world.createRigidBody(desc);
      // Use sensor collider so soft 70kg humans trigger real impact events without
      // generating infinite-mass kinematic launch impulses against a 1.4-ton taxi.
      const colDesc = RAPIER.ColliderDesc.cylinder(0.85, 0.2)
        .setTranslation(0, 0.85, 0)
        .setSensor(true)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      const col = this.world.createCollider(colDesc, body);
      this.pedestrianBodies.push(body);
      this.pedestrianColliderMap.set(col.handle, idx);
    }
  }

  syncPedestrianBody(index: number, x: number, y: number, z: number, active: boolean): void {
    const body = this.pedestrianBodies[index];
    if (!body) return;
    if (!active) {
      this.park(body);
    } else if (this.wake(body, x, y, z, PERSON_RANGE_M)) {
      this.bound.set(body, { x, y, z, headingRad: null });
    }
  }

  /** After something light: this speed, the heading from before the blow, and no turning. */
  holdLine(vx: number, vz: number): void {
    if (!this.playerBody) return;
    this.asleep = false;
    this.stoodS = 0;
    const { x, y, z, w } = this._beforeQuat;
    this.playerBody.setRotation({ x, y, z, w }, true);
    this.playerBody.setLinvel({ x: vx, y: 0, z: vz }, true);
    this.playerBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.lastSpeedMs = Math.hypot(vx, vz);
  }

  /** After a crash with something that gives way: the speed that is left, and a turn from a blow beside the middle. */
  carryOn(vx: number, vz: number, spin = 0): void {
    if (!this.playerBody) return;
    this.asleep = false;
    this.stoodS = 0;
    this.playerBody.setLinvel({ x: vx, y: 0, z: vz }, true);
    // The solver has already turned the taxi for the same blow, and for a wall instead of a car that gives way: once is enough
    this.playerBody.setAngvel({ x: 0, y: Math.max(-MOST_SPIN, Math.min(MOST_SPIN, spin)), z: 0 }, true);
    this.lastSpeedMs = Math.hypot(vx, vz);
  }

  /** Whether the small things on the pavement are there; on the plainest step nobody would see them. */
  hasFurniture = true;

  /** Something small has been knocked over and no longer stands in the way. */
  removeSmall(x: number, z: number): void {
    for (const p of this.posts) if (p.small && Math.hypot(p.x - x, p.z - z) < 0.05) {
      p.gone = true;
      if (p.collider) this.world.removeCollider(p.collider, true);
      p.collider = null;
    }
  }

  /** A city has over a thousand posts and trees; only those around the taxi are worth checking. */
  private walls: { collider: RAPIER.Collider | null; desc: RAPIER.ColliderDesc; x0: number; x1: number; z0: number; z1: number }[] = [];

  private refreshPosts(): void {
    if (this._pos.distanceToSquared(this.postsAt) < 15 * 15) return;
    this.postsAt.copy(this._pos);
    // Even one that is far off costs something in every step
    const { x, z } = this._pos;
    let made = 0;
    for (const w of this.walls) {
      const far = Math.hypot(Math.max(w.x0 - x, 0, x - w.x1), Math.max(w.z0 - z, 0, z - w.z1));
      if (!w.collider) {
        // One ahead of time every fifteen metres, and any that is needed now
        if (far >= WALL_RANGE_M && (far >= WALL_RANGE_M * 2 || made > 0)) continue;
        made++;
        this.staticColliders.push((w.collider = this.world.createCollider(w.desc)));
      }
      const near = far < WALL_RANGE_M;
      if (w.collider.isEnabled() !== near) w.collider.setEnabled(near);
    }
    for (const p of this.posts) {
      const near = !p.gone && (this.hasFurniture || !p.small) && Math.hypot(p.x - this._pos.x, p.z - this._pos.z) < p.reach;
      if (near && !p.collider) p.collider = this.world.createCollider(p.desc);
      else if (!near && p.collider) {
        this.world.removeCollider(p.collider, false);
        p.collider = null;
      }
    }
  }

  private starts = new Map<RAPIER.RigidBody, { x: number; y: number; z: number; q: THREE.Quaternion }>();

  /**
   * Cars and people cover the way of a frame in as many parts as the taxi does. In a single part
   * they would rush along several times too fast on a slow device, and hit that much harder.
   */
  private moveBound(part: number, first: boolean): void {
    if (first) {
      this.starts.clear();
      for (const body of this.bound.keys()) {
        const { x, y, z } = body.translation();
        const q = body.rotation();
        this.starts.set(body, { x, y, z, q: new THREE.Quaternion(q.x, q.y, q.z, q.w) });
      }
    }
    for (const [body, to] of this.bound) {
      const from = this.starts.get(body);
      if (!from) continue;
      body.setNextKinematicTranslation({ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part, z: from.z + (to.z - from.z) * part });
      if (to.headingRad === null) continue;
      const { x, y, z, w } = this._trafficQuat.setFromAxisAngle(this._trafficUp, to.headingRad).slerp(from.q, 1 - part);
      body.setNextKinematicRotation({ x, y, z, w });
    }
    if (part === 1) this.bound.clear();
  }

  /**
   * What the taxi has run into in this step. Only a real touch counts, and its strength is the
   * speed at which the two came together just before, straight into the surface. Braking, turning
   * or a slow device change nothing about that.
   */
  private feel(goes: RAPIER.Vector, turns: RAPIER.Vector): CollisionImpactEvent | null {
    let hardest: { closing: number; key: number; x: number; y: number; z: number; dx: number; dz: number; along: number } | null = null;
    const now = new Map<number, number>();
    const middle = this.playerBody.translation();
    for (const mine of this.playerMirrors ? [this.playerCollider, this.playerMirrors] : [this.playerCollider]) this.world.contactPairsWith(mine, (other) => {
      const key = this.trafficColliderMap.get(other.handle) ?? -1;
      const v = other.parent()?.linvel();
      this.world.contactPair(mine, other, (manifold, flipped) => {
        const n = manifold.normal();
        const flat = Math.hypot(n.x, n.z);
        // The road, and slopes that carry the car
        if (flat < 0.75) return;
        let pressed = false;
        for (let i = 0; i < manifold.numContacts(); i++) pressed ||= manifold.contactImpulse(i) > 0;
        if (!pressed) return;
        const sign = (flipped ? -1 : 1) / flat;
        const [dx, dz] = [n.x * sign, n.z * sign];
        for (let i = 0; i < manifold.numSolverContacts(); i++) {
          const p = manifold.solverContactPoint(i);
          // Kerbs end below this
          if (!p || p.y < KERB_TOP_M) continue;
          const [rx, rz] = [p.x - middle.x, p.z - middle.z];
          const vx = goes.x + turns.y * rz - (v?.x ?? 0);
          const vz = goes.z - turns.y * rx - (v?.z ?? 0);
          const closing = vx * dx + vz * dz;
          now.set(key, Math.max(now.get(key) ?? -Infinity, closing));
          if (!hardest || closing > hardest.closing) hardest = { closing, key, x: p.x, y: p.y, z: p.z, dx, dz, along: Math.abs(vx * dz - vz * dx) };
        }
      });
    });
    // TypeScript does not see what the callbacks have set
    const hit = hardest as { closing: number; key: number; x: number; y: number; z: number; dx: number; dz: number; along: number } | null;
    let event: CollisionImpactEvent | null = null;
    if (hit) {
      const fresh = this.simS - (this.touched.get(hit.key) ?? -Infinity) > SAME_TOUCH_S;
      // Along a wall: one scratch at the first touch, then nothing until something is really hit
      const scratch = fresh && hit.closing > 0.3 && hit.along > 5;
      // The joints between houses are no new knock for somebody who slides along them
      const joint = !fresh && hit.closing < 0.35 * Math.hypot(goes.x, goes.z);
      if (((hit.closing > (fresh ? LIGHT_MS : AGAIN_MS) && !joint) || scratch) && (this.simS - this.lastKnockS > 0.22 || hit.closing > this.lastKnockMs + 3)) {
        this.lastKnockS = this.simS;
        // A post right behind a bin is felt as well
        this.lastKnockMs = hit.closing;
        const right = hit.dx * this._right.x + hit.dz * this._right.z;
        const ahead = hit.dx * this._fwd.x + hit.dz * this._fwd.z;
        event = {
          // The car springs back a little, which is part of what everybody inside feels
          intensity: Math.max(LIGHT_MS, hit.closing) * 1.12,
          // Along a wall it is the side that is scratched, however the car stands to it
          zone: Math.abs(ahead) >= Math.abs(right) && !(hit.along > hit.closing && Math.abs(right) > 0.4) ? (ahead >= 0 ? 'front' : 'rear') : right >= 0 ? 'left' : 'right',
          worldPoint: new THREE.Vector3(hit.x, hit.y, hit.z),
          isTraffic: hit.key >= 0,
          trafficVehicleIndex: hit.key,
          isPedestrian: false,
          pedestrianIndex: -1,
          push: { nx: hit.dx, nz: hit.dz, vx: goes.x, vz: goes.z },
        };
        if (hit.closing > STUN_MS) this.stunnedUntil = this.simS + Math.min(0.6, hit.closing * 0.035);
      }
    }
    for (const key of now.keys()) this.touched.set(key, this.simS);
    return event;
  }

  /** Only bodies near the taxi take part in the simulation. Returns whether this one does. */
  private wake(body: RAPIER.RigidBody, x: number, y: number, z: number, range: number): boolean {
    if (Math.hypot(x - this._pos.x, z - this._pos.z) >= range) {
      this.park(body);
      return false;
    }
    // Placed directly: moving there within one step would hit everything on the way
    if (this.parked.delete(body)) {
      if (!body.isEnabled()) body.setEnabled(true);
      this.leaving.delete(body);
      body.setTranslation({ x, y, z }, false);
      return true;
    }
    // Set down somewhere else nearby: swept there within a step, at hundreds of metres a second, it would throw the taxi across the city
    const at = body.translation();
    if (Math.hypot(x - at.x, z - at.z) > SET_DOWN_M) body.setTranslation({ x, y, z }, false);
    return true;
  }

  /** Out of the way below ground, each in its own spot. A disabled body can leave its last contact behind. */
  private leaving = new Map<RAPIER.RigidBody, number>();
  /** Once a parked one has let go of whatever it touched it is taken out altogether. */
  private sendOff(): void {
    for (const [body, left] of this.leaving) {
      if (left > 0) this.leaving.set(body, left - 1);
      else {
        body.setEnabled(false);
        this.leaving.delete(body);
      }
    }
  }

  private park(body: RAPIER.RigidBody): void {
    if (this.parked.has(body)) return;
    this.parked.add(body);
    this.leaving.set(body, 3);
    this.bound.delete(body);
    body.setTranslation({ x: (body.handle % 97) * 8, y: -50, z: 0 }, false);
    body.setNextKinematicTranslation({ x: (body.handle % 97) * 8, y: -50, z: 0 });
  }

  applyPedestrianImpactDamping(retention = 0.82): void {
    if (!this.playerBody) return;
    const lv = this.playerBody.linvel();
    const av = this.playerBody.angvel();
    this.playerBody.setLinvel(
      { x: lv.x * retention, y: Math.min(lv.y, 0.2), z: lv.z * retention },
      true
    );
    this.playerBody.setAngvel(
      { x: av.x * 0.15, y: av.y * 0.5, z: av.z * 0.15 },
      true
    );
  }

  /**
   * Solid horizontal SAT/OBB collision between the player taxi and an emergency vehicle
   * (police cruiser / ambulance). Never launches the taxi skyward.
   */
  resolveVehicleObstacleCollision(
    obsX: number,
    obsZ: number,
    obsHeadingRad: number,
    obsHalfW: number,
    obsHalfL: number,
    obsVx = 0,
    obsVz = 0
  ): {
    collided: boolean;
    impactSpeed: number;
    pushObsX: number;
    pushObsZ: number;
    contactX: number;
    contactZ: number;
  } {
    const empty = {
      collided: false,
      impactSpeed: 0,
      pushObsX: 0,
      pushObsZ: 0,
      contactX: 0,
      contactZ: 0,
    };
    if (!this.playerBody || !this.spec) return empty;

    const pt = this.playerBody.translation();
    const pr = this.playerBody.rotation();
    const pHalfW = this.spec.chassisWidth * 0.46;
    const pHalfL = this.spec.chassisLength * 0.47;

    // Fast broadphase radius reject
    const dx = pt.x - obsX;
    const dz = pt.z - obsZ;
    const maxReach = Math.hypot(pHalfW, pHalfL) + Math.hypot(obsHalfW, obsHalfL) + 0.15;
    if (dx * dx + dz * dz > maxReach * maxReach) return empty;

    this._quat.set(pr.x, pr.y, pr.z, pr.w);
    this._euler.setFromQuaternion(this._quat, 'YXZ');
    const pH = this._euler.y;

    const pFx = Math.sin(pH);
    const pFz = Math.cos(pH);
    const pRx = Math.cos(pH);
    const pRz = -Math.sin(pH);

    const oFx = Math.sin(obsHeadingRad);
    const oFz = Math.cos(obsHeadingRad);
    const oRx = Math.cos(obsHeadingRad);
    const oRz = -Math.sin(obsHeadingRad);

    // 4 SAT separating axes on XZ plane
    const axes: [number, number][] = [
      [pRx, pRz],
      [pFx, pFz],
      [oRx, oRz],
      [oFx, oFz],
    ];

    let minOverlap = Infinity;
    let mtvX = 0;
    let mtvZ = 0;

    for (let i = 0; i < 4; i++) {
      const ax = axes[i][0];
      const az = axes[i][1];
      const distProj = dx * ax + dz * az;
      const pProj =
        Math.abs(pRx * ax + pRz * az) * pHalfW + Math.abs(pFx * ax + pFz * az) * pHalfL;
      const oProj =
        Math.abs(oRx * ax + oRz * az) * obsHalfW + Math.abs(oFx * ax + oFz * az) * obsHalfL;
      const overlap = pProj + oProj - Math.abs(distProj);
      if (overlap <= 0) return empty;
      if (overlap < minOverlap) {
        minOverlap = overlap;
        const sign = distProj >= 0 ? 1 : -1;
        mtvX = ax * sign;
        mtvZ = az * sign;
      }
    }

    this.asleep = false;
    this.stoodS = 0;
    // Separate both vehicles cleanly (player 55%, emergency vehicle 45%)
    const pad = 0.03;
    const sep = minOverlap + pad;
    const playerShift = sep * 0.55;
    const obsShift = sep * 0.45;

    this.playerBody.setTranslation(
      { x: pt.x + mtvX * playerShift, y: Math.min(pt.y, 0.25), z: pt.z + mtvZ * playerShift },
      true
    );

    const lv = this.playerBody.linvel();
    const av = this.playerBody.angvel();
    const relVx = lv.x - obsVx;
    const relVz = lv.z - obsVz;
    const closingSpeed = -(relVx * mtvX + relVz * mtvZ);
    const impactSpeed = Math.max(0, closingSpeed);

    if (closingSpeed > 0) {
      const bounce = closingSpeed * 1.18; // restitution ~0.18
      this.playerBody.setLinvel(
        {
          x: lv.x + mtvX * bounce * 0.72,
          y: Math.min(lv.y, 0.05),
          z: lv.z + mtvZ * bounce * 0.72,
        },
        true
      );
    } else {
      this.playerBody.setLinvel({ x: lv.x, y: Math.min(lv.y, 0.05), z: lv.z }, true);
    }
    this.playerBody.setAngvel(
      { x: av.x * 0.2, y: av.y * 0.55, z: av.z * 0.2 },
      true
    );

    return {
      collided: true,
      impactSpeed,
      pushObsX: -mtvX * obsShift,
      pushObsZ: -mtvZ * obsShift,
      contactX: (pt.x + obsX) * 0.5,
      contactZ: (pt.z + obsZ) * 0.5,
    };
  }

  step(
    dt: number,
    input: VehicleControlInput,
    surfaceType: SurfaceType = 'asphalt',
    conditionPercent = 100,
    lateralDamageBias = 0
  ): {
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
    speedKmh: number;
    forwardSpeedMs: number;
    steerAngleRad: number;
    wheelSpinRad: number;
    gear: string;
    rpmNormalized: number;
    impacts: CollisionImpactEvent[];
  } {
    const body = this.playerBody;
    const spec = this.spec;
    // The car always advances in equal steps, so it drives the same at any frame rate
    this.stepDebt = Math.min(this.stepDebt + dt, MAX_S);
    const substeps = (this.lastSteps = Math.floor(this.stepDebt / this.stepS + 1e-4));
    this.stepDebt = Math.max(0, this.stepDebt - substeps * this.stepS);
    const subDt = this.stepS;
    this.asleep = this.maySleep(input, substeps * subDt);
    // Nothing moves the taxi, and it moves nothing: half of all that a weak phone works out in a picture
    if (this.asleep) this.simS += substeps * subDt;
    this.refreshPosts();
    this.world.timestep = subDt;

    let knock: CollisionImpactEvent | null = null;

    // Surface & heavy-damage handling modifiers
    const surfaceGripMult =
      surfaceType === 'asphalt' ? 1.0 : surfaceType === 'wet' ? 0.78 : 0.68;
    const surfaceBrakeMult =
      surfaceType === 'asphalt' ? 1.0 : surfaceType === 'wet' ? 0.82 : 0.76;
    const surfaceDragMult =
      surfaceType === 'asphalt' ? 1.0 : surfaceType === 'wet' ? 1.08 : 1.55;

    const damagePenaltyFrac =
      conditionPercent < 70 ? Math.min(1, (70 - Math.max(0, conditionPercent)) / 70) : 0;
    const damageEngineMult = 1 - damagePenaltyFrac * 0.3;
    const damageBrakeMult = 1 - damagePenaltyFrac * 0.2;
    const damageGripMult = 1 - damagePenaltyFrac * 0.18;

    const engineMult = (1 + this.upgrades.engine * 0.14) * damageEngineMult;
    const handlingMult = (1 + this.upgrades.handling * 0.16) * surfaceGripMult * damageGripMult;
    const topSpeedMs =
      (spec.topSpeedKmh * (1 + this.upgrades.engine * 0.08) * (1 - damagePenaltyFrac * 0.22)) /
      3.6;

    const bodyMass = Math.max(120, body.mass());
    const yawInertia =
      bodyMass * ((spec.chassisWidth * spec.chassisWidth + spec.chassisLength * spec.chassisLength) / 12);
    const pitchInertia =
      bodyMass * ((spec.chassisHeight * spec.chassisHeight + spec.chassisLength * spec.chassisLength) / 12);
    const rollInertia =
      bodyMass * ((spec.chassisWidth * spec.chassisWidth + spec.chassisHeight * spec.chassisHeight) / 12);

    const halfWb = spec.wheelbase * 0.5;
    const halfTr = Math.max(0.45, spec.trackWidth * 0.5);
    const wheelLocalPositions = [
      [halfTr, halfWb],
      [-halfTr, halfWb],
      [halfTr, -halfWb],
      [-halfTr, -halfWb],
    ];
    const rayStartY = spec.wheelRadius + spec.suspensionRest;
    const staticSag = Math.max(0.06, spec.suspensionRest * 0.42);
    const nominalRestLen = rayStartY + staticSag;
    const maxRayLen = nominalRestLen + 0.1;
    const springK = (bodyMass * 9.81) / (4 * staticSag);
    const damperC = 2 * 0.72 * Math.sqrt(springK * (bodyMass * 0.25));

    let lastVFwd = this.prevForwardSpeed;
    // Without a whole step in this picture the last two stay the ones to look between
    let lastSpeedMs = this.lastSpeedMs;

    // Only a fast car could pass through something between two steps
    body.enableCcd(this.lastSpeedMs > 9);
    for (let s = 0; s < (this.asleep ? 0 : substeps); s++) {
      const t = body.translation();
      const r = body.rotation();
      const lv = body.linvel();
      const av = body.angvel();
      this._pos.set(t.x, t.y, t.z);
      this._quat.set(r.x, r.y, r.z, r.w);
      this._vel.set(lv.x, lv.y, lv.z);

      // Local basis vectors (+Z forward, +X left, +Y up)
      this._fwd.set(0, 0, 1).applyQuaternion(this._quat);
      this._right.set(1, 0, 0).applyQuaternion(this._quat);
      this._up.set(0, 1, 0).applyQuaternion(this._quat);

      const vFwd = this._vel.dot(this._fwd);
      const vLat = this._vel.dot(this._right);
      const speedMs = Math.hypot(vFwd, vLat);
      lastVFwd = vFwd;
      lastSpeedMs = this.lastSpeedMs = speedMs;
      this.before = { forward: vFwd, steer: this.steerAngle, spin: this.wheelSpinRad };
      this._beforePos.copy(this._pos);
      this._beforeQuat.copy(this._quat);

      const longAccel = (vFwd - this.prevForwardSpeed) / subDt;
      this.prevForwardSpeed = vFwd;
      const latAccel = vFwd * av.y;

      // 1. 4-Corner Raycast Spring-Damper Suspension
      let groundedWheels = 0;
      let totalSpringForce = 0;

      for (let i = 0; i < 4; i++) {
        const [wx, wz] = wheelLocalPositions[i];
        this._localVel.set(wx, rayStartY, wz).applyQuaternion(this._quat).add(this._pos);
        const ray = (this.ray ??= new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }));
        ray.origin.x = this._localVel.x;
        ray.origin.y = this._localVel.y;
        ray.origin.z = this._localVel.z;
        ray.dir.x = -this._up.x;
        ray.dir.y = -this._up.y;
        ray.dir.z = -this._up.z;
        const hit = this.world.castRay(
          ray,
          maxRayLen,
          true,
          RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
          undefined,
          undefined,
          this.playerBody
        );
        if (hit) {
          groundedWheels++;
          const compression = THREE.MathUtils.clamp(
            nominalRestLen - hit.timeOfImpact,
            0,
            spec.suspensionRest * 1.25
          );
          const compVel = (compression - this.prevWheelCompressions[i]) / subDt;
          this.prevWheelCompressions[i] = compression;

          const wheelForce = THREE.MathUtils.clamp(
            compression * springK + compVel * damperC,
            0,
            bodyMass * 9.81 * 0.65
          );
          totalSpringForce += wheelForce;
        } else {
          this.prevWheelCompressions[i] = 0;
        }
      }

      if (groundedWheels > 0) {
        body.applyImpulse(
          {
            x: this._up.x * totalSpringForce * subDt,
            y: this._up.y * totalSpringForce * subDt,
            z: this._up.z * totalSpringForce * subDt,
          },
          true
        );
      }

      // 2. Dynamic Suspension Pitch & Roll Stabilization (subtle nose-dive / body-roll feel, anti-flip)
      this._euler.setFromQuaternion(this._quat, 'YXZ');
      const targetPitch =
        groundedWheels > 0 ? THREE.MathUtils.clamp(-longAccel * 0.0028, -0.042, 0.042) : 0;
      const targetRoll =
        groundedWheels > 0 ? THREE.MathUtils.clamp(latAccel * 0.0042, -0.055, 0.055) : 0;
      const pitchError = targetPitch - this._euler.x;
      const rollError = targetRoll - this._euler.z;
      const localAngPitch = av.x * this._right.x + av.z * this._right.z;
      const localAngRoll = av.x * this._fwd.x + av.z * this._fwd.z;
      const pitchTorque = (pitchError * 36 - localAngPitch * 8.5) * pitchInertia * subDt;
      const rollTorque = (rollError * 44 - localAngRoll * 9.5) * rollInertia * subDt;
      body.applyTorqueImpulse(
        {
          x: this._right.x * pitchTorque + this._fwd.x * rollTorque,
          y: 0,
          z: this._right.z * pitchTorque + this._fwd.z * rollTorque,
        },
        true
      );

      // 3. Responsive Speed-Sensitive Steering Rack + Counter-Steer Assist
      // Preserve full turn authority through city speeds (0..40 km/h), smooth taper at highway speed
      const speedSteerFactor = 1.0 - THREE.MathUtils.clamp((speedMs - 11) / 46, 0, 0.46);
      // Keep straight-road driving perfectly neutral (no involuntary lateral pull from damage)
      void lateralDamageBias;
      const targetSteer = input.steer * spec.maxSteerAngleRad * speedSteerFactor;

      const isCounterSteering = input.steer !== 0 && input.steer * av.y < -0.15;
      const steerRate =
        Math.abs(input.steer) > 0.02 ? (isCounterSteering ? 18.0 : 13.0) : 16.5;
      this.steerAngle = THREE.MathUtils.lerp(
        this.steerAngle,
        targetSteer,
        1 - Math.exp(-steerRate * subDt)
      );
      if (Math.abs(input.steer) <= 0.01 && Math.abs(this.steerAngle) < 0.0005) {
        this.steerAngle = 0;
      }

      // 4. Longitudinal Drive / Brake / Reverse & Bicycle Yaw Cornering
      if (groundedWheels > 0) {
        const accelScale = (spec.accelerationForce / spec.massKg) * 4.4;
        // No tyre of a street car stops it harder than this
        const brakeScale = Math.min(BRAKES_MOST, (spec.brakeForce / spec.massKg) * 4.9) * surfaceBrakeMult * damageBrakeMult;
        let driveForce = 0;

        if (input.throttle > 0.01) {
          if (vFwd < -0.8) {
            driveForce = brakeScale * bodyMass * input.throttle;
          } else if (speedMs < topSpeedMs) {
            const torqueCurve = Math.max(0.32, 1 - (speedMs / topSpeedMs) * 0.64);
            driveForce =
              accelScale *
              engineMult *
              (surfaceType === 'shoulder' ? 0.85 : 1.0) *
              torqueCurve *
              input.throttle *
              bodyMass;
          }
        }

        if (input.brake > 0.01) {
          if (vFwd > 0.85) {
            driveForce = -brakeScale * bodyMass * input.brake;
          } else if (!input.handbrake && vFwd > -REVERSE_MOST_MS) {
            // Off at once, for whoever stands before a wall, then less and less towards the most a reverse gear does
            driveForce = -accelScale * 0.5 * (1 - 0.75 * Math.max(0, -vFwd / REVERSE_MOST_MS)) * damageEngineMult * input.brake * bodyMass;
          }
        }

        // An engine pulls and a brake bites within a moment, not from one step to the next; both let go sooner
        const asked = driveForce / bodyMass;
        const rate = asked === 0 || asked * this.pull < 0 ? 22 : Math.abs(asked) < Math.abs(this.pull) ? 14 : asked * vFwd < 0 ? 24 : 11;
        this.pull += (asked - this.pull) * (1 - Math.exp(-rate * subDt));
        if (asked === 0 && Math.abs(this.pull) < 0.05) this.pull = 0;
        driveForce = this.pull * bodyMass;

        // Taken off softly by itself; the brakes make no sound and the lamps stay dark
        const over = input.mostMs == null ? -1 : vFwd - input.mostMs;
        this.easing += ((over > -0.6 ? 1 : 0) - this.easing) * Math.min(1, subDt * 14);
        if (over > -0.6 && vFwd > 1) {
          const slower = Math.min(11.5, Math.max(0, over + 0.15) * 7) * this.easing;
          driveForce = Math.min(driveForce * Math.max(0, Math.min(1, -over / 0.6)), driveForce) - slower * bodyMass;
        }

        if (input.handbrake) {
          driveForce -= Math.sign(vFwd) * Math.min(Math.abs(vFwd) * 15, brakeScale * 1.15) * bodyMass;
        }

        // Gentle rolling resistance when coasting, snapping tiny creep cleanly to full stop
        if (input.throttle < 0.01 && input.brake < 0.01) {
          if (!input.handbrake && Math.abs(vFwd) < 0.14 && Math.abs(vLat) < 0.14) {
            body.setLinvel({ x: 0, y: Math.min(lv.y, 0), z: 0 }, true);
            driveForce = 0;
          } else {
            const coastDrag = Math.abs(vFwd) < 2.8 ? 4.2 : 1.7;
            driveForce -= vFwd * coastDrag * surfaceDragMult * bodyMass;
          }
        } else if (surfaceType !== 'asphalt') {
          driveForce -= vFwd * 0.4 * (surfaceDragMult - 1) * bodyMass;
        }

        // Progressive lateral tire grip + mild cornering drive assist so turns hold momentum cleanly
        const stunned = this.simS < this.stunnedUntil;
        const lateralGrip = (stunned ? 2.2 : input.handbrake ? 3.8 : 12.2) * spec.handlingGrip * handlingMult;
        // Beyond what the tyres hold the car runs wide instead of turning as if on rails
        const holds = TYRES_MOST * spec.handlingGrip * handlingMult;
        const lateralForce = THREE.MathUtils.clamp(-vLat * lateralGrip, -holds, holds) * bodyMass;
        this.slip = stunned ? 0 : Math.max(0, Math.abs(vLat) - 0.9);

        body.applyImpulse(
          {
            x: (this._fwd.x * driveForce + this._right.x * lateralForce) * subDt,
            y: 0,
            z: (this._fwd.z * driveForce + this._right.z * lateralForce) * subDt,
          },
          true
        );

        // Bicycle-model Yaw Torque (vFwd naturally reverses sign when backing up -> NO reverse double-negative!)
        const absFwd = Math.abs(vFwd);
        if (stunned) {
          // It turns by the blow alone, slower and slower
          body.setAngvel({ x: av.x, y: av.y * Math.exp(-2.2 * subDt), z: av.z }, true);
        } else if (absFwd > 0.16 || Math.abs(input.steer) > 0.05) {
          const turnRollSpeed =
            absFwd > 0.28
              ? vFwd
              : input.throttle > 0.1
                ? 1.9
                : input.brake > 0.1
                  ? -1.6
                  : vFwd;
          const effectiveWheelbase = spec.wheelbase * 0.78;
          const maxYaw = input.handbrake ? 3.25 : 2.65;
          const desiredYawRate = THREE.MathUtils.clamp(
            (turnRollSpeed / effectiveWheelbase) *
              Math.tan(this.steerAngle) *
              (input.handbrake ? 1.35 : 1.12),
            -maxYaw,
            maxYaw
          );
          const yawDiff = desiredYawRate - av.y;
          const yawGain =
            Math.abs(input.steer) > 0.02 ? (input.handbrake ? 11.5 : 14.5) : 18.0;
          const yawImpulse = THREE.MathUtils.clamp(
            yawDiff * yawGain * yawInertia * subDt,
            -yawInertia * 12 * subDt,
            yawInertia * 12 * subDt
          );
          body.applyTorqueImpulse({ x: 0, y: yawImpulse, z: 0 }, true);
        } else if (Math.abs(input.steer) <= 0.01 && Math.abs(this.steerAngle) === 0 && Math.abs(av.y) < 0.02) {
          body.setAngvel({ x: av.x, y: 0, z: av.z }, true);
        }
      }

      this.moveBound((s + 1) / substeps, s === 0);
      const goes = body.linvel();
      const turns = body.angvel();
      this.world.step(this.eventQueue);
      if (this.leaving.size) this.sendOff();
      this.simS += subDt;
      this.wheelSpinRad += (vFwd / spec.wheelRadius) * subDt;
      const felt = this.feel(goes, turns);
      if (felt && (!knock || felt.intensity > knock.intensity)) knock = felt;

      // Anti-fly & anti-flip ground stability clamp so no collision can launch the car skyward
      const pt = body.translation();
      const plv = body.linvel();
      const pav = body.angvel();
      if (pt.y > 0.36 || pt.y < -0.06) {
        const clampedY = THREE.MathUtils.clamp(pt.y, -0.04, 0.36);
        body.setTranslation({ x: pt.x, y: clampedY, z: pt.z }, true);
        const clampedVy = pt.y > 0.36 ? Math.min(plv.y, 0.0) : Math.max(plv.y, 0.0);
        body.setLinvel({ x: plv.x, y: clampedVy, z: plv.z }, true);
      } else if (plv.y > 1.8) {
        body.setLinvel({ x: plv.x, y: 1.8, z: plv.z }, true);
      }

      if (Math.abs(pav.x) > 2.2 || Math.abs(pav.z) > 2.2 || Math.abs(pav.y) > 3.5) {
        body.setAngvel(
          {
            x: THREE.MathUtils.clamp(pav.x, -2.2, 2.2),
            y: THREE.MathUtils.clamp(pav.y, -3.5, 3.5),
            z: THREE.MathUtils.clamp(pav.z, -2.2, 2.2),
          },
          true
        );
      }

      const pr = body.rotation();
      this._quat.set(pr.x, pr.y, pr.z, pr.w);
      this._euler.setFromQuaternion(this._quat, 'YXZ');
      if (Math.abs(this._euler.x) > 0.14 || Math.abs(this._euler.z) > 0.16) {
        this._euler.x = THREE.MathUtils.clamp(this._euler.x, -0.14, 0.14);
        this._euler.z = THREE.MathUtils.clamp(this._euler.z, -0.16, 0.16);
        this._quat.setFromEuler(this._euler);
        body.setRotation(
          { x: this._quat.x, y: this._quat.y, z: this._quat.z, w: this._quat.w },
          true
        );
      }
    }

    const impacts: CollisionImpactEvent[] = [];
    let hitPedestrianIdx = -1;
    if (!this.asleep) this.eventQueue.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      if (h1 === this.playerCollider.handle) {
        if (this.pedestrianColliderMap.has(h2)) {
          hitPedestrianIdx = this.pedestrianColliderMap.get(h2)!;
        }
      } else if (h2 === this.playerCollider.handle) {
        if (this.pedestrianColliderMap.has(h1)) {
          hitPedestrianIdx = this.pedestrianColliderMap.get(h1)!;
        }
      }
    });
    if (!this.asleep) this.eventQueue.drainContactForceEvents(() => {});

    // Reliable fallback for sensor overlap across substeps (zero launch impulse)
    if (hitPedestrianIdx < 0 && !this.asleep) {
      for (let i = 0; i < this.pedestrianBodies.length; i++) {
        const pb = this.pedestrianBodies[i];
        if (this.parked.has(pb)) continue;
        const pCol = pb.collider(0);
        if (pCol && this.world.intersectionPair(this.playerCollider, pCol)) {
          hitPedestrianIdx = i;
          break;
        }
      }
    }

    const ft = body.translation();
    const fr = body.rotation();
    this._pos.set(ft.x, ft.y, ft.z);
    this._quat.set(fr.x, fr.y, fr.z, fr.w);
    this._fwd.set(0, 0, 1).applyQuaternion(this._quat);
    this._right.set(1, 0, 0).applyQuaternion(this._quat);

    // Somebody who is overlapped counts once, not again in every frame until the car has passed
    const newPerson = hitPedestrianIdx >= 0 && this.simS - (this.personHitAt.get(hitPedestrianIdx) ?? -Infinity) > 1.5;
    if (hitPedestrianIdx >= 0 && (lastSpeedMs > HIT_MS || !newPerson)) this.personHitAt.set(hitPedestrianIdx, this.simS);
    if (newPerson && lastSpeedMs > HIT_MS) {
      impacts.push({
        intensity: personKnock(lastSpeedMs),
        zone: lastVFwd >= 0 ? 'front' : 'rear',
        worldPoint: this._pos.clone(),
        isTraffic: false,
        trafficVehicleIndex: -1,
        isPedestrian: true,
        pedestrianIndex: hitPedestrianIdx,
      });
    } else if (knock) impacts.push(knock);

    const speedKmh = lastSpeedMs * 3.6;

    // Gear & RPM calculation
    let gear = 'N';
    let rpmNormalized = 0.18;
    if (lastVFwd < -0.5) {
      gear = 'R';
      rpmNormalized = Math.min(0.95, 0.25 + Math.abs(lastVFwd) / 14);
    } else if (speedKmh < 2 && input.throttle < 0.05) {
      gear = 'N';
      rpmNormalized = 0.16;
    } else {
      const ratios = [25, 52, 85, 122, 165, 220];
      let gIdx = ratios.findIndex((lim) => speedKmh < lim);
      if (gIdx === -1) gIdx = ratios.length - 1;
      gear = String(gIdx + 1);
      const prevLim = gIdx === 0 ? 0 : ratios[gIdx - 1];
      const curLim = ratios[gIdx];
      rpmNormalized = THREE.MathUtils.clamp(
        0.28 + ((speedKmh - prevLim) / (curLim - prevLim)) * 0.68,
        0.2,
        0.98
      );
    }

    // Shown a fraction between the last two steps; a jump, such as a respawn, is shown at once
    const part = this.stepDebt / this.stepS;
    this._outPos.copy(this._pos);
    this._outQuat.copy(this._quat);
    if (this._beforePos.distanceToSquared(this._pos) < 4) {
      this._outPos.lerpVectors(this._beforePos, this._pos, part);
      this._outQuat.slerpQuaternions(this._beforeQuat, this._quat, part);
    }

    const now = this.playerBody.linvel();
    const forwardNow = now.x * this._fwd.x + now.y * this._fwd.y + now.z * this._fwd.z;
    const { before } = this;
    return {
      position: this._outPos,
      quaternion: this._outQuat,
      speedKmh,
      forwardSpeedMs: before.forward + (forwardNow - before.forward) * part,
      steerAngleRad: before.steer + (this.steerAngle - before.steer) * part,
      wheelSpinRad: before.spin + (this.wheelSpinRad - before.spin) * part,
      gear,
      rpmNormalized,
      impacts,
    };
  }

  applyDamageFromImpact(
    current: DamageState,
    impact: CollisionImpactEvent
  ): DamageState {
    const armorReduction = 1 - this.upgrades.armor * 0.18;
    const rawDmg = Math.min(34, Math.max(2, (impact.intensity - 2.0) * 3.2)) * armorReduction;
    const next: DamageState = { ...current };

    if (impact.zone === 'front') {
      next.front = Math.min(100, Math.round(next.front + rawDmg));
      if (rawDmg > 11) {
        next.windshield = Math.min(100, Math.round(next.windshield + rawDmg * 0.45));
      }
    } else if (impact.zone === 'rear') {
      next.rear = Math.min(100, Math.round(next.rear + rawDmg));
    } else if (impact.zone === 'left') {
      next.left = Math.min(100, Math.round(next.left + rawDmg));
    } else if (impact.zone === 'right') {
      next.right = Math.min(100, Math.round(next.right + rawDmg));
    }

    next.overallCondition = computeOverallCondition(next);
    return next;
  }

  /** Where the standing car is held; null while it moves. */
  private stoodAt: { x: number; z: number } | null = null;

  letGo(): void {
    this.stoodAt = null;
    this.stoodS = 0;
  }

  /** On weak devices a taxi that is held is not worked out at all, until a pedal, the wheel or a car wakes it. */
  private asleep = false;
  private stoodS = 0;

  private maySleep(input: VehicleControlInput, seconds: number): boolean {
    const quiet = this.stepS !== STEP_S && this.stoodAt && this.lastSpeedMs < 0.02 && input.throttle < 0.02 && Math.abs(input.steer) < 0.01 && Math.abs(this.steerAngle) < 0.001;
    this.stoodS = quiet ? this.stoodS + seconds : 0;
    // Until the springs have settled
    if (this.stoodS < 1.2) return false;
    for (const [body, to] of this.bound) {
      // People cannot move a car
      if (to.headingRad === null || Math.hypot(to.x - this._pos.x, to.z - this._pos.z) > 9) continue;
      const at = body.translation();
      if (Math.hypot(at.x - to.x, at.z - to.z) > 0.01) return false;
    }
    return true;
  }

  /** A car slower than `slowMs` stays exactly where it is. */
  holdStill(slowMs: number): void {
    if (this.asleep && this.stoodAt) return;
    const v = this.playerBody.linvel();
    const at = this.playerBody.translation();
    // Held before, but something has knocked it on
    if (Math.hypot(v.x, v.z) > slowMs || (this.stoodAt && Math.hypot(at.x - this.stoodAt.x, at.z - this.stoodAt.z) > 0.15)) {
      this.stoodAt = null;
      return;
    }
    this.stoodAt ??= { x: at.x, z: at.z };
    this.playerBody.setTranslation({ x: this.stoodAt.x, y: at.y, z: this.stoodAt.z }, true);
    this.playerBody.setLinvel({ x: 0, y: Math.min(0, v.y), z: 0 }, true);
    this.playerBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  resetVehicleUpright(x: number, z: number, headingRad: number): void {
    this.pull = this.slip = 0;
    this.asleep = false;
    this.letGo();
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), headingRad);
    this.playerBody.setTranslation({ x, y: 0.03, z }, true);
    this.playerBody.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.playerBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steerAngle = 0;
    this.prevForwardSpeed = 0;
    this.before = { forward: 0, steer: 0, spin: this.wheelSpinRad };
  }
}
