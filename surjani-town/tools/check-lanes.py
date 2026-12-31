#!/usr/bin/env python3
"""Did seating the road lines lose a junction, or push a lane into its neighbour's gap?
python3 tools/check-lanes.py <raw-dir> 1 --buildings <buildings.json>"""
import importlib.util
import math
import sys
from pathlib import Path

spec = importlib.util.spec_from_file_location("pack", Path(__file__).with_name("pack-sector.py"))
pack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pack)


def look(roads):
    ends = {}
    for i, r in enumerate(roads):
        for c in (r["line"].coords[0], r["line"].coords[-1]):
            ends.setdefault((round(c[0], 1), round(c[1], 1)), []).append(i)
    joints = sorted(len(v) for v in ends.values() if len(v) > 2)
    tree = pack.STRtree([r["line"] for r in roads])
    close = set()
    for i, r in enumerate(roads):
        n = max(1, int(r["line"].length / 6))
        mine = {j for c in (r["line"].coords[0], r["line"].coords[-1]) for j in ends[(round(c[0], 1), round(c[1], 1))]}
        near = {}
        for k in range(n):
            p = r["line"].interpolate((k + 0.5) / n, normalized=True)
            for j in tree.query(p.buffer(3.2), predicate="intersects"):
                if j != i and j not in mine:
                    near[j] = near.get(j, 0) + 1
        close |= {tuple(sorted((i, int(j)))) for j, c in near.items() if c / n > 0.5 and r["line"].length > 15}
    return joints, close


def spy(roads, prints, bounds, seat=pack.seat):
    before, a = look(roads), [r["line"] for r in roads]
    seat(roads, prints, bounds)
    after = look(roads)
    print(f"junctions of three and more: {len(before[0])} before, {len(after[0])} after; the same arms: {before[0] == after[0]}")
    print(f"pairs that run within 3.2 m of each other: {len(before[1])} before, {len(after[1])} after, new: {len(after[1] - before[1])}")
    for i, j in sorted(after[1] - before[1]):
        m = roads[i]["line"].interpolate(0.5, normalized=True)
        print(f"  {roads[i]['class']} and {roads[j]['class']} at {m.x:.0f},{m.y:.0f}, {roads[i]['line'].length:.0f} m")
    far = [math.dist(x.coords[e], r["line"].coords[e]) for x, r in zip(a, roads) for e in (0, -1)]
    print("ends moved by (50, 95, 100 %):", [round(float(v), 1) for v in pack.np.percentile(far, [50, 95, 100])])
    sys.exit(0)


pack.seat = spy
pack.main()
