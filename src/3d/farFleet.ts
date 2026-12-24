import * as THREE from 'three';
import { trimMaterials } from './vehicles/vehicleMaterials';

/** Distant cars share two draw calls: one for everything painted, one for tyres, glass and lamps. */
const VERTICES = { paint: 24000, trim: 24000 };
const MOST = { paint: 160, trim: 64, shade: 64 };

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
  private paintMaterial = new THREE.MeshStandardMaterial({ name: 'far_fleet', metalness: 0.2, roughness: 0.3 });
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
      let shape = this.known.get(mesh.geometry);
      if (shape === undefined) {
        const plain = asPlain(mesh.geometry, home.clone().multiply(mesh.matrixWorld));
        const [v, n] = [plain.getAttribute('position').count, plain.index!.count];
        if (target.unusedVertexCount < v || target.unusedIndexCount < n) target.setGeometrySize(target.geometry.getAttribute('position').count + v + 20000, target.geometry.index!.count + n + 60000);
        shape = target.addGeometry(plain);
        plain.dispose();
        this.known.set(mesh.geometry, shape);
      }
      const id = target.addInstance(shape);
      target.setVisibleAt(id, false);
      if (batch === 'paint') target.setColorAt(id, _colour.set(colourOf(name)));
      parts.push({ batch, id });
    }
    if (!this.shade) {
      this.shade = new THREE.BatchedMesh(MOST.shade, 4, 6, new THREE.MeshBasicMaterial({ map: shadow, transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
      this.shade.sortObjects = false;
      this.shade.frustumCulled = false;
      const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      this.square = this.shade.addGeometry(plane);
      plane.dispose();
      this.group.add(this.shade);
    }
    if (this.shade.instanceCount < MOST.shade) {
      const id = this.shade.addInstance(this.square);
      this.shade.setVisibleAt(id, false);
      parts.push({ batch: 'shade', id, size });
    }
    this.cars.set(owner, { parts, shown: false });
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
