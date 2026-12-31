# Every street with its own real view

Owner's decision on 2026-12-31: each street, lane, house row, ground, market and its people should look like that very place.

## What is possible, said honestly

Sector 1 alone has 642 road pieces inside its edge (357 longer than 30 m), and the whole town several thousand. The map gives the place, course and houses of each street, but not its look: of 5,488 road ways in the map area only 330 say what they are paved with. So:

| Grade | Basis | What may be said |
| --- | --- | --- |
| A | Photo or film with a known position in this street | "modelled after this street" |
| B | Photo or film of the same sector, position unknown | "in the manner of this sector" |
| C | Nothing but the map and its neighbours | "imagined" |

Every street has a grade in the data. Grade C is never called real. More photos turn C and B into A; the build must make that cheap: change one entry, pack again, done.

## Street profiles

`data/streets/sNN.json`, one entry per street (OSM way id, or a group of them):

- grade, source ids, date
- ground: paver grey, bare compact earth, concrete, worn asphalt under sand, broken asphalt; wet patches, litter, rubble (0 to 3 each)
- width between the fronts; ramps and steps into the lane; plinth height
- for each side: floors, share of finished and bare-block houses, front styles, colours, gate kinds, overhang
- cables, poles, transformer, trees by kind and place, planters
- use: quiet lane, through street, shops, market; which shops
- life by hour: walkers, children playing, parked motorcycles, covered cars, stalls, animals
- single things worth recognising, with position

Missing values are filled from the block, then the sector, by a seed: the same street always looks the same, and neighbouring streets differ. Two streets with an identical profile in one sector are a fault.

## Where the houses come from: Google's own open data

The owner asked for data from the Google Maps satellite view. Tracing or extracting from Google Maps imagery is against its terms, and from above it shows roofs, not fronts. But Google publishes what it has read from satellite pictures as open data (CC BY 4.0 or ODbL 1.0, to be named in the credits). `tools/fetch-open-buildings.py` gets it in about 40 seconds. Run on 2026-12-31:

| | Overture (used in G1) | Google Open Buildings v3 |
| --- | --- | --- |
| Footprints in the map square | 86,255 | **176,035** |
| Inside the edge of Sector 1 | 712 | **3,065** (2,801 with confidence of 0.7 or more) |
| Height | none | 160,394 have one, from Open Buildings 2.5D Temporal, year 2023 |

Drawn over the roads, the rows of Sector 1 fill the lane grid and leave the open grounds open. So the empty lanes of G1 were a gap in Overture's copy.

1. Replace the building source by this one in every sector. Keep OpenStreetMap's buildings where they carry a name or use. Do not invent rows; the earlier advice to fill lanes is withdrawn.
2. Confidence under 0.7: keep only when it touches a row or stands clear of roads; drop slivers under 12 m2.
3. Floors = height / 3.2 m, rounded, at least 1. In and around Sector 1 that gives 1 floor for 511, 2 for 2,313, 3 for 588 and 4 to 7 for 98 buildings, which fits the photos. The heights are estimates by a model on a grid of about 4 m: right for a street's skyline, not for a single house. No height or under 2 m: take the median of the neighbours.
4. Footprints often join several houses or cut one: split long ones into plots as before, but keep the true outline of the row and its real gaps.
5. The same raster in earlier years (2016 on) shows which houses are new: use it for the choice between weathered and freshly built fronts. Optional.
6. Trees, ground and fronts are not in this data. They come from the photos and the street profile.

## The owner's eight photos

They stay out of git: faces, children, number plates, other people's work and a property site's watermark. The owner is asked to attach them to the builder's session. Look, learn, model; never copy into a texture.

| Id | Where | What to take from it |
| --- | --- | --- |
| P1 | Air view of a main market road with the raised bus line to the right; sector not named | Dense low white and grey roofs to the horizon, 1 to 2 floors on one side; 4 to 6 floor apartment blocks and open plots toward the bus line. Long straight road with a middle strip. Blue tarpaulins at the corner market. Few trees. This is the skyline to match |
| P2 | Finished lane, sector unknown | About 5 m between ramps. Every house: grey tiled ramp with steps cut in at its side. Pale blue striped metal gates with gold handles; brown panel gates; split-stone and brick-strip cladding; balconies with projecting concrete fins, blue and orange accents; round-cornered overhangs; planter with bougainvillea; neem at the end. Bare earth, damp at the edges |
| P3 | Wide lane, sector unknown | **Grey zigzag interlocking pavers**, slightly sunken, sand in the joints. Dark blue-grey brick-pattern tile front beside pink plaster with maroon bands; orange-red three-floor house with arches; heavy cables crossing at several heights; parked 70 cc motorcycles; broken tile heap |
| P4 | Older lane, sector unknown | Wide bare earth with water stains. Yellowed plaster with run marks, concrete jali balcony rails, red and cream gates with diamond pattern, open drain pipes, dish antenna, women in black abaya |
| P5 | Market, sector unknown (the picture itself asks which) | Crowded: carts with pulses and sweets on both sides, tarpaulins, tangled cables, 3 to 4 unfinished floors above shops, motorcycles parked in rows, people walking in the road, a white hatchback pushing through at walking pace |
| P6 | Narrow lane, sector unknown | One side raw concrete block two floors high, uneven, with old plaster patches; other side brown strip tile and a round overhang with vertical ribs. Earth with ruts and paper litter; blue rickshaw with yellow trim; hard sun edge along the lane |
| P7 | Titled "Surjani Town L1": Sector 1 | Big neem trees making a roof over the street, a coconut palm, cars under grey covers, motorcycles in a row, three floors with curved balconies and vertical grilles, evening light. Grade B for Sector 1, and the best key picture for it |
| P8 | GPS on the picture: 25.032941, 67.065781, Sector 7A, 3 March 2025 | **Grade A.** It lies 1.0 m from OSM way 714662349. Lane about 4 m wide with new grey pavers laid from wall to wall, no kerb; maroon gates with stud rows, plaster in white, pink and cream with dirty feet, electricity meters on the walls beside the gates, blue paint marks, children playing, men standing at the end |

New for the Blender kit: interlocking pavers, tiled ramp with steps, meter boxes on walls, car under a cover, curved ribbed balcony, concrete fins, jali rails, neem as a street roof, coconut palm, blue rickshaw.

## Getting more

1. Photos and films of the owner, best with the position on: list for Sector 1 in `PHOTO_LIST.md`.
2. Mapillary, once the owner has made a free access token; its pictures are CC BY-SA, for looking at with credit.
3. For each sector, search again before building it. Films of walks and drives by local people may be watched, not copied.
