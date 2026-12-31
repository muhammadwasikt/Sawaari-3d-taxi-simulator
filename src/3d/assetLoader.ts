import { DamagedFile, isMemory } from '../start/failure';
import { asset } from '../config/paths';
import { HD_MODELS } from '../config/hdModels';
import { PEOPLE } from '../data/people';
import { look } from './look';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { patientBytes } from '../net/patient';
import type { VehicleClass } from '../types';
import { adaptExternalVehicle, EXTERNAL_VEHICLES, type ExternalVehicleModel } from './vehicles/externalModels';

export type AssetProgressCallback = (loaded: number, total: number, currentUrl: string) => void;

const FIRST_PEOPLE = 1;
/** The figures; six of them stand in for the nine. */
const HD_PEOPLE: Record<string, string> = { man_a: 'man_a', woman_a: 'woman_a', man_c: 'man_c', woman_c: 'woman_c', man_b: 'man_b', woman_b: 'woman_b', man_e: 'man_c', woman_d: 'woman_b', man_d: 'man_b' };
const personUrl = (seed: number, count: number) => {
  const who = PEOPLE[seed % count];
  return asset(look.hd ? `assets/people/hd/${HD_PEOPLE[who]}.glb` : `assets/people/${who}.glb`);
};

/** Quarters the memory of large pictures. */
function halveTextures(scene: THREE.Object3D): void {
  const done = new Set<unknown>();
  scene.traverse((o) => {
    const material = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    for (const tex of [material?.map, material?.normalMap, material?.roughnessMap]) {
      if (!tex || done.has(tex.source)) continue;
      done.add(tex.source);
      const image = tex.image as ImageBitmap;
      if (image.width <= 512) continue;
      const canvas = document.createElement('canvas');
      canvas.width = image.width / 2;
      canvas.height = image.height / 2;
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
      tex.source.data = canvas;
      image.close?.();
    }
  });
}

/**
 * Cloth, skin and hair shine less than the plastic that a standard surface is, and dark ones least: a low sun put
 * bright flecks on black hair, one on every strand that it grazed.
 */
