import * as THREE from 'three';

/** Metres covered by one repeat of each tiling surface texture. */
export const ASPHALT_TILE_M = 8;
export const PAVING_TILE_M = 2.4;
export const FLOOR_HEIGHT_M = 3.2;
export const FACADE_TILE_FLOORS = 8;
export const FACADE_TILE_BAYS = 4;
const FACADE_TILE_H_M = FLOOR_HEIGHT_M * FACADE_TILE_FLOORS;
const FACADE_TILE_W_M = 3.2 * FACADE_TILE_BAYS;

/**
 * Replaces a geometry's UVs with a box projection in metres, so one shared
 * texture has the same physical size on every surface that uses it.
 */
function projectUv(
  geometry: THREE.BufferGeometry,
  tileU: number,
  tileV: number,
  originY: number
): void {
  const pos = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));
    const x = pos.getX(i);
    const y = pos.getY(i) - originY;
    const z = pos.getZ(i);
    if (ny >= nx && ny >= nz) {
      uv[i * 2] = x / tileU;
      uv[i * 2 + 1] = z / tileV;
    } else {
      uv[i * 2] = (nx > nz ? z : x) / tileU;
      uv[i * 2 + 1] = y / tileV;
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export function withSurfaceUv<T extends THREE.BufferGeometry>(geometry: T, tileM: number): T {
  projectUv(geometry, tileM, tileM, 0);
  return geometry;
}

/** Facade UVs: whole floors counted up from the bottom edge, whole window bays across each wall. */
export function withFacadeUv(
  geometry: THREE.BoxGeometry,
  width: number,
  height: number,
  depth: number
): THREE.BoxGeometry {
  projectUv(geometry, FACADE_TILE_W_M, FACADE_TILE_H_M, -height / 2);
  // Stretch slightly so windows are never cut at a corner or under the roof line
  const fit = (size: number, unit: number) => (Math.max(1, Math.round(size / unit)) * unit) / size;
  const fitH = fit(height, FLOOR_HEIGHT_M);
  const bay = FACADE_TILE_W_M / FACADE_TILE_BAYS;
  const fitX = fit(width, bay);
  const fitZ = fit(depth, bay);
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < uv.count; i++) {
    const alongZ = Math.abs(normal.getX(i)) > 0.5;
    const half = (alongZ ? depth : width) / 2 / FACADE_TILE_W_M;
    uv.setXY(i, (uv.getX(i) + half) * (alongZ ? fitZ : fitX), uv.getY(i) * fitH);
  }
  return geometry;
}
