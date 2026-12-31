import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import { Physics } from './core/physics.ts';
import { LEVELS, level, settings, share, tune, tuneDown } from './core/settings.ts';
import { debugText, hint, place, position, problem, progress, rate, screen, speed } from './core/store.ts';
import { Follow } from './player/camera.ts';
import { input } from './player/input.ts';
import { Sound } from './core/sound.ts';
import { Life, type Will } from './life.ts';
import type { Actor } from './people/actor.ts';
import { Crowd } from './people/crowd.ts';
import { Walker } from './player/walker.ts';
import { Fleet, type CarPose } from './vehicles/fleet.ts';
import { Blobs } from './world/blobs.ts';
import { makeGround } from './world/ground.ts';
import { fetchWithProgress, type SectorPack } from './world/pack.ts';
import { Sky } from './world/sky.ts';
import { air, loadSurfaces } from './world/surface.ts';
import { Town } from './world/town.ts';

const STEP = 1 / 60;
/** Bytes of the start pack, for a true bar; a wrong guess only makes the bar uneven */
const EXPECT = 8_600_000;

export class Game {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: FreeCamera;
  pack!: SectorPack;
  physics!: Physics;
  walker!: Walker;
  follow!: Follow;
  town!: Town;
  sky!: Sky;
  life!: Life;
  readonly sound = new Sound();
  crowd!: Crowd;
  fleet!: Fleet;
  blobs!: Blobs;
  stageCars: CarPose[] = [];
  /** For the picture of a stage: these are drawn instead of the town's people */
  stage: Actor[] | null = null;
  /** Only for pictures: an eye without a body */
  free: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null;
  hidden = false;
  private rest = 0;
  private clock = 0;
  private counters?: SceneInstrumentation;

