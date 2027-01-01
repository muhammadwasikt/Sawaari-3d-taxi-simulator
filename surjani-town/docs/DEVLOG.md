# Devlog

All numbers come from this cloud container (4 processors, no graphics chip; Chromium with SwiftShader). Frame rates here say nothing about a phone: open the game with `?debug=1` on the real device to read them.

## G1: map, walking, camera, touch (Sector 1, grey blocks)

Repeat with: `npm ci && npm test && npm run build && node tools/check-screens.mjs && node tools/shots.mjs high && tools/check-sawari.sh <empty dir>`.

| Subject | Measured |
| --- | --- |
| Pack | 1,595 plots inside the edge, 4,634 with the neighbourhood; 32.6 km of road inside; 131 KB gzip, ground picture 721 KB |
| Walking | A test walks 31.7 km, every road piece lying wholly inside, with the game's own collision; no place where it sticks, feet within 15 cm of the ground |
| Edge | Every road that leaves the sector is tried at a run; none gets out |
| Houses on roads | None, tested at the middle of every road piece inside |
| Collision | Median 0.06 ms a step, 99% under 0.3 ms, 86 colliders near the player (Node, this machine) |
| Drawing | At eight places on High: 3 to 85 draw calls, at most 12 k triangles (blocks only, so this says little yet) |
| Screens | 8 sizes from 320x568 to 3840x2160, Roman Urdu and Urdu, 6 screens each: nothing cut off, overlapping or under 44 px |
| Touch | Two fingers at once: walking and turning, walking and jumping, letting go, turning the phone while playing |
| Sawari | Built with and without this folder: 247 files, all the same |

Decisions:
- **Rapier, not Havok.** Havok's wasm is smaller (664 KB against 1,169 KB gzip). Rapier brings a walking and a vehicle controller that also run in Node, so tests can walk the town without a browser. Havok's speed was not measured.
- The ground under the feet is made of boxes and small height fields. A triangle mesh of the ground was tried first: long thin triangles made the player sink 18 cm and stick; the walking test found it.

