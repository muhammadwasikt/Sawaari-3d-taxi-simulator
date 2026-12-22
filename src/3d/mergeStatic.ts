import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Bakes every plain mesh under `root` into one mesh per material, which turns
 * hundreds of small draw calls into a handful. Instanced meshes are left alone.
 * Returns the new geometries so the caller can dispose of them.
 */
export function mergeStaticMeshes(root: THREE.Object3D): THREE.BufferGeometry[] {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const buckets = new Map<string, { material: THREE.Material; meshes: THREE.Mesh[] }>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || Array.isArray(mesh.material)) return;
    const key = `${mesh.material.uuid}:${mesh.castShadow}:${mesh.receiveShadow}:${mesh.geometry.index !== null}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.meshes.push(mesh);
    else buckets.set(key, { material: mesh.material, meshes: [mesh] });
  });

  const created: THREE.BufferGeometry[] = [];
  for (const { material, meshes } of buckets.values()) {
    const parts = meshes.map((mesh) => {
      const part = new THREE.BufferGeometry();
      part.setIndex(mesh.geometry.index?.clone() ?? null);
      for (const name of ['position', 'normal', 'uv']) {
        part.setAttribute(name, mesh.geometry.getAttribute(name).clone());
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