  constructor(canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, level() !== 'low', { antialias: level() !== 'low', powerPreference: 'high-performance', stencil: false, audioEngine: false }, false);
    this.scene = new Scene(this.engine, { useGeometryUniqueIdsMap: true, useMaterialMeshMap: true, useClonedMeshMap: true });
    this.scene.skipPointerMovePicking = this.scene.skipPointerDownPicking = this.scene.skipPointerUpPicking = true;
    this.camera = new FreeCamera('eye', new Vector3(0, 2, 0), this.scene);
    this.camera.minZ = 0.12;
    this.camera.inputs.clear();
    if (new URLSearchParams(location.search).has('debug')) {
      this.counters = new SceneInstrumentation(this.scene);
    }
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.sound.sleep(); else this.sound.wake(); });
    this.engine.onContextLostObservable.add(() => { input.release(); if (screen.get() === 'play') screen.set('pause'); });
    this.resize();
    settings.on(() => this.resize());
    tune.on(() => this.resize());
    screen.on(() => { if (screen.get() !== 'play') this.sound.hush(); else if (!this.started) this.glide = 1; });
    addEventListener('resize', () => this.resize());
  }

  resize(): void {
    const { scale } = LEVELS[level()];
    this.engine.setHardwareScalingLevel(1 / (Math.min(scale, devicePixelRatio || 1) * share()));
    this.engine.resize();
    // The same width of street upright and lying: a narrow screen gets a taller angle
    const wide = this.engine.getAspectRatio(this.camera);
    this.camera.fov = wide > 1 ? 0.95 : Math.min(1.25, 0.95 + (1 - wide) * 0.45);
    const far = LEVELS[level()].sight;
    this.camera.maxZ = far * 1.15;
    air.far = far;
  }

  async load(): Promise<void> {
    let bytes = 0;
    const add = (n: number) => progress.set(Math.min(0.9, (bytes += n) / EXPECT));
    const q = LEVELS[level()];
    const [json, picture, table, blob, folk, folkBlob, cars, carBlob, surfaces] = await Promise.all([
      fetchWithProgress('/packs/s01.json', add),
      fetchWithProgress('/packs/s01-ground.png', add),
      fetchWithProgress('/packs/kit.json', add),
      fetchWithProgress('/packs/kit.bin', add),
      fetchWithProgress('/packs/people.json', add),
      fetchWithProgress('/packs/people.bin', add),
      fetchWithProgress('/packs/cars.json', add),
      fetchWithProgress('/packs/cars.bin', add),
      loadSurfaces(this.scene, q.texture, q.shadows > 0, add),
      Physics.load(),
    ]);
    const read = (b: ArrayBuffer) => JSON.parse(new TextDecoder().decode(b));
    this.pack = read(json);
    this.sky = new Sky(this.scene, surfaces.noise);
    this.sky.setShadows(q.shadows, q.shade);
    this.town = new Town(this.scene, this.pack, read(table), blob, surfaces, this.sky);
    this.physics = new Physics(this.pack, this.town.plan.houses, this.town.plan.streets.items);
    this.walker = new Walker(this.physics, this.pack.start[0], this.pack.start[1]);
    this.follow = new Follow(this.camera, this.physics);
    this.follow.yaw = this.pack.start[2];
    const url = URL.createObjectURL(new Blob([picture], { type: 'image/png' }));
    await makeGround(this.scene, this.pack, url, surfaces);
    URL.revokeObjectURL(url);
    this.town.update(this.walker.now.x, this.walker.now.z, level());
    await this.town.settle();
    this.crowd = new Crowd(this.scene, read(folk), folkBlob);
    this.fleet = new Fleet(this.scene, read(cars), carBlob, surfaces.cars, surfaces.glass);
    this.blobs = new Blobs(this.scene);
    this.life = new Life(this.physics, this.pack, this.town.plan.streets.parked, this.crowd.table, this.fleet.table, this.walker, this.town.plan.streets.posts);
    this.life.heading = this.follow.yaw;
    this.crowd.full = q.full;
    this.life.counts = { traffic: q.traffic, people: q.people, posts: q.posts };
    this.life.eye = { x: this.walker.now.x, z: this.walker.now.z, yaw: this.follow.yaw };
    this.life.arrive();
    progress.set(0.95);
    await this.scene.whenReadyAsync();
    progress.set(1);
  }

  start(): void {
    this.engine.runRenderLoop(() => {
      const dt = this.engine.getDeltaTime() / 1000;
      this.measure(dt);
      try { this.frame(Math.min(0.1, dt)); } catch (e) {
        this.engine.stopRenderLoop();
        problem.set(String((e as Error)?.stack ?? e));
        screen.set('error');
        throw e;
      }
    });
  }

  private span = 0;
  private frames = 0;
  private calm = 0;
  /** Counts frames while one plays. Four seconds under 27 a second, after the first ones: Auto goes one step down. */
  private measure(dt: number): void {
    if (screen.get() !== 'play' || dt > 0.6) { this.span = this.frames = 0; this.calm = 5; return; }
    if (this.calm > 0) { this.calm -= dt; return; }
    this.span += dt; this.frames++;
    if (this.span < 4) return;
    const f = this.frames / this.span;
    this.span = this.frames = 0;
    if (f < 27) { tuneDown(); this.calm = 2; }
  }

  /** Behind title and main menu the street lives on, seen by a slow camera */
  private get showing(): boolean { return !this.started; }
  started = false;
  private film = 0;
  /** From 1 to 0 the eye comes down from there to the player */
  private glide = 0;

  frame(dt: number): void {
    if (screen.get() === 'play') this.started = true;
    else if (this.showing && screen.get() !== 'loading' && !this.free) {
      this.film += dt;
      this.rest = Math.min(this.rest + dt, STEP * 5);
      this.will.x = this.will.y = 0; this.will.jump = this.will.use = this.will.brake = false;
      while (this.rest >= STEP) { this.rest -= STEP; this.life.step(STEP, this.will); }
    }
    if (screen.get() === 'play') {
      input.poll(dt);
      this.follow.look(input.look.x, input.look.y, dt);
      this.rest = Math.min(this.rest + dt, STEP * 5);
      while (this.rest >= STEP) { this.rest -= STEP; this.step(); }
    }
    input.look.x = input.look.y = 0;
    air.time += dt;
    this.draw(dt);
    this.scene.render();
    if ((this.clock += dt) > 0.2) { this.clock = 0; this.slow(); }
  }

  /** For pictures and checks: everything that would come in little by little, now */
  async settle(): Promise<void> {
    this.town.update(this.walker.now.x, this.walker.now.z, level());
    await this.town.settle();
    await this.scene.whenReadyAsync();
  }

  private will: Will = { x: 0, y: 0, run: false, jump: false, use: false, brake: false, yaw: 0 };
  private step(): void {
    const w = this.will;
    w.x = input.move.x; w.y = input.move.y; w.run = input.isDown('run');
    w.jump = input.take('jump'); w.use = input.take('use'); w.yaw = this.follow.yaw;
    w.brake = input.isDown('brake') || (!!this.life.car && input.isDown('jump'));
    this.life.step(STEP, w);
  }

  private riding(p: CarPose): boolean { const c = this.life.car; return !!c && c.kind === p.kind && Math.hypot(c.x - p.x, c.z - p.z) < 1; }

  private draw(dt: number): void {
    const { life } = this, t = this.rest / STEP, play = screen.get() === 'play';
    this.crowd.begin(); this.fleet.begin(); this.blobs.begin();
    const eye = this.camera.position, sight = air.far * 0.9, near = LEVELS[level()].near;
    const fx = Math.sin(this.camera.rotation.y), fz = Math.cos(this.camera.rotation.y);
    /** Near enough and not behind the eye */
    const seen = (x: number, z: number, d: number) => d < sight && (d < 6 || ((x - eye.x) * fx + (z - eye.z) * fz) / d > 0.1);
    const person = (a: Actor, stands: boolean) => {
      const d = Math.hypot(a.x - eye.x, a.z - eye.z);
      if (!seen(a.x, a.z, d)) return;
      this.crowd.add(a, d / near);
      if (stands && d < 60) this.blobs.add(a.x, a.y, a.z, a.heading, 0.42, 0.36, 0.5);
    };
    const car = (c: CarPose) => {
      const d = Math.hypot(c.x - eye.x, c.z - eye.z);
      if (!seen(c.x, c.z, d)) return;
      const s = this.fleet.table[c.kind].size;
      // On weak phones only one's own vehicle is drawn in full: a rickshaw alone is a tenth of the budget
      this.fleet.add(c, near < 0.5 && !this.riding(c) ? Math.max(16, d / near) : d / near);
      if (d < 90) this.blobs.add(c.x, c.y, c.z, c.yaw, s[0] * 1.25, s[2] * 1.1, 0.78);
    };
    if (this.stage) { this.stage.forEach((a) => person(a, true)); this.stageCars.forEach(car); }
    else life.draw(play || this.showing ? dt : 0, t, (a, s) => { if (a !== life.me || !this.hidden) person(a, s); }, car);
    this.crowd.end(); this.fleet.end(); this.blobs.end();

    const { me } = life, c = life.car;
    if (c) {
      const p = c.pose(t);
      if (play) this.follow.settle(p.yaw, 1.2 + Math.abs(c.speed) * 0.16, dt);
      this.follow.place(p.x, p.y + 1.45, p.z, { motorcycle: 3.9, rickshaw: 4.9, hatchback: 5.1, van: 5.7 }[c.kind] ?? 5, 0, dt, c.body);
    } else this.follow.place(me.x, me.y + 1.5, me.z, 3.1, 0.42, dt);
    // Down the street and back again, a little above the heads
    const show = this.showing && !this.free;
    if (show || this.glide > 0) {
      const [sx, , yaw] = this.pack.start, sz = this.pack.start[1], a = Math.sin(this.film * 0.035 + 0.4) * 26, k = show ? 1 : this.glide * this.glide * (3 - 2 * this.glide);
      const x = sx - 1.5 + Math.sin(yaw) * a, z = sz + 14 + Math.cos(yaw) * a, turn = yaw + Math.sin(this.film * 0.05) * 0.3, cam = this.camera;
      const swing = Math.atan2(Math.sin(turn - cam.rotation.y), Math.cos(turn - cam.rotation.y));
      cam.position.set(cam.position.x + (x - cam.position.x) * k, cam.position.y + (2.7 - cam.position.y) * k, cam.position.z + (z - cam.position.z) * k);
      cam.rotation.set(cam.rotation.x + (0.03 - cam.rotation.x) * k, cam.rotation.y + swing * k, 0);
      if (!show) this.glide = Math.max(0, this.glide - dt / 1.5);
    }
    if (this.free) { this.camera.position.set(this.free.x, this.free.y, this.free.z); this.camera.rotation.set(this.free.pitch, this.free.yaw, 0); }
    life.eye.x = eye.x; life.eye.z = eye.z; life.eye.yaw = this.camera.rotation.y;
    if (play) this.sound.update(c?.kind ?? null, c?.speed ?? 0, c?.nature.top ?? 1, input.move.y, input.isDown('horn'), this.walker.grounded ? this.walker.speed * dt : 0);
  }

  /** Five times a second: what may wait */
  private slow(): void {
    const { x, z } = this.life.at;
    if (screen.get() === 'play' || this.showing) this.sky.pass(0.2);
    hint.set(this.life.say);
    rate.set(settings.get().fps ? `${this.engine.getFps().toFixed(0)} fps, ${level()}, ${this.engine.getRenderWidth()}x${this.engine.getRenderHeight()}` : '');
    speed.set(this.life.car ? Math.round(Math.abs(this.life.car.speed) * 3.6) : -1);
    this.town.update(x, z, level());
    position.set({ x, z, heading: this.follow.yaw });
    place.set(this.streetAt(x, z));
    if (this.counters) {
      const tris = this.scene.getActiveIndices() / 3;
      debugText.set(`${this.engine.getFps().toFixed(0)} fps · ${this.counters.drawCallsCounter.current} draws · ${(tris / 1000).toFixed(0)}k tris · ${level()} · ${this.engine.getRenderWidth()}x${this.engine.getRenderHeight()} · ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
  }

  private streetAt(x: number, z: number): string {
    let best = 14, name = '';
    for (const r of this.pack.roads) {
      if (r.n < 0) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const ax = r.p[i], az = r.p[i + 1], ex = r.p[i + 2] - ax, ez = r.p[i + 3] - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
        const d = Math.hypot(x - ax - t * ex, z - az - t * ez);
        if (d < best) { best = d; name = this.pack.names[r.n]; }
      }
    }
    return name;
  }
}
