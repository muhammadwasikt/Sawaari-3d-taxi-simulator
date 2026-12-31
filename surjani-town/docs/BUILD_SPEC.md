# Surjani Town: build specification

A new open-world browser game of Surjani Town, Karachi. It is separate from the Sawari taxi game: everything lives in `surjani-town/`, with its own `package.json`. Do not change files outside that folder; copy from them where useful.

**Sawari must not break.** Checked on 2026-12-31: with test code in `surjani-town/`, Sawari's `dist/` came out byte for byte the same as without it. Keep it so:

- No change to Sawari's `package.json`, lock file, `vite.config.ts`, `src/`, `public/`, `vercel.json`, `wrangler.jsonc` or workflows. No npm workspaces, no imports across the folder's edge in either direction.
- Own Cloudflare project, own address, own PWA name, cache and database names (`surjani-*`).
- Work on the builder's own branch. Nothing goes to `main` until the owner says so, because `main` is Sawari's live site.
- Before every gate: build Sawari with and without the folder and compare the two `dist/` folders.

One session builds, another audits against `AUDIT_CHECKLIST.md`. The owner has no computer: everything runs in the cloud and is looked at in a phone or desktop browser. Write to the owner in simple Roman Urdu.

**First of all now: `REALISM.md`.** It goes before further jobs and sectors.

## What the owner asked for

1. Babylon.js game in the browser: third person, on foot and driving.
2. Buildings, roads, vehicles and people modelled in Blender, each from real references looked at first.
3. All sectors, opening one after another like levels in the order of their numbers, 1 to 16: finish one, the next opens.
4. Good graphics, and still playable on weak phones.
5. Responsive on every screen; keyboard, mouse and touch.
6. Installable PWA that plays offline.

Realism target: the light, materials, street layout and details of the real place. GTA V level is the direction, not a promise; never claim it is reached.

## Checked on 2026-12-31

| Subject | Result |
| --- | --- |
| Blender | `pip install bpy` gives Blender 5.3.1 for Python 3.13 (428 MB). A Cycles render and a GLB export were run and work. There is no graphics chip: render with Cycles on the CPU, small and with few samples |
| Engine | `@babylonjs/core` 9.40.0 on npm, Apache-2.0 |
| Buildings | Overture release 2026-12-16.0: 86,255 footprints in a 9.2 km square around 25.036, 67.066 (Google Open Buildings 62,479; Microsoft 23,746; the rest OSM). None has a height and 4 have floors, so heights must be generated |
| Better buildings, found later | Google Open Buildings v3 directly: 176,035 footprints in the same square, 160,394 with a height. Use these; see `STREET_VIEWS.md` |
| Footprint area | 10% under 18 m2, median 65, 90% under 216, 99% under 975 |
| Roads | Overture 21,410 segments in the same square; OSM has main roads, streets and lanes |
| Sectors | OSM has 34 name points for sectors 1 to 16, in `data/sectors.json`. It has no boundaries |
| Textures | The Poly Haven API and ambientCG are reachable (both CC0) |
| Free photos | Commons: 25 geotagged files within 6 km of Sector 7, none closer than 3.3 km. Its text search was too busy to answer; try again. Mapillary needs a token |

Counts of footprints whose nearest sector point is under 900 m away (an estimate of size, not a boundary): 1: 4,082; 2: 3,793; 3: 1,755; 4: 1,762; 5: 2,351; 6: 1,018; 7: 2,947; 8: 3,074; 9: 1,867; 10: 1,130; 11: 1,034; 12: 194; 13: 318; 14: 33; 15: 24; 16: 108.

Fetch the map data with a copy of `../scripts/fetch-overture.py` (needs `pyarrow`), setting `HALF_SIZE_M = 4600` and `CITIES = {"surjani": (25.036, 67.066)}`. It took under 100 seconds. The raw buildings file is 57 MB: keep it out of git and commit only the packed sector files.

## Look of the real place

From the owner's video of Sector 7B (9 min, monsoon season, overcast). The video is not in the repository. Ask the owner to attach it, and look at it again before each kind of model. Never publish its frames, faces, number plates or the phone number written on it.

