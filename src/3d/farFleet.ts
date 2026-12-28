import * as THREE from 'three';
import { trimMaterials } from './vehicles/vehicleMaterials';

/** Distant cars share two draw calls: one for everything painted, one for tyres, glass and lamps. */
const VERTICES = { paint: 24000, trim: 24000 };
const MOST = { paint: 200, trim: 100, shade: 100 };

interface Part {
  batch: 'paint' | 'trim' | 'shade';
  id: number;
  /** Width and length of the shadow under the car. */
  size?: [number, number];
}

const batchOf = (material: string): 'paint' | 'trim' | null => (material === 'far_trim' ? 'trim' : ['far_paint', 'canopy', 'frame_paint'].includes(material) ? 'paint' : null);

const _colour = new THREE.Color();
const _matrix = new THREE.Matrix4();
const _spot = new THREE.Matrix4();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();

export class FarFleet {
  readonly group = new THREE.Group();
  private paint: THREE.BatchedMesh;
  private trim: THREE.BatchedMesh;
  /** The soft shadow under each car. */
  private shade: THREE.BatchedMesh | null = null;
  private square = 0;
  private paintMaterial = new THREE.MeshStandardMaterial({ name: 'far_fleet', metalness: 0.2, roughness: 0.3, side: THREE.DoubleSide });
  private lambert: { paint: THREE.Material; trim: THREE.MeshLambertMaterial } | null = null;
  /** The plainest step reckons light in the points and not in every pixel. */
  set plain(on: boolean) {
    const { far } = trimMaterials();
    if (on) this.lambert ??= {
      paint: new THREE.MeshLambertMaterial({ name: 'far_fleet_plain', side: THREE.DoubleSide }),
      trim: new THREE.MeshLambertMaterial({ name: 'far_trim_plain', map: far.map, emissiveMap: far.emissiveMap, emissive: 0xffffff, side: THREE.DoubleSide }),
    };
    this.paint.material = on ? this.lambert!.paint : this.paintMaterial;
    this.trim.material = on ? this.lambert!.trim : far;
    if (on) this.lambert!.trim.emissiveIntensity = far.emissiveIntensity;
  }

  /** Shapes already in the batch, by the geometry they were made from. */
  private known = new Map<THREE.BufferGeometry, number>();
  private cars = new Map<object, { parts: Part[]; shown: boolean }>();

  constructor(shadows: boolean) {
    this.paint = new THREE.BatchedMesh(MOST.paint, VERTICES.paint, VERTICES.paint * 3, this.paintMaterial);
    this.trim = new THREE.BatchedMesh(MOST.trim, VERTICES.trim, VERTICES.trim * 3, trimMaterials().far);
    this.paint.castShadow = shadows;
    for (const batch of [this.paint, this.trim]) {
      batch.sortObjects = false;
      batch.receiveShadow = true;
      batch.frustumCulled = false;
      this.group.add(batch);
    }
  }

  /**
   * A distant car for `owner`, made of the painted and dark parts of `far`. What bears a picture
   * is not in it and stays with the car's own model.
   */
  add(owner: object, far: THREE.Object3D, colourOf: (material: string) => string, size: [number, number], shadow: THREE.Texture): void {
    if (this.cars.has(owner)) return;
    far.updateWorldMatrix(true, true);
    const home = far.matrixWorld.clone().invert();
    const parts: Part[] = [];
    const meshes: THREE.Mesh[] = [];
    far.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
    for (const mesh of meshes) {
      const { name } = mesh.material as THREE.Material;
      const batch = batchOf(name);
      if (!batch) continue;
      const target = this[batch];
      if (target.instanceCount >= MOST[batch]) break;
      const shape = this.shapeOf(batch, mesh, home);
      const id = target.addInstance(shape);
      target.setVisibleAt(id, false);
      if (batch === 'paint') target.setColorAt(id, _colour.set(colourOf(name)));
      parts.push({ batch, id });
    }
    const shade = this.patches(shadow);
    if (shade.instanceCount < MOST.shade) {
      const id = shade.addInstance(this.square);
      shade.setVisibleAt(id, false);
      parts.push({ batch: 'shade', id, size });
    }
    this.cars.set(owner, { parts, shown: false });
  }

  /** Cars that stand at the kerb: how each kind looks, as numbers of shapes in the batches. */
  private kinds = new Map<string, { paint: number[]; trim: number[]; size: [number, number] }>();
  private places: { paint: number[]; trim: number[]; shade: number; on: boolean }[] = [];

