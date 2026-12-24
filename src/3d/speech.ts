import * as THREE from 'three';

/** Height of the line between the lips and of the neck, in metres from the joint of the head. All figures share one skull. */
const LIPS_Y = -0.0362;
const NECK_Y = -0.125;

/**
 * Lets the lower jaw of a figure move: a shape is worked out from its own mesh, in which lower lip and
 * chin are a little lower. Returns what sets it from 0 (shut) to 1, or null for a mesh without a head.
 */
export function giveJaw(root: THREE.Object3D): { open(amount: number): void; dispose(): void } | null {
  let mesh: THREE.SkinnedMesh | null = null;
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh && m.name !== 'person_far' && !mesh) mesh = m;
  });
  const face = mesh as THREE.SkinnedMesh | null;
  const head = face?.skeleton.bones.findIndex((b) => b.name === 'head') ?? -1;
  if (!face || head < 0) return null;
  const { position, skinIndex, skinWeight } = face.geometry.attributes;
  const toHead = face.skeleton.boneInverses[head].clone().multiply(face.bindMatrix);
  const back = toHead.clone().invert();
  const down = new Float32Array(position.count * 3);
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (skinIndex.getComponent(i, k) === head) w += skinWeight.getComponent(i, k);
    if (w < 0.3) continue;
    p.fromBufferAttribute(position as THREE.BufferAttribute, i).applyMatrix4(toHead);
    if (p.y > LIPS_Y || p.y < NECK_Y) continue;
    // Most at the lip and the chin, nothing at the ears and the throat
    const amount = w * THREE.MathUtils.smoothstep(p.z, 0.05, 0.11) * THREE.MathUtils.smoothstep(p.y, NECK_Y, -0.085) * (1 - THREE.MathUtils.smoothstep(Math.abs(p.x), 0.03, 0.06));
    if (amount < 0.01) continue;
    q.set(p.x, p.y - 0.0135 * amount, p.z - 0.004 * amount).applyMatrix4(back);
    p.applyMatrix4(back);
    down.set([q.x - p.x, q.y - p.y, q.z - p.z], i * 3);
  }
  const shared = face.geometry;
  // The same data with one shape more: the others who share the mesh stay as they are
  const own = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(shared.attributes)) own.setAttribute(name, a);
  own.setIndex(shared.index);
  own.boundingSphere = shared.boundingSphere;
  own.boundingBox = shared.boundingBox;
  own.morphAttributes = { position: [new THREE.BufferAttribute(down, 3)] };
  own.morphTargetsRelative = true;
  face.geometry = own;
  face.updateMorphTargets();
  return {
    open(amount) {
      face.morphTargetInfluences![0] = amount;
    },
    dispose() {
      face.geometry = shared;
      face.morphTargetInfluences = undefined;
      own.morphAttributes = {};
      own.dispose();
    },
  };
}
