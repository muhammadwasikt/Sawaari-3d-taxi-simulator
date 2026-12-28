import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Bakes every plain mesh under `root` into one mesh per material, which turns
 * hundreds of small draw calls into a handful. Instanced meshes, hidden parts
 * and anything in `keep` (with its children) are left alone, so moving parts
 * stay separate. Returns the new geometries so the caller can dispose of them.
 */
export function mergeStaticMeshes(root: THREE.Object3D, keep: ReadonlySet<THREE.Object3D> = new Set()): THREE.BufferGeometry[] {
  const work = mergeInSteps(root, keep);
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}

/** Shapes that were joined before: the second car of a kind wears those of the first. */
const known = new Map<string, THREE.BufferGeometry>();

/**
 * The same, with a stop after every material, so that it can be spread over several pictures. With `same`,
 * a name for everything that is built alike, the joined shapes are kept and used again; whoever wants to
 * change one takes a copy (`userData.shared`). Those are not among the shapes to dispose of.
 */
export function* mergeInSteps(
  root: THREE.Object3D,
  keep: ReadonlySet<THREE.Object3D> = new Set(),
  same: string | null = null
): Generator<void, THREE.BufferGeometry[]> {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const buckets = new Map<string, { material: THREE.Material; meshes: THREE.Mesh[] }>();
  const visit = (obj: THREE.Object3D): void => {
    if (keep.has(obj) || !obj.visible) return;
    collect(obj);
    obj.children.forEach(visit);
  };
  const collect = (obj: THREE.Object3D): void => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || Array.isArray(mesh.material)) return;
    const key = `${mesh.material.uuid}:${mesh.castShadow}:${mesh.receiveShadow}:${mesh.geometry.index !== null}:${mesh.renderOrder}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.meshes.push(mesh);
    else buckets.set(key, { material: mesh.material, meshes: [mesh] });
  };
  collect(root);
  root.children.forEach(visit);

  const created: THREE.BufferGeometry[] = [];
  let number = 0;
  for (const { material, meshes } of buckets.values()) {
    const name = same && `${same}:${number++}:${material.name}:${meshes.length}`;
    const old = name ? known.get(name) : undefined;
    const join = (): THREE.BufferGeometry => {
    // Colours in the points, as the rickshaw has them
    const colours = meshes.some((m) => m.geometry.hasAttribute('color'));
    const parts = meshes.map((mesh) => {
      const part = new THREE.BufferGeometry();
      part.setIndex(mesh.geometry.index?.clone() ?? null);
      for (const name of colours ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv']) {
        const source = mesh.geometry.getAttribute(name);
        if (!source) {
          // Untextured parts may lack UVs; the merged mesh needs one layout
          const size = name === 'uv' ? 2 : 3;
          const count = mesh.geometry.getAttribute('position').count;
          part.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * size).fill(name === 'color' ? 1 : 0), size));
          continue;
        }
        const plain = new Float32Array(source.count * source.itemSize);
        for (let i = 0; i < source.count; i++) {
          for (let c = 0; c < source.itemSize; c++) plain[i * source.itemSize + c] = source.getComponent(i, c);
        }
        part.setAttribute(name, new THREE.BufferAttribute(plain, source.itemSize));
      }
      return part.applyMatrix4(toRoot.clone().multiply(mesh.matrixWorld));
    });
    const merged = mergeGeometries(parts);
    if (!merged) throw new Error(`Could not merge static meshes for material "${material.name}"`);
    merged.computeBoundingSphere();
    parts.forEach((p) => p.dispose());
    return merged;
    };
    const merged = old ?? join();
    if (!name) created.push(merged);
    else if (!old) {
      merged.userData.shared = true;
      known.set(name, merged);
    }
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = meshes[0].castShadow;
    mesh.receiveShadow = meshes[0].receiveShadow;
    mesh.renderOrder = meshes[0].renderOrder;
    for (const single of meshes) single.removeFromParent();
    root.add(mesh);
    if (!old) yield;
  }
  // Groups that only held merged meshes are now empty
  for (const child of [...root.children]) {
    let hasDrawable = false;
    child.traverse((o) => {
      hasDrawable ||= 'geometry' in o;
    });
    if (!hasDrawable) child.removeFromParent();
  }
  return created;
}
