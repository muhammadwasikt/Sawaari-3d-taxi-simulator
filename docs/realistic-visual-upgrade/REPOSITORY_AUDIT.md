# Sawari Realistic Visual Upgrade — Repository Audit

**Audit date:** 2026-12-19  
**Audited base:** `main` at `12f5a83a7914bcb5e19c7d721edbcd56f28233d7`  
**Scope:** Visual assets and their runtime integration only.  
**Decision:** Realistic visual direction, all asset families, free/open-license assets first.  
**Change status:** Documentation-only branch. No game runtime, models, textures, gameplay logic, or production configuration changed.

## 1. Executive summary

Sawari already has a functioning Three.js/XR Blocks rendering pipeline and GLB-based vehicle and human loading. It does not need an engine rewrite to improve visual fidelity.

The current visual ceiling is primarily caused by the asset-production approach and world construction:
- Vehicle GLBs are generated procedurally by a repository script using custom lofted body/cabin geometry and primitive details. The geometry is more developed than simple boxes, but it is still a custom procedural fleet rather than a set of high-fidelity authored vehicle models.
- The game has one shared rigged human GLB. Pedestrian variety is produced mainly by seed-based visibility/material colour changes, not a diverse library of distinct human models.
- Most city buildings are procedurally assembled from Three.js primitives in `worldBuilder.ts`; city geography itself is generated from a compact road/building dataset. This gives the game a coherent layout and collision data, but limits architectural variety and recognizable detail.
- Existing runtime contracts are non-trivial: model names, axes, scale, pivots, materials, wheel rigs, door pivots, collision dimensions, animation clip names and LOD/streaming all interact with gameplay. Assets cannot safely be swapped without validating those contracts.

**Recommended strategy:** introduce a versioned, license-verified asset library alongside the current assets; integrate one representative vehicle, one human archetype and one modular building block behind the existing loader/builders; validate gameplay and mobile performance; then expand family by family. Keep current assets as a fallback until replacements pass acceptance tests.

## 2. Repository evidence

### Rendering and dependencies
- `package.json` uses `three ~0.186.0`, `xrblocks ~0.25.0`, Vite 8 and TypeScript 7.
- `src/sim/gameEngine.ts` creates the XR Blocks scene and Three.js renderer, configures ACES filmic tone mapping, output colour space, lighting, camera and quality settings.
- Rapier3D is used by the vehicle physics layer. The game has a mobile/software-WebGL quality path; visual upgrades must respect it.

### Current model inventory

All current GLBs are under `public/assets/models/`:

| Asset | Approx. file size |
|---|---:|
| ambulance.glb | 358 KB |
| bus.glb | 520 KB |
| firetruck.glb | 569 KB |
| garbage_truck.glb | 522 KB |
| hatchback.glb | 357 KB |
| human_rigged.glb | 1,040 KB |
| jeep_4x4.glb | 441 KB |
| motorcycle.glb | 164 KB |
| pickup.glb | 367 KB |
| police_sedan.glb | 366 KB |
| scooter.glb | 159 KB |
| sedan.glb | 357 KB |
| sport_coupe.glb | 363 KB |
| suv.glb | 363 KB |
| taxi_modern.glb | 357 KB |
| tuk_tuk.glb | 202 KB |
| van.glb | 357 KB |

The inventory contains 16 vehicle-class GLBs and one shared human GLB. The repository tree provides file sizes and paths, but the GitHub source inspection used for this audit did not expose the binary GLB bytes for mesh-level inspection. Therefore polygon counts, texture dimensions, UV quality, skeleton integrity and actual rendered appearance remain **unverified**.

### Vehicle pipeline
- `src/3d/assetLoader.ts` maps all 16 `VehicleClass` values to GLB paths and caches loaded GLTFs.
- Essential preload includes the player class, taxi, common traffic vehicles and the human; the remaining fleet is warmed lazily.
- `src/3d/vehicleBuilder.ts` clones GLTF scenes and materials per instance so paint, lights and damage do not bleed between vehicles.
- The builder expects named material and scene elements, including `paint_body`, `glass_tinted`, `rubber_tire`, `headlight_l`, `headlight_r`, `taillight`, `brakelight`, `reverselight`, `indicator_l`, `indicator_r`, `chassis`, `bumper_front`, `bumper_rear`, `left_side`, `right_side`, `door_rr`, `body_hull`, `hood` and `roof_cap`.
- Wheel animation, steering, suspension offsets, vehicle lights, taxi sign, police/emergency light bars and deformable damage meshes are integrated in the builder. Some are discovered by node names and some by generated wheel rigs.
- `src/physics/vehiclePhysics.ts` derives the player collider and four-corner suspension from `VehicleSpec` dimensions (chassis width/height/length, wheelbase, track width, wheel radius, mass and suspension rest). A replacement model must visually match these dimensions; changing physics specs is out of scope for the visual-only upgrade.

