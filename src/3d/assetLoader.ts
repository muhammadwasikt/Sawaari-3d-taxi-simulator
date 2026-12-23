import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { VehicleClass } from '../types';
import { adaptExternalVehicle, EXTERNAL_VEHICLES, type ExternalVehicleModel } from './vehicles/externalModels';

export type AssetProgressCallback = (loaded: number, total: number, currentUrl: string) => void;

const VEHICLE_GLB_FILES: Record<VehicleClass, string> = {
  hatchback: '/assets/models/hatchback.glb',
  sedan: '/assets/models/sedan.glb',
  taxi_modern: '/assets/models/taxi_modern.glb',
  sport_coupe: '/assets/models/sport_coupe.glb',
  police_sedan: '/assets/models/police_sedan.glb',
  jeep_4x4: '/assets/models/jeep_4x4.glb',
  suv: '/assets/models/suv.glb',
  van: '/assets/models/van.glb',
  pickup: '/assets/models/pickup.glb',
  ambulance: '/assets/models/ambulance.glb',
  firetruck: '/assets/models/firetruck.glb',
  garbage_truck: '/assets/models/garbage_truck.glb',
  bus: '/assets/models/bus.glb',
  tuk_tuk: '/assets/models/tuk_tuk.glb',
  motorcycle: '/assets/models/motorcycle.glb',
  scooter: '/assets/models/scooter.glb',
};

/** The first few load before play starts; the rest join in the background. */
export const PEOPLE = [
  'man_a',
  'woman_a',
  'man_c',
  'woman_c',
  'man_b',
  'woman_b',
  'man_e',
  'woman_d',
  'man_d',
] as const;
const FIRST_PEOPLE = 1;
const personUrl = (seed: number, count: number) => `/assets/people/${PEOPLE[seed % count]}.glb`;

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

class SawariAssetLoader {
  private loadingManager = new THREE.LoadingManager();
  private loader: GLTFLoader;
  private cache = new Map<string, Promise<GLTF>>();
  private resolved = new Map<string, GLTF>();
  private progressListener: AssetProgressCallback | null = null;
  /** Set before loading on devices with little memory. */
  smallTextures = false;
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

  loadGLTF(url: string, external?: ExternalVehicleModel): Promise<GLTF> {
    const existing = this.cache.get(url);
    if (existing) return existing;

    const promise = new Promise<GLTF>((resolve, reject) => {
      this.loader.load(
        url,
        (loaded) => {
          try {
            if (this.smallTextures) halveTextures(loaded.scene);
            const gltf = external ? adaptExternalVehicle(loaded, external) : loaded;
            this.resolved.set(url, gltf);
            resolve(gltf);
          } catch (err) {
            reject(err);
          }
        },
        undefined,
        (err) => {
          this.cache.delete(url);
          reject(err);
        }
      );
    });
    this.cache.set(url, promise);
    return promise;
  }

  getVehicleUrl(vehicleClass: VehicleClass): string {
    const external = EXTERNAL_VEHICLES[vehicleClass];
    if (external) return `/assets/vehicles/${external.url}`;
    return VEHICLE_GLB_FILES[vehicleClass] ?? VEHICLE_GLB_FILES.sedan;
  }

  loadVehicleGLB(vehicleClass: VehicleClass): Promise<GLTF> {
    return this.loadGLTF(this.getVehicleUrl(vehicleClass), EXTERNAL_VEHICLES[vehicleClass]);
  }

  getCachedVehicleGLB(vehicleClass: VehicleClass): GLTF | null {
    return this.resolved.get(this.getVehicleUrl(vehicleClass)) ?? null;
  }

  /** Hands and sleeves of the driver, seen only from the driver's seat. */
  loadDriverArms(): Promise<GLTF> {
    return this.loadGLTF('/assets/people/driver_arms.glb');
  }

  loadStaffGLB(who: 'officer' | 'medic'): Promise<GLTF> {
    return this.loadGLTF(`/assets/people/${who}.glb`);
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
    await Promise.all([
      ...Array.from({ length: FIRST_PEOPLE }, (_, i) => this.loadHumanGLB(i)),
      this.loadVehicleGLB(playerClass),
    ]);
  }

  /**
   * Lazily warms the rest of the vehicle fleet in the background so traffic spawns
   * buses, emergency rigs, pickups, vans, tuk-tuks, motorcycles, and scooters seamlessly.
   */
  async preloadTrafficFleet(): Promise<void> {
    const allClasses = Object.keys(VEHICLE_GLB_FILES) as VehicleClass[];
    await Promise.all(allClasses.map((cls) => this.loadVehicleGLB(cls)));
  }
}

export const assetLoader = new SawariAssetLoader();
