import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { adaptExternalVehicle } from './externalModels';

function purchasedCar(): GLTF {
  const scene = new THREE.Group();
  const box = (name: string, x: number, y: number, z: number, material = 'Rubber') => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshStandardMaterial({ name: material }));
    mesh.name = name;
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  };
  // Centimetres, front towards -Z
  box('Body', 0, 70, 0, 'CarPaint').add(Object.assign(new THREE.Group(), { name: 'DoorRR' }));
  box('W1', -80, 33, -130);
  box('W2', 80, 33, -130);
  box('W3', -80, 33, 130);
  box('W4', 80, 33, 130);
  return { scene } as unknown as GLTF;
}
const parts = { chassis: 'Body', wheel_fl: 'W1', wheel_fr: 'W2', wheel_rl: 'W3', wheel_rr: 'W4', door_rr: 'DoorRR' };

test('a third-party car is converted to metres, turned to face +Z and renamed', () => {
  const { scene } = adaptExternalVehicle(purchasedCar(), {
    url: 'car.glb', scale: 0.01, rotationY: Math.PI, parts, materials: { paint_body: 'CarPaint' },
  });
  scene.updateMatrixWorld(true);
  const at = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  assert.ok(at('wheel_fl').z > 1.2 && at('wheel_fl').x > 0.7, 'front left wheel is ahead and to the left');
  assert.ok(at('wheel_rr').z < -1.2 && at('wheel_rr').x < -0.7);
  assert.ok(Math.abs(at('Body').y - 0.7) < 1e-6);
  assert.ok(scene.getObjectByName('chassis')!.getObjectByName('door_rr'));
  const body = scene.getObjectByName('Body') as THREE.Mesh;
  assert.equal((body.material as THREE.Material).name, 'paint_body');
});

test('a wrong node name is reported clearly', () => {
  assert.throws(
    () => adaptExternalVehicle(purchasedCar(), { url: 'car.glb', parts: { ...parts, wheel_fl: 'Nope' }, materials: {} }),
    /car\.glb: no node "Nope" for wheel_fl/
  );
});
