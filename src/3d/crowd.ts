import * as THREE from 'three';
import { slice } from './pace';
import type { HumanRig } from './humanBuilder';

/** Pictures of a movement in each second of it. */
const RATE = 24;
const CLIPS = ['idle', 'walk', 'run', 'talk'] as const;
const MOST = 32;

interface Figure {
  mesh: THREE.InstancedMesh;
  rich: THREE.Material;
  plain: THREE.Material;
  frames: THREE.InstancedBufferAttribute;
  /** Where each movement begins among the rows, and how many it has. */
  rows: Record<string, { from: number; count: number }>;
  /** Everything a person of this figure can reach, from the ground. */
  radius: number;
}

const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _sphere = new THREE.Sphere();
const _frustum = new THREE.Frustum();

/**
 * People at some distance, for weak devices. Each of them has some forty bones that have to be reckoned and handed over
 * for every picture. Here the bones of a movement are written into a small picture once, and all who
 * wear the same figure are drawn in one go; only where they stand and how far they are in their step is new.
 */
export class Crowd {
  readonly group = new THREE.Group();
  private figures = new Map<THREE.BufferGeometry, Figure | null>();
  private members: HumanRig[] = [];

  /** Writes down the movements of a figure. Until that is done its people are drawn one by one. */
  async learn(rig: HumanRig): Promise<void> {
    const { far, body } = rig;
    if (!far || this.figures.has(far.geometry)) return;
    this.figures.set(far.geometry, null);
    const { skeleton } = far;
    const { bones } = skeleton;
    // Its own mixer on the same bones, before anybody sees them
    const mixer = new THREE.AnimationMixer(body);
    const rows: Figure['rows'] = {};
    let total = 0;
    for (const name of CLIPS) {
      const clip = rig.actions[name]?.getClip();
      if (!clip) continue;
      const count = Math.max(1, Math.round(clip.duration * RATE));
      rows[name] = { from: total, count };
      total += count;
    }
    const width = bones.length * 3;
    const data = new Uint16Array(width * total * 4);
    const scale = body.scale.x;
    const parent = body.parent;
    const kept = bones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()] as const);
    const toHalf = THREE.DataUtils.toHalfFloat;
    for (const [name, { from, count }] of Object.entries(rows)) {
      const action = mixer.clipAction(rig.actions[name].getClip().clone());
      action.play();
      for (let f = 0; f < count; f++) {
        action.time = f / RATE;
        mixer.update(0);
        body.removeFromParent();
        body.scale.setScalar(1);
        body.updateMatrixWorld(true);
        for (let i = 0; i < bones.length; i++) {
          const e = _m.multiplyMatrices(bones[i].matrixWorld, skeleton.boneInverses[i]).multiply(far.bindMatrix).elements;
          // Three rows of four: the fourth is always 0 0 0 1
          for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) data[((from + f) * width + i * 3 + r) * 4 + c] = toHalf(e[c * 4 + r]);
        }
        body.scale.setScalar(scale);
        parent?.add(body);
        await slice();
      }
      action.stop();
    }
    mixer.uncacheRoot(body);
    bones.forEach((b, i) => {
      b.position.copy(kept[i][0]);
      b.quaternion.copy(kept[i][1]);
      b.scale.copy(kept[i][2]);
    });
    const steps = new THREE.DataTexture(data, width, total, THREE.RGBAFormat, THREE.HalfFloatType);
    steps.needsUpdate = true;
    const own = far.material as THREE.MeshStandardMaterial;
    const rich = material(own, steps);
    const { map, alphaTest, side } = own;
    const plain = material(new THREE.MeshLambertMaterial({ name: own.name, map, alphaTest, side }), steps);
    const mesh = new THREE.InstancedMesh(shared(far.geometry), rich, MOST);
    const frames = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1).setUsage(THREE.DynamicDrawUsage);
    mesh.geometry.setAttribute('row', frames);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    mesh.receiveShadow = true;
    mesh.name = 'crowd';
    this.group.add(mesh);
    this.figures.set(far.geometry, { mesh, rich, plain, frames, rows, radius: 1.3 });
  }

  /** Whether this one can be drawn with the others just now. */
  takes(rig: HumanRig): boolean {
    return Boolean(rig.far && this.figures.get(rig.far.geometry) && rig.fadeS <= 0 && (CLIPS as readonly string[]).includes(rig.currentClipName));
  }

  join(rig: HumanRig, on: boolean): void {
    if (rig.inCrowd === on) return;
    rig.inCrowd = on;
    rig.body.visible = !on;
    if (on) this.members.push(rig);
    else {
      this.members = this.members.filter((m) => m !== rig);
      // The bones have rested meanwhile
      rig.mixer.update(0);
    }
  }

  /** The plainest step reckons light in the points only. */
  plain = false;

  /** Before every picture. `round`: mirrors look behind. */
  update(camera: THREE.Camera, round: boolean): void {
    const all = [...this.figures.values()];
    for (const f of all) if (f) f.mesh.count = 0;
    _frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const rig of this.members) {
      const f = this.figures.get(rig.far!.geometry);
      if (!f || !rig.root.visible || f.mesh.count >= MOST) continue;
      _sphere.center.copy(rig.root.position).y += 0.9;
      _sphere.radius = f.radius;
      if (!round && !_frustum.intersectsSphere(_sphere)) continue;
      const i = f.mesh.count++;
      f.mesh.setMatrixAt(i, _m.compose(rig.root.position, rig.root.quaternion, _s.copy(rig.body.scale)));
      const { from, count } = f.rows[rig.currentClipName];
      f.frames.setX(i, from + (Math.floor(rig.actions[rig.currentClipName].time * RATE) % count));
    }
    for (const f of all) {
      if (!f) continue;
      f.mesh.material = this.plain ? f.plain : f.rich;
      f.mesh.visible = f.mesh.count > 0;
      if (!f.mesh.visible) continue;
      f.mesh.instanceMatrix.needsUpdate = true;
      f.frames.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const rig of this.members) {
      rig.inCrowd = false;
      rig.body.visible = true;
    }
    this.members = [];
    for (const f of this.figures.values()) {
      if (!f) continue;
      f.mesh.geometry.dispose();
      f.rich.userData.steps.dispose();
      f.rich.dispose();
      f.plain.dispose();
      f.mesh.dispose();
    }
    this.figures.clear();
    this.group.removeFromParent();
  }
}

