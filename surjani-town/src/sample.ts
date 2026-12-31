import { SSAO2RenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import '@babylonjs/core/Rendering/geometryBufferRendererSceneComponent';
import '@babylonjs/core/Shaders/geometry.vertex';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Game } from './game.ts';
import { paceOf, turnTo, type Actor } from './people/actor.ts';
import { Person } from './people/person.ts';
import { dressLane } from './world/dress.ts';
import { have, mapSky } from './world/fine.ts';
import type { Kit } from './world/kit.ts';
import { dye } from './world/layers.ts';

/** The sample of the realism round (docs/REALISM.md): one lane, three people, one rickshaw. /play/?sample
 * Everything follows from the time, so that tools/sample.mjs can draw a film frame by frame. */
const ORIGIN = { x: 358.6, z: -134, yaw: 3.12 - Math.PI }, LONG = 24;
const S = Math.sin(ORIGIN.yaw), C = Math.cos(ORIGIN.yaw);
/** along the lane, to its right side */
const spot = (along: number, right: number) => ({ x: ORIGIN.x + S * along + C * right, z: ORIGIN.z + C * along - S * right });
const ease = (a: number, b: number, t: number) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return k * k * (3 - 2 * k); };

type V3 = [number, number, number];
interface Shot { from: number; eye: V3; to: V3; eye2?: V3; to2?: V3; fov: number }
/** eye and aim: along, right, height */
const SHOTS: Shot[] = [
  { from: 0, eye: [-3.5, 0.3, 1.62], to: [8, 0.2, 1.45], eye2: [-1.2, 0.3, 1.6], to2: [8, 0.4, 1.4], fov: 0.85 },
  { from: 7, eye: [6.2, -1.75, 1.6], to: [7.9, 0.9, 1.42], eye2: [6.4, -1.55, 1.6], fov: 0.62 },
  { from: 12, eye: [7.0, -0.35, 1.62], to: [8.35, 1.05, 1.58], eye2: [7.1, -0.3, 1.62], fov: 0.48 },
  { from: 16, eye: [8.6, -0.7, 1.6], to: [6.9, 0.35, 1.58], fov: 0.5 },
  { from: 19.5, eye: [13.6, -0.9, 1.5], to: [6, 0.5, 1.35], eye2: [12.6, -0.9, 1.5], fov: 0.8 },
];

/** Somebody who is drawn in full detail near the eye and as one of the crowd otherwise */
class Role {
  fine: Person | null = null;
  clip: 'idle' | 'talk' | 'walk' = 'idle'; /** seconds into it */ t = 0; speaks = 0; smile = 0.1; look: { x: number; y: number; z: number } | null = null;
  heading = 0; shown = true;
  constructor(readonly name: string, readonly speed: number, readonly seed: number, readonly light: Actor) {}
  play(clip: Role['clip'], at = 0): void { if (clip === this.clip) return; this.clip = clip; this.t = at; this.fine?.play(clip, at); turnTo(this.light, clip); }
  cut(clip: Role['clip'], t: number): void { this.clip = clip; this.t = t; if (this.fine) { this.fine.clip = this.fine.before = clip; this.fine.left = 0; this.fine.t = t; } this.light.clip = this.light.from = clip; this.light.fade = 0; }
  stand(x: number, y: number, z: number, heading: number): void { Object.assign(this.light, { x, y, z, heading }); this.heading = heading; if (this.fine) { this.fine.at.position.set(x, y, z); this.fine.at.rotation.y = heading; } }
  update(time: number, dt: number, near: boolean, pace: number): void {
    this.t += dt; this.light.t = this.clip === 'walk' && pace ? this.t * this.speed : this.t; this.light.fade = Math.max(0, this.light.fade - dt / 0.3);
    if (!this.fine) return;
    this.fine.at.setEnabled(near && this.shown);
    Object.assign(this.fine, { speaks: this.speaks, smile: this.smile, look: this.look });
    if (near) this.fine.update(time, dt); else this.fine.t += dt;
  }
}