**Light and ground**
- Bright white-grey overcast sky, soft shadows, warm beige dust over everything. Clear sun is needed too, for other hours.
- Worn asphalt under sand, so most streets read as pale beige; edges broken, no lane paint, hardly any kerb. Shallow puddles, patches, manhole covers standing proud.
- Wide streets have a sunken green strip in the middle with grass, keekar bushes, litter and standing water, and a separate lane on each side.
- Rubble heaps, broken blocks, plastic bags, heaps of building sand.

**Houses** (plots of 60, 80, 120 and 240 sq yd, wall to wall)
- Ground plus one or two floors, flat roof with parapet, upper floor often overhanging the lane by about a metre on concrete brackets.
- Many side walls and upper floors are bare grey-beige concrete block with visible courses. Unfinished top floors with columns and rods standing out.
- Fronts: horizontal grooved plaster in white or cream with maroon lines; split-stone tile in black and white strips; pink or brown patterned tiles; plain plaster in cream, peach, pink, sky blue, mint.
- Double metal gates in maroon, brown, black or ochre with pressed patterns and a small wicket door. Ventilator grille with ornamental bars above the gate. Barred windows, some arched.
- Plinth 0.3 to 0.9 m with two to four steps and a motorcycle ramp projecting into the street.
- Blue plastic or concrete roof tanks, solar panels on tilted frames, washing, green shade net, outside drain pipes, stained plaster at the foot of walls.

**Shops**
- Rolling shutters in beige, green or grey, one to three bays under a house. Concrete canopy, or corrugated sheet and tarpaulin on bamboo and pipe poles.
- General store with hanging snack packets and jars at the counter; tyre and puncture shop with stacked tyres; motorcycle mechanic; hotel with red plastic chairs; biryani stall; bakery; medical store; school with painted walls and a long sign.
- Four- and five-storey apartment blocks in yellow and pink bands with shops below, near the market.

**Street furniture**
- Tapered steel and concrete power poles with crossarms and insulators, painted green and white at the foot, standing in a concrete block. Pole-mounted transformers on a two-pole frame. Many sagging cables, coils of wire on poles. Single-arm street lights. High-voltage pylons by the main road.
- Playground behind a low wall with red-topped square pillars.
- Main road near the Green Line depot: grey steel railing, wide clean asphalt, green and white buses, tall trees.

**Trees**: neem, keekar (prosopis), conocarpus rows, Indian almond, some papaya.

**Vehicles seen**: 70 cc motorcycles (by far the most), yellow and black rickshaws with black canopy and white lozenge trim, small high-roof vans (green, blue, white, maroon), small hatchbacks, 1990s saloons, small pickups with a cage, three-wheel loaders, handcarts, wrecked vans outside workshops.

**People**: men in shalwar kameez, kurta or shirt and trousers; women in black abaya, or printed dress with a large dupatta; children; families of three or four on one motorcycle. Goats, dogs, crows.

## Rules on content

- Real names only for sectors, roads and public places that the map data names. Private houses and shops get invented everyday names. No real brands or badges on shops or vehicles, no political party names, flags or wall writing.
- Mosques and people are shown respectfully; a mosque is never a place for fighting or a target.
- No violence against pedestrians as a goal. Traffic brakes and people step aside.
- Photos from Google, news sites or property sites may be looked at, never copied into a texture. Record every outside file in `docs/ASSET_INVENTORY.md` with author, licence and link.
- Show "© OpenStreetMap contributors", Google Open Buildings and Microsoft on the credits screen; the packed map data stays under ODbL.
- Sector edges are derived from main roads around the name points. Say so in `docs/GEOGRAPHY.md`; never call them official.

## Architecture

- TypeScript, Vite, React for menus and HUD only; the 3D loop must not re-render React. Import Babylon by module path, never the whole package.
- WebGL 2 by default. WebGPU only as an option, with fallback, and only once WebGL 2 is right.
- Rapier or Havok for physics, chosen by measurement on download size and speed. Colliders only near the player.
- Metres everywhere, local origin per sector to keep numbers small.
- No server. Progress in IndexedDB, versioned, with export and import.

```
surjani-town/
  assets-src/blender/   Python that builds every model, shared shapes, one file per family
  tools/                map download and packing, texture packing, checks
  data/                 packed map data and sector list
  public/packs/         base pack and one pack per sector
  src/world  src/player  src/vehicles  src/people  src/missions  src/ui  src/pwa
  docs/                 GEOGRAPHY, ASSET_INVENTORY, DEVLOG, BENCHMARKS, REFERENCES
```

