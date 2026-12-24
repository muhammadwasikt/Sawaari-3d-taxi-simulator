import * as THREE from 'three';
import type { VehicleModelInstance } from './vehicleBuilder';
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
  private cars = new Map<VehicleModelInstance, { parts: Part[]; shown: boolean }>();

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

  /** Takes the painted and dark parts out of the car's own distant model. What bears a picture stays there. */
  add(model: VehicleModelInstance): void {
    const far = model.farModel;
    if (!far) return;
    far.updateWorldMatrix(true, true);
    const home = far.matrixWorld.clone().invert();
    const parts: Part[] = [];
    const meshes: THREE.Mesh[] = [];
    far.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
    for (const mesh of meshes) {
      const material = mesh.material as THREE.MeshStandardMaterial;
      const batch = material.name === 'far_trim' ? 'trim' : ['far_paint', 'canopy', 'frame_paint'].includes(material.name) ? 'paint' : null;
      if (!batch) continue;
      const target = this[batch];
      if (target.instanceCount >= MOST[batch]) return;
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
      if (batch === 'paint') target.setColorAt(id, material.color);
      parts.push({ batch, id });
      mesh.removeFromParent();
    }
    const under = model.contactShadow;
    if (!this.shade) {
      this.shade = new THREE.BatchedMesh(MOST.shade, 4, 6, (under.material as THREE.Material).clone());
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
      const box = new THREE.Box3().setFromBufferAttribute(under.geometry.getAttribute('position') as THREE.BufferAttribute);
      parts.push({ batch: 'shade', id, size: [box.max.x - box.min.x, box.max.z - box.min.z] });
    }
    this.cars.set(model, { parts, shown: false });
  }

  place(model: VehicleModelInstance, shown: boolean, x = 0, z = 0, headingRad = 0): void {
    const car = this.cars.get(model);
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
