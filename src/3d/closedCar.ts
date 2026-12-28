import { look } from './look';
import trimPalette from './vehicles/trimPalette.json';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeInSteps } from './mergeStatic';
import { slice } from './pace';
import type { VehicleModelInstance } from './vehicleBuilder';

/** Lamps without a picture on them: one surface, told apart by a number in every corner. */
const LAMPS = ['headlight_l', 'headlight_r', 'indicator_l', 'indicator_r', 'taillight', 'brakelight', 'reverselight'];

/** Layer of the parts that rest while their joined copy is drawn. No camera looks at it. */
const RESTING = 31;

/** For the plainest step: everything on a car that has no picture of its own, in one surface with its colours in the points. */
let plainSurface: THREE.MeshLambertMaterial | null = null;
const PALETTE = Object.values(trimPalette) as { color: number[] }[];
const PANE = [0.035, 0.05, 0.066];
const SKY = [0.8, 0.92, 1.05];

function coloured(geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const position = geometry.getAttribute('position');
  out.setAttribute('position', position);
  out.setAttribute('normal', geometry.getAttribute('normal'));
  out.setIndex(geometry.index);
  const uv = geometry.getAttribute('uv');
  const colour = new Float32Array(position.count * 3);
  const whole = material.name.startsWith('glass') ? PANE : material.color.toArray();
  const own = material.vertexColors ? geometry.getAttribute('color') : undefined;
  for (let i = 0; i < position.count; i++) colour.set(material.name === 'trim' ? PALETTE[Math.min(PALETTE.length - 1, Math.floor(uv.getX(i) * PALETTE.length))].color : own ? [whole[0] * own.getX(i), whole[1] * own.getY(i), whole[2] * own.getZ(i)] : whole, i * 3);
  // Without mirrors black sheet would be a hole in the picture: the light of the sky on it, by where it looks
  if (material.name === 'painted_body') {
    const n = geometry.getAttribute('normal');
    for (let i = 0; i < position.count; i++) {
      const sheen = 0.012 + 0.075 * Math.max(0, 0.35 + 0.65 * n.getY(i)) ** 2;
      for (let k = 0; k < 3; k++) colour[i * 3 + k] += sheen * SKY[k];
    }
  }
  if (material.name === 'painted_chrome') for (let i = 0; i < colour.length; i++) colour[i] **= 6;
  out.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  return out;
}

/** Panes, paint, seams and trim become one mesh. Nobody sees in any more, so nothing is drawn of the inside. */
export function joinPlain(copy: THREE.Group, shapes: THREE.BufferGeometry[]): THREE.BufferGeometry[] {
  const all = copy.children as THREE.Mesh[];
  const of = (m: THREE.Mesh) => m.material as THREE.MeshStandardMaterial;
  const lens = all.filter((m) => of(m).name === 'lens' || of(m).name === 'lens_red');
  const found = all.filter((m) => of(m).name === 'trim' || of(m).name === 'glass_tinted' || (!of(m).map && !of(m).transparent && !LAMPS.includes(of(m).name)));
  const indexed = found.every((m) => m.geometry.index);
  const parts = found.map((m) => coloured(m.geometry, of(m))).map((g) => (indexed || !g.index ? g : g.toNonIndexed()));
  const joined = parts.length ? mergeGeometries(parts, false) : null;
  if (!joined) return shapes;
  joined.computeBoundingSphere();
  const gone = new Set([...found, ...lens].map((m) => m.geometry));
  for (const m of [...found, ...lens]) m.removeFromParent();
  for (const g of gone) g.dispose();
  plainSurface ??= new THREE.MeshLambertMaterial({ name: 'plain_car', vertexColors: true });
  const mesh = new THREE.Mesh(joined, plainSurface);
  mesh.receiveShadow = true;
  copy.add(mesh);
  return [...shapes.filter((g) => !gone.has(g)), joined];
}

