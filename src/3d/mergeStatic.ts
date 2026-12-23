import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Bakes every plain mesh under `root` into one mesh per material, which turns
 * hundreds of small draw calls into a handful. Instanced meshes, hidden parts
 * and anything in `keep` (with its children) are left alone, so moving parts
 * stay separate. Returns the new geometries so the caller can dispose of them.
 */
export function mergeStaticMeshes(
  root: THREE.Object3D,
  keep: ReadonlySet<THREE.Object3D> = new Set()
): THREE.BufferGeometry[] {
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
    const key = `${mesh.material.uuid}:${mesh.castShadow}:${mesh.receiveShadow}:${mesh.geometry.index !== null}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.meshes.push(mesh);
    else buckets.set(key, { material: mesh.material, meshes: [mesh] });
  };
  collect(root);
  root.children.forEach(visit);

  const created: THREE.BufferGeometry[] = [];
  for (const { material, meshes } of buckets.values()) {
    const parts = meshes.map((mesh) => {
      const part = new THREE.BufferGeometry();
      part.setIndex(mesh.geometry.index?.clone() ?? null);
      for (const name of ['position', 'normal', 'uv']) {
        const source = mesh.geometry.getAttribute(name);
        if (!source) {
          // Untextured parts may lack UVs; the merged mesh needs one layout
          const size = name === 'uv' ? 2 : 3;
          const count = mesh.geometry.getAttribute('position').count;
          part.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * size), size));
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
    created.push(merged);
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = meshes[0].castShadow;
    mesh.receiveShadow = meshes[0].receiveShadow;
    for (const old of meshes) old.removeFromParent();
    root.add(mesh);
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
