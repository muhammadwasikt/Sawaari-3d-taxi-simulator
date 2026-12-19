# Sawari Realistic Visual Upgrade — Implementation Plan

**Target style:** Realistic 3D, game-ready and optimized for mobile browsers  
**Scope:** All visual families — vehicles, humans, buildings, roadsides and city dressing  
**Budget:** Free assets and free/open-source tools first  
**Base:** `main`  
**Working branch:** `art/realistic-world-asset-audit`  
**Current change:** Planning only. No gameplay or runtime code has been changed.

## Non-negotiable preservation rules

1. Never edit `main` directly. All work happens in a dedicated feature branch.
2. Do not change gameplay, physics tuning, dispatch, job flow, economy, controls, save data, camera behaviour, PWA/offline behaviour, ads or UI as part of this visual task.
3. Keep current GLBs and procedural builders as fallbacks until a replacement is accepted.
4. Do not change public asset paths or model contracts in bulk. Use a manifest/adapter or explicit opt-in mapping so each asset family can be enabled independently.
5. Never import a free model without verifying its exact licence, attribution and redistribution/modification rights.
6. Do not use paid asset-generation services or paid downloads under the selected free-only budget.
7. Do not claim realistic, production-ready, mobile-safe or gameplay-safe until the relevant checks have actually passed.
8. Every phase must be independently revertible. No large one-shot asset swap.

## Phase 0 — Baseline and asset governance

**Deliverables**
- Freeze the audited `main` commit and record the baseline.
- Create an asset inventory containing source URL, creator, exact licence, required attribution, modification rights, redistribution rights, download date, file hash, intended role and validation status.
- Add an asset budget policy for download size, texture dimensions, triangle counts, materials and animation count.
- Capture baseline screenshots/video and performance measurements on a representative desktop and Android device, where available.
- Record baseline gameplay checks for vehicle steering/wheels, collision/damage, traffic, pedestrian navigation, passenger boarding/exiting, city streaming and offline load.

**Free-source shortlist to evaluate (licence must be checked per asset)**
- Poly Haven — CC0 assets/textures/HDRIs; useful for materials, props and environment lighting.
- ambientCG — CC0 PBR materials and surface textures.
- Kenney — free game assets with permissive terms; use only assets whose style and exact package fit the realism target.
- Sketchfab downloadable assets — filter for CC0/CC-BY and verify the individual model page and attribution requirements; do not treat the whole site as one licence.
- OpenGameArt — inspect each asset's individual licence and attribution requirements.
- Mixamo — evaluate its applicable character/animation terms and integration requirements before using any downloaded model/animation; do not assume a free account means every redistribution scenario is permitted.
- Blender — free/open-source tool for inspection, cleanup and export. Keep original downloads untouched and write normalized outputs to new paths.

These are discovery sources, not pre-approved assets. A source is not approved until the individual asset licence is recorded.

## Phase 1 — Establish the GLB contracts before sourcing replacements

Create automated/static checks and a short human-readable asset contract.

### Vehicle contract
- GLB, glTF 2.0, metres, consistent project scale.
- Existing forward axis and origin preserved; determine the exact convention from a known working model before authoring.
- Match the corresponding `VehicleSpec` dimensions and wheelbase/track width.
- Preserve or adapt the named parts/material hooks required by `vehicleBuilder.ts`: chassis, body hull, hood, roof, bumpers, side groups, rear passenger door pivot, paint/glass/tire/light materials and wheel assemblies.
- Four-wheel vehicles: separate wheel objects with correct pivots; front wheels steer; all wheels spin. Two-wheelers need their existing special handling.
- Include interior silhouette, glazing, lamps, mirrors, handles, trim and plausible tyre/rim geometry where budget permits.
- Retain paint customization, taxi sign, emergency lights, damage deformation and licence plate hooks.

### Human contract
- Rigged skinned GLB, consistent human height/scale and upright origin.
- Preserve the current skeleton and seven required clips where feasible: `idle`, `walk`, `run`, `hail`, `board`, `sit`, `exit`.
- If a new skeleton is unavoidable, create and validate a dedicated retargeting adapter; never silently map incompatible rigs.
- Preserve passenger seat/door alignment, foot-ground contact, pedestrian scale and collision/fall states.
- Support a small diverse set of distinct body/face/hair/clothing archetypes; avoid creating dozens of independent high-memory skeletons.

### Building and prop contract
- Modular GLBs or reusable BufferGeometry modules with consistent metre scale, origin and pivots.
- Separate visual meshes from collision footprints; existing collision data remains authoritative.
- Include authored high-, mid- and low-detail variants or generate validated LODs.
- Use trim sheets/atlases and shared materials to keep draw calls and memory bounded.
- Modular kit should cover houses, apartments, shops, offices, hotels, parking, petrol stations and landmarks, with controlled facade/roof/window/entrance variation.
- Trees, lamps, signs, benches, barriers, bins and street furniture should have shared low-cost variants and sensible instancing.

## Phase 2 — Vertical slice (do not mass-replace yet)

Choose one representative set:
1. One common sedan/taxi vehicle.
2. One pedestrian/passenger archetype.
3. One small street block containing at least a shop, apartment/office frontage, sidewalk props and trees.

