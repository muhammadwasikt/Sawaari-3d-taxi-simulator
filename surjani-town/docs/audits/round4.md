# Audit of the fourth round: missing houses, life in the main streets

Commit 996ea03, audited 2026-12-31. **Passed, with remarks.** Remark 2 of G3-round3 is closed.

## Confirmed
- Clean install, build, 16 tests; nothing outside the folder changed; ten minutes of random play on Low: 21 rides, no fault, longest standstill 3.7 s.
- Houses: of 200 random real buildings 199 stand within 3 m (163 before). Of all 2,748 only 5 are missing (367 before). Floors within one in 99.7%.
- Triangles went down while life was added: High 586 k to 704 k at five places, Medium 278 k and 324 k.
- Stalls, barrows, parked rows, sellers and customers: the bazaar is now recognised as one.

## Remarks
1. **Streets were moved.** 56 of 418 OpenStreetMap junctions inside the edge now lie more than 3 m from the nearest road of the game (median 1.1 m, worst 10.5 m); in G1 all were within 1.5 m. The reason given, that map and footprints come from different pictures, is sound, and houses against roads matter more than either alone. Write it into GEOGRAPHY.md with these numbers, and show that no lane slid into the gap of its neighbour and no junction was lost. The 3 m rule of the checklist then counts for houses.
2. Low reached 205 k triangles at one moment (budget 200 k).
3. Women's clothes are still open (being worked on).
4. The owner's market photo is far more crowded: stalls on both sides, tarpaulins from wall to wall, people in the road. Make at least one stretch of Sector 1 that dense on Medium and above.
5. Shade under trees falls in one repeated pattern of blots on the road.