export class Sample {
  time = 0; runs = true;
  /** A place for the eye instead of the film's */
  view: { eye: V3; to: V3; fov: number } | null = null;
  constructor(private g: Game, readonly player: Role, readonly elder: Role, readonly woman: Role) {}

  private stand(p: Role, along: number, right: number, heading: number): void { const { x, z } = spot(along, right); p.stand(x, this.g.physics.heights.at(x, z), z, ORIGIN.yaw + heading); }

  private last = -1;
  /** Puts everybody where they are at a time; steps through it so that heads and hands are where they would be */
  step(dt: number): void {
    if (this.runs) this.time = (this.time + dt) % LONG;
    const t = this.time, d = this.last < 0 || t < this.last ? 0 : t - this.last, { player, elder, woman, g } = this;
    this.last = t;
    // The player comes down the lane to the elder beside the rickshaw
    const way = 6.9, v = player.speed, gone = Math.min(way, v * t), there = way / v;
    if (t < there) player.cut('walk', gone / v - d); else player.play(t > 15.6 && t < 19.4 ? 'talk' : 'idle');
    this.stand(player, 0.2 + gone, 0.35, 0.65 * ease(there - 0.8, there + 0.4, t));
    this.stand(elder, 8.35, 1.05, Math.PI + 0.65);
    elder.play(t > there - 0.3 && t < 15.6 ? 'talk' : 'idle', 15.3);
    elder.speaks = t > there && t < 15.4 ? 1 : 0; player.speaks = t > 15.8 && t < 19.2 ? 1 : 0;
    elder.smile = 0.25; player.smile = 0.18 + 0.25 * ease(19, 20, t);
    // A woman walks the other way
    const w = 19 - woman.speed * t; this.stand(woman, w, -0.95, Math.PI); woman.cut('walk', t - d);
    const head = (p: Role) => ({ x: p.light.x, y: p.light.y + 1.62, z: p.light.z });
    player.look = t > there - 2 ? head(elder) : null; elder.look = head(player); woman.look = null;
    // The eye
    const n = SHOTS.findLastIndex((s) => t >= s.from), s = SHOTS[n], k = ease(s.from, SHOTS[n + 1]?.from ?? LONG, t) , mix = (a: number[], b?: number[]) => a.map((q, i) => q + ((b ?? a)[i] - q) * k);
    const [ea, er, eh] = this.view?.eye ?? mix(s.eye, s.eye2), [ta, tr, th] = this.view?.to ?? mix(s.to, s.to2), e = spot(ea, er), a = spot(ta, tr), y = g.physics.heights.at(e.x, e.z);
    g.free = { x: e.x, y: y + eh, z: e.z, yaw: Math.atan2(a.x - e.x, a.z - e.z), pitch: Math.atan2(eh - th, Math.hypot(a.x - e.x, a.z - e.z)), fov: this.view?.fov ?? s.fov };
    // The nearest in full detail, as many as the level bears; those behind the eye do not count
    const all = [player, elder, woman], fx = Math.sin(g.free.yaw), fz = Math.cos(g.free.yaw);
    const far = (p: Role) => { const x = p.light.x - e.x, z = p.light.z - e.z; return x * fx + z * fz < -0.5 ? 99 : Math.hypot(x, z); };
    const near = all.filter((p) => p.shown).sort((p, q) => far(p) - far(q)).slice(0, have.figures);
    g.stage = [];
    for (const p of all) { const full = near.includes(p); p.update(t, d, full, paceOf(g.crowd.table, p.light.kind, 'walk')); if (!full && p.shown) g.stage.push(p.light); }
  }

  /** For the film: exactly to a time */
  seek(t: number): void { this.runs = false; if (t < this.time) this.last = -1; while (this.time < t - 1e-6) { this.time = Math.min(t, this.time + 1 / 30); this.step(0); } }
}

const look = (kind: string, cloth: string, second: number, skin: number): Actor => ({ kind, x: 0, y: 0, z: 0, heading: 0, clip: 'idle', t: 0, from: 'idle', fade: 0, fromT: 0, dye: dye(cloth), second, skin, size: 1 });