### Human pipeline
- `src/3d/humanBuilder.ts` loads one shared rigged human GLB and clones its skinned hierarchy with `SkeletonUtils.clone`.
- It selects named meshes such as `mesh_shirt_tee`, `mesh_shirt_dress`, `mesh_hair_short`, `mesh_hair_bob` and `mesh_bag`, and changes skin/hair/pants/shoes/bag materials using seeded palettes.
- The runtime expects animation clips named `idle`, `walk`, `run`, `hail`, `board`, `sit` and `exit`; state transitions are cross-faded through `THREE.AnimationMixer`.
- `src/sim/pedestrianManager.ts` uses this rig for sidewalk walkers and the passenger flow (waiting, boarding, seated, exiting and collision/fall reactions).
- Replacing the human model requires preserving the skeleton/clip contract or adding an explicit, tested retargeting adapter. A static posed mesh is not an acceptable replacement.

### City/building pipeline
- `src/3d/worldBuilder.ts` constructs roads, curbs, sidewalks, buildings, landmarks, trees, streetlights, signs, benches and other props with Three.js geometry/materials.
- The city builder uses procedural building-category branches and creates high/low detail representations with `THREE.LOD`; city chunks are streamed around the player.
- Buildings have collision boxes and static Rapier collider specifications generated from the same footprint data. Decorative mesh changes must not move or remove collision geometry.
- `src/data/cities.ts` defines four city identities and palettes. Geography is generated procedurally from a compact 5-by-5 road-node grid with seeded building/landmark data, not a full photogrammetry or city-scale 3D dataset.
- The current world approach is useful for deterministic/offline play, but repeated primitive silhouettes and facades limit realism. The recommended upgrade is modular authored architecture with controlled variation, not a wholesale replacement of the road graph.

### Traffic and pedestrians
- `src/sim/trafficManager.ts` builds traffic agents using `TRAFFIC_VEHICLE_SPECS` and the existing vehicle builder; the target traffic count is density-scaled with a minimum of 12.
- `src/sim/pedestrianManager.ts` owns pedestrian rigs, passenger rigs, route beacons and passenger lifecycle animations.
- Visual asset work must preserve the traffic agent transforms, collider dimensions, pedestrian routes, passenger boarding/exit anchors and collision responses.

### Asset generator and provenance
- `scripts/generate-glb-assets.mjs` is documented as generating the 16 procedural vehicle GLBs and one rigged human GLB with outfit/hair variants and seven animation clips.
- The script itself constructs vehicle body/cabin geometry, wheels, materials and other parts using Three.js procedural geometry.
- The repository paths inspected do not show an asset provenance/licence manifest for the current GLBs. Their original source/licence status is therefore not established by this audit. Do not assume a model is CC0 or otherwise reusable without a source and licence record.

## 3. Main risks and integration constraints

| Risk | Why it matters | Required control |
|---|---|---|
| Wrong vehicle scale/origin/forward axis | Steering, camera, wheel contact and collision visuals can misalign | GLB validation plus in-game fit test against existing VehicleSpec |
| Missing node/material names | Paint, lights, doors, wheels and damage may silently stop working | Explicit asset contract validator |
| Human skeleton/clip mismatch | Walking, hailing, boarding, sitting and exiting may break | Skeleton/animation validation and lifecycle smoke test |
| Building/collider mismatch | Vehicles may pass through buildings or collide with empty space | Keep collision data separate and unchanged; visual overlay comparison |
| Asset payload growth | Long load times, data use and PWA cache pressure | Per-asset budgets, KTX2/WebP textures, lazy loading and compressed GLB |
| Draw calls and shadows | Mobile GPU/CPU performance may regress | LOD, instancing, shared materials and quality-tier tests |
| Licence ambiguity | Free downloads may not permit redistribution or modification | Per-file provenance and licence manifest before admission |
| Artistic inconsistency | Mixed asset sources can make the city look incoherent | Shared scale, PBR calibration, palette and art-direction guide |

## 4. Audit limitations

This was a static repository/source audit:
- The current branch tree and source files were inspected through GitHub.
- Binary GLB contents were not downloaded or rendered in Blender/Three.js in this audit.
- No browser gameplay session, visual screenshot comparison, GPU profiling, Lighthouse run, mobile device test or automated test suite was run.
- Existing model visual quality, mesh statistics, animation fidelity, texture resolution, current FPS and current PWA cache consumption are not asserted as measured facts.
- Feature/gameplay behaviour is treated as existing functionality to preserve, not re-certified by this visual audit.

## 5. Conclusion

The best return is not to replace Three.js or rewrite the simulation. It is to replace the visual inputs and procedural architectural repetition in controlled slices, while retaining the established loader, vehicle physics, traffic, pedestrian and collision contracts.

No production change should be merged until the representative asset slice passes the acceptance gates in `IMPLEMENTATION_PLAN.md` and the owner explicitly approves the pull request.
