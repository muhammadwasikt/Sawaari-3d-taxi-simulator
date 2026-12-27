import * as THREE from 'three';

const _matrix = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _sphere = new THREE.Sphere();
const _at = new THREE.Vector3();

/** One material of the whole city as one draw call. The chip only gets the pieces that are in the picture. */
export class CityBatch {
  readonly mesh: THREE.BatchedMesh;
  private places: { x: number; z: number; on: boolean }[] = [];

  constructor(material: THREE.Material, pieces: { geometry: THREE.BufferGeometry; x: number; z: number }[], shadow: boolean, /** Beyond this it is not drawn, in metres. */ private reach = Infinity) {
    const sum = (f: (g: THREE.BufferGeometry) => number) => pieces.reduce((s, p) => s + f(p.geometry), 0);
    this.mesh = new THREE.BatchedMesh(pieces.length, sum((g) => g.getAttribute('position').count), sum((g) => g.index!.count), material);
    this.mesh.name = `city ${material.name}`;
    this.mesh.sortObjects = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    for (const { geometry, x, z } of pieces) {
      this.mesh.setMatrixAt(this.mesh.addInstance(this.mesh.addGeometry(geometry)), _matrix.identity());
      geometry.dispose();
      this.places.push({ x, z, on: true });
    }
  }

  update(x: number, z: number, reach = this.reach): void {
    if (reach === Infinity && this.reach === Infinity) return;
    this.places.forEach((p, i) => {
      const on = Math.hypot(p.x - x, p.z - z) < reach;
      if (on !== p.on) this.mesh.setVisibleAt(i, (p.on = on));
    });
  }

  dispose(): void {
    this.mesh.dispose();
  }
}

/**
 * Trees, lamps and other things that stand about in numbers. Only those in the picture are handed to
 * the chip, the nearer ones in finer shapes.
 */
export class Field {
  readonly meshes: THREE.InstancedMesh[];
  private lastAt = new THREE.Vector3(1e9, 0, 0);
  private lastTurn = new THREE.Quaternion();
  private lastFov = 0;
  private all = false;
  private spots: Float32Array;

  constructor(
    material: THREE.Material,
    /** From fine to plain, each up to its distance. */
    private shapes: { geometry: THREE.BufferGeometry; upTo: number }[],
    private matrices: readonly THREE.Matrix4[],
    private colours: readonly THREE.Color[] | null,
    shadow: boolean,
    /** Size of one of them, from the ground up. */
    private radius: number,
    private high: number
  ) {
    this.meshes = shapes.map(({ geometry }) => {
      const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (colours) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(matrices.length * 3), 3).setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      return mesh;
    });
    this.spots = new Float32Array(matrices.length * 2);
    matrices.forEach((m, i) => this.spots.set([m.elements[12], m.elements[14]], i * 2));
  }

  /** For the shadows of the whole city: everything, in its plainest shape. */
  showAll(on: boolean): void {
    this.all = on;
    this.lastAt.x = 1e9;
    if (on) this.fill(() => this.shapes.length - 1);
  }

  /** `round` also takes what is behind, for mirrors; `near` is how far around everything is kept for shadows. */
  update(camera: THREE.Camera, round: boolean, near: number): void {
    if (this.all) return;
    const { fov = 0 } = camera as THREE.PerspectiveCamera;
    if (this.lastAt.distanceToSquared(camera.position) < 0.04 && Math.abs(this.lastTurn.dot(camera.quaternion)) > 0.99999 && Math.abs(fov - this.lastFov) < 0.5) return;
    this.lastAt.copy(camera.position);
    this.lastTurn.copy(camera.quaternion);
    this.lastFov = fov;
    _frustum.setFromProjectionMatrix(_matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { x, z } = camera.position;
    const { spots } = this;
    this.fill((i) => {
      const d = Math.hypot(spots[i * 2] - x, spots[i * 2 + 1] - z);
      if (d > near && !(round && d < 140)) {
        _sphere.set(_at.set(spots[i * 2], this.high, spots[i * 2 + 1]), this.radius + 0.6);
        if (!_frustum.intersectsSphere(_sphere)) return -1;
      }
      return this.shapes.findIndex((s) => d < s.upTo);
    });
  }

  private fill(shapeOf: (i: number) => number): void {
    const counts = this.shapes.map(() => 0);
    for (let i = 0; i < this.matrices.length; i++) {
      const k = shapeOf(i);
      if (k < 0) continue;
      const mesh = this.meshes[k];
      this.matrices[i].toArray(mesh.instanceMatrix.array, counts[k] * 16);
      if (this.colours) this.colours[i].toArray(mesh.instanceColor!.array, counts[k] * 3);
      counts[k]++;
    }
    this.meshes.forEach((mesh, k) => {
      mesh.count = counts[k];
      mesh.visible = counts[k] > 0;
      for (const [attribute, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]] as const) {
        if (!attribute) continue;
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, counts[k] * size);
        attribute.needsUpdate = true;
      }
    });
  }

  dispose(): void {
    this.meshes.forEach((m) => m.dispose());
    this.shapes.forEach((s) => s.geometry.dispose());
  }
}
