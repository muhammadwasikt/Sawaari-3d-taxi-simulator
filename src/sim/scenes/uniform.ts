import * as THREE from 'three';
import { look } from '../../3d/look';
import type { Actor } from '../../3d/actor';

/** Cap, badges and belt of no real force. */
export function dressOfficer(officer: Actor): () => void {
  const bin: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => {
    bin.push(x);
    return x;
  };
  const cloth = keep(new THREE.MeshStandardMaterial({ color: 0x141a2a, roughness: 0.75 }));
  const gloss = keep(new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: 0.18 }));
  const silver = keep(new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.9, roughness: 0.25 }));
  const add = (bone: string, geometry: THREE.BufferGeometry, material: THREE.Material, at: [number, number, number], turn: [number, number, number] = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(keep(geometry), material);
    mesh.position.set(...at);
    mesh.rotation.set(...turn);
    mesh.castShadow = true;
    // The head of the newer figures is higher over its joint
    if (look.hd && bone === 'head') mesh.position.y += 0.03;
    officer.bone(bone)?.add(mesh);
    return mesh;
  };
  // Positions are measured from the joint each part follows
  const parts = [
    add('head', new THREE.CylinderGeometry(0.103, 0.1, 0.05, 28), cloth, [0, 0.118, 0.0], [0, 0, 0]),
    add('head', new THREE.SphereGeometry(0.132, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.36, 1), cloth, [0, 0.14, 0.004], [0.03, 0, 0]),
    add('head', new THREE.CylinderGeometry(0.132, 0.106, 0.024, 28), cloth, [0, 0.13, 0.004], [0.03, 0, 0]),
    add('head', new THREE.CylinderGeometry(0.106, 0.112, 0.008, 24, 1, false, -1.15, 2.3).scale(1, 1, 1.35), gloss, [0, 0.096, 0.016], [0.26, 0, 0]),
    add('head', new THREE.CylinderGeometry(0.019, 0.019, 0.006, 8).rotateX(Math.PI / 2), silver, [0, 0.132, 0.122]),
    add('chest', new THREE.CylinderGeometry(0.026, 0.02, 0.007, 7).rotateX(Math.PI / 2), silver, [0.085, 0.13, 0.135], [-0.12, 0.25, 0]),
  ];
  return () => {
    parts.forEach((m) => m.removeFromParent());
    bin.forEach((d) => d.dispose());
  };
}
