import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FACADE_TILE_FLOORS, withFacadeUv, withSurfaceUv } from './worldUv';

function uvSpan(geo: THREE.BufferGeometry, axis: 0 | 1, face: (n: THREE.Vector3) => boolean): number {
  const uv = geo.getAttribute('uv');
  const normal = geo.getAttribute('normal');
  const values: number[] = [];
  for (let i = 0; i < uv.count; i++) {
    if (face(new THREE.Vector3().fromBufferAttribute(normal, i))) values.push(axis ? uv.getY(i) : uv.getX(i));
  }
  return Math.max(...values) - Math.min(...values);
}

test('surface texture repeats by metres, not by mesh', () => {
  const road = withSurfaceUv(new THREE.BoxGeometry(12, 0.04, 80), 8);
  assert.equal(uvSpan(road, 0, (n) => n.y > 0.5), 12 / 8);
  assert.equal(uvSpan(road, 1, (n) => n.y > 0.5), 10);
});

test('a building shows one window row per 3.2 m floor', () => {
  for (const [height, floors] of [[9.6, 3], [32, 10], [57, 18]]) {
    const wall = withFacadeUv(new THREE.BoxGeometry(20, height, 16), 20, height, 16);
    const rows = uvSpan(wall, 1, (n) => n.z > 0.5) * FACADE_TILE_FLOORS;
    assert.ok(Math.abs(rows - floors) < 1e-4, `${height} m gave ${rows} rows`);
  }
});
