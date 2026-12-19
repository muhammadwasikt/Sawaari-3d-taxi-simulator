# First Vertical-Slice Asset Candidates

**Prototype branch:** `art/realistic-world-asset-prototype`  
**Policy:** free-first; only verified CC0 assets admitted.  
**Status:** candidate research only — no external model has been downloaded, inspected as binary, normalized, or committed.

## 1. Vehicle candidate — Grand touring coupe

- Source page: https://3dassets.dev/assets/car-park-and-road-vehicle-fleet-coupe-ea7addee
- Direct model URL: https://cdn.3dassets.dev/assets/32488/v1/model.glb
- Licence: CC0 1.0 Universal, as stated on the model page.
- Published size: 1,013.1 KB.
- Published geometry: 30,124 triangles, 59,739 vertices, 21 meshes, 8 materials.
- Published dimensions: 2.058 × 1.33 × 4.702 m; +Y up, +Z forward; origin at ground-centred footprint.
- Published clips: door-open/close, bonnet-open/close, boot-open/close, steer, wheel-roll.
- Published limitations: no collision/navigation data; rigid node animation, not skinned.

**Why shortlisted:** good file-size/triangle balance, real-world scale, articulated wheels/steering and generic unbranded design. It is not a drop-in replacement: the current Sawari vehicle builder expects its own node/material naming and runtime-created wheel rig, taxi sign, damage and light hooks. A named-node adapter and exact orientation/scale inspection are required. The existing vehicle physics dimensions must remain authoritative.

## 2. Human candidate — Relaxed walk Sam

- Source page: https://www.innerscene.com/tools/library/3d-parts/relaxed-walk-sam-3d-person-animated-732f1206
- Download page link: https://www.innerscene.com/api/library/relaxed-walk-sam-3d-person-animated-732f1206/download
- Licence: CC0, as stated on the model page; source identified as MakeHuman CC0 assets.
- Published size: 20.0 MB.
- Published clip: one 2-second relaxed walk loop at 30 fps.
- Published rig: skinned character and rig.

**Why shortlisted:** realistic human proportions/clothing and a skinned animated GLB.  
**Blocking issue:** it is roughly 20× the current 1.04 MB human file and has only one published clip. Sawari currently depends on seven named clips: `idle`, `walk`, `run`, `hail`, `board`, `sit`, `exit`. It is therefore **not safe to substitute directly**. The first prototype must preserve the current passenger lifecycle and animation rig; a human visual replacement requires a tested retarget/clip strategy plus substantial texture/mesh optimization before admission.

## 3. Building candidate — City Block Filler

- Source page: https://grab3d.com/models/buildings/city-block-filler/
- Download URL: https://grab3d.com/dl/city-block-filler/city-block-filler.glb
- Licence: CC0 1.0, as stated on the model page.
- Published size: 1.2 MB full / 678 KB light.
- Published geometry: 20,642 triangles full / 10,800 light.
- Published textures: 2K full / 1K light, Base Color, Roughness, Metallic, Normal.
- Published dimensions: 10.00 × 14.63 × 15.72 m.
- Description: four-storey modular city block with shop, awning, balconies and flat party walls.

**Why shortlisted:** reusable block geometry, texture channels and low-detail alternative.  
**Art-direction caveat:** the source is listed in Grab3D's “Lightweight Stylized” quality tier, so it may not meet the final realistic target without material/lighting work. It is a layout/integration candidate, not yet approved as the final city art style.

## 4. Higher-detail building alternative

- Source page: https://mint.gg/free-3d-models/realistic-city-building
- Licence: CC0 1.0, as stated on the model page.
- Published size: 2.5 MB.
- Published geometry: 19,750 triangles.
- Description: four-storey urban building with weathered walls, framed windows, air conditioners, ground-floor shutters, rooftop water tanks and ventilation units.

This is visually closer to the selected realistic direction, but a stable direct download URL, exact dimensions, mesh/node structure, texture embedding and binary integrity have not yet been verified. Do not integrate until those facts are checked.

## 5. Compatibility facts confirmed from Sawari's current GLB binaries

The current `main` branch binaries were fetched and their GLB JSON chunks inspected read-only:

| Current model | Size | Meshes | Nodes | Key contract |
|---|---:|---:|---:|---|
| `sedan.glb` | 357,316 B | 95 | 122 | named body/hood/roof/headlights; 16 named materials |
| `taxi_modern.glb` | 357,296 B | 95 | 122 | same generated vehicle contract |
| `human_rigged.glb` | 1,040,344 B | 10 | 27 | 10 outfit/body meshes, 8 named materials, 7 clips, 10 skin records with 16 joints each |

Human clip names in the current model: `idle`, `walk`, `run`, `hail`, `board`, `sit`, `exit`.

This confirms why replacing a model by filename alone is unsafe. The candidate assets need explicit adapters and validation.

## 6. Admission checklist before any asset is committed

- [ ] Download exact source bytes into a new staging directory; never overwrite current assets.
- [ ] Save source URL, creator, CC0 licence evidence, download date and SHA-256.
- [ ] Run `node scripts/validate-glb-contract.mjs <file> --kind <vehicle|human|building>`.
- [ ] Inspect GLB node/material/animation names and actual dimensions.
- [ ] Open/render in Blender or a verified GLB viewer; inspect front/side/rear, underside, textures, normals and pivots.
- [ ] Normalize only into a new output file if required; preserve source bytes.
- [ ] Validate vehicle pivots and wheel animation against Sawari's current physics dimensions.
- [ ] Validate human skeleton and all seven passenger/pedestrian states; do not drop boarding/sitting/exiting animations.
- [ ] Validate building visual bounds against existing procedural building footprints and colliders.
- [ ] Test mobile GPU cost, first-playable time, memory, PWA precache size and offline load.
- [ ] Keep the existing model as fallback until all acceptance checks pass.

## Current blocker

The execution environment for this session does not expose the installed `game-dev` asset CLI or Blender, and outbound binary downloads are unavailable. Therefore no third-party GLB has been downloaded, inspected at the byte/mesh level, normalized or packaged. This branch adds a local read-only GLB inspector and records source candidates; it does not pretend a replacement asset is already game-ready.
