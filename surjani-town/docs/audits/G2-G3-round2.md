# Audit of G2 and G3, second round

Commit 9f53d3e, audited 2026-12-31. **G2: passed, with remarks. G3: back to work, because of the people.**

## Confirmed
- Clean install, build, 16 tests; nothing outside the folder changed; the specification is merged.
- Triangles at the places looked at: High 647 k to 899 k (1 M), Medium 274 k and 321 k (450 k); 81 to 153 draws.
- Houses against Google's data, all 2,671 real buildings in Sector 1 with confidence of 0.7 or more and at least 25 m2: floors equal in 97%, within one in 99.7%. No house reaches into a road by more than 0.3 m.
- Title, menu, play and pause opened with the keyboard alone, English only, no console error.
- Lanes with pavers, plinths, ramps, gates, tile fronts, transformer and cables under a clear sun are recognised as Surjani beside the owner's photos.

## Remarks on G2 (before G5)
1. **14% of the real buildings are missing** (367 of 2,671; median 93 m2). 363 of them stand within 4 m of a road's edge, so the assumed road width or the clipping throws them out. Narrow the lane or trim the house instead of dropping it. In a random sample of 200, 163 were there within 3 m.
2. Main streets are still bare in the middle: strip with grass, parked vehicles, stalls, more people by the shops.
3. Street profiles with grades are not begun.
4. High is at 90% of its triangle budget in `laneC`; adding life will need savings first.

## G3, open
1. **Local dress is unchanged** and still wrong: see point 3 of the first audit. The builder had not yet seen that audit.
2. Rickshaw wheel, van roof corner, hatchback shape, drivers in closed vehicles.

## Not checked in this round
Sawari comparison and screen sizes (builder's result), night, popping, foot sliding, real phone.