export async function makeSample(g: Game, kit: Kit): Promise<Sample> {
  const style = document.createElement('style'); style.textContent = '#ui{opacity:0}'; document.head.append(style);
  g.walker.place(ORIGIN.x, 0.2, ORIGIN.z);
  if (have.figures) mapSky(g.scene, g.town.plan.houses, ORIGIN.x, ORIGIN.z);
  const roles = [new Role('player', 1.4, 0.4, look('man_kameez', '#9db3c0', 0, 0.98)), new Role('elder', 0.82, 2.1, look('man_elder', '#ece8df', -0.6, 1)), new Role('woman', 1.21, 4.4, look('woman_dupatta', '#2f8a86', 0.3, 1))] as const;
  if (have.figures) await Promise.all(roles.map(async (r) => { r.fine = await Person.load(g.scene, g.sky, r.name, r.speed, r.seed); }));
  const { x, z } = spot(10.3, 1.55);
  g.stage = []; g.stageCars = [{ kind: 'rickshaw', x, y: g.physics.heights.at(x, z), z, yaw: ORIGIN.yaw + Math.PI + 0.05, pitch: 0, roll: 0, steer: 0.25, spin: 0, dye: [1, 1, 1] }];
  for (const [a, r, turn, colour] of [[6.35, 2.28, 0.06, [0.62, 0.1, 0.1]], [3.0, -1.72, Math.PI - 0.08, [0.1, 0.11, 0.13]], [17.9, -1.95, 0.1, [0.62, 0.1, 0.1]], [19.3, 1.75, Math.PI + 0.2, [0.12, 0.2, 0.42]]] as [number, number, number, V3][]) {
    const p = spot(a, r); g.stageCars.push({ kind: 'motorcycle', ...p, y: g.physics.heights.at(p.x, p.z), yaw: ORIGIN.yaw + turn, pitch: 0, roll: 0.13, steer: 0.4, spin: 0, dye: colour });
  }
  for (const m of g.scene.meshes) if (/^(rickshaw|motorcycle)/.test(m.name) && !/glass/.test(m.name)) g.sky.cast(m, true);
  g.sky.cast(dressLane(g.scene, kit, g.town.plan.houses, g.town.skin, spot, (x, z) => g.physics.heights.at(x, z)), true);
  await g.settle();
  if (have.contact) contact(g);
  return new Sample(g, ...roles);
}

/** Shade where things meet, near the eye only */
function contact(g: Game): void {
  // Babylon turns the normals of figures with a normal map twice, which put a dark patch on every chest
  ShaderStore.ShadersStore['geometryVertexShader'] = ShaderStore.ShadersStore['geometryVertexShader'].replace('vWorldView=view*finalWorld;', 'vWorldView=view;');
  const ao = new SSAO2RenderingPipeline('ssao', g.scene, { ssaoRatio: 0.5, blurRatio: 1 }, [g.camera], true);
  ao.radius = 0.28; ao.totalStrength = 1.0; ao.base = 0; ao.samples = 16; ao.maxZ = 60; ao.minZAspect = 0.5; ao.expensiveBlur = true; ao.textureSamples = 4;
  // Fringes are pictures with holes; as whole sheets they would throw shade that nobody understands
  const rt = g.scene.geometryBufferRenderer!.getGBuffer(), list: AbstractMesh[] = [], eye = g.camera.position;
  rt.getCustomRenderList = (_l, all) => {
    list.length = 0;
    for (const m of all ?? (g.scene.getActiveMeshes().data as AbstractMesh[])) {
      if (!m || /opacity|glass/.test(m.material?.name ?? '') || /^(sky|far)/.test(m.name)) continue;
      const b = m.getBoundingInfo().boundingBox, dx = Math.max(b.minimumWorld.x - eye.x, 0, eye.x - b.maximumWorld.x), dz = Math.max(b.minimumWorld.z - eye.z, 0, eye.z - b.maximumWorld.z);
      if (m.alwaysSelectAsActiveMesh || Math.hypot(dx, dz) < have.contact) list.push(m);
    }
    return list;
  };
}