### From footprints to streets

Every street gets its own profile, and the houses come from Google Open Buildings with their heights, not from Overture: see `STREET_VIEWS.md`, which goes before the general rules below.

1. Assign buildings to sectors, clip to roads, drop those under 12 m2 or overlapping a road.
2. A long footprint in the data is usually a row of houses: cut it into plots 5.5 to 9 m wide, across the street side.
3. Find the side that faces the street. Choose floors, front style, gate, plinth and wear from a seed made of the building's id, so that the same house always looks the same.
4. Buildings on wider roads get shops with a chance that grows with road class. Mosques, schools, hospitals, parks and the police station stand where the map has them.
5. Build walls from Blender-made parts, merged per street block with one texture atlas. Two neighbours never share front style and colour together.

### Models in Blender

For each family: look at references, note real sizes in `docs/REFERENCES.md`, model by script, bake ambient shade, export LOD0 to LOD2, render a contact sheet, compare with the reference, correct, then ship.

| Family | Minimum variety | Triangles LOD0 / LOD1 / LOD2 |
| --- | --- | --- |
| House fronts and roofs, as parts | 12 front styles, 10 gates, 8 windows and grilles, 6 roof sets, 4 unfinished tops | whole house 4,000 / 900 / 60 |
| Shops | 10 kinds, 6 canopies | 5,000 / 1,000 / 80 |
| Mosque, school, apartment block, hospital | 3, 2, 3, 1 | 15,000 / 3,000 / 300 |
| Street parts: poles, transformer, lights, cables, barrier, manhole, rubble, carts | 20 | 1,500 / 300 / none |
| Trees and bushes | 5 kinds, 2 each | 4,000 / 900 / card |
| Vehicles | motorcycle, rickshaw, hatchback, high-roof van, old saloon, pickup, loader, bus, minibus, handcart | 25,000 / 6,000 / 800 |
| People | 6 men, 5 women, 3 children, colours varied at run time | 9,000 / 2,500 / 500 |

- The rickshaw has a working Blender script in `../scripts/blender/rickshaw/`: start from it, in Surjani colours. `../scripts/city/shapes.py` and `build_kit.py` show how parts are built and baked. `../scripts/build-figures.mjs` shows people from Microsoft Rocketbox (MIT) and `../docs/ASSET_LICENSES.md` the licences.
- People: do not sculpt bodies from nothing. Take a licensed base body and skeleton, and model the clothes (shalwar kameez, abaya, dupatta, cap) in Blender. Needed clips: idle, talk, walk, run, jump, sit, drive, ride, get in, get out.
- Vehicles: own designs with real proportions, separate wheels, doors and steering, simple interior, no maker's name.
- Textures: CC0 only. Good candidates on Poly Haven: `asphalt_04`, `gravelly_sand`, `dirt_floor`, `concrete_block_wall`, `concrete_block_wall_02`, `damaged_plaster`, `painted_plaster_wall`, `plastered_wall`, `painted_metal_shutter`, `corrugated_iron`, `green_metal_rust`, `marble_tiles`. KTX2 with WebP fallback; at most 1K on Low and 2K on High.
- Urdu signs with an OFL Nastaliq font, drawn into an atlas and proofread.

## Sectors as levels

Order, decided by the owner: **1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16.** The game starts in Sector 1, near Surjani Chowrangi. The video shows 7B; it sets the look of the whole town, and Sector 7 is compared with it street by street when its turn comes. Look for references of each other sector before building it. Sectors 12 to 16 are mostly open land: smaller levels, true to their emptiness, not filled with invented blocks.

- A sector is complete at three stars: its story jobs, enough side jobs, and enough places found. Two stars open the next one, so nobody gets stuck.
- Jobs use what the sector really has: school run, water tank delivery, puncture help, tea delivery, bazaar shopping, wedding hall trips, kite chase, rickshaw fares, repairing a transformer in load-shedding. At least 6 story jobs and 4 side job kinds in big sectors, 3 and 2 in small ones.
- Closed sectors are visible in the distance and on the map. At the edge a police barrier or road works stops the player, never an invisible wall.
- Opening a sector shows a short flight over it, then downloads its pack. Once open it can be walked to without a loading screen.