Not done or not tested in G1: no real phone; gamepad code is written but untested; Overpass could not be reached, so junctions were not compared with a second copy of OpenStreetMap (roads are OpenStreetMap's own, by way of Overture).

## G2 and G3: the look, people, vehicles, traffic (Sector 1)

Rebuild the art: `python3 tools/fetch-textures.py <cache>`, `node tools/render-signs.mjs <signs.png>`, `python3 tools/pack-textures.py <cache> <signs.png>`, `python3 tools/leaves.py public/textures/leaves.webp`, `python3 assets-src/blender/build_kit.py`, `build_vehicles.py`, and `build_people.py <folder of tools/decode-people.mjs>`.
Look at it: `node tools/shots.mjs high|medium|low [names] [hour] [grey]`, `node tools/stage.mjs people|moves|cars`, `node tools/film.mjs out.mp4`. Test: `npm test`, `node tools/check-screens.mjs`, `node tools/check-play.mjs low`.

Made: 58 kit parts (5 gates, 2 doors, 5 windows, 3 railings, 5 shop bays, 2 awnings, poles, transformer, lamp, pylon, railing, heaps, 5 trees, a bush), 19 texture layers, 12 sign boards for shops, 6 men, 5 women, 3 children, motorcycle, rickshaw, hatchback, high-roof van.

### Budgets, worst of 14 fixed places in Sector 1, shadows and people included

| | Draw calls (budget) | Triangles (budget) |
| --- | --- | --- |
| Low | 71 (120) | 153 k (200 k); 213 k at one moment of the ten-minute test, 13 k over |
| Medium | 89 (200) | 552 k at one place, **over the budget** of 450 k; 376 k at the next worst of the four worst places measured again |
| High | 172 (350) | 900 k (1 M) |

Texture memory by calculation, not measured: array 28 MB on Low, 28 + 28 MB on Medium, 112 + 28 MB on High, people about 18 MB, leaves 6 MB, ground picture 6 MB. Textures are WebP, not KTX2 yet.
Download: all files 20.5 MB, about 11.3 MB as sent with gzip; start pack budget 15 MB.

### Play

- `check-play.mjs`: 4 x 150 s of game time by a random hand on Low, 21 rides. No console error, no eye in a wall, nobody left a vehicle into a wall. Only motorcycle and van happened to be ridden there; all four kinds are entered, driven and left in `life.test.ts` (23 rides).
- Ten minutes of 20 vehicles and 40 people in Node: longest standstill 14.4 s. A vehicle stuck longer than 14 s is taken away when it is not seen or over 60 m off, so this figure is partly made by that rule. People were inside the outline of a vehicle in 2 of 6,000 looks.
- Found by tests and mended: vehicles waited for ever for somebody who stood in the lane (now they sound the horn, back up and go round); people walked through parked vehicles.

### Weak, not done or not tested

- No frame rate from a real phone. This is the most important unknown.
- Kameez and dupatta: shoulders are a little puffed, cloth does not hang freely, waistcoat edges are rough. Faces are few and repeat.
- Doors of houses and vehicles do not open; getting in is a glide of half a second.
- One cannot see into closed vehicles; their drivers are not drawn.
- Night has lit windows and shops, but lamps throw no light on the road.
- No mosque, school, hospital or park model yet; the map's places are not marked. Apartment blocks reuse the house parts.
- Spec minimum for the whole game is not reached: 12 front styles, 10 gates, 10 shop kinds, 6 canopies, and the vehicles saloon, pickup, loader, bus, minibus, handcart to push.
- Vehicles keep to a flat model of driving (no springs). Traffic knows no traffic lights or right of way, only distance.
- Shadows under people and vehicles are soft patches; they do not throw real shadows.
- Steering by touch uses the walking stick; not tried by a human hand.
- The step from one level of detail to the next was not checked for visible popping.

Pictures of this state: `g3-motorcycle.jpg`, `g3-vehicles.jpg`, `g3-people.jpg`.

## Second round for G2 and G3: real rows, light, the interface

This goes before the numbers above where they differ.

- **Houses** now come from Google Open Buildings v3 with heights (`tools/fetch-open-buildings.py`, then `python3 tools/pack-sector.py <raw> 1 --buildings <buildings.json>`): 3,509 plots inside the edge, 7,778 with the neighbourhood. Floors are height / 3.2 m. 1,063 cells were dropped or cut away in the first packing because they reached into a road; how many of those stand inside the edge was not counted. All 16 tests pass on it, among them every street walked.
- **Look:** clear morning sun is the first hour, haze begins later, deeper shade under overhangs and at the foot of walls, plaster patches on bare blocks, run marks, calmer litter, dim rooms with bars in place of black holes, grey zigzag pavers in some lanes, brown strip tiles, bellied balconies, meters, covered cars, more neem.
- Which lanes have pavers is chosen by number, not known: grade C, imagined. `data/streets/s01.json` with a profile for each street does **not** exist yet.
- **Interface:** English only. Title over the living street, main menu, pause, settings, map and credits; keys, mouse, touch and gamepad go through the menus (tested with keys and a simulated gamepad). Round minimap. The game lives at `/play/`; `/` is only a placeholder with a link.
- Not there yet: sector table map, garage, New Game and Continue (nothing is saved yet), money, stamina, jobs, staged moments, vibration, camera sway, bloom.

| Worst of 14 places | Draw calls (budget) | Triangles (budget) |
| --- | --- | --- |
| Low | 57 (120) | 161 k (200 k); 207 k at one moment of the ten-minute test, 7 k over |
| Medium | 120 (200) | 446 k (450 k) |
| High | 195 (350) | 902 k (1 M) |

`check-play.mjs low`: no fault. It now also follows the camera of the title screen; longest standstill of a vehicle 16.2 s.

Pictures: `g2-lane.jpg`, `g2-lane2.jpg`, `g2-market.jpg`, `g3-menu.jpg`, `g3-people.jpg`.

## Third round: people and vehicles, after the audit of 1abb7c3

- **People:** kameez, abaya and shawl are now cut from the figure's own shirt or jacket (clean cuts by planes, calmed and held off the skin in Blender, weights of the body kept, own colour taken out so that they can be dyed). Only what hangs free is a loft: skirt of the kameez, abaya, shalwar, hood. 11 figures on 7 bodies: 6 men, 5 women with three faces. **The children were taken out**: they were shrunk adults, and no licensed child body has been found yet; the specified minimum of 3 is open.
- **Vehicles:** the rickshaw's front wheel turns under its own mudguard. Hatchback and van have rounded edges, wheel lips, seams and gutters, windows cut through a shell with thickness, seats, dashboard, steering wheel, see-through glass and a driver one can see. The roof corner of the van is closed.
- `build_people.py` once hung inside Blender's decimation on slivers; they are now removed first (12 s for all figures).

| Worst of 14 places | Draw calls (budget) | Triangles (budget) |
| --- | --- | --- |
| Low | 64 (120) | 170 k (200 k); 221 k at one moment of the ten-minute test, 21 k over |
| Medium | 126 (200) | 434 k (450 k) |
| High | 204 (350) | 904 k (1 M) |

16 tests, `check-screens.mjs` and `check-play.mjs low` pass. In one of the four plays a vehicle stood for 28.5 s; the rule that removes stuck ones works only when they are unseen or over 60 m off.

Still weak: when somebody sits or runs, a knee can show through the kameez in small spots; the back of the shawl has a small gap on one figure (woman_abaya); beards have a hard edge; men's faces are still those of the source, with darker skin.

## Fourth round: missing houses, life in the main streets (after the second audit)

- **Missing houses found.** Not the lane width was wrong but the place of the lines: a quarter of the points along the lanes lay inside houses, because the map and the footprints come from different satellite pictures. The lines now slide into the gaps (`seat()` in `tools/pack-sector.py`). Real buildings of 25 m2 or more with confidence of 0.7 or more inside the edge that are covered by less than 30%: **425 of 2,670 before, 40 of 2,748 now (1.5%)** by our own count, which is stricter than the auditor's 367. Mean cover of a footprint 78% -> 93%. Plots inside the edge 3,602 -> 4,448. The edge went out from 30 to 36 m, because the eastern carriageway had moved onto it.
- **Life:** barrows with fruit, vegetable stands, drinks under an umbrella, crates, string beds and water drums (Blender); rows of motorcycles before shops, waiting rickshaws, cars and vans at the roadside; people with a place of their own: seller behind counter or stall, customers, men on chairs and beds. They step aside for a vehicle and come back. Greener strips, worn asphalt with sand drifts.
- **Savings:** shadows were drawn for everything around, seen or not. Now only what can throw a shadow into the picture is drawn into each map (`reaches()` in `sky.ts`): `flats` went from 1,086 k to 613 k; pictures before and after differ only in the passers-by. Cheaper motorcycle from afar.
- **Traffic:** vehicles go round what stands in the lane, turn back when there is no way past, and turn properly at a dead end. Longest standstill in ten minutes 49 s -> under 10 s.
- `node tools/near.mjs` looks at sellers and customers from near, `node tools/cost.mjs <level> <places>` says what the triangles are spent on; `check-play.mjs` names what a waiting vehicle waits for.

| Worst of 14 places | Draw calls (budget) | Triangles (budget) |
| --- | --- | --- |
| Low | 65 (120) | 161 k (200 k); 203 k at one moment of the ten-minute test, 3 k over |
| Medium | 130 (200) | 392 k (450 k) |
| High | 183 (350) | 788 k (1 M) |

Still weak: the points on people of the third round; people inside a shop do not serve, they stand and move their hands; fruit is a coarse lump from near; no real shadow under people and vehicles; street profiles with grades not begun; no real phone tested, no frame rate known.

## Fifth round: women's clothes (remark 1 of the third audit)

- Gowns now fall straight from shoulder blades and chest: a ring is never narrower than the one above. The dupatta is laid over head, shoulders and upper arms and let fall by Blender's own cloth simulation on the standing figure, gown and sleeves; then it is taken back to the pose of binding (`Stand`, `gown`, `drape` in `build_people.py`). What nobody sees (shalwar under the kameez, sleeve under the dupatta) is not made, so it cannot come through. All figures 48 s.
- Women have 13 to 15 k triangles from near (men 7 to 10 k), as before from afar. Worst of 14 places: Low 147 k, Medium 395 k, High 816 k; 206 k at one moment of the play test on Low (6 k over).
- `node tools/stage.mjs near <name>` shows one figure large from all sides and in mid step.
- Still weak: in a run a speck of the shalwar can show at the hem of the kameez; on a motorcycle and in the rickshaw the dupatta stands off stiffly; all five women cover the head in a similar way.

## G4, first part: a test link, offline play, measured quality

- **Offline:** service worker at `/play/sw.js`, scope `/play/`. 127 files, 11.9 MB over the line for everything, of which a phone on Low draws on less. Each file is kept under the hash of its content: a new version fetches only what changed, a broken download goes on, and the new version starts only when no page of the old one is open.
- `tools/check-offline.mjs` does it for real in Chromium: server stopped, game started again, menus passed, 10 m run and new squares built; new version while playing (one file fetched, running game untouched, settings kept); broken download (126 of 127 kept, then only the missing file fetched).
- **Install:** manifest, own icon, Install in the main menu with the browser's own dialog or instructions for iPhone and others. Not tried on a real device.
- **Auto quality** now measures: under 27 frames a second over four seconds makes it go one step down (fewer dots, then a level, then fewer dots), and it remembers. Tested by feeding frame times, not by a slow phone. It never goes up again by itself.
- **Frame rate** can be shown in Settings, so that the owner can report it.
- Hosting is prepared, not done: `docs/DEPLOY.md`.
- `check-screens.mjs` (with the new Install screen), 16 tests and `check-sawari.sh` (247 files the same) pass.
- Open in G4: website at `/`, screen with sizes and delete for packs, KTX2, real phone.

## Sixth round: the remarks on rounds four and five

- **Bazaar:** the stretch around the start (`bazaars` in `data/play-areas.json`, 48 m around -49,190) is now thick: every house on the main street has shops, stalls side by side on both sides, sacks of pulses, cloth on rails, tarpaulins from the walls. The place is chosen, not known. The road between is still emptier than in photo P5.
- Fruit is round from near; women wear flat sandals; stains on the road come from two sizes of noise turned against each other, so that no pattern comes back.
- People in full detail are limited (Low 2, Medium 3, High 7): where many stand, the circle of detail gets smaller. On Low only one's own vehicle is drawn in full; sight on Low 200 m instead of 220.
- Worst of 16 places: Low 197 k, Medium 426 k, High 887 k. Ten-minute test on Low: 194 k at most, for the first time inside the budget; no fault. The numbers change a little from run to run with who passes by.
- `check-lanes.py` is run like the packer: `python3 tools/check-lanes.py <raw-dir> 1 --buildings <buildings.json>`; the raw folder comes from `python3 tools/fetch-overture.py <cache>`, the buildings from `python3 tools/fetch-open-buildings.py <cache>`.

## G4, second part: the website

- `site/` writes 14 pages (home, 13 others) and a 404 into `dist/` at every build: `pages.ts` holds the text, `facts.ts` counts the numbers from the pack, `build.ts` draws. Plain HTML, complete without JavaScript; the only script starts the film, late, and not for reduced motion, data saving or slow lines. The film can be paused.
- Pictures (`tools/site-pictures.mjs`) and the 15.6 s film (`tools/film.mjs`, 2.7 MB MP4, 2.4 MB WebM) come from the running game.
- `check-site.mjs`: links, titles, descriptions, one h1, structured data can be read, five sizes from 320 to 2560 px, buttons of 44 px, no file of the game loaded. Home on a line of 1.6 Mbit/s with the processor slowed four times: largest picture after 1.1 s, layout shift 0.005, 171 KB before the film.
- The pages say what is missing: no jobs, no saving, one sector.
- Not done: consent tool and advertisements (nothing of the kind is loaded now), measuring of contrast by a tool, reading of Terms and Privacy by a lawyer, pages for later sectors, real address.

## Seventh round: the remarks on round six

- **Why the numbers differed:** crowds come from a row of chance numbers, so a place looks different as the first after loading than as the tenth. `main` alone gave 1,019 k, as the auditor found; in the middle of a series it gave 825 k. Measure the start place alone: `node tools/cost.mjs high main`. Now 819 k (Medium 364 k, Low 144 k): full detail of houses ends at 18 m instead of 26 on High, people get simpler from 22 m instead of 28.
- Buyers stand at different distances, places and angles. A third of the walkers on market roads walk in the road.
- Beards thin out towards the edge into the skin beneath and have strands. The elder has another body and face; still a changed Rocketbox head.
- Website: type is loaded so that nothing moves (layout shift 0.000 in three runs; one version pushed before had 0.251 on a phone).
- Checks on this state: 16 tests, play on Low without fault (at most 185 k), offline, screens, website, Sawari 247 files the same. Worst of 16 places: Low 168 k, Medium 424 k, High 853 k.

## G5, first part: the first job, money, saving

- **Job "While it is hot":** Rafiq's hotel near the start, three doors in the lanes, back for the pay. `src/missions/`: `jobs.ts` holds what is said and wanted, `places.ts` finds shops and doors for it in the sector as it is (never chosen by hand), `route.ts` the way through the streets, `run.ts` the course of a job. New jobs of this kind are only text.
- **Feel:** talk over the shoulder with the living street behind, kettle in the hand (it follows the bone), amber lozenge and ring, way as a line on both maps, distance and clock, voices as lines while one runs, reward with a slow camera, counted money, sound and vibration. Too late costs nothing.
- **Time:** 544 m of way, 4:40 minutes. A test body runs it in 1:49 through the real lanes with collisions; walking takes 4:19 without the talking.
- **Saving:** IndexedDB `surjani-save`, two places written in turn, every 20 s, at pause, when the page is hidden and after a job. Continue and New Game (asks before it throws away). Into a file and back in Settings; a file is taken only when every value makes sense. A job under way is not kept over a reload.
- `node tools/check-job.mjs [phone]` plays it in the browser: talk, three doors, reward, reload, Continue with the money still there, too late. The player is set down before each door there; the running is what the test above does.
- Website: menu button on small screens, Play now in view from 320 px, more substance in How to play, Sectors, Vehicles, Controls.
- Not there yet: five more story jobs, side jobs, places to find, stars, table map, Sector 2, garage, stamina, children, street profiles. Customers stand at the door from the start of the job. While driving the kettle is not shown.

## G5, second part: four jobs, each played in another way

- **Remarks on the first job:** 195 s for 674 m, a runner needs 137 s (1.4 times); a stroller is late. The first door lies in a lane. Whoever speaks after a hand-over is no longer hidden: the camera moves to the side. A job under way goes on after a reload (the kite does not: it is gone).
- `acts.ts`: every kind of job is a class of its own with one common language (goal, target, meter, use, step, keep); `run.ts` only runs them.
- **Thirty dozen** (rickshaw): Nisar rides in the back with trays of eggs. Hard braking, fast corners and knocks break them, he comments, the bar counts. No clock. Test driver with real physics: gentle 298 of 360 whole, wild sent away.
- **A bell in the lanes** (listening and stalking): Rani stands at one of three doors, not on the map. Bell with distance, side and a duller sound from behind; the same as a bar for those without sound. Running feet within 8 m scare her to another door, away from the player. Taken by the rope she follows in his footsteps. Goat made in Blender, legs move.
- **Cut loose** (chase): a kite drifts over the streets in gusts, hangs in wires for a breath, sinks; its line must be reached, a jump helps. Caught by a runner after 35 s on 307 m.
- Test: `src/missions/run.test.ts` plays all four with bodies in the real sector; `tools/check-job.mjs` plays them in the browser.
- Weak: nobody has judged how hard they are with a thumb; the goat bleats not; the kite ignores roofs; the baker is a mark on the ground, not a person.

## G5, third part: Sector 1 as a level

- **Remarks on three jobs:** the camera swings behind a vehicle when one gets in, and rises over the roof where a wall leaves no room (checked in `check-job eggs`). The reward of the kite shows the kite in the hand and Danish beside the player. `check-job` runs each job in a page of its own, all or by name.
- **Kites and cables:** the kite flies at most 4.35 m high over a wide street, on a way that is chosen so that no cable comes within 1.8 m of it (test: nearest cable 2.2 m). For that, house lines no longer cross wide roads and the low cable hangs higher. Danish says it before and after.
- **Hold the ladder:** evening, no light in the street. Switch off first, then a balance held by the walking keys or the thumb while Karim works, then the switch up: windows, shops and signs come back. The player never touches the line.
- **Keep the wedding together:** seven guests with drum and garland walk 216 m; riders come from both sides and turn back when somebody stands in the way. Guarded: 20 riders, none through. Left alone: over after 32 s.
- **Side jobs** (teal): ride to the chemist, medicine, a tyre, a shopping list. The giver stays, the doors change with every turn.
- **Ten places** from the map and the town itself (`finds.ts`), not marked before one was there. **Stars:** six story jobs, eight side jobs, ten places; panel in the pause menu.
- Evenings: warm light at the foot of houses and on lit signs.
- Test: 29 in all; bots play all six story jobs, walk to all ten places. A guard bot needs 186 s for the wedding.
- Weak: 0.6 s more for choosing places at the start on this machine, several times that on a cheap phone; no human has played; teal side jobs repeat the same words; Sector 2, table map, garage, stamina, children, street profiles are missing.

## G6, realism round, first part: a sample and three directions for the interface

Only with `/play/?sample`; the game itself is as before, except that gate frames now stand 3 cm before the wall (they were level with it and flickered in all levels). **Not carried over to the sector: the owner decides first.**

- **People** (`assets-src/blender/build_folk.py`): from the Rocketbox originals, 7,300 to 11,600 triangles, 1024 px for the head, 2048 px for the clothes, normal and roughness maps, 2.1 to 3.1 MB each. The player has the shirt of Male_Adult_15 and the head of Male_Adult_17; the elder the head of Male_Adult_05 with the embroidered cap of 15 and a waistcoat cut from the body in Blender; the woman is Female_Adult_06 with printed cloth. Recorded walking, standing and talking of the library laid on each body; ten face shapes for blinking, talking and smiling; head and eyes follow whoever is spoken to.
- **Light** (`src/world/fine.ts`): photographed sky as picture and as light, its sun replaced by the game's, its lower half by sunlit sand; physically based surfaces with the same shader text as before; a map of how much sky each place sees, at four heights, worked out from the houses of the pack; warm light thrown back in the shade; contact shade (SSAO2); shadows of 4096 dots; a film curve after AgX.
- **Surfaces:** photographed interlocking pavers and cement plaster; paint that has come off and shows the cement; grain for the near eye.
- **Two traps in Babylon 9.40:** with image processing switched off its PBR shader still applies gamma (`applyByPostProcess = true` stops that); its geometry buffer turns the normals of figures with a normal map twice, which puts a dark patch on every chest (mended in `sample.ts`).
- **Measured** at High in the software renderer of this machine: 1.1 to 1.3 million triangles with all shadow and depth passes, over the budget of 850,000 for High. Nothing measured on a real graphics chip or phone. The start is 88 KB (gzip) heavier through the PBR shaders.
- **Interface:** `assets-src/ui/ui.html` draws main menu, HUD and talk in three directions over pictures of the running sample: A truck art, B wall and paper, C film. One set of 22 own icons. Pictures: `docs/ui-a.jpg`, `ui-b.jpg`, `ui-c.jpg`. Drafts, not playable.
- Pictures from the running game: `docs/g6-*.jpg`. `node tools/sample.mjs all` makes them, `film` the film (scratch, not in the repository).
- Weak: eyes a little too light and glassy; hair of the elder is short cards; cloth moves with the bones only, not by itself; the rickshaw is the old model with new light; edges of steps and plinths are still sharp; one hour of the day only; people do not touch or hold anything yet; the owner's photos P1 to P8 are not here, so no comparison side by side with them, only with the video by eye.
- After the auditor's first look: herringbone, buttons and pocket edges on the waistcoat, rust and dust on gates and shutters (sample only), more contrast, the blank yellow card taken off every rickshaw, sources of each head, body and motion in `ASSET_INVENTORY.md`. Still open: stiff, spread hands; hair at the edge of the elder's cap; cloth and feet in motion were looked at in single frames only.

## G6, second round on the same lane (after `audits/realism-sample.md`)

Nothing carried over; only `/play/?sample`.
- **Colour and contrast:** blue sky, stronger sun, darker shade, less haze; nine houses painted by hand (`SAMPLE_PAINT` in `src/world/dress.ts`: turquoise, orange, cream, blue-grey tile, yellow).
- **Life** (`dress.ts`): four motorcycles, plants in pots, tiled ramps with small steps, tiles between the doors, fins and slabs on the fronts, gates in two metals, 17 cables across and five along the lane, rubble, crates, 230 wrappers and chips, damp along the walls, two trees.
- Eyes less glassy. Rust instead of pale clouds on gates.
- **Triangles** with all passes: 1.10 to 1.32 million at High, although the lane holds more: houses far away stay out of the depth pass for contact shade. Still over the budget.
- **Way to High and Medium, proposed, not built or measured:** three cascades to two and people casting only in the first (High); no contact shade pass, one cascade, 512 px pictures, two fine figures at a time, bodies shared with other colours (Medium); Low stays as it is.

## G6, third round: the levels, built and measured

`docs/g6-levels.jpg`: High, Medium, Low beside each other in four views. Triangles with all passes, software renderer, eight views (Low six):

| Level | Budget | Sample | What it has |
| --- | --- | --- | --- |
| High | 1,000,000 | 901,000 to 1,095,000 | three fine figures, two cascades of 3072, contact shade within 9 m |
| Medium | 450,000 | 349,000 to 406,000 | same light and surfaces, two fine figures, no contact shade, two cascades of 2048 |
| Low | 200,000 | 106,000 to 136,000 | the light picture as in the game, with the colours and things of the lane |

- **The look can be carried to Medium** as far as triangles go. Frame rates are **not** known: no real graphics chip here. High is up to 10 % over. Fronts beyond 5 m are flat on Medium (gates without ribs); finer ones cost 600,000 to 750,000, so the middle form of gates and windows needs a better model.
- **A fault of the whole game mended:** the light forms of all people had holes in their clothes (`lighter()` in `build_people.py` cut bodies open along the seams of the picture and threw away triangles across them). Seen most on Low, on the weakest phones. Now closed, 2,400 and 615 triangles instead of 2,050 and 477.
- Fingers at ease; short hair under the edge of the elder's cap; heaps of broken blocks and bricks instead of a brown cloth; chips irregular; shade less brown.
- Children, more bodies and carrying over wait for the owner.

## G6, fourth round: fronts that stay fronts on every phone

- `tools/pack-fronts.py` draws every gate, door, window and vent of the kit straight from the front into one picture (`textures/22.webp`, 71 KB, with slope 29 KB): relief with its shade, grilles, panes, a dark room with a curtain. The middle form of every house uses it, in the whole game and at every level, one rectangle each. Tint by the house through the alpha channel.
- Light forms of people once more: no face smeared over the back of the head, caps stay caps. Small brown patches in the hair remain from close behind at Low.
- Sample, eight views, all passes: **High 793,000 to 933,000** (1 M), **Medium 321,000 to 399,000** (450 k), **Low 107,000 to 131,000** (200 k). High shows real relief within 8 m instead of 18, lighter motorcycles from 7 m.
- Normal game: Low 95,000 to 150,000, Medium 247,000 to 388,000, High 692,000 to 830,000 at the places measured.
- Frame rates still unknown. `docs/g6-film.mp4` was drawn before this round; at High it differs only in distant gates and windows.

## After the audit of the level (G5-level.md)

- Remark 3: while one guards the wedding, the camera stands 0.95 m higher and 1.6 m further back.
- Remark 4: each of the four side jobs has three more ways of being asked for, taken and thanked; they follow each other and come round again (test).
- Remarks 1 and 2 (light in the evening, a bigger wedding) touch the look and wait for the owner's decision. Remark 5: side jobs run right on phone size in `check-job phone side`; places and the stars panel on a phone were not looked at again.