  /** Makes a kind known from its distant model. Shapes that traffic uses already are not stored again. */
  learn(kind: string, far: THREE.Object3D, size: [number, number], shadow: THREE.Texture): void {
    this.patches(shadow);
    if (this.kinds.has(kind)) return;
    far.updateWorldMatrix(true, true);
    const home = far.matrixWorld.clone().invert();
    const found = { paint: [] as number[], trim: [] as number[], size };
    far.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const batch = mesh.isMesh ? batchOf((mesh.material as THREE.Material).name) : null;
      if (batch) found[batch].push(this.shapeOf(batch, mesh, home));
    });
    this.kinds.set(kind, found);
  }

  /** The cars that are drawn at the kerb now. */
  standing: object[] = [];

  /** Shows these cars at the kerb, and no others. The nearest should come first. */
  park(cars: readonly { id: string; paint: string; x: number; z: number; headingRad: number; lean?: number }[]): void {
    if (!this.shade) return;
    this.standing = [];
    let i = 0;
    for (const car of cars) {
      const kind = this.kinds.get(car.id);
      if (!kind || kind.paint.length !== 1 || kind.trim.length !== 1) continue;
      let p = this.places[i];
      if (!p) {
        if (this.paint.instanceCount >= MOST.paint || this.trim.instanceCount >= MOST.trim || this.shade.instanceCount >= MOST.shade) break;
        p = this.places[i] = { paint: [this.paint.addInstance(kind.paint[0])], trim: [this.trim.addInstance(kind.trim[0])], shade: this.shade.addInstance(this.square), on: false };
      }
      _spot.makeRotationFromEuler(_euler.set(0, car.headingRad, car.lean ?? 0)).setPosition(car.x, car.lean ? 0.09 : 0.02, car.z);
      for (const batch of ['paint', 'trim'] as const) {
        this[batch].setGeometryIdAt(p[batch][0], kind[batch][0]);
        this[batch].setMatrixAt(p[batch][0], _spot);
        this[batch].setVisibleAt(p[batch][0], true);
      }
      this.paint.setColorAt(p.paint[0], _colour.set(car.paint));
      this.shade.setMatrixAt(p.shade, _matrix.copy(_spot).scale(_scale.set(kind.size[0], 1, kind.size[1])).setPosition(car.x, car.lean ? 0.125 : 0.055, car.z));
      this.shade.setVisibleAt(p.shade, true);
      p.on = true;
      this.standing.push(car);
      i++;
    }
    for (; i < this.places.length; i++) {
      const p = this.places[i];
      if (!p.on) continue;
      p.on = false;
      this.paint.setVisibleAt(p.paint[0], false);
      this.trim.setVisibleAt(p.trim[0], false);
      this.shade.setVisibleAt(p.shade, false);
    }
  }

  private patches(shadow: THREE.Texture): THREE.BatchedMesh {
    if (!this.shade) {
      this.shade = new THREE.BatchedMesh(MOST.shade, 4, 6, new THREE.MeshBasicMaterial({ map: shadow, transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
      this.shade.sortObjects = false;
      this.shade.frustumCulled = false;
      const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      this.square = this.shade.addGeometry(plane);
      plane.dispose();
      this.group.add(this.shade);
    }
    return this.shade;
  }

  private shapeOf(batch: 'paint' | 'trim', mesh: THREE.Mesh, home: THREE.Matrix4): number {
    const target = this[batch];
    let shape = this.known.get(mesh.geometry);
    if (shape === undefined) {
      const plain = asPlain(mesh.geometry, home.clone().multiply(mesh.matrixWorld));
      const [v, n] = [plain.getAttribute('position').count, plain.index!.count];
      if (target.unusedVertexCount < v || target.unusedIndexCount < n) target.setGeometrySize(target.geometry.getAttribute('position').count + v + 20000, target.geometry.index!.count + n + 60000);
      shape = target.addGeometry(plain);
      plain.dispose();
      this.known.set(mesh.geometry, shape);
    }
    return shape;
  }

  has(owner: object): boolean {
    return this.cars.has(owner);
  }

  /** Takes out of a car's own distant model what the fleet draws for it. */
  relieve(far: THREE.Object3D): void {
    const mine: THREE.Object3D[] = [];
    far.traverse((o) => (o as THREE.Mesh).isMesh && batchOf(((o as THREE.Mesh).material as THREE.Material).name) && mine.push(o));
    for (const o of mine) o.removeFromParent();
  }

  place(owner: object, shown: boolean, x = 0, z = 0, headingRad = 0): void {
    const car = this.cars.get(owner);
    if (!car) return;
    if (shown) _spot.makeRotationFromEuler(_euler.set(0, headingRad, 0)).setPosition(x, 0, z);
    for (const { batch, id, size } of car.parts) {
      const target = this[batch]!;
      if (shown !== car.shown) target.setVisibleAt(id, shown);
      if (!shown) continue;
      _matrix.copy(_spot);
      if (size) _matrix.scale(_scale.set(size[0], 1, size[1])).setPosition(x, 0.025, z);
      target.setMatrixAt(id, _matrix);
    }
    car.shown = shown;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.paint.dispose();
    this.trim.dispose();
    this.shade?.dispose();
    (this.shade?.material as THREE.Material | undefined)?.dispose();
    this.paintMaterial.dispose();
    this.known.clear();
    this.kinds.clear();
    this.places = [];
    this.cars.clear();
  }
}

/** The files store positions and directions as small whole numbers; a batch needs one plain layout. */
function asPlain(source: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const count = source.getAttribute('position').count;
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
    const from = source.getAttribute(name);
    const data = new Float32Array(count * size);
    if (from) for (let i = 0; i < count; i++) for (let c = 0; c < size; c++) data[i * size + c] = from.getComponent(i, c);
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  const index = source.index ? Array.from(source.index.array) : Array.from({ length: count }, (_, i) => i);
  out.setIndex(index);
  return out.applyMatrix4(matrix);
}
