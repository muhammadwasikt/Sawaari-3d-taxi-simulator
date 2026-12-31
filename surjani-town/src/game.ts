import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import { Physics } from './core/physics.ts';
import { LEVELS, level, settings } from './core/settings.ts';
import { debugText, place, position, problem, progress, screen } from './core/store.ts';
import { Follow } from './player/camera.ts';
import { input } from './player/input.ts';
import { RUN, WALK, Walker } from './player/walker.ts';
import { makeGround } from './world/ground.ts';
import { fetchWithProgress, type SectorPack } from './world/pack.ts';
import { Town } from './world/town.ts';

const STEP = 1 / 60;
/** Bytes of the start pack, for a true bar; a wrong guess only makes the bar uneven */
const EXPECT = 1_150_000;

export class Game {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: FreeCamera;
  pack!: SectorPack;
  physics!: Physics;
  walker!: Walker;
  follow!: Follow;
  town!: Town;
  private body!: Mesh;
  private heading = 0;
  private rest = 0;
  private clock = 0;
  private counters?: SceneInstrumentation;

  constructor(canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, false, { antialias: false, powerPreference: 'high-performance', stencil: false, audioEngine: false }, false);
    this.scene = new Scene(this.engine, { useGeometryUniqueIdsMap: true, useMaterialMeshMap: true, useClonedMeshMap: true });
    this.scene.skipPointerMovePicking = this.scene.skipPointerDownPicking = this.scene.skipPointerUpPicking = true;
    this.camera = new FreeCamera('eye', new Vector3(0, 2, 0), this.scene);
    this.camera.minZ = 0.12;
    this.camera.inputs.clear();
    if (new URLSearchParams(location.search).has('debug')) {
      this.counters = new SceneInstrumentation(this.scene);
    }
    this.engine.onContextLostObservable.add(() => { input.release(); if (screen.get() === 'play') screen.set('pause'); });
    this.resize();
    settings.on(() => this.resize());
    addEventListener('resize', () => this.resize());
  }

  resize(): void {
    const { scale } = LEVELS[level()];
    this.engine.setHardwareScalingLevel(1 / Math.min(scale, devicePixelRatio || 1));
    this.engine.resize();
    // The same width of street upright and lying: a narrow screen gets a taller angle
    const wide = this.engine.getAspectRatio(this.camera);
    this.camera.fov = wide > 1 ? 0.95 : Math.min(1.25, 0.95 + (1 - wide) * 0.45);
    const far = LEVELS[level()].sight;
    this.camera.maxZ = far * 1.15;
    this.scene.fogStart = far * 0.25;
    this.scene.fogEnd = far;
  }

  async load(): Promise<void> {
    let bytes = 0;
    const add = (n: number) => progress.set(Math.min(0.9, (bytes += n) / EXPECT));
    const [json, picture] = await Promise.all([
      fetchWithProgress('/packs/s01.json', add),
      fetchWithProgress('/packs/s01-ground.png', add),
      Physics.load(),
    ]);
    this.pack = JSON.parse(new TextDecoder().decode(json));
    this.physics = new Physics(this.pack);
    this.walker = new Walker(this.physics, this.pack.start[0], this.pack.start[1]);
    this.heading = this.pack.start[2];
    this.follow = new Follow(this.camera, this.physics);
    this.follow.yaw = this.heading;
    this.sky();
    const url = URL.createObjectURL(new Blob([picture], { type: 'image/png' }));
    await makeGround(this.scene, this.pack, url);
    URL.revokeObjectURL(url);
    this.town = new Town(this.scene, this.pack);
    this.town.update(this.walker.now.x, this.walker.now.z, level(), true);
    this.body = CreateCapsule('player', { height: 1.72, radius: 0.26, tessellation: 12 }, this.scene);
    const cloth = new StandardMaterial('cloth', this.scene);
    cloth.diffuseColor = new Color3(0.2, 0.33, 0.55);
    cloth.specularColor = Color3.Black();
    this.body.material = cloth;
    progress.set(0.95);
    await this.scene.whenReadyAsync();
    progress.set(1);
  }

  private sky(): void {
    const haze = new Color3(0.83, 0.82, 0.81);
    this.scene.clearColor = Color4.FromColor3(haze);
    this.scene.ambientColor = Color3.White();
    this.scene.fogMode = Scene.FOGMODE_LINEAR;
    this.scene.fogColor = haze;
    const dome = new HemisphericLight('dome', new Vector3(0, 1, 0), this.scene);
    dome.intensity = 0.95;
    dome.groundColor = new Color3(0.5, 0.45, 0.38);
    const sun = new DirectionalLight('sun', new Vector3(0.45, -1, 0.35).normalize(), this.scene);
    sun.intensity = 0.55;
  }

  start(): void {
    this.engine.runRenderLoop(() => {
      try { this.frame(Math.min(0.1, this.engine.getDeltaTime() / 1000)); } catch (e) {
        this.engine.stopRenderLoop();
        problem.set(String((e as Error)?.stack ?? e));
        screen.set('error');
        throw e;
      }
    });
  }

  frame(dt: number): void {
    if (screen.get() === 'play') {
      input.poll(dt);
      this.follow.look(input.look.x, input.look.y, dt);
      this.rest = Math.min(this.rest + dt, STEP * 5);
      while (this.rest >= STEP) { this.rest -= STEP; this.step(); }
    }
    input.look.x = input.look.y = 0;
    this.draw(dt);
    this.scene.render();
    if ((this.clock += dt) > 0.2) { this.clock = 0; this.slow(); }
  }

  /** For pictures and checks: everything that would come in little by little, now */
  async settle(): Promise<void> {
    this.town.update(this.walker.now.x, this.walker.now.z, level(), true);
    await this.scene.whenReadyAsync();
  }

  private step(): void {
    const { move } = input;
    const strong = Math.hypot(move.x, move.y);
    const pace = strong < 0.05 ? 0 : input.isDown('run') ? RUN * strong : WALK * Math.max(0.35, strong);
    const s = Math.sin(this.follow.yaw), c = Math.cos(this.follow.yaw);
    const dx = move.x * c + move.y * s, dz = move.y * c - move.x * s;
    const n = pace / (strong || 1);
    if (input.take('jump')) this.walker.jump();
    this.walker.step(STEP, dx * n, dz * n);
    this.physics.step();
    if (pace) {
      const want = Math.atan2(dx, dz);
      this.heading += Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading)) * 0.2;
    }
  }

  private draw(dt: number): void {
    const { now, before } = this.walker, t = this.rest / STEP;
    const x = before.x + (now.x - before.x) * t, y = before.y + (now.y - before.y) * t, z = before.z + (now.z - before.z) * t;
    this.body.position.set(x, y + 0.86, z);
    this.body.rotation.y = this.heading;
    this.follow.place(x, y + 1.5, z, 3.3, 0.42, dt);
  }

  /** Five times a second: what may wait */
  private slow(): void {
    const { x, z } = this.walker.now;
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