Build the replacements in a new versioned directory, for example `public/assets/realistic-v1/`, leaving `public/assets/models/` untouched.

Integrate them behind explicit feature flags or a per-asset manifest, defaulting to the current assets until the test build opts in. Do not alter the production default during the first slice.

**Visual review**
- Compare side-by-side against the current build in daylight, sunset/night and rain where supported.
- Inspect close-up and normal chase-camera distance.
- Check vehicle silhouette, wheels contacting road, window/interior appearance, material response, human face/clothing readability, facade variety and object scale.
- Confirm that the city remains visually coherent rather than mixing unrelated art styles.

## Phase 3 — Runtime and gameplay regression

The replacement is accepted only if all applicable checks pass:
- Player vehicle spawns at the same location/orientation and matches physics collider dimensions.
- Steering, wheel rotation, suspension, brake/reverse lights, indicators and camera follow still work.
- Taxi paint/sign, emergency lightbars and vehicle class selection still work.
- Damage deformation and windshield damage do not throw errors or visibly detach the body.
- Traffic models follow existing road graph, lane placement and traffic colliders.
- Pedestrians walk on sidewalks, hail, react to impacts and remain correctly grounded.
- Passenger waits at pickup, boards, sits, exits and aligns with the passenger door.
- Building visuals line up with the unchanged building footprints/colliders; no floating or underground assets.
- City chunk streaming/LOD transitions do not pop, leak resources or leave stale chunks.
- Existing save data and all game systems remain unchanged.

Run only focused checks for the touched asset family plus the existing project lint/build and gameplay smoke tests. Do not trigger repeated CI runs unnecessarily; use local checks where possible and one CI run after a coherent milestone.

## Phase 4 — Performance and offline budgets

Target profiles must be measured on actual devices. Suggested initial budgets are ceilings to validate, not claims about current performance:

| Asset family | Initial target |
|---|---|
| Common car GLB | 1–2 MB compressed |
| Heavy vehicle GLB | 2.5 MB compressed |
| Human archetype | 1–1.5 MB compressed |
| Building module | 100–500 KB each, reused |
| PBR texture | 1K default; 2K only for hero assets |
| Materials per common asset | Prefer 1–3 |
| High detail | Desktop/high tier |
| Mid/low detail | Mobile/low and software-WebGL tiers |

Implementation controls:
- Prefer meshopt or Draco geometry compression where compatible with the current GLTFLoader configuration; validate decoder delivery and offline cache paths before enabling.
- Use KTX2/Basis textures only after configuring and testing the transcoder path; otherwise use optimized WebP/JPEG/PNG as appropriate.
- Reuse shared materials and geometry, instance repeated props, and dispose resources on chunk unload.
- Lazy-load optional vehicle categories and city dressing; do not preload the whole world on mobile.
- Keep a low-detail fallback for software WebGL and low-memory devices.
- Measure initial download, total cached asset size, time to first playable frame, FPS/frame time, memory and chunk transition cost.

## Phase 5 — Expand to all asset families

Only after the vertical slice is accepted:
1. Upgrade the remaining passenger/player vehicle classes, preserving per-class dimensions and feature hooks.
2. Upgrade buses, emergency vehicles, motorcycles, scooters, vans and trucks, with separate two-wheeler/heavy-vehicle validation.
3. Add a controlled human archetype set with shared skeleton/animation strategy and clothing variants.
4. Build the complete modular architecture kit and replace primitive-heavy building visuals progressively.
5. Upgrade trees, street props, road markings, signage and landmarks.
6. Calibrate materials, lighting and fog across all four city palettes.
7. Roll out asset families through manifest changes in small reviewable commits.

## Phase 6 — Acceptance and release

A feature PR may be considered for merge only when:
- Every new asset has a licence/provenance record and hash.
- GLB static validation passes (format, node names, dimensions, materials, textures, skeleton/clips as applicable).
- In-game visual review is recorded for representative device tiers.
- Focused gameplay regression checks pass with no changed gameplay behaviour.
- Performance is measured against baseline and remains within agreed limits.
- Offline/PWA caching is explicitly verified for any new asset path.
- A rollback path to the old asset set is tested.
- The owner reviews and explicitly approves the final PR.

No merge to `main` is authorized by this plan.

## Free-first asset policy

- Use only assets with a verifiable licence allowing the intended game use and redistribution.
- CC0 is preferred because attribution obligations are minimal; CC-BY is acceptable only with attribution stored in the project and surfaced as required.
- Do not use NC (non-commercial), ND (no derivatives), editorial-only, unclear or “free download” assets without written permission compatible with a distributed game.
- Do not rip models from commercial games, advertisements, online map viewers or unlicensed repositories.
- Do not use branded vehicle logos/marks unless the source and use rights are clear; generic real-world-inspired vehicle shapes are safer.
- Preserve original source files and licence text. Normalized GLBs must point back to their source record.

## Out of scope

- Gameplay mechanics, physics tuning, economy, dispatch, passenger/job lifecycle, controls, UI, audio, save format, city road graph, PWA/offline architecture and advertising.
- Paid asset-generation services, paid marketplace purchases or paid subscriptions.
- A wholesale engine or framework migration.