/** The same points, with room for something of its own. */
function shared(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) out.setAttribute(name, attribute);
  out.setIndex(geometry.index);
  return out;
}

function material(plain: THREE.Material, steps: THREE.DataTexture): THREE.Material {
  const out = plain.clone();
  const [before, key] = [plain.onBeforeCompile, plain.customProgramCacheKey];
  out.userData = { ...plain.userData, steps };
  out.onBeforeCompile = (shader, renderer) => {
    before.call(plain, shader, renderer);
    shader.uniforms.steps = { value: steps };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 skinIndex;
attribute vec4 skinWeight;
attribute float row;
uniform highp sampler2D steps;
mat4 boneOf(float i) {
  int x = int(i) * 3, y = int(row);
  vec4 a = texelFetch(steps, ivec2(x, y), 0), b = texelFetch(steps, ivec2(x + 1, y), 0), c = texelFetch(steps, ivec2(x + 2, y), 0);
  return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
mat4 bent = boneOf(skinIndex.x) * skinWeight.x + boneOf(skinIndex.y) * skinWeight.y + boneOf(skinIndex.z) * skinWeight.z + boneOf(skinIndex.w) * skinWeight.w;
objectNormal = mat3(bent) * objectNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
transformed = (bent * vec4(transformed, 1.0)).xyz;`);
  };
  out.customProgramCacheKey = () => `${key.call(plain)}-crowd`;
  return out;
}
