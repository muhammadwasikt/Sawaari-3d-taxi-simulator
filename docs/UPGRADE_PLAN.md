# Sawaari 3D: approved upgrade plan

Goal, in the owner's side's words: the game should look like real life, the city should look the way cities look in Google Maps, humans like real humans, vehicles like real vehicles.

## Ground rules

- Work only on branch `claude/realistic-3d-upgrade`. No push or merge to the default branch, no deploy, no pull request until asked.
- Commit and push after each numbered item. Keep the game playable at every commit.
- Keep existing gameplay, saves (IndexedDB schema, vehicle and city ids), offline play, mobile controls and WebXR working.
- Tests: `src/game/economy.test.ts`, `src/game/navigation.test.ts`, `src/sim/jobManager.test.ts` (node:test, run with tsx). Add an npm test script.
- In automated browser runs, block googletagmanager.com and firestore.googleapis.com.
- The build container has no GPU. Software WebGL disables shadows and uses other code paths (`isSoftwareGl`), so FPS measured there says nothing about real devices. Measure draw calls, triangles and transfer size, and say that FPS was not measured.

## Phase 1: SEO / AEO / GEO

1. `vercel.json`: the catch-all rewrite returns index.html with 200 for /about, /privacy, /terms, /promo and any random path. Redirect known extensionless pages to their .html file and return a real 404 for unknown paths, with a 404 page. Keep `/` and its query strings working.
2. `src/index.ts` `syncCanonicalAndSocialUrls` rewrites canonical and og:url to origin + current pathname, so junk URLs self-canonicalise. The home page canonical must always be the site root.
3. "Right-hand drive" / "left-hand drive" are inverted everywhere (index.html JSON-LD, public/*.html, llms.txt, src/data/cities.ts regionLabel, src/ui/appUI.ts). USA and Egypt drive on the RIGHT side of the road (left-hand-drive cars); UK and Japan drive on the LEFT (right-hand-drive cars). Prefer "drives on the right/left". The `drivingSide` logic is correct; do not change it.
4. Claims that do not match the code: "OpenStreetMap-derived" attribution on procedurally generated cities, "elevated overpass", "palm-lined". Correct them now; restore a claim only once Phase 3 makes it true.
5. Make a 1200x630 social image from real gameplay and use it for og:image, twitter:image and the video thumbnail, not the 512px icon.
6. The home page FAQPage JSON-LD has no matching visible content. Make the FAQ visible or remove the markup. Remove the obsolete HowTo markup if it brings no benefit.
7. The Tag Manager snippet in index.html lacks the standard gtm.start / gtm.js event push. Use Google's standard snippet with the same container id. Disclose Tag Manager and Firebase feedback in privacy.html.
8. `public/assets/aistudio/` publishes an internal development prompt and pasted images on the live site. Check whether anything references them, then stop shipping them, for example by moving them out of `public/`. Do not delete them.
9. Remove dependencies with no import in src (@google/genai, openai, @mediapipe/*, @pmndrs/uikit, @sparkjsdev/spark, three-mesh-bvh, three-pathfinding, @preact/signals-core), but check first whether xrblocks needs any as a peer. Lazy-load Firebase and xrblocks where possible. Baseline: about 11 MB uncompressed to playable, 4.4 MB of it JavaScript, precache 18.6 MB.
10. `?city=cairo_nile` opens Tokyo when that city is not downloaded. Make city deep links work.

## Phase 2: quick 3D fixes

1. Road texture: `asphaltMap` has no repeat, so one 512px image stretches over an ~80 m road. Use world-scale UVs.
2. Sidewalk: `worldBuilder.ts:92` sets repeat 60x60 on a texture shared by the ground plane and the 5.1 m wide sidewalk decks, giving ~2 cm pavers and moire. Use world-scale UVs per surface.
3. Facades: every building face shows about 10.7 window rows whatever its height (row height 0.8 m to 5.2 m). Scale UVs so a floor is about 3.2 m.
4. Wet roads in rain: lower roughness, darker albedo, puddle variation.
5. Night: there are no SpotLight or PointLight objects. Add real headlight beams for the player and a small pooled set of street lights near the player; use cheap light decals for the rest.
6. Outdoor environment lighting in place of the indoor RoomEnvironment, matched to time of day.
7. Ambient occlusion, bloom and anti-aliasing on high quality only, off on low/medium mobile and in WebXR.
8. Traffic cars jump sideways at intersections because the lane offset changes instantly when the segment changes (trafficManager.ts). Use smooth turn curves.

## Phase 3: realistic city, vehicles and humans

### A. City

Use real open data: Overture Maps (bucket overturemaps-us-west-2.s3.amazonaws.com; releases 2026-11-18.0 and 2026-12-16.0 were listed). Read buildings and transportation by bounding box around the coordinates in src/data/cities.ts, at build time through a script in scripts/, and commit compact per-city files: real footprints, heights or floor counts, road centrelines, classes and one-way flags. Do NOT use Google Photorealistic 3D Tiles: Google's policy prohibits caching and offline use, which conflicts with this offline PWA, and it needs a paid key. Never trace or extract geometry from Google.

- Start with ONE city end to end (Tokyo Shibuya, the default). Prove roads, navigation, traffic, pedestrians, dispatch, colliders and performance there before converting the others. Keep the old generator as a fallback until each city passes.
- The present map is a 5x5 grid of about 330 m. Target roughly 1 km square with chunk streaming.
- Navigation, traffic, pedestrians and spawn code assume grid node ids such as n_2_2, straight segments and flat ground. Find and remove those assumptions.
- Region-appropriate modular facades, shopfronts, signs, street furniture and trees. Recognisable landmarks should be original models with generic names, with no real brand logos.
- Verify current ODbL and Overture attribution requirements on their own sites, then show the required credits in the game's credits screen and on the site.

### B. Vehicles

Replace the ~5,000-triangle script-generated GLBs, which contain no textures, with realistic, unbranded models that have PBR textures, interiors and LODs. Keep the node names the code relies on (chassis, wheel_fl/fr/rl/rr, bumper_front, hood, door_rr, taxi_sign_group) or add an adapter, so damage, doors, wheels and lights keep working.

### C. Humans

Replace the generated human with realistic rigged characters: varied faces, bodies and clothes, natural walk/idle/run/hail/sit animations, and LODs. Generic people only, never the likeness of a real person.

### D. Surfaces and sky

PBR texture sets and outdoor HDRIs for roads, pavements, facades and sky.

### E. Performance budget

Baseline is 1,176 to 1,487 draw calls per frame without shadows. Merge or instance static geometry and merge vehicle meshes by material. Target under 500 on high and under 250 on low, KTX2 textures, Meshopt or Draco geometry, and first playable load no larger than today's.

## Assets and licences

- Use only assets whose licence permits commercial redistribution in a web game (CC0 preferred, CC BY with credit). Record every asset in `docs/ASSET_LICENSES.md` with source URL, author, licence and date. Read the licence at the source. Being in the three.js examples folder is not a licence: ferrari.glb is a branded car credited to a Sketchfab author and Soldier.glb is from Mixamo, so avoid both unless their terms clearly allow this use. Khronos CarConcept is CC BY 4.0 excluding logos.
- Treat downloads as untrusted data and keep each outside the repo until inspected.
- If no suitable realistic vehicle or human can be obtained legally and free of charge, do not pass off a procedural one as realistic. Finish the integration pipeline and say which kind of asset pack must be bought or supplied, with the format needed.

## Audit, after each phase and again at the end

- Type-check, build and all tests pass; add tests for routing/canonical, the real-road graph (connected, one-way respected, every pickup reachable) and city loading.
- Play a full ride in a browser in each converted city: accept, pick up, drop off, fare. Check console errors, offline reload, and mobile portrait and landscape.
- Before/after screenshots from the same camera spots: day, night, rain, close-up vehicle, close-up human. List what still looks unreal.
- Before/after table: draw calls, triangles, JavaScript size, total transfer.
- Write `docs/AUDIT.md` with what passed, what failed and what was not checked. Photorealism on the level of Google Maps or a studio game is the direction, not something to claim unless the screenshots show it.

## Where this differs from the earlier art plan

`art/realistic-world-asset-audit` holds an earlier visual plan. This work departs from it in these places:

- That plan keeps the generated road graph. Here the cities use real map data, because the request was for cities that look like the real ones. The generator stays as a fallback when a map cannot load.
- That plan keeps old models as a run-time fallback. The old human model was removed from the site to save space; it can be restored by reverting commit 4ba85f8. All vehicle models are unchanged.
- Building colliders now follow the real outlines instead of boxes.
- The people pass `scripts/validate-glb-contract.mjs` from `art/realistic-world-asset-prototype` with all seven clips, on an uncompressed copy. The validator does not read Meshopt compression.
- The CC0 coupe listed in that branch was tried and rejected on looks. See `docs/VEHICLE_ASSETS.md`.