const _back = new THREE.Matrix4();
const _at = new THREE.Matrix4();
const _turned = new THREE.Matrix4().makeRotationY(Math.PI);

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

  constructor(private model: VehicleModelInstance, /** The plainest step: panes that one cannot look through, and one colour for each part. */ private plain: () => boolean = () => false) {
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

  private wheelShape: THREE.BufferGeometry | null = null;
  private dressWheels(plain: boolean): void {
    const { wheels } = this;
    const first = this.wheelParts[0];
    if (!wheels || !first) return;
    if (plain) this.wheelShape ??= coloured(first.geometry, first.material as THREE.MeshStandardMaterial);
    wheels.geometry = plain && this.wheelShape ? this.wheelShape : first.geometry;
    wheels.material = plain && plainSurface ? plainSurface : (first.material as THREE.Material);
  }

  /** Shut, and with panes one cannot look through: whoever sits inside need not be drawn. */
  get opaque(): boolean {
    return this.active && this.builtPlain;
  }
  private builtPlain = false;

  private turnWheels(): void {
    const { wheels, model } = this;
    if (!wheels) return;
    model.root.updateWorldMatrix(true, false);
    _back.copy(model.root.matrixWorld).invert();
    this.wheelParts.forEach((m, i) => {
      m.updateWorldMatrix(true, false);
      _at.multiplyMatrices(_back, m.matrixWorld);
      // The parts of a wheel are joined with its turn in their points. Here all are drawn with the points of the first
      if (model.wheels[i].isLeft !== model.wheels[0].isLeft) _at.multiply(_turned);
      wheels.setMatrixAt(i, _at);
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
    const surface = this.plain() ? new THREE.MeshLambertMaterial({ name: 'lamps' }) : new THREE.MeshStandardMaterial({ name: 'lamps', roughness: 0.2 });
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
    let out = `${this.model.lastDamageKey ?? ''}${this.plain() ? `plain ${this.model.paintMaterial.color.getHex()}` : ''}`;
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
  private stillSince = 0;
  /** Joined anew only when it has stood like that for a while: not in the middle of a door that swings. */
  private settle(now: string): void {
    const at = performance.now();
    if (now !== this.still) [this.stillFor, this.stillSince] = [0, at];
    else this.stillFor++;
    this.still = now;
    // Twenty pictures are a third of a second, but five seconds on a phone that needs this most
    if (this.stillFor > 20 || (this.stillFor > 2 && at - this.stillSince > 400)) void this.build(now);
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
    const plain = this.plain();
    const keep = new Set<THREE.Object3D>([this.group, windshieldCrackPlane]);
    if (steeringWheelPivot) keep.add(steeringWheelPivot);
    const parts: THREE.Mesh[] = [];
    const visit = (o: THREE.Object3D): void => {
      if (keep.has(o) || !o.visible || (o as THREE.LOD).isLOD || (o.name.startsWith('wiper') && !(plain && o.name === 'wipers_rest'))) return;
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
    this.shapes = this.gatherLamps(copy, plain ? joinPlain(copy, step.value) : step.value);
    this.dressWheels(plain);
    this.builtPlain = plain;
    this.parts = parts;
    if (plain) steeringWheelPivot?.traverse((o) => (o as THREE.Mesh).isMesh && parts.push(o as THREE.Mesh));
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
    this.wheelShape?.dispose();
    this.wheels?.removeFromParent();
    this.wheels?.dispose();
  }
}

/**
 * A car of the police or the ambulance on the plainest step. Its doors do open, and everybody sees in: whatever
 * moves together is one shape with its colours in the points, and hangs where the parts themselves hung.
 */
export async function joinJointed(model: VehicleModelInstance): Promise<() => void> {
  const find = (name: string) => model.root.getObjectByName(name);
  const joints = [model.passengerDoorPivot, model.driverDoorPivot, find('pane_drv'), find('pane_kerb'), find('rear_door_l'), find('rear_door_r'), model.chassisGroup].filter((o): o is THREE.Object3D => Boolean(o));
  const shapes: THREE.BufferGeometry[] = [];
  model.root.updateWorldMatrix(true, true);
  for (const joint of new Set(joints)) {
    const parts: THREE.Mesh[] = [];
    const visit = (o: THREE.Object3D): void => {
      if ((o !== joint && joints.includes(o)) || !o.visible || (o as THREE.LOD).isLOD || o === model.windshieldCrackPlane || o === model.farModel || o === model.steeringWheelPivot) return;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !(mesh as THREE.SkinnedMesh).isSkinnedMesh && !(mesh as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(mesh.material) && mesh.geometry.getAttribute('position') && mesh.geometry.getAttribute('normal')) parts.push(mesh);
      o.children.forEach(visit);
    };
    visit(joint);
    if (parts.length < 2) continue;
    const back = joint.matrixWorld.clone().invert();
    const copy = new THREE.Group();
    for (const m of parts) {
      const { name } = m.material as THREE.Material;
      if (name === 'engine_bay' || name === 'glass_inner') continue;
      const twin = new THREE.Mesh(m.geometry, m.material);
      back.clone().multiply(m.matrixWorld).decompose(twin.position, twin.quaternion, twin.scale);
      twin.renderOrder = m.renderOrder;
      copy.add(twin);
    }
    const work = mergeInSteps(copy);
    let step = work.next();
    while (!step.done) {
      await slice();
      step = work.next();
    }
    shapes.push(...joinPlain(copy, step.value));
    for (const m of parts) m.layers.set(RESTING);
    joint.add(...copy.children);
  }
  return () => shapes.forEach((g) => g.dispose());
}

/** The parts of one colour each that hang side by side on `parent`, as one shape. */
export function joinColours(parent: THREE.Object3D, stays: readonly THREE.Object3D[] = []): THREE.BufferGeometry | null {
  const parts = parent.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh && !stays.includes(o));
  if (parts.length < 2) return null;
  const shapes = parts.map((m) => {
    m.updateMatrix();
    const g = coloured(m.geometry, m.material as THREE.MeshStandardMaterial);
    // The points belong to the part itself, which stays as it is
    g.setAttribute('position', g.getAttribute('position').clone());
    g.setAttribute('normal', g.getAttribute('normal').clone());
    return g.applyMatrix4(m.matrix);
  });
  const joined = mergeGeometries(shapes, false);
  if (!joined) return null;
  plainSurface ??= new THREE.MeshLambertMaterial({ name: 'plain_car', vertexColors: true });
  for (const m of parts) m.removeFromParent();
  parent.add(new THREE.Mesh(joined, plainSurface));
  return joined;
}
