import { look } from './look';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeInSteps } from './mergeStatic';
import { slice } from './pace';
import type { VehicleModelInstance } from './vehicleBuilder';

/** Lamps without a picture on them: one surface, told apart by a number in every corner. */
const LAMPS = ['headlight_l', 'headlight_r', 'indicator_l', 'indicator_r', 'taillight', 'brakelight', 'reverselight'];

/** Layer of the parts that rest while their joined copy is drawn. No camera looks at it. */
const RESTING = 31;

const _back = new THREE.Matrix4();
const _at = new THREE.Matrix4();

/**
 * The player's car is made of many parts, because doors, bonnet, bumpers and windows move. As long as none of
 * them does, one joined shape for each material is drawn in their place: a third of the draw calls. The moment
 * something moves or gets a dent, the parts themselves are back.
 */
export class ClosedCar {
  private readonly group = new THREE.Group();
  private parts: THREE.Mesh[] = [];
  private lamps: { from: THREE.MeshStandardMaterial[]; tone: THREE.Color[]; glow: THREE.Color[]; surface: THREE.Material } | null = null;
  private wheels: THREE.InstancedMesh | null = null;
  private wheelParts: THREE.Mesh[] = [];
  private shapes: THREE.BufferGeometry[] = [];
  private builtFor = '';
  private active = false;
  private busy = false;
  private gone = false;
  /** For tests that move the parts themselves. */
  enabled = true;
  private readonly moving: THREE.Object3D[];

  constructor(private model: VehicleModelInstance) {
    this.group.name = 'closed_car';
    this.group.visible = false;
    model.chassisGroup.add(this.group);
    const find = (name: string) => model.root.getObjectByName(name);
    this.gatherWheels();
    this.moving = [model.passengerDoorPivot, model.driverDoorPivot, model.hoodMesh, model.frontBumper, model.rearBumper, model.leftSideGroup, model.rightSideGroup, find('pane_drv'), find('pane_kerb'), find('rear_door_l'), find('rear_door_r')].filter((o): o is THREE.Object3D => Boolean(o));
  }