function dullPeople(scene: THREE.Object3D): void {
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m?.name !== 'person' || !m.isMeshStandardMaterial) return;
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
float bright = smoothstep(0.02, 0.2, dot(diffuseColor.rgb, vec3(0.3333)));
material.specularF90 = mix(0.02, 0.5, bright);
material.specularColor *= mix(0.12, 1.0, bright);
material.specularColorBlended = material.specularColor;`
      );
    };
    m.customProgramCacheKey = () => 'person';
  });
}

class SawariAssetLoader {
  private loadingManager = new THREE.LoadingManager();
  private loader: GLTFLoader;
  private cache = new Map<string, Promise<GLTF>>();
  private resolved = new Map<string, GLTF>();
  private progressListener: AssetProgressCallback | null = null;
  /** Set before loading on devices with little memory. */
  smallTextures = false;
  /** The plainest step: light copies of the player's cars, see `scripts/build-light-cars.mjs`. */
  light = false;
  private totalItems = 0;
  private loadedItems = 0;

  constructor() {
    this.loadingManager.onProgress = (url, itemsLoaded, itemsTotal) => {
      this.loadedItems = itemsLoaded;
      this.totalItems = Math.max(this.totalItems, itemsTotal);
      this.progressListener?.(itemsLoaded, Math.max(1, itemsTotal), url);
    };
    this.loader = new GLTFLoader(this.loadingManager);
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  setProgressListener(cb: AssetProgressCallback | null): void {
    this.progressListener = cb;
  }

  getProgress(): { loaded: number; total: number } {
    return { loaded: this.loadedItems, total: this.totalItems };
  }

  loadGLTF(url: string, external?: ExternalVehicleModel, tries = 5): Promise<GLTF> {
    const existing = this.cache.get(url);
    if (existing) return existing;

    const promise = (async () => {
      // Only the full cars are kept for offline play
      const full = url.replace('_light.glb', '_hd.glb');
      const { bytes } = full === url ? await patientBytes(url, { tries }) : await patientBytes(url, { tries: 1 }).catch(() => patientBytes(full, { tries }));
      const loaded = await this.loader.parseAsync(bytes.buffer, url.slice(0, url.lastIndexOf('/') + 1)).catch((err: unknown) => {
        throw isMemory(err) ? err : new DamagedFile(url, err);
      });
      dullPeople(loaded.scene);
      if (this.smallTextures) halveTextures(loaded.scene);
      const gltf = external ? adaptExternalVehicle(loaded, external) : loaded;
      this.resolved.set(url, gltf);
      return gltf;
    })();
    // Asked for again another time, it may come
    promise.catch(() => this.cache.delete(url));
    this.cache.set(url, promise);
    return promise;
  }

  /** `body` is a vehicle class, or the name of another body for one. */
  getVehicleUrl(body: string): string {
    const external = EXTERNAL_VEHICLES[body as VehicleClass];
    return asset(external ? `assets/vehicles/${external.url}` : `assets/models/${look.hd && HD_MODELS.has(body) ? `${body}_${this.light ? 'light' : 'hd'}` : body}.glb`);
  }

  loadVehicleGLB(body: string): Promise<GLTF> {
    return this.loadGLTF(this.getVehicleUrl(body), EXTERNAL_VEHICLES[body as VehicleClass]);
  }

  getCachedVehicleGLB(body: string): GLTF | null {
    return this.resolved.get(this.getVehicleUrl(body)) ?? null;
  }

  /**
   * The player's car, or another one while it does not come through. It is asked for until it
   * is there, because without any car there is nothing to drive.
   */
  async loadCarOrStandIn(own: string): Promise<string> {
    const wanted = this.loadGLTF(this.getVehicleUrl(own), EXTERNAL_VEHICLES[own as VehicleClass], Infinity).then(() => own);
    const other = async (): Promise<string> => {
      await new Promise((r) => setTimeout(r, 9000));
      for (const body of ['hatchback', 'sedan', 'tuk_tuk'].filter((b) => b !== own)) {
        if (this.getCachedVehicleGLB(own)) return own;
        try {
          await this.loadVehicleGLB(body);
          return body;
        } catch (err) {
          console.warn('No stand-in either:', err);
        }
      }
      return wanted;
    };
    return Promise.race([wanted, other()]);
  }

  /** Hands and sleeves of the driver, seen only from the driver's seat. */
  loadDriverArms(): Promise<GLTF> {
    return this.loadGLTF(asset('assets/people/driver_arms.glb'));
  }

  loadStaffGLB(who: 'officer' | 'medic' | 'medic_b'): Promise<GLTF> {
    return this.loadGLTF(asset(`assets/people/${look.hd ? 'hd/' : ''}${who}.glb`));
  }

  loadHumanGLB(seed: number): Promise<GLTF> {
    return this.loadGLTF(personUrl(seed, PEOPLE.length));
  }

  getCachedHumanGLB(seed: number): GLTF | null {
    return this.resolved.get(personUrl(seed, PEOPLE.length)) ?? null;
  }

  /**
   * Loads only what the first picture needs: the player's car and one person. Everybody else
   * joins while the player is already looking around.
   */
  async preloadEssentialAssets(
    playerClass: VehicleClass,
    onProgress?: AssetProgressCallback
  ): Promise<void> {
    this.setProgressListener(onProgress ?? null);
    // Nobody waits for a person: they join when they are there
    for (let i = 0; i < FIRST_PEOPLE; i++) this.loadHumanGLB(i).catch(() => {});
    await this.loadCarOrStandIn(playerClass);
  }

  /**
   * Has the files of the streets come while the city is being built and the line would be idle. They are only
   * fetched here; what they hold is read where it is needed.
   */
  askAhead(figures: number, bodies: readonly string[], more: readonly string[]): void {
    const people = [...PEOPLE.slice(0, figures).map((_, i) => personUrl(i, PEOPLE.length)), ...['officer', 'medic', 'medic_b'].map((who) => asset(`assets/people/${look.hd ? 'hd/' : ''}${who}.glb`))];
    for (const href of new Set([...more.map(asset), ...bodies.map((b) => this.getVehicleUrl(b)), ...people])) {
      if (this.cache.has(href)) continue;
      askFor(href, 'fetch', 'low');
    }
  }
}

/** Has the browser fetch a file that will be needed, without looking at it. */
export function askFor(href: string, as: 'fetch' | 'image', fetchPriority: 'high' | 'low'): void {
  document.head.append(Object.assign(document.createElement('link'), { rel: 'preload', as, crossOrigin: 'anonymous', fetchPriority, href }));
}

export const assetLoader = new SawariAssetLoader();
