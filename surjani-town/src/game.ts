import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import { Physics } from './core/physics.ts';
import { LEVELS, level, settings, share, tune, tuneDown } from './core/settings.ts';
import { dark, debugText, found, goal, hint, line, place, position, problem, progress, rate, reward, screen, speed, talk, trail } from './core/store.ts';
import { Follow } from './player/camera.ts';
import { input } from './player/input.ts';
import { Sound } from './core/sound.ts';
import { Life, type Will } from './life.ts';
import { game as saved, fresh, load as loadSave, tally, write as writeSave, type Tally } from './core/save.ts';
import { findPlaces, type Find } from './missions/finds.ts';
import { FIND_STAR, FOR_A_STAR, JOBS, SIDE_STAR, worded } from './missions/jobs.ts';
import { Missions, type Me, type News, type Plan, type Standing } from './missions/run.ts';
import { turnTo, type Actor } from './people/actor.ts';
import { dress } from './people/walkers.ts';
import { Crowd } from './people/crowd.ts';
import { Walker } from './player/walker.ts';
import { Fleet, type CarPose } from './vehicles/fleet.ts';
import { Blobs } from './world/blobs.ts';
import { makeGround } from './world/ground.ts';
import { readKit } from './world/kit.ts';
import { Marks, Prop } from './world/props.ts';
import { fetchWithProgress, insidePolygon, type SectorPack } from './world/pack.ts';
import { Sky } from './world/sky.ts';
import { SAMPLE_PAINT } from './world/dress.ts';
import { FINE, loadSky, SAMPLE } from './world/fine.ts';
import { air, loadSurfaces } from './world/surface.ts';
import type { Sample } from './sample.ts';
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
  missions!: Missions;
  private marks!: Marks;
  private props: [string, Prop][] = [];
  /** Givers and customers of the jobs, always there while they are wanted */
  private cast: { s: Standing; a: Actor; speaks: number; /** seconds he is a guest elsewhere */ away?: number }[] = [];
  private asked: Plan | null = null;
  finds: Find[] = [];
  private foundTimer = 0;
  /** What the player holds up when the reward is shown */
  private trophy: string | null = null;
  private lineTime = 0;
  private saveTime = 20;
  stageCars: CarPose[] = [];
  /** For the picture of a stage: these are drawn instead of the town's people */
  stage: Actor[] | null = null;
  /** Only for pictures: an eye without a body */
  free: { x: number; y: number; z: number; yaw: number; pitch: number; fov?: number } | null = null;
  hidden = false;
  private rest = 0;
  private clock = 0;
  sample: Sample | null = null;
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
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.sound.sleep(); this.save(); } else this.sound.wake(); });
    this.engine.onContextLostObservable.add(() => { input.release(); if (screen.get() === 'play') screen.set('pause'); });
    this.resize();
    settings.on(() => this.resize());
    tune.on(() => this.resize());
    screen.on(() => { if (screen.get() === 'pause') this.save(); if (screen.get() !== 'play') this.sound.hush(); else if (!this.started) this.glide = 1; });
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
      loadSave(),
      FINE && loadSky(this.scene),
    ]);
    const read = (b: ArrayBuffer) => JSON.parse(new TextDecoder().decode(b));
    this.pack = read(json);
    if (SAMPLE) this.pack.paint = SAMPLE_PAINT;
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
    this.missions = new Missions(this.pack, this.town.plan.houses, this.town.plan.streets, (n) => this.news(n), (id) => saved.get().jobs[id]?.best, (kind, near) => this.vehicle(kind, near));
    // Where somebody gives or takes work, nobody else stands in the way
    const doors = this.missions.plans.flatMap((p) => p.job.kind === 'hold' ? [p.giver] : [p.giver, ...p.spots]), posts = this.town.plan.streets.posts.filter((p) => doors.every((d) => Math.hypot(d.x - p.x, d.z - p.z) > 3));
    this.life = new Life(this.physics, this.pack, this.town.plan.streets.parked, this.crowd.table, this.fleet.table, this.walker, posts);
    this.life.heading = this.follow.yaw;
    this.life.desk = { offer: (me) => this.missions.offer(me), use: (me) => this.deal(me) };
    const kit = readKit(read(table), blob);
    for (const n of ['kettle', 'eggs', 'bag', 'tyre', 'ladder', 'dhol', 'garland', 'kite', 'goat', 'goat_leg', 'goat_leg', 'goat_leg', 'goat_leg']) this.props.push([n, new Prop(this.scene, kit, n, surfaces.town)]);
    this.marks = new Marks(this.scene);
    this.finds = findPlaces(this.pack, this.town.plan.houses, this.town.plan.streets);
    this.people();
    this.crowd.full = q.full;
    this.life.counts = { traffic: q.traffic, people: q.people, posts: q.posts };
    this.life.eye = { x: this.walker.now.x, z: this.walker.now.z, yaw: this.follow.yaw };
    this.life.arrive();
    if (SAMPLE) this.sample = await (await import('./sample.ts')).makeSample(this, kit);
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
    if (this.staged) { // talk and reward: the street lives on, the player waits
      this.rest = Math.min(this.rest + dt, STEP * 5);
      this.will.x = this.will.y = 0; this.will.jump = this.will.use = this.will.brake = false;
      while (this.rest >= STEP) { this.rest -= STEP; this.life.step(STEP, this.will); }
    }
    this.jobs(dt);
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
    const act0 = this.missions.now?.act;
    if (act0?.held) { act0.hand(w.x); w.x = w.y = 0; w.jump = w.use = false; }
    this.life.step(STEP, w);
    const act = this.missions.now?.act, guest = act?.guest;
    this.missions.step(STEP, this.life.self);
    if (act?.held) for (const p of act.people) { const c = this.cast.find((q) => q.s.who === p.who); if (c) c.s = p; }
    if (!!act?.held !== this.holding) { this.holding = !!act?.held; this.people(); if (act?.held) { this.walker.place(act.held.x, this.physics.heights.at(act.held.x, act.held.z) + 0.02, act.held.z); this.life.heading = act.held.heading; } }
    if (act && act.guest !== guest) this.people();
  }

  // ---------------------------------------------------------------- jobs

  private get staged(): boolean { const s = screen.get(); return s === 'talk' || s === 'reward'; }

  /** Brings the people of the jobs up to date */
  private people(): void {
    const guest = this.missions.now?.act.guest ?? null, { life } = this;
    if (!guest) life.guest = null;
    else if (!life.guest && life.car) life.guest = { car: life.car, a: { ...dress(guest.kind, guest.look), x: 0, y: 0, z: 0, heading: 0, clip: 'sit', t: 0, from: 'sit', fade: 0, fromT: 0 } };
    const want = this.missions.people;
    this.cast = want.map((s) => { const old = this.cast.find((c) => c.s.who === s.who); if (old) old.s = s; return old ?? {
      s, speaks: 0, a: { ...dress(s.who.kind, s.who.look), x: s.at.x, y: this.physics.heights.at(s.at.x, s.at.z), z: s.at.z, heading: s.at.heading, clip: 'idle', t: 0, from: 'idle', fade: 0, fromT: 0 },
    }; });
    this.life.walking = this.missions.now?.act.people.filter((s) => s.walks !== undefined).map((s) => s.at) ?? [];
  }

  private tell(who: string, says: string): void { line.set({ who, says }); this.lineTime = 2.2 + says.length * 0.055; }

  /** The use button at somebody of the jobs */
  private deal(me: Me): void {
    const plan = this.missions.asks(me);
    if (!plan) { this.missions.use(me); this.people(); return; }
    this.asked = plan;
    const job = worded(plan.job, saved.get().jobs[plan.job.id]?.n ?? 0);
    talk.set({ who: job.giver.name, lines: job.asks, name: job.name, pay: job.pay, tip: job.tip, well: job.well, time: plan.time });
    line.set(null);
    screen.set('talk');
  }

  /** The answer to the giver */
  answer(yes: boolean): void {
    const plan = this.asked;
    this.asked = null; talk.set(null);
    if (yes && plan) {
      this.missions.begin(plan, undefined, saved.get().jobs[plan.job.id]?.n ?? 0);
      this.people();
      if (plan.job.hour !== undefined) void this.evening(plan.job.hour);
      const c = this.cast.find((q) => q.s.who === plan.job.giver);
      if (c) c.speaks = 3;
      this.tell(plan.job.giver.name, this.missions.now!.plan.job.yes);
    }
  }

  /** Some jobs belong to an hour of the day: dark for a moment, then it is that hour */
  private async evening(hour: number): Promise<void> {
    dark.set(true);
    await new Promise((r) => setTimeout(r, 360));
    this.sky.hour = hour; this.sky.grey = 0.2; this.sky.apply();
    dark.set(false);
  }

  /** How far the sector is */
  get tally(): Tally { return tally(saved.get(), JOBS, [FOR_A_STAR, SIDE_STAR, FIND_STAR]); }

  /** Has one come to a place worth having seen? */
  private look(x: number, z: number): void {
    if (screen.get() !== 'play') return;
    const s = saved.get(), f = this.finds.find((q) => Math.hypot(q.x - x, q.z - z) < q.near && !s.found.includes(q.id));
    if (!f) return;
    const before = this.tally.stars[2];
    saved.set({ ...s, money: s.money + 50, found: [...s.found, f.id] });
    const star = this.tally.stars[2] && !before;
    found.set({ name: f.name, says: f.says, n: s.found.length + 1, star });
    this.sound.tick(star ? 'win' : 'given'); navigator.vibrate?.(40);
    clearTimeout(this.foundTimer);
    this.foundTimer = window.setTimeout(() => found.set(null), 5200);
    this.save();
  }

  giveUp(): void { this.missions.drop(); this.people(); line.set(null); }

  /** The nearest vehicle of a kind that nobody drives */
  private vehicle(kind: string, near: { x: number; z: number }): { x: number; z: number } | null {
    let best: { x: number; z: number } | null = null, d = Infinity;
    if (this.life.guest && this.life.guest.car.kind === kind) return this.life.guest.car;
    for (const p of [...this.life.parked, ...this.town.plan.streets.parked]) { const q = Math.hypot(p.x - near.x, p.z - near.z); if (p.kind === kind && q < d) { d = q; best = p; } }
    return best;
  }

  private news(n: News): void {
    if (n.is === 'says') {
      const c = this.cast.find((q) => q.s.who === n.who);
      if (c) c.speaks = 3.5;
      this.tell(n.who.name, n.says);
      return;
    }
    if (n.is === 'sound' && n.what !== 'given' && n.what !== 'lose') {
      const eye = this.camera.position, dx = (n.at?.x ?? eye.x) - eye.x, dz = (n.at?.z ?? eye.z) - eye.z, d = Math.hypot(dx, dz) || 1, yaw = this.camera.rotation.y;
      this.sound.from(n.what, d, (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d);
      return;
    }
    if (n.is === 'sound') { this.sound.tick(n.what as 'given' | 'lose'); navigator.vibrate?.(n.what === 'lose' ? [60, 40, 60] : 40); return; }
    if (n.is === 'bell') {
      const eye = this.camera.position, dx = n.x - eye.x, dz = n.z - eye.z, d = Math.hypot(dx, dz) || 1, yaw = this.camera.rotation.y;
      this.sound.bell(d, (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d, dx * Math.sin(yaw) + dz * Math.cos(yaw) < 0);
      return;
    }
    const { job, ok, pay, tip, seconds, best } = n.result, s = saved.get(), before = this.tally.stars;
    if (ok) {
      const old = s.jobs[job.id];
      saved.set({ ...s, money: s.money + pay + tip, jobs: { ...s.jobs, [job.id]: { n: (old?.n ?? 0) + 1, best: Math.min(old?.best ?? Infinity, seconds) } } });
    }
    this.life.guest = null;
    this.people();
    line.set(null);
    const after = this.tally, star = after.stars[0] && !before[0] ? 'Every story job of Sector 1' : after.stars[1] && !before[1] ? `${SIDE_STAR} side jobs in Sector 1` : '';
    this.trophy = ok && job.kind === 'chase' ? 'kite' : null;
    if (ok && job.kind === 'chase') this.visit(job.giver);
    reward.set({ ok, name: job.name, pay, tip, seconds, best, late: ok ? job.done : job.late, done: job.side ? after.side : after.story, need: job.side ? SIDE_STAR : FOR_A_STAR, star });
    this.sound.tick(ok ? 'win' : 'lose');
    navigator.vibrate?.(ok ? [30, 60, 30, 60, 120] : 180);
    this.turnAround = 0;
    screen.set('reward');
    this.save();
  }
  private turnAround = 0;
  /** The giver comes running to where the player is, and goes home when nobody looks */
  private visit(who: Standing['who']): void {
    const c = this.cast.find((q) => q.s.who === who), { me } = this.life;
    if (!c) return;
    for (const t of [-1.0, -1.6, 1.0, 1.6]) {
      const h = this.life.heading + t, x = me.x + Math.sin(h) * 1.25, z = me.z + Math.cos(h) * 1.25;
      if (this.follow.room(me.x, me.y + 1, me.z, Math.sin(h), Math.cos(h), 1.6) < 1.5) continue;
      Object.assign(c.a, { x, z, y: this.physics.heights.at(x, z), heading: h + Math.PI });
      c.speaks = 9; c.away = 15;
      return;
    }
  }

  save(): void {
    if (!this.started || !this.life) return;
    const { x, z } = this.life.at;
    saved.set({ ...saved.get(), at: { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, yaw: Math.round(this.follow.yaw * 100) / 100 }, job: this.missions.keep(), hour: this.sky.hour });
    void writeSave();
  }

  /** New Game or Continue: to the right place, dark in between if it is not in view */
  async enter(anew: boolean): Promise<void> {
    if (anew) saved.set(fresh());
    const { at, hour, job } = saved.get(), [sx, sz, syaw] = this.pack.start;
    const ok = at && insidePolygon(this.pack.play, at.x, at.z) && !this.town.plan.houses.some(({ plot: p }) => { const dx = at.x - p.x, dz = at.z - p.z, c = Math.cos(p.face), s = Math.sin(p.face); return Math.abs(dx * c + dz * s) < p.d / 2 + 0.3 && Math.abs(dz * c - dx * s) < p.w / 2 + 0.3; });
    const [x, z, yaw] = ok ? [at.x, at.z, at.yaw] : [sx, sz, syaw], { now } = this.walker, far = Math.hypot(x - now.x, z - now.z);
    this.missions.drop(); line.set(null);
    if (ok && job) this.missions.resume(job, saved.get().jobs[job.id]?.n ?? 0);
    this.people();
    this.sky.hour = hour;
    if (this.life.car) this.life.setDown();
    if (far > 1) {
      if (far > 45) { dark.set(true); await new Promise((r) => setTimeout(r, 380)); }
      this.walker.place(x, this.physics.heights.at(x, z) + 0.1, z);
      if (far > 45) { this.started = true; await this.settle(); this.life.eye = { x, z, yaw }; this.life.arrive(); }
    }
    this.follow.yaw = this.life.heading = yaw;
    dark.set(false);
  }

  /** What goes on besides steps: lines run out, heads turn, the state is kept */
  private jobs(dt: number): void {
    if (line.get() && (this.lineTime -= dt) <= 0) line.set(null);
    const { x, z } = this.life.at;
    for (const c of this.cast) {
      const { a, s } = c;
      if (c.away !== undefined) {
        c.away -= dt;
        const e = this.life.eye, q = Math.hypot(a.x - e.x, a.z - e.z);
        if ((c.away < 0 && ((a.x - e.x) * Math.sin(e.yaw) + (a.z - e.z) * Math.cos(e.yaw)) / q < 0.2) || q > 40) { c.away = undefined; Object.assign(a, { x: s.at.x, z: s.at.z, y: this.physics.heights.at(s.at.x, s.at.z) }); }
      } else if (s.walks !== undefined || s.up || s.busy || Math.hypot(a.x - s.at.x, a.z - s.at.z) > 0.01) {
        const walked = s.walks !== undefined ? Math.hypot(a.x - s.at.x, a.z - s.at.z) : 0;
        a.x = s.at.x; a.z = s.at.z; a.y = this.physics.heights.at(a.x, a.z) + (s.up ?? 0);
        if (s.walks !== undefined) { turnTo(a, walked > 0.002 ? 'walk' : 'idle'); a.t += walked > 0.002 ? walked : dt; a.fade = Math.max(0, a.fade - dt / 0.25); a.heading += Math.atan2(Math.sin(s.at.heading - a.heading), Math.cos(s.at.heading - a.heading)) * (1 - Math.exp(-dt * 6)); continue; }
        if (s.busy) { turnTo(a, 'talk'); a.t += dt; a.fade = Math.max(0, a.fade - dt / 0.25); a.heading = s.at.heading; continue; }
      }
      const d = Math.hypot(x - a.x, z - a.z), talks = screen.get() === 'talk' && c.s.who === this.asked?.job.giver;
      c.speaks = Math.max(0, c.speaks - dt);
      turnTo(a, c.speaks > 0 || talks ? 'talk' : 'idle');
      a.t += dt; a.fade = Math.max(0, a.fade - dt / 0.25);
      const want = d < 5 ? Math.atan2(x - a.x, z - a.z) : c.s.at.heading;
      a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * (1 - Math.exp(-dt * 5));
    }
    if (screen.get() === 'play' && (this.saveTime -= dt) <= 0) { this.saveTime = 20; this.save(); }
  }

  /** The camera of a talk stands behind the player's shoulder, that of a reward goes slowly round the player */
  private shot(dt: number): void {
    const { me } = this.life, cam = this.camera, c = this.asked && this.cast.find((q) => q.s.who === this.asked!.job.giver);
    let x: number, y: number, z: number, tx: number, ty: number, tz: number;
    if (screen.get() === 'talk' && c) {
      const { a } = c, d = Math.hypot(me.x - a.x, me.z - a.z) || 1, ux = (me.x - a.x) / d, uz = (me.z - a.z) / d, back = d + 0.75;
      this.life.heading = Math.atan2(-ux, -uz);
      const side = [0.62, -0.62].find((q) => this.follow.free(a.x, 1.6, a.z, a.x + ux * back + uz * q, 1.62, a.z + uz * back - ux * q)) ?? 0.4;
      x = a.x + ux * back + uz * side; z = a.z + uz * back - ux * side; y = me.y + 1.68; tx = a.x - uz * side * 0.35; tz = a.z + ux * side * 0.35; ty = a.y + 1.42;
    } else {
      this.turnAround += dt;
      const t = this.life.heading + 0.5 + this.turnAround * 0.22, far = Math.max(1.3, this.follow.room(me.x, me.y + 1.45, me.z, Math.sin(t), Math.cos(t), this.life.car ? 4.6 : 3, this.life.car?.body));
      x = me.x + Math.sin(t) * far; z = me.z + Math.cos(t) * far; y = me.y + 1.55; tx = me.x; ty = me.y + 1.3; tz = me.z;
    }
    cam.position.set(x, y, z);
    cam.rotation.set(Math.atan2(y - ty, Math.hypot(tx - x, tz - z)), Math.atan2(tx - x, tz - z), 0);
  }

  /** What belongs to the job under way: the thing in the hand, the load, the goat, the kite */
  private things(): void {
    for (const [, p] of this.props) p.mesh.setEnabled(false);
    const act = this.missions.now?.act, { life } = this;
    if ((!act && !this.trophy) || this.stage || this.showing) return;
    let used = 0;
    const put = (name: string, x: number, y: number, z: number, heading: number, tilt = 0, roll = 0) => {
      const found = this.props.filter(([n]) => n === name), p = found[name === 'goat_leg' ? used++ : 0]?.[1].mesh;
      if (p) { p.position.set(x, y, z); p.rotation.set(roll, heading - Math.PI / 2, tilt); p.setEnabled(true); }
    };
    if (this.trophy) {
      if (screen.get() === 'reward') { const h = life.me.heading; this.crowd.hold(life.me, 16, [0.585, 0.98, 0.09], this.hand); put(this.trophy, this.hand.x + Math.cos(h) * 0.42, this.hand.y + 0.6, this.hand.z - Math.sin(h) * 0.42, h, 0, -0.35); } else this.trophy = null;
    }
    if (!act) return;
    for (const [i, part] of [[0, 'dhol'], [1, 'garland']] as const) { const c = act.people[i]?.walks !== undefined && this.cast.find((q) => q.s.who === act.people[i].who); if (c) put(part, c.a.x + Math.sin(c.a.heading) * (i ? 0 : 0.2), c.a.y, c.a.z + Math.cos(c.a.heading) * (i ? 0 : 0.2), c.a.heading); }
    if (act.carry && !life.car) { this.crowd.hold(life.me, 16, [0.585, 0.98, 0.09], this.hand); put(act.carry, this.hand.x, this.hand.y, this.hand.z, life.me.heading); }
    const now = this.missions.now?.plan.job;
    if (life.guest && now?.kind === 'fare' && now.load) { const { a } = life.guest; put(now.load, a.x + Math.sin(a.heading) * 0.3, a.y + 0.66, a.z + Math.cos(a.heading) * 0.3, a.heading); }
    for (const g of act.things) {
      if (g.part === 'ladder') { put('ladder', g.x, g.y, g.z, g.heading, -0.27, g.lean * 0.16); continue; }
      if (g.part === 'kite') { put('kite', g.x, g.y, g.z, g.heading + Math.PI, 0.12, g.lean); continue; }
      const s = Math.sin(g.heading), c = Math.cos(g.heading), y = this.physics.heights.at(g.x, g.z), stride = Math.sin(g.t * 9) * 0.5;
      put('goat', g.x, y + Math.abs(Math.sin(g.t * 9)) * 0.02, g.z, g.heading);
      for (const [r, f, k] of [[0.09, 0.24, 1], [-0.09, 0.24, -1], [0.09, -0.26, -1], [-0.09, -0.26, 1]]) put('goat_leg', g.x + c * r + s * f, y + 0.44, g.z - s * r + c * f, g.heading, stride * k * (g.t ? 1 : 0));
      this.blobs.add(g.x, y, g.z, g.heading, 0.2, 0.45, 0.6);
    }
  }
  private holding = false;
  private inCar: unknown = null;
  private side = 0.42;
  private over = 0;
  private hand = { x: 0, y: 0, z: 0 };
  private riding(p: CarPose): boolean { const c = this.life.car; return !!c && c.kind === p.kind && Math.hypot(c.x - p.x, c.z - p.z) < 1; }

  private draw(dt: number): void {
    this.sample?.step(dt);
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
      this.fleet.add(c, near < 0.5 && !this.riding(c) ? Math.max(16, d / near) : (d / near) * (FINE && c.kind === 'motorcycle' ? 2.2 : 1)); // a motorcycle has more spokes than one sees from 7 m, and the fine picture draws it four times
      if (d < 90) this.blobs.add(c.x, c.y, c.z, c.yaw, s[0] * 1.25, s[2] * 1.1, 0.78);
    };
    if (this.stage) { this.stage.forEach((a) => person(a, true)); this.stageCars.forEach(car); }
    else life.draw(play || this.showing || this.staged ? dt : 0, t, (a, s) => { if (a !== life.me || !this.hidden) person(a, s); }, car);
    const time = air.time, m = this.missions;
    const target = m.now?.act.target ?? null;
    let marked = false;
    this.marks.begin();
    if (!this.stage) for (const c of this.cast) {
      person(c.a, true);
      const on = c.s.walks !== undefined ? false : target ? target.x === c.s.at.x && target.z === c.s.at.z : !m.now;
      if (on) marked = true;
      if (on && play) { const d = Math.hypot(c.a.x - eye.x, c.a.z - eye.z); this.marks.add(c.a.x, c.a.y, c.a.z, time, d, d > sight ? 0 : !m.now && m.plans.find((p) => p.job.giver === c.s.who)?.job.side ? 2 : 1); }
    }
    if (target && !marked && play && !this.stage) { const d = Math.hypot(target.x - eye.x, target.z - eye.z); this.marks.add(target.x, this.physics.heights.at(target.x, target.z), target.z, time, d, d > sight ? 0 : 1); }
    this.marks.end(time);
    if (!this.stage) for (const r of m.now?.act.riders ?? []) { const p: CarPose = { kind: 'motorcycle', x: r.x, y: this.physics.heights.at(r.x, r.z), z: r.z, yaw: r.yaw, pitch: 0, roll: 0, steer: 0, spin: r.spin, dye: r.look % 2 ? [0.62, 0.1, 0.1] : [0.12, 0.13, 0.14] }; car(p); person(life.driver(p, r.look), false); }
    air.power = m.now && !m.now.act.power ? 0 : Math.min(1, air.power + dt * 1.5);
    this.things();
    if (FINE) this.blobs.begin(); // real shadows instead
    this.crowd.end(); this.fleet.end(); this.blobs.end();

    const { me } = life, c = life.car;
    if (c) {
      const p = c.pose(t);
      if (this.inCar !== c) { this.inCar = c; this.follow.swing(p.yaw); }
      if (play) this.follow.settle(p.yaw, 1.2 + Math.abs(c.speed) * 0.16, dt);
      this.follow.place(p.x, p.y + 1.45, p.z, { motorcycle: 3.9, rickshaw: 4.9, hatchback: 5.1, van: 5.7 }[c.kind] ?? 5, 0, dt, c.body, 3.3);
    } else if (play && m.now?.act.held) { // from behind the player up to the one on the ladder
      this.inCar = null;
      const h = m.now.act.held, s = Math.sin(h.heading), k = Math.cos(h.heading), far = Math.min(2.5, this.follow.room(h.x, me.y + 1.6, h.z, -s, -k, 2.7)), wide = 0.85;
      this.camera.position.set(h.x - s * far + k * wide, me.y + 1.25, h.z - k * far - s * wide);
      this.camera.rotation.set(-0.3, h.heading - 0.2, 0);
    } else {
      this.inCar = null;
      // Whoever speaks to the player is not hidden by his back
      const near = this.cast.some((q) => q.speaks > 0 && Math.hypot(q.a.x - me.x, q.a.z - me.z) < 4);
      this.side += ((near ? 1.25 : 0.42) - this.side) * (1 - Math.exp(-dt * 4));
      // Beside a wedding one looks over the heads of the first row
      this.over += ((play && m.now?.plan.job.kind === 'escort' ? 1 : 0) - this.over) * (1 - Math.exp(-dt * 1.5));
      this.follow.place(me.x, me.y + 1.5 + this.over * 0.95, me.z, 3.1 + this.over * 1.6, this.side, dt);
    }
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
    if (this.staged && !this.free) this.shot(dt);
    if (this.free) { if (this.free.fov) this.camera.fov = this.free.fov; this.camera.position.set(this.free.x, this.free.y, this.free.z); this.camera.rotation.set(this.free.pitch, this.free.yaw, 0); }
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
    this.look(x, z);
    const m = this.missions, act = m.now?.act, t = act?.target ?? null, open = m.now ? [] : m.plans, first = open.find((p) => !p.job.side && !saved.get().jobs[p.job.id]);
    if (act) goal.set({ text: act.text, far: t ? Math.round((m.route?.length ?? Math.hypot(t.x - x, t.z - z)) / 5) * 5 : -1, left: Math.ceil(act.left), meter: act.meter });
    else goal.set(first ? { text: `${first.job.giver.name} has work for you`, far: Math.round(Math.hypot(first.giver.x - x, first.giver.z - z) / 5) * 5, left: -1, meter: null } : null);
    trail.set({ way: t ? m.route?.p ?? null : null, marks: t ? [{ x: t.x, z: t.z, now: true }] : open.map((p) => ({ x: p.giver.x, z: p.giver.z, now: false, side: p.job.side })) });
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
