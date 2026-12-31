import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import '@babylonjs/loaders/glTF/2.0/Extensions/EXT_texture_webp';
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_texture_transform';
import '@babylonjs/loaders/glTF/glTFFileLoader';
import '@babylonjs/core/Loading/loadingScreen';
import type { Animation } from '@babylonjs/core/Animations/animation';
import { ImportMeshAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { MorphTarget } from '@babylonjs/core/Morph/morphTarget';
import type { Scene } from '@babylonjs/core/scene';
import type { Sky } from '../world/sky.ts';
import { inAir } from '../world/surface.ts';

type Clip = 'idle' | 'talk' | 'walk';
interface Track { node: TransformNode; what: 'rotationQuaternion' | 'position'; a: Animation }
const STEP = Math.PI * 2;

/** Somebody near the eye in full detail: recorded movement, a face that blinks and speaks, eyes that look at somebody. Everything follows from the time given, so that a film can be drawn frame by frame. */
export class Person {
  readonly at: TransformNode;
  private clips = new Map<string, { from: number; to: number; fps: number; tracks: Track[] }>();
  private face = new Map<string, MorphTarget>();
  private bones = new Map<string, TransformNode>();
  /** Clip that runs, the one before, and how much of the one before is left */
  clip: Clip = 'idle'; before: Clip = 'idle'; left = 0;
  /** Seconds into the clips; for a walk the metres gone, over its speed */
  t = 0; t0 = 0;
  speaks = 0; smile = 0.1; look: { x: number; y: number; z: number } | null = null;
  private turn = 0; private nod = 0;

  private constructor(scene: Scene, readonly name: string, readonly speed: number, private seed: number) { this.at = new TransformNode(name, scene); }

  static async load(scene: Scene, sky: Sky, name: string, speed: number, seed: number): Promise<Person> {
    const p = new Person(scene, name, speed, seed), got = await ImportMeshAsync(`/packs/folk/${name}.glb`, scene);
    got.meshes[0].parent = p.at;
    for (const m of got.meshes) {
      if (!m.getTotalVertices()) continue;
      const skin = m.material as PBRMaterial, head = /head/.test(skin.name), hair = /opacity/.test(skin.name);
      inAir(skin, head ? 'skin' : 'cloth');
      skin.useRadianceOcclusion = false; skin.maxSimultaneousLights = 3;
      if (head) skin.metallicF0Factor = 0.55; // no wet look
      if (hair) { skin.transparencyMode = 1; skin.alphaCutOff = 0.45; skin.backFaceCulling = false; skin.twoSidedLighting = true; }
      for (const t of [skin.albedoTexture, skin.bumpTexture]) if (t) t.anisotropicFilteringLevel = 8;
      m.receiveShadows = true; m.isPickable = false; m.alwaysSelectAsActiveMesh = true;
      sky.cast(m, true);
      const f = m.morphTargetManager;
      if (f) { f.numMaxInfluencers = 10; for (let i = 0; i < f.numTargets; i++) { const t = f.getTarget(i); p.face.set(t.name, t); } }
    }
    for (const n of got.transformNodes) p.bones.set(n.name, n);
    for (const g of got.animationGroups) {
      g.stop();
      p.clips.set(g.name, { from: g.from, to: g.to, fps: g.targetedAnimations[0].animation.framePerSecond, tracks: g.targetedAnimations.filter((q) => /rotationQuaternion|position/.test(q.animation.targetProperty)).map((q) => ({ node: q.target as TransformNode, what: q.animation.targetProperty as 'position', a: q.animation })) });
    }
    return p;
  }

  play(clip: Clip, at = 0): void { if (clip === this.clip) return; this.before = this.clip; this.t0 = this.t; this.clip = clip; this.t = at; this.left = 1; }

  private pose(clip: Clip, t: number, k: number): void {
    const c = this.clips.get(clip)!, long = c.to - c.from, f = c.from + ((((t * c.fps) % long) + long) % long);
    for (const { node, what, a } of c.tracks) {
      const v = a.evaluate(f) as Quaternion | Vector3;
      if (what === 'rotationQuaternion') { const q = (node.rotationQuaternion ??= new Quaternion()); if (k >= 1) q.copyFrom(v as Quaternion); else Quaternion.SlerpToRef(q, v as Quaternion, k, q); }
      else if (k >= 1) node.position.copyFrom(v as Vector3); else Vector3.LerpToRef(node.position, v as Vector3, k, node.position);
    }
  }

  /** time: the clock of the whole; dt: since the last call */
  update(time: number, dt: number): void {
    this.t += dt; this.t0 += dt; this.left = Math.max(0, this.left - dt / 0.45);
    const e = this.left * this.left * (3 - 2 * this.left);
    if (this.left > 0) this.pose(this.before, this.t0, 1);
    this.pose(this.clip, this.t, this.left > 0 ? 1 - e : 1);
    this.watch(dt);
    this.speak(time);
  }

  /** Head first, eyes a little further */
  private watch(dt: number): void {
    const head = this.bones.get('Bip01 Head'), neck = this.bones.get('Bip01 Neck');
    if (!head || !neck) return;
    let yaw = 0, nod = 0;
    if (this.look) {
      const { x, y, z } = this.at.position, dx = this.look.x - x, dz = this.look.z - z, h = Math.atan2(dx, dz) - this.at.rotation.y;
      yaw = Math.max(-0.8, Math.min(0.8, Math.atan2(Math.sin(h), Math.cos(h)))); nod = Math.max(-0.3, Math.min(0.3, Math.atan2(y + 1.62 - this.look.y, Math.hypot(dx, dz))));
    }
    const k = 1 - Math.exp(-dt * 5);
    this.turn += (yaw - this.turn) * k; this.nod += (nod - this.nod) * k;
    this.lean(neck, this.turn * 0.35, this.nod * 0.4); this.lean(head, this.turn * 0.45, this.nod * 0.5);
    for (const n of ['Bip01 LEye', 'Bip01 REye']) { const b = this.bones.get(n); if (b) { b.rotationQuaternion = (this.rest.get(b) ?? this.keep(b)).clone(); this.lean(b, this.turn * 0.2, this.nod * 0.1); } }
  }
  private rest = new Map<TransformNode, Quaternion>();
  private keep(b: TransformNode): Quaternion { const q = b.rotationQuaternion!.clone(); this.rest.set(b, q); return q; }

  /** Turns a bone about the upright and the crosswise line of the body, wherever its own axes point */
  private lean(b: TransformNode, yaw: number, nod: number): void {
    let up = Quaternion.Identity();
    for (let n = b.parent as TransformNode | null; n && n.name !== '__root__'; n = n.parent as TransformNode | null) up = (n.rotationQuaternion ?? Quaternion.Identity()).multiply(up);
    // inside the file x points the other way than outside
    const r = Quaternion.RotationAxis(Vector3.Up(), -yaw).multiply(Quaternion.RotationAxis(Vector3.Right(), nod)), inv = Quaternion.Inverse(up);
    b.rotationQuaternion = inv.multiply(r).multiply(up).multiply(b.rotationQuaternion!);
  }

  private set(name: string, v: number): void { const t = this.face.get(name); if (t && Math.abs(t.influence - v) > 0.002) t.influence = Math.max(0, Math.min(1, v)); }

  private speak(time: number): void {
    const s = this.seed, wave = (f: number, p: number) => 0.5 + 0.5 * Math.sin(time * f * STEP + p + s);
    // A syllable takes a quarter of a second; words come in runs with a breath between
    const words = this.speaks * Math.min(1, 1.6 * wave(0.42, 0) + 0.2), syl = Math.pow(wave(3.6, 1.3), 1.6), kind = wave(1.3, 0.4) * wave(2.1, 2.2);
    this.set('jaw', words * syl * 0.28); this.set('aa', words * syl * (1 - kind) * 0.55); this.set('oh', words * syl * kind * 0.7); this.set('ih', words * wave(2.9, 4) * (1 - syl) * 0.4); this.set('pp', words * Math.pow(1 - syl, 6) * 0.6);
    const beat = (time + s * 1.7) % 3.4, twice = (time + s) % 9.1, shut = (q: number) => Math.max(0, 1 - Math.abs(q - 0.09) / 0.085), b = Math.max(shut(beat), shut(twice - 0.4));
    this.set('blinkL', b); this.set('blinkR', b);
    const m = this.smile * (0.8 + 0.2 * wave(0.21, 0)); this.set('smileL', m); this.set('smileR', m * 0.92);
    this.set('brow', this.speaks * Math.pow(wave(0.63, 2), 3) * 0.5);
  }
}
