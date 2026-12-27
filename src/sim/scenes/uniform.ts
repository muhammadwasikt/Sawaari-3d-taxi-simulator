import * as THREE from 'three';
import type { Actor } from '../../3d/actor';

/** The head of a figure in the axes of its bone, as far as a cap has to know it. */
interface Head {
  top: number;
  /** Height of the band, and the oval of head and hair there. */
  band: number;
  halfX: number;
  front: number;
  back: number;
}

/** Measures the head, and presses the hair above the band flat, so that none of it comes through a cap. */
function fitHead(root: THREE.Object3D): Head | null {
  let head: Head | null = null;
  const v = new THREE.Vector3();
  const back = new THREE.Vector3();
  const m = new THREE.Matrix4();
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const index = mesh.skeleton.bones.findIndex((b) => b.name === 'head');
    if (index < 0) return;
    const [position, joints, weights] = ['position', 'skinIndex', 'skinWeight'].map((n) => mesh.geometry.getAttribute(n) as THREE.BufferAttribute);
    m.multiplyMatrices(mesh.skeleton.boneInverses[index], mesh.bindMatrix);
    const local: [number, THREE.Vector3][] = [];
    for (let i = 0; i < position.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (joints.getComponent(i, k) === index) w += weights.getComponent(i, k);
      if (w > 0.6) local.push([i, v.fromBufferAttribute(position, i).applyMatrix4(m).clone()]);
    }
    if (local.length < 30) return;
    if (!head) {
      const top = local.map(([, p]) => p.y).sort((a, b) => b - a)[Math.floor(local.length * 0.01)];
      const band = top - 0.088;
      const ring = local.map(([, p]) => p).filter((p) => Math.abs(p.y - band) < 0.022);
      const far = (f: (p: THREE.Vector3) => number) => ring.map(f).sort((a, b) => b - a)[Math.floor(ring.length * 0.04)] ?? 0.09;
      head = { top, band, halfX: far((p) => Math.abs(p.x)), front: far((p) => p.z), back: far((p) => -p.z) };
    }
    const { top, band, halfX, front, back: rear } = head;
    // The figure of the officer is worn by nobody else, but the file it came from may be
    mesh.geometry = mesh.geometry.clone();
    const own = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const plain = new Float32Array(own.count * 3);
    for (let i = 0; i < own.count; i++) v.fromBufferAttribute(own, i).toArray(plain, i * 3);
    const inverse = m.clone().invert();
    const mid = (front - rear) / 2;
    for (const [i, p] of local) {
      if (p.y < band + 0.006) continue;
      const up = Math.min(1, (p.y - band) / (top - band));
      const [x, z] = [p.x / (halfX * 0.93), (p.z - mid) / (((front + rear) / 2) * 0.93)];
      const r = Math.hypot(x, z);
      const most = Math.sqrt(Math.max(0.02, 1 - up * up * 0.8));
      const k = r > most ? most / r : 1;
      back.set(p.x * k, band + (p.y - band) * 0.62, mid + (p.z - mid) * k).applyMatrix4(inverse).toArray(plain, i * 3);
    }
    mesh.geometry.setAttribute('position', new THREE.BufferAttribute(plain, 3));
  });
  return head;
}

