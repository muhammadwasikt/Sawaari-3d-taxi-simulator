# Geography

Source: Overture Maps 2026-12-16.0 (roads from OpenStreetMap; buildings from Google Open Buildings, Microsoft and OpenStreetMap; ODbL 1.0), fetched by `tools/fetch-overture.py`, packed by `tools/pack-sector.py`.

**The edges of the sectors are not official.** The map has name points only. We derived each edge from the main roads around the name point; the corners stand in `data/play-areas.json`.

| Sector | Edge used in the game |
| --- | --- |
| 1 | South: Shahrah-e-Usman. East: the main road with the Green Line stations. North: the double road between sectors 1 and 5. West: the double road west of the name point. 0.79 km2 with the far side of these roads and Surjani Chowrangi |

What is real and what is not:
- Real: course of the roads, junctions, place and size of the building footprints, named roads and stops, street lamps and pylons where OpenStreetMap has them.
- Derived: road widths (by class; lanes by the room between footprints), cutting long footprints into plots, which side a house faces, strips between carriageways.
- Invented: number of floors, fronts, colours, small signs. No source has them.
- The ground is flat; no height data is used.
- Much of the middle of Sector 1 has lanes but no footprints. The game leaves these plots empty, as the data does. Google's footprints come from older aerial pictures, so houses built since are missing.
