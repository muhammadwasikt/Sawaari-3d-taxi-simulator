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