/** Cap, badge, radio and belt of no real force. */
export function dressOfficer(officer: Actor): () => void {
  const bin: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => {
    bin.push(x);
    return x;
  };
  const cloth = keep(new THREE.MeshStandardMaterial({ color: 0x141a2a, roughness: 0.75 }));
  const gloss = keep(new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: 0.18, side: THREE.DoubleSide }));
  const silver = keep(new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.9, roughness: 0.25 }));
  const parts: THREE.Object3D[] = [];
  const add = (bone: string, geometry: THREE.BufferGeometry, material: THREE.Material, at: [number, number, number], turn: [number, number, number] = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(keep(geometry), material);
    mesh.position.set(...at);
    mesh.rotation.set(...turn);
    mesh.castShadow = true;
    officer.bone(bone)?.add(mesh);
    parts.push(mesh);
  };
  // Here something is to be drawn among the bones
  const hips = officer.bone('hips');
  if (hips) hips.visible = true;
  const h = fitHead(officer.rig.root) ?? { top: 0.19, band: 0.1, halfX: 0.085, front: 0.11, back: 0.09 };
  const mid = (h.front - h.back) / 2;
  const [a, b] = [h.halfX + 0.007, (h.front + h.back) / 2 + 0.007];
  // Turned round the height of the head and pressed into its oval; the crown is closed
  const turned = (points: [number, number][]) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 36).scale(a, 1, b);
  const high = Math.max(0.055, (h.top - h.band) * 0.62 + 0.016);
  add('head', turned([[1, -0.004], [1.015, 0.012], [1.01, 0.03]]), cloth, [0, h.band, mid]);
  add('head', turned([[1.012, 0.012], [1.03, 0.014], [1.03, 0.027], [1.012, 0.029]]), gloss, [0, h.band, mid]);
  add('head', turned([[1.01, 0.028], [1.2, high * 0.8], [1.21, high * 0.92], [1.1, high * 1.05], [0.6, high * 1.16], [0, high * 1.2]]), cloth, [0, h.band, mid], [-0.05, 0, 0]);
  // The visor stands out over the forehead and drops a little, well above the eyes
  const visor = new THREE.RingGeometry(1.0, 1.42, 26, 3, Math.PI * 1.18, Math.PI * 0.64).rotateX(-Math.PI / 2).scale(a, 1, b);
  const at = visor.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const out = Math.hypot(at.getX(i) / a, at.getZ(i) / b) - 1;
    at.setY(i, -out * 0.035 - (at.getX(i) / a) ** 2 * 0.012);
  }
  visor.computeVertexNormals();
  add('head', visor, gloss, [0, h.band + 0.004, mid]);
  add('head', new THREE.CylinderGeometry(0.017, 0.017, 0.006, 8).rotateX(Math.PI / 2), silver, [0, h.band + high * 0.62, mid + b * 1.13], [-0.25, 0, 0]);
  add('chest', new THREE.CylinderGeometry(0.024, 0.019, 0.007, 7).rotateX(Math.PI / 2), silver, [0.085, 0.13, 0.128], [-0.12, 0.25, 0]);
  // A radio with its short aerial on the shoulder, and a belt with pouches
  add('chest', new THREE.BoxGeometry(0.036, 0.07, 0.024), gloss, [-0.115, 0.185, 0.085], [-0.35, -0.3, 0.1]);
  add('chest', new THREE.CylinderGeometry(0.004, 0.005, 0.07, 6), gloss, [-0.125, 0.25, 0.066], [-0.2, 0, 0.1]);
  const belt = waist(officer.rig.root);
  if (belt) {
    const band = new THREE.CylinderGeometry(1, 1, 0.045, 28, 1, true).scale(belt.a, 1, belt.b);
    add('hips', band, gloss, [0, belt.y, belt.z]);
    add('hips', new THREE.BoxGeometry(0.05, 0.05, 0.01), silver, [0, belt.y, belt.z + belt.b + 0.002]);
    for (const [turn, wide, tall] of [[1.35, 0.05, 0.09], [-1.35, 0.045, 0.12], [2.3, 0.06, 0.07], [-2.3, 0.06, 0.07]]) add('hips', new THREE.BoxGeometry(wide, tall, 0.03), gloss, [Math.sin(turn) * (belt.a + 0.012), belt.y - tall * 0.25, belt.z + Math.cos(turn) * (belt.b + 0.012)], [0, turn, 0]);
  }
  return () => {
    parts.forEach((m) => m.removeFromParent());
    bin.forEach((d) => d.dispose());
  };
}

/** The oval of the clothes a hand above the hips, in the axes of the hip bone. */
function waist(root: THREE.Object3D): { a: number; b: number; y: number; z: number } | null {
  let out: { a: number; b: number; y: number; z: number } | null = null;
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (out || !mesh.isSkinnedMesh) return;
    const index = mesh.skeleton.bones.findIndex((b) => b.name === 'hips');
    if (index < 0) return;
    const m = new THREE.Matrix4().multiplyMatrices(mesh.skeleton.boneInverses[index], mesh.bindMatrix);
    const at = mesh.geometry.getAttribute('position');
    const y = 0.07;
    const ring: THREE.Vector3[] = [];
    for (let i = 0; i < at.count; i++) if (Math.abs(v.fromBufferAttribute(at, i).applyMatrix4(m).y - y) < 0.03 && Math.abs(v.x) < 0.24 && Math.abs(v.z) < 0.22) ring.push(v.clone());
    if (ring.length < 12) return;
    const [x, front, back] = [Math.max(...ring.map((p) => Math.abs(p.x))), Math.max(...ring.map((p) => p.z)), Math.min(...ring.map((p) => p.z))];
    out = { a: x + 0.006, b: (front - back) / 2 + 0.006, y, z: (front + back) / 2 };
  });
  return out;
}
