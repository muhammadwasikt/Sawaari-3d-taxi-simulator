import * as THREE from 'three';
import { wearGround } from './look';
import type { TextureBundle } from './textures';
import { ASPHALT_TILE_M } from './worldUv';

const PUDDLE_TILE_M = 27;

export interface SurfaceMaterials {
  asphalt: THREE.MeshStandardMaterial;
  paving: THREE.MeshStandardMaterial;
  facades: THREE.MeshStandardMaterial[];
  /** Ground-floor shop glass; glows after dark. */
  shopGlass: THREE.MeshStandardMaterial;
  lampBulbs: THREE.MeshStandardMaterial;
  setConditions(conditions: { wet: boolean; darkness: number }): void;
  dispose(): void;
}

/** Shared street materials whose look follows the weather and the time of day. */
export function createSurfaceMaterials(
  textures: TextureBundle,
  options: { tintedFacades?: boolean } = {}
): SurfaceMaterials {
  const asphalt = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    ...(textures.asphaltNormal
      ? { normalMap: textures.asphaltNormal }
      : { bumpMap: textures.asphaltBump, bumpScale: 0.6 }),
    roughness: 0.93,
  });
  const paving = new THREE.MeshStandardMaterial({
    map: textures.sidewalkMap,
    ...(textures.pavingNormal
      ? { normalMap: textures.pavingNormal }
      : { bumpMap: textures.sidewalkBump, bumpScale: 1.2 }),
    roughness: 0.9,
  });
  wearGround(asphalt, 'asphalt');
  wearGround(paving, 'paving');
  const facades = textures.buildingFacades.map(
    ({ map, lights }) =>
      new THREE.MeshStandardMaterial({
        map,
        emissiveMap: lights,
        vertexColors: options.tintedFacades ?? false,
        emissive: 0xffffff,
        emissiveIntensity: 0,
        roughness: 0.74,
        metalness: 0.02,
      })
  );
  const shopGlass = new THREE.MeshStandardMaterial({
    color: 0x1b242c,
    emissive: 0xffd9a0,
    emissiveIntensity: 0,
    roughness: 0.08,
    metalness: 0.35,
  });
  const lampBulbs = new THREE.MeshStandardMaterial({
    color: 0xe8e6dc,
    emissive: 0xffd9a3,
    emissiveIntensity: 0,
    roughness: 0.35,
  });

  // Puddles are much larger than the asphalt tile, so their map repeats at its own scale
  textures.puddleRoughness.repeat.setScalar(ASPHALT_TILE_M / PUDDLE_TILE_M);

  return {
    asphalt,
    paving,
    facades,
    shopGlass,
    lampBulbs,
    setConditions({ wet, darkness }) {
      if (Boolean(asphalt.roughnessMap) !== wet) {
        asphalt.roughnessMap = wet ? textures.puddleRoughness : null;
        asphalt.needsUpdate = true;
      }
      asphalt.roughness = wet ? 1 : 0.93;
      // Wet tarmac is darker, but after dark it must stay readable without street-lamp lights
      asphalt.color.setScalar(wet ? 0.52 + darkness * 0.33 : 1);
      asphalt.bumpScale = wet ? 0.25 : 0.6;
      asphalt.normalScale.setScalar(wet ? 0.35 : 1);
      paving.roughness = wet ? 0.42 : 0.9;
      paving.color.setScalar(wet ? 0.5 : 0.8);
      for (const facade of facades) facade.emissiveIntensity = darkness * 0.95;
      shopGlass.emissiveIntensity = darkness * 0.85;
      lampBulbs.emissiveIntensity = darkness * 6;
    },
    dispose() {
      for (const mat of [asphalt, paving, shopGlass, lampBulbs, ...facades]) mat.dispose();
    },
  };
}
