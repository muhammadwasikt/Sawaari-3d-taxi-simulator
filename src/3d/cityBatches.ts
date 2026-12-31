import * as THREE from 'three';
import { look } from './look';

const _matrix = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _sphere = new THREE.Sphere();
const _at = new THREE.Vector3();

interface BatchInside {
  _visibilityChanged: boolean;
  _instanceInfo: { visible: boolean; active: boolean; geometryIndex: number }[];
  _geometryInfo: { start: number; count: number }[];
  _multiDrawStarts: Int32Array;
  _multiDrawCounts: Int32Array;
  _multiDrawCount: number;
  _multiDrawBytesPerElement: number;
  _indirectTexture: THREE.DataTexture;
}

/** A sphere round a shape: middle and half diagonal of its box. */
function roundOf(geometry: THREE.BufferGeometry): [number, number, number, number] {
  const { array } = geometry.getAttribute('position');
  let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < array.length; i += 3) {
    const [x, y, z] = [array[i], array[i + 1], array[i + 2]];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  return [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2];
}

/**
 * Picks the pieces in the picture like three.js, but knows that all of them stand where they were made: their
 * spheres are reckoned once, and as long as nobody turns or drives nothing is picked anew. On a weak phone this was a
 * quarter of the drawing.
 */
class StandingBatch extends THREE.BatchedMesh {
  /** Middle and radius of every piece. */
  spheres = new Float32Array(0);
  private readonly picked = new Float64Array(16).fill(NaN);

  override onBeforeRender = (_renderer: THREE.WebGLRenderer, _scene: THREE.Scene, camera: THREE.Camera, geometry: THREE.BufferGeometry): void => {
    const inside = this as unknown as BatchInside;
    const { _instanceInfo: instances, _geometryInfo: shapes, _multiDrawStarts: starts, _multiDrawCounts: counts, picked } = inside as BatchInside & { picked: Float64Array };
    const { elements } = _matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.matrixWorld);
    if (!inside._visibilityChanged && elements.every((v, i) => v === picked[i])) return;
    picked.set(elements);
    _frustum.setFromProjectionMatrix(_matrix, camera.coordinateSystem, camera.reversedDepth);
    const { spheres } = this;
    const { planes } = _frustum;
    const bytes = geometry.index!.array.BYTES_PER_ELEMENT;
    const order = inside._indirectTexture.image.data as Uint32Array;
    let n = 0;
    pieces: for (let i = 0; i < instances.length; i++) {
      const o = instances[i];
      if (!o.visible || !o.active) continue;
      const k = i * 4;
      for (let p = 0; p < 6; p++) {
        const { normal, constant } = planes[p];
        if (normal.x * spheres[k] + normal.y * spheres[k + 1] + normal.z * spheres[k + 2] + constant < -spheres[k + 3]) continue pieces;
      }
      const shape = shapes[o.geometryIndex];
      starts[n] = shape.start * bytes;
      counts[n] = shape.count;
      order[n++] = i;
    }
    inside._indirectTexture.needsUpdate = true;
    inside._multiDrawCount = n;
    inside._multiDrawBytesPerElement = bytes;
    inside._visibilityChanged = false;
  };
}

/** One material of the whole city as one draw call. The chip only gets the pieces that are in the picture. */
export class CityBatch {
  readonly mesh: THREE.BatchedMesh;
  private places: { x: number; z: number; on: boolean; piece: number }[] = [];
  /** Whether anything of it may stand behind the houses, see `Insight`. */
  hides = false;

  constructor(material: THREE.Material, pieces: { geometry: THREE.BufferGeometry; x: number; z: number; piece?: number }[], shadow: boolean, /** Beyond this it is not drawn, in metres. */ private reach = Infinity) {
    const sum = (f: (g: THREE.BufferGeometry) => number) => pieces.reduce((s, p) => s + f(p.geometry), 0);
    const mesh = new StandingBatch(pieces.length, sum((g) => g.getAttribute('position').count), sum((g) => g.index!.count), material);
    mesh.spheres = new Float32Array(pieces.length * 4);
    pieces.forEach(({ geometry }, i) => mesh.spheres.set(roundOf(geometry), i * 4));
    // Only sorting would need it, and working it out means looking at every corner of the city
    mesh.boundingSphere = new THREE.Sphere(undefined, Infinity);
    this.mesh = (mesh as THREE.Object3D) as THREE.BatchedMesh;
    this.mesh.name = `city ${material.name}`;
    this.mesh.sortObjects = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    for (const { geometry, x, z, piece = -1 } of pieces) {
      this.mesh.setMatrixAt(this.mesh.addInstance(this.mesh.addGeometry(geometry)), _matrix.identity());
      geometry.dispose();
      this.places.push({ x, z, on: true, piece });
    }
  }

  /** `seen` tells which pieces can be seen from there; without it all of them. */
  update(x: number, z: number, reach = this.reach, seen: Uint8Array | null = null): void {
    const all = !this.hides || !seen;
    if (reach === Infinity && this.reach === Infinity && all && !this.thinned) return;
    this.thinned = !all;
    // Standing, or a step further, changes nothing that one could see hundreds of metres away
    const { last } = this;
    if (last.reach === reach && last.seen === seen && Math.abs(last.x - x) < (look.plainest ? 3 : 1) && Math.abs(last.z - z) < (look.plainest ? 3 : 1)) return;
    this.last = { x, z, reach, seen };
    for (let i = 0; i < this.places.length; i++) {
      const p = this.places[i];
      const [dx, dz] = [p.x - x, p.z - z];
      const on = dx * dx + dz * dz < reach * reach && (all || p.piece < 0 || seen![p.piece] === 1);
      if (on !== p.on) this.mesh.setVisibleAt(i, (p.on = on));
    }
  }

  private thinned = false;
  private last: { x: number; z: number; reach: number; seen: Uint8Array | null } = { x: Infinity, z: 0, reach: 0, seen: null };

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
  /** The piece of the city in which each of them stands, see `Insight`. */
  pieces: Int16Array | null = null;
  private lastSeen: Uint8Array | null = null;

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
  update(camera: THREE.Camera, round: boolean, near: number, seen: Uint8Array | null = null): void {
    if (this.all) return;
    const { fov = 0 } = camera as THREE.PerspectiveCamera;
    // Picking them costs a weak phone a quarter of the game: there a little more than the picture is picked, and less often
    const [step, turn] = look.plainest ? [2.5, 0.9995] : [0.2, 0.99999];
    if (seen === this.lastSeen && this.lastAt.distanceToSquared(camera.position) < step * step && Math.abs(this.lastTurn.dot(camera.quaternion)) > turn && Math.abs(fov - this.lastFov) < 0.5) return;
    this.lastAt.copy(camera.position);
    this.lastSeen = seen;
    this.lastTurn.copy(camera.quaternion);
    this.lastFov = fov;
    _frustum.setFromProjectionMatrix(_matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { x, z } = camera.position;
    const { spots, pieces } = this;
    const most = this.shapes[this.shapes.length - 1].upTo;
    this.fill((i) => {
      const [dx, dz] = [spots[i * 2] - x, spots[i * 2 + 1] - z];
      // Most of a city is too far away
      if (Math.abs(dx) > most || Math.abs(dz) > most) return -1;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (seen && pieces && d > 30 && !seen[pieces[i]]) return -1;
      if (d > near && !(round && d < 140)) {
        _sphere.set(_at.set(spots[i * 2], this.high, spots[i * 2 + 1]), this.radius + 0.6 + (look.plainest ? 2.5 + d * 0.07 : 0));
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
