# Geography

Source: Overture Maps 2026-12-16.0 (roads, lamps, pylons and stops from OpenStreetMap; ODbL 1.0), fetched by `tools/fetch-overture.py`. Buildings and heights: Google Open Buildings v3 and 2.5D Temporal 2023 (CC BY 4.0), fetched by `tools/fetch-open-buildings.py`. Packed by `tools/pack-sector.py`.

**The edges of the sectors are not official.** The map has name points only. We derived each edge from the main roads around the name point; the corners stand in `data/play-areas.json`.

| Sector | Edge used in the game |
| --- | --- |
| 1 | South: Shahrah-e-Usman. East: the main road with the Green Line stations. North: the double road between sectors 1 and 5. West: the double road west of the name point. 0.79 km2 with the far side of these roads and Surjani Chowrangi |

What is real and what is not:
- Real: course of the roads, junctions, place and size of the building footprints, named roads and stops, street lamps and pylons where OpenStreetMap has them.
- Derived: road widths (by class; lanes by the room between footprints), cutting long footprints into plots, which side a house faces, strips between carriageways.
- Estimated: number of floors, from Google's height model (about 4 m grid; right for a skyline, not for a single house).
- Invented: which lanes have pavers, fronts, colours, small signs. No source has them.
- The ground is flat; no height data is used.