## Quality levels

Chosen by a short measurement at the first start, adjusted while playing (render scale first, then distance, then shadows), and always changeable by hand.

| | Low | Medium | High | Ultra |
| --- | --- | --- | --- | --- |
| Aimed at | 2 to 3 GB Android | normal phone | good phone, laptop | graphics card |
| Frame rate | 30 | 30 to 60 | 60 | 60 |
| Draw calls | 120 | 200 | 350 | 600 |
| Triangles in view | 200 k | 450 k | 1 M | 2.5 M |
| Texture memory | 80 MB | 160 MB | 350 MB | 700 MB |
| Detail distance | 60 m | 100 m | 160 m | 250 m |
| Shadows | baked and blobs | one cascade | two | four, contact shade |
| Moving vehicles / people | 6 / 10 | 12 / 20 | 20 / 40 | 30 / 70 |

Also: thin instances, freezing of still meshes, block-level culling, fog that hides the edge of detail, pooled objects, no allocation in the frame loop.

## Download and offline

- Start pack (engine, player, first streets of Sector 1) at most 15 MB; a sector pack at most 10 MB; the whole game at most 150 MB.
- Service worker: app shell and start pack are stored at the first visit. Every opened sector is stored, and the next one is fetched ahead on Wi-Fi or by agreement. A screen shows the size of each pack, with download and delete.
- Ask for persistent storage. A full disk, a broken download and a new version while playing must all be handled without losing progress.
- Manifest with maskable icons and screenshots; install button where the browser allows it, and instructions for iPhone.

## Screens and controls