  /** All four are the same shape, turned: one draw call. */
  private gatherWheels(): void {
    const { model } = this;
    const each = model.wheels.map((w) => w.spinMesh.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh));
    const first = each[0]?.[0];
    if (!first || each.length < 3 || each.some((l) => l.length !== 1 || l[0].geometry.getAttribute('position').count !== first.geometry.getAttribute('position').count || l[0].material !== first.material)) return;
    this.wheelParts = each.map((l) => l[0]);
    this.wheels = new THREE.InstancedMesh(first.geometry, first.material, each.length);
    this.wheels.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.wheels.castShadow = this.wheels.receiveShadow = true;
    this.wheels.frustumCulled = this.wheels.visible = false;
    model.root.add(this.wheels);
  }

  private turnWheels(): void {
    const { wheels, model } = this;
    if (!wheels) return;
    model.root.updateWorldMatrix(true, false);
    _back.copy(model.root.matrixWorld).invert();
    this.wheelParts.forEach((m, i) => {
      m.updateWorldMatrix(true, false);
      wheels.setMatrixAt(i, _at.multiplyMatrices(_back, m.matrixWorld));
    });
    wheels.instanceMatrix.needsUpdate = true;
  }

  /** Joins the lamps of the finished copy. Their colours are read from the lamps themselves in every picture. */
  private gatherLamps(copy: THREE.Group, shapes: THREE.BufferGeometry[]): THREE.BufferGeometry[] {
    this.lamps?.surface.dispose();
    this.lamps = null;
    const found = copy.children.filter((o): o is THREE.Mesh => LAMPS.includes(((o as THREE.Mesh).material as THREE.Material).name) && !((o as THREE.Mesh).material as THREE.Material).transparent);
    if (found.length < 2 || found.length > 10) return shapes;
    const parts = found.map((m, k) => {
      const plain = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const name of Object.keys(plain.attributes)) if (name !== 'position' && name !== 'normal') plain.deleteAttribute(name);
      plain.setAttribute('lamp', new THREE.BufferAttribute(new Float32Array(plain.getAttribute('position').count).fill(k), 1));
      return plain;
    });
    const joined = mergeGeometries(parts, false);
    parts.forEach((g) => g.dispose());
    if (!joined) return shapes;
    const from = found.map((m) => m.material as THREE.MeshStandardMaterial);
    const [tone, glow] = [from.map(() => new THREE.Color()), from.map(() => new THREE.Color())];
    const surface = new THREE.MeshStandardMaterial({ name: 'lamps', roughness: 0.2 });
    surface.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { tone: { value: tone }, glow: { value: glow } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nattribute float lamp;\nuniform vec3 tone[${from.length}];\nuniform vec3 glow[${from.length}];\nflat varying vec3 vTone;\nflat varying vec3 vGlow;`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTone = tone[int(lamp + 0.5)];\nvGlow = glow[int(lamp + 0.5)];');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nflat varying vec3 vTone;\nflat varying vec3 vGlow;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vTone;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vGlow;');
    };
    surface.customProgramCacheKey = () => `lamps-${from.length}`;
    const mesh = new THREE.Mesh(joined, surface);
    mesh.receiveShadow = true;
    joined.computeBoundingSphere();
    for (const m of found) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    copy.add(mesh);
    this.lamps = { from, tone, glow, surface };
    return [...shapes.filter((g) => !found.some((m) => m.geometry === g)), joined];
  }

  /** How everything that can move stands now, and which parts are shown. */
  private stand(): string {
    let out = this.model.lastDamageKey ?? '';
    for (const { position: p, rotation: r, visible } of this.moving) out += `|${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)},${r.x.toFixed(3)},${r.y.toFixed(3)},${r.z.toFixed(3)},${visible ? 1 : 0}`;
    return out;
  }

  /** Before every picture. `whole`: seen from outside, with nothing taken off for the view from the seat. */
  update(whole: boolean): void {
    const now = whole && this.enabled ? this.stand() : '';
    const fits = now !== '' && now === this.builtFor;
    if (fits !== this.active) this.show(fits);
    if (fits) {
      this.turnWheels();
      this.lamps?.from.forEach((m, i) => {
        this.lamps!.tone[i].copy(m.color);
        this.lamps!.glow[i].copy(m.emissive).multiplyScalar(m.emissiveIntensity);
      });
    }
    if (!fits && now !== '' && !this.busy) this.settle(now);
  }

  /** While the bar still runs: joined at once, together with its shaders. */
  async ready(): Promise<void> {
    if (this.enabled && !this.busy && this.builtFor === '') await this.build(this.stand());
  }

  private still = '';
  private stillFor = 0;
  /** Joined anew only when it has stood like that for a while: not in the middle of a door that swings. */
  private settle(now: string): void {
    this.stillFor = now === this.still ? this.stillFor + 1 : 0;
    this.still = now;
    if (this.stillFor > 20) void this.build(now);
  }

  private show(on: boolean): void {
    this.active = on;
    this.group.visible = on;
    if (this.wheels) this.wheels.visible = on;
    for (const m of [...this.parts, ...(this.wheels ? this.wheelParts : [])]) {
      if (on) m.layers.set(RESTING);
      else m.layers.set(0);
    }
  }

  private async build(key: string): Promise<void> {
    this.busy = true;
    const { chassisGroup, windshieldCrackPlane, steeringWheelPivot } = this.model;
    const keep = new Set<THREE.Object3D>([this.group, windshieldCrackPlane]);
    if (steeringWheelPivot) keep.add(steeringWheelPivot);
    const parts: THREE.Mesh[] = [];
    const visit = (o: THREE.Object3D): void => {
      if (keep.has(o) || !o.visible || (o as THREE.LOD).isLOD || o.name.startsWith('wiper')) return;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !(mesh as THREE.SkinnedMesh).isSkinnedMesh && !(mesh as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(mesh.material) && mesh.geometry.getAttribute('position')) parts.push(mesh);
      o.children.forEach(visit);
    };
    chassisGroup.children.forEach(visit);
    chassisGroup.updateWorldMatrix(true, true);
    const back = chassisGroup.matrixWorld.clone().invert();
    const copy = new THREE.Group();
    for (const m of parts) {
      // Under the shut bonnet nobody sees anything
      const { name } = m.material as THREE.Material;
      // Under the shut bonnet nobody sees anything; a weak device spares the inner side of the panes, too
      if (name === 'engine_bay' || (name === 'glass_inner' && look.lean)) continue;
      const twin = new THREE.Mesh(m.geometry, m.material);
      back.clone().multiply(m.matrixWorld).decompose(twin.position, twin.quaternion, twin.scale);
      [twin.castShadow, twin.receiveShadow, twin.renderOrder] = [m.castShadow, m.receiveShadow, m.renderOrder];
      copy.add(twin);
    }
    const work = mergeInSteps(copy);
    let step = work.next();
    while (!step.done) {
      await slice();
      step = work.next();
    }
    this.busy = false;
    if (this.gone) return step.value.forEach((g) => g.dispose());
    if (this.stand() !== key) return step.value.forEach((g) => g.dispose());
    this.show(false);
    this.shapes.forEach((g) => g.dispose());
    this.shapes = this.gatherLamps(copy, step.value);
    this.parts = parts;
    this.group.clear();
    this.group.add(...copy.children);
    this.builtFor = key;
  }

  dispose(): void {
    this.gone = true;
    this.show(false);
    this.group.removeFromParent();
    this.shapes.forEach((g) => g.dispose());
    this.lamps?.surface.dispose();
    this.wheels?.removeFromParent();
    this.wheels?.dispose();
  }
}
