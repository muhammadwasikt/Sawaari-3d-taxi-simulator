# Geography

Source: Overture Maps 2026-12-16.0 (roads, lamps, pylons and stops from OpenStreetMap; ODbL 1.0), fetched by `tools/fetch-overture.py`. Buildings and heights: Google Open Buildings v3 and 2.5D Temporal 2023 (CC BY 4.0), fetched by `tools/fetch-open-buildings.py`. Packed by `tools/pack-sector.py`.

**The edges of the sectors are not official.** The map has name points only. We derived each edge from the main roads around the name point; the corners stand in `data/play-areas.json`.

| Sector | Edge used in the game |
| --- | --- |
| 1 | South: Shahrah-e-Usman. East: the main road with the Green Line stations. North: the double road between sectors 1 and 5. West: the double road west of the name point. 0.81 km2 with the far side of these roads and Surjani Chowrangi |

What is real and what is not:
- Real: course of the roads, junctions, place and size of the building footprints, named roads and stops, street lamps and pylons where OpenStreetMap has them.
- Moved: the road lines. OpenStreetMap's lines and Google's footprints were drawn over different satellite pictures and disagree by 1 to 6 m, differently in each quarter. `seat()` in `tools/pack-sector.py` slides the lines into the gaps between the houses (3.2 m in the median, 8.6 m at 95%); junctions stay junctions. The houses were not moved. `tools/check-lanes.py`: 669 junctions with the same number of arms before and after, no two lanes closer than 3.2 m to each other, road ends moved 3.5 m (median), 8.8 m (95%), 10.9 m at most. The auditor finds 56 of 418 OpenStreetMap junctions more than 3 m from the game's roads, for this reason.
- Imagined: stalls, parked vehicles, sellers and customers; placed by rule before shops and along the bigger roads.
- Derived: road widths (by class; lanes by the room between footprints), cutting long footprints into plots, which side a house faces, strips between carriageways.
- Estimated: number of floors, from Google's height model (about 4 m grid; right for a skyline, not for a single house).
- Invented: which lanes have pavers, fronts, colours, small signs. No source has them.
- The ground is flat; no height data is used.