- From 320 px wide to 4K, portrait and landscape, notches respected, text readable at arm's length, touch targets at least 44 px. Landscape is suggested on phones, not forced.
- Touch: floating stick, look area, run, jump, enter, brake, horn; size and side can be set. Desktop: WASD, mouse, Shift, Space, E, M, Esc. Gamepad if time allows.
- Language: English only, for every menu, HUD text, job, subtitle, error and install text (owner's decision). Shop signs and wall paintings in the streets stay Urdu and English mixed, as in the real place: they are scenery.
- Loading picture with true progress, start screen, pause, map, minimap, settings, credits, error screen with retry, and recovery when the graphics context is lost.

## Two parts: a website, and the game on its own screen

Owner's decision. `/` is a full website that presents the game; `/play` is the game alone, full window, nothing around it. A large **Play now** button on every page of the site leads to `/play`. The rules of the next section hold for `/play` only.

**Home page**, in this order: hero with real gameplay film and Play now; what one does in the game; the sectors with their state; pictures; vehicles and people; works on phones and offline, how to install; how it was made from real map data; the maker with photo and bio; questions; footer with all pages.

**Pages:** About and maker's bio, How to play, Controls, Sectors (one overview, and a page for a sector only once it is playable and has something of its own to say), Vehicles, Phones and offline, Making of, FAQ, Changelog, Credits and licences, Contact, Privacy (with cookies and ads), Terms, 404.

- **Content:** English, written for this game, with facts and pictures taken from the game itself. No copied text from Sawari, no thin or doorway pages, no invented numbers, reviews, awards or player counts. Nothing is announced as ready before it is.
- **Film and pictures** are recorded from the real game, not before G3 has passed. Until then the site stays unpublished. Film: MP4 and WebM, silent, with a still picture first, loaded late.
- **Bio:** Muhammad Wasi Imran Khatri. Take facts, links and photo from Sawari's `site/` (copy the files, do not link across). Anything more must come from the owner.
- **SEO:** real HTML rendered at build time, readable without JavaScript; own title, description, canonical and share picture per page; `sitemap.xml`, `robots.txt`; internal links; JSON-LD for VideoGame, Person, VideoObject, FAQPage and BreadcrumbList that says only what the page shows.
- **AEO and GEO:** each page begins with a direct answer in two or three sentences; questions as headings; tables for facts; sources named; `llms.txt`; answer engines allowed in `robots.txt`. No ranking is promised.
- **AdSense:** the owner's one existing publisher account, with this site added to it; `ads.txt` and the id from an environment variable. Ads only in long articles, marked, never on `/play`, Contact, Privacy or Terms, and never near Play now, where they could be clicked by mistake. Auto ads off. A certified consent tool for EEA, UK and Switzerland. No approval is promised.
- **Weight:** the site never loads the game's code or packs. Largest content under 2.5 s on a slow 4G phone, layout shift under 0.1, home page under 1 MB before the film.
- **PWA:** installs the game: `start_url` and scope serve `/play`; the service worker must not hold back new versions of the site's pages.
- Look at Sawari's `site/`, `docs/SEO.md` and `docs/ADSENSE.md` for what worked. Copy the method, not the words.

## It must feel like a game, not a website

Owner's decision: the interface and graphics are those of a real console or mobile open-world game.

- **The 3D world is always behind the interface.** The start screen is a live view of a Surjani street with a slow camera, moving traffic and changing light. Menus lie over the running, dimmed world. No white pages, page headers, footers, link lists, cards in a grid, form look or scrolling page.
- **Flow:** short studio card, logo over the live street, "Press any key" or "Tap to start", then the main menu: Continue, New Game, Sectors, Garage, Settings, Credits. Pressing Continue glides the camera down to the player without a cut.
- **HUD:** round turning minimap with route and job marks, stamina, money, job goal with distance, speed and gear while driving, button hints that change with keyboard, touch or gamepad, sector name fading in on arrival. Hidden when not needed. Nothing covers the middle.
- **Sector choice** is a 3D table map of the town: open sectors lit, closed ones dark with a lock, stars above, camera flying from one to the next.
- **Moments:** job passed, stars earned and sector opened are staged with camera, sound and motion. Loading shows a scene of the game with a tip and true progress.
- **One visual language**, taken from Karachi truck and rickshaw art: deep dark base, one strong warm accent, a condensed display typeface (OFL), own icon set. Ornament only in frames and moments. No emoji, no default browser controls, no system font.
- **Feel:** every button answers within 100 ms with sound and motion; vibration on phones; menus work fully with keyboard and gamepad focus. Movement at 60 per second by transform and opacity only.
- **Sound:** wind, traffic, horns, birds, distant market, footsteps by ground, engines by vehicle. All licensed or made by us. No recording of the call to prayer as an effect or in a menu.
- **Browser traces removed:** full screen offered at start, orientation lock where allowed, no text selection, no long-press menu, no pull to refresh, no double-tap zoom, no address bar jumps.
- **Picture:** filmic tone mapping, a colour grade with warm dust for Karachi, haze with depth, soft bloom at night, camera with weight: slight lag, sway while running, wider view at speed. The cheap parts of this also run on Low.
- The HUD has a size setting and stays readable in sunlight: pretty never beats legible.

## Order of work and gates

Commit and push after each step. At each gate write numbers and pictures into `docs/DEVLOG.md`, tag nothing as done that was not run, and report to the auditor. Go on with work that does not depend on the audit.

| Gate | Content | Passed when |
| --- | --- | --- |
| G1 | Map packed; Sector 1 with roads and grey blocks; walking, camera, collisions; touch; first game-like HUD and start screen over the live world | One can walk every street of Sector 1 on a phone-sized screen |
| G2 | Blender kit: 4 house fronts, 3 shops, poles, cables, road and dust materials; light and sky | Side by side with the reference, one street of Sector 1 is recognised as Surjani |
| G3 | People, motorcycle, rickshaw, hatchback, van; driving, traffic, walkers; doors | Vertical slice: ten minutes of play without a fault |
| G4 | Quality levels, streaming, PWA offline; the website with all its pages; deployment | All budgets kept; plays with the network off; public address opened and played; website section of the checklist passed |
| G5 | Sector 1 complete with jobs, stars and saving; Sector 2 opens | The level loop works from start to the next sector |
| G6 onward | One sector per gate, 2 to 16 in order, with the new models each needs | Same checks for each sector |
| Last | Full check of all sectors, credits, benchmarks | Whole checklist passed |

The quality of G2 and G3 decides the game: do not start other sectors before the audit has passed them.

## Known limits, to be told honestly

- This container has no graphics chip: draw calls, triangles, memory and download sizes can be measured here, true frame rates cannot. Show the frame rate with `?debug=1` and ask the owner for it on a real phone.
- House fronts are inspired by the real ones. Position, size and street are real; the face of each house is not.
- Hosting needs its own Cloudflare project from the owner's account, separate from Sawari. Never deploy over playsawari.online.
