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

Pictures of this state: `g3-shops.jpg`, `g3-motorcycle.jpg`, `g3-vehicles.jpg`, `g3-people.jpg`.
