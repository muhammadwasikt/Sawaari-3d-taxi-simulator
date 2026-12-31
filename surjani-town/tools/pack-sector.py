#!/usr/bin/env python3
"""Turn the raw Overture files into the pack of one sector.

Usage: python3 tools/pack-sector.py <raw-dir> <sector-number> --buildings <buildings.json of fetch-open-buildings.py> [--picture out.png]
Needs: pip install shapely numpy pillow scipy

Writes public/packs/sNN.json (roads, plots, walls, barriers, ground) and
public/packs/sNN-ground.png (R distance to road, G distance to green strip,
B distance to the next wall, all in metres around 128; alpha 128 where
the lane is laid with pavers).
"""
import json
import math
import sys
import zlib
from pathlib import Path

import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.sparse import coo_matrix, identity
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree
from shapely import affinity
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
RING = 150      # metres of the neighbourhood that are drawn but cannot be entered
SDF_SCALE = 20  # grey steps per metre in the ground picture
CARRIAGE = {"trunk": 10.5, "primary": 10.0, "secondary": 8.0, "tertiary": 7.0, "unclassified": 6.0, "service": 4.0}
RANK = {"trunk": 4, "primary": 4, "secondary": 3, "tertiary": 2, "unclassified": 1, "residential": 1, "service": 0, "track": 0}


def projector(lat0, lon0):
    a = math.radians(lat0)
    ky = 111132.92 - 559.82 * math.cos(2 * a) + 1.175 * math.cos(4 * a)
    kx = 111412.84 * math.cos(a) - 93.5 * math.cos(3 * a) + 0.118 * math.cos(5 * a)
    return lambda c: ((c[0] - lon0) * kx, (c[1] - lat0) * ky)


def rnd(seed, k=0):
    return zlib.crc32(f"{seed}:{k}".encode()) / 2**32


def lines_of(raw, xy, area):
    """Road pieces, cut where other roads join."""
    out = []
    for s in raw:
        if s["subtype"] != "road" or s["class"] in ("footway", "path", "steps", "pedestrian", "track"):
            continue
        ln = LineString([xy(c) for c in s["geometry"]["coordinates"]])
        if not ln.intersects(area):
            continue
        oneway = any(r.get("access_type") == "denied" and (r.get("when") or {}).get("heading") == "backward"
                     for r in s.get("access_restrictions") or [])
        cuts = sorted({c["at"] for c in s["connectors"]} | {0.0, 1.0})
        # Overture measures "at" along the geodesic; on this size the plane agrees
        for a, b in zip(cuts, cuts[1:]):
            part = shapely.ops.substring(ln, a, b, normalized=True)
            if part.length < 0.3 or part.geom_type != "LineString":
                continue
            out.append({"line": part, "class": s["class"], "oneway": oneway,
                        "name": (s.get("names") or {}).get("primary"), "id": s["id"]})
    return out


def seat(roads, prints, bounds):
    """Lay the road lines into the gaps between the houses.

    The lines were drawn over another satellite picture than the one the footprints come from; the two
    disagree by 1 to 6 m, differently in each quarter, and a quarter of the lanes ran through houses.
    First a shift for each quarter, then every bend of a line slides to the middle of its gap,
    held by its neighbours. Junctions stay junctions.
    """
    x0, y0, x1, y1 = [math.floor(v) - 40 if k < 2 else math.ceil(v) + 40 for k, v in enumerate(bounds)]
    up = 2
    im = Image.new("L", ((x1 - x0) * up, (y1 - y0) * up), 0)
    dr = ImageDraw.Draw(im)
    for _, p, _ in prints:
        dr.polygon([((x - x0) * up, (y - y0) * up) for x, y in p.exterior.coords], fill=1)
    a = np.asarray(im, bool)
    free = np.clip((distance_transform_edt(~a) - distance_transform_edt(a)) / up, -5, 9)   # metres to the next house, minus inside

    at, index, nets = [], {}, []
    for r in roads:
        ln = r["line"]
        cap = CARRIAGE.get(r["class"], 5.6) / 2 + 0.9
        n = max(1, round(ln.length / 7))
        marks = sorted({ln.project(Point(c)) for c in ln.coords[1:-1]} | {ln.length * i / n for i in range(n + 1)})
        row = []
        for m in marks:
            p = ln.interpolate(m)
            k = (round(p.x, 1), round(p.y, 1)) if m in (marks[0], marks[-1]) else (id(r), m)
            if k not in index:
                index[k] = len(at)
                at.append((p.x, p.y, cap))
            row.append(index[k])
        nets.append([k for k, before in zip(row, [None, *row]) if k != before])
    at = np.array(at)
    pos, cap = at[:, :2], at[:, 2]

    def look(field, q, order=1):
        return map_coordinates(field, [(q[:, 1] - y0) * up, (q[:, 0] - x0) * up], order=order, mode="nearest")

    # quarters
    step, reach = 60, np.arange(-8, 8.1, 0.5)
    gx, gy = int((x1 - x0) / step) + 1, int((y1 - y0) / step) + 1
    cell = (((pos[:, 0] - x0) // step).clip(0, gx - 1) + gx * ((pos[:, 1] - y0) // step).clip(0, gy - 1)).astype(int)
    score = np.zeros((gy, gx, len(reach), len(reach)))
    for i, dx in enumerate(reach):
        for j, dy in enumerate(reach):
            got = np.minimum(look(free, pos + [dx, dy], 0), cap) - 0.012 * (dx * dx + dy * dy)
            score[:, :, i, j] = np.bincount(cell, got, gx * gy).reshape(gy, gx)
    score = gaussian_filter(score, (1.3, 1.3, 0.6, 0.6))
    best = score.reshape(gy, gx, -1).argmax(2)
    shift = [gaussian_filter(reach[b], 0.8) for b in (best // len(reach), best % len(reach))]
    where = [(pos[:, 1] - y0) / step - 0.5, (pos[:, 0] - x0) / step - 0.5]
    move = np.column_stack([map_coordinates(f, where, order=1, mode="nearest") for f in shift])

    # single bends
    i, j = np.array([(a, b) for row in nets for a, b in zip(row, row[1:])]).T
    n = len(pos)
    w = 1 / np.maximum(np.hypot(*(pos[i] - pos[j]).T), 1.5) * 7
    lap = coo_matrix((np.r_[-w, -w, w, w], (np.r_[i, j, i, j], np.r_[j, i, i, j])), shape=(n, n)).tocsc()
    for blur, hold, rounds in ((3, 6, 60), (1.5, 2.5, 80), (1, 1.2, 80)):
        soft = gaussian_filter(free, blur)
        sy, sx = np.gradient(soft, 1 / up)
        solve = splu((identity(n) + 0.25 * hold * lap).tocsc()).solve
        for _ in range(rounds):
            q = pos + move
            need = (look(soft, q) < cap)[:, None]
            move = solve(move + 0.25 * need * np.column_stack([look(sx, q), look(sy, q)]))
    before, after = look(free, pos), look(free, pos + move)
    print(f"lines seated: inside a house {np.mean(before < 0):.1%} -> {np.mean(after < 0):.1%}, "
          f"moved {np.median(np.hypot(*move.T)):.1f} m (median), {np.percentile(np.hypot(*move.T), 95):.1f} m (95%)")
    new = pos + move
    for r, row in zip(roads, nets):
        r["line"] = LineString(new[row] if len(row) > 1 else np.array(r["line"].coords))


class Grid:
    """Rectangles by place, for quick overlap tests while the list grows."""

    def __init__(self, size=30):
        self.size, self.cells, self.items = size, {}, []

    def keys(self, g):
        x0, y0, x1, y1 = g.bounds
        s = self.size
        return [(i, j) for i in range(int(x0 // s), int(x1 // s) + 1) for j in range(int(y0 // s), int(y1 // s) + 1)]

    def add(self, g):
        self.items.append(g)
        for k in self.keys(g):
            self.cells.setdefault(k, []).append(len(self.items) - 1)

    def near(self, g):
        return [self.items[i] for i in {i for k in self.keys(g) for i in self.cells.get(k, [])}]


def rect(cx, cy, w, d, a):
    """w along the direction a, d across it."""
    r = box(-w / 2, -d / 2, w / 2, d / 2)
    return affinity.translate(affinity.rotate(r, a, origin=(0, 0), use_radians=True), cx, cy)


def trim(r, obstacles, least=0.62):
    """Shave a rectangle until it is free; None when too little is left. r = [cx, cy, w, d, a]"""
    cx, cy, w, d, a = r
    w0, d0 = w, d
    ca, sa = math.cos(a), math.sin(a)
    for _ in range(40):
        g = rect(cx, cy, w, d, a)
        hit = [o for o in obstacles if o.intersects(g) and o.intersection(g).area > 0.05]
        if not hit:
            return [cx, cy, w, d, a]
        over = lambda t: sum(o.intersection(rect(*t)).area for o in hit)
        step = 0.4
        tries = [
            (cx - ca * step / 2, cy - sa * step / 2, w - step, d, a), (cx + ca * step / 2, cy + sa * step / 2, w - step, d, a),
            (cx + sa * step / 2, cy - ca * step / 2, w, d - step, a), (cx - sa * step / 2, cy + ca * step / 2, w, d - step, a)]
        cx, cy, w, d, a = min(tries, key=over)
        if w < max(3.4, w0 * least) or d < max(3.4, d0 * least):
            return None
    return None


def main():
    raw, number = Path(sys.argv[1]), int(sys.argv[2])
    cfg = json.loads((ROOT / "data/play-areas.json").read_text())[str(number)]
    lat0, lon0 = cfg["origin"]
    xy = projector(lat0, lon0)
    corner = [xy((lon, lat)) for lat, lon in cfg["corners"]]
    play = Polygon(corner).buffer(cfg.get("outward", 26), join_style="mitre")
    for lat, lon, r in cfg.get("circles", []):
        play = play.union(Point(xy((lon, lat))).buffer(r))
    area = play.buffer(RING, join_style="mitre").envelope
    x0, y0, x1, y1 = [round(v) for v in area.bounds]
    load = lambda kind: json.loads((raw / f"surjani-{kind}.json").read_text())

    # ---- roads
    roads = lines_of(load("segment"), xy, area)
    prints = []
    rows = json.loads(Path(sys.argv[sys.argv.index("--buildings") + 1]).read_text())
    weak = []
    for ring, _, sure, high in rows:
        x, y = xy(ring[0])
        if not (x0 - 60 < x < x1 + 60 and y0 - 60 < y < y1 + 60):
            continue
        p = Polygon([xy(c) for c in ring]).buffer(0)
        if p.area < 12 or not p.intersects(area) or p.geom_type != "Polygon":
            continue
        # The number of a house is its place, so that it stays the same house in every packing
        one = (f"{ring[0][0]:.6f},{ring[0][1]:.6f}", p, high)
        (prints if sure >= 0.7 else weak).append(one)
    # Doubtful ones only where they touch a row
    sure_ones = STRtree([p for _, p, _ in prints])
    prints += [o for o in weak if len(sure_ones.query(o[1], predicate="dwithin", distance=1.0))]
    # No height, or less than a room's: as high as the neighbours
    at = np.array([[p.centroid.x, p.centroid.y] for _, p, _ in prints])
    high = np.array([h for _, _, h in prints])
    good = np.flatnonzero(high >= 2)
    near = cKDTree(at[good])
    prints = [(i, p, h if h >= 2 else float(np.median(high[good][near.query(at[k], 6)[1]]))) for k, (i, p, h) in enumerate(prints)]
    seat(roads, prints, (x0 - 60, y0 - 60, x1 + 60, y1 + 60))
    tree = STRtree([p for _, p, _ in prints])
    for r in roads:
        if r["class"] in CARRIAGE:
            r["width"] = CARRIAGE[r["class"]] if r["oneway"] or r["class"] in ("service", "unclassified", "tertiary") else CARRIAGE[r["class"]] * 1.5
            continue
        n = max(3, int(r["line"].length / 4))
        gaps = []
        for i in range(n):
            p = r["line"].interpolate((i + 0.5) / n, normalized=True)
            gaps.append(p.distance(prints[tree.nearest(p)][1]))
        r["width"] = round(min(6.4, max(3.2, 2 * float(np.percentile(gaps, 22)) - 0.8)), 1)
    surface = unary_union([r["line"].buffer(r["width"] / 2) for r in roads])

    # Strips between two one-way roads of the same kind
    pairs = [r["line"].buffer(r["width"] / 2 + 9) for r in roads if r["oneway"] and RANK[r["class"]] >= 2]
    solid = unary_union([r["line"].buffer(r["width"] / 2) for r in roads if r["oneway"] and RANK[r["class"]] >= 2])
    closed = unary_union(pairs).buffer(-9.05) if pairs else Polygon()
    strips = []
    gap = closed.difference(surface.buffer(0.3)).buffer(-0.7).buffer(0.7)
    main_axis = unary_union([r["line"] for r in roads if RANK[r["class"]] >= 4])
    for g in getattr(gap, "geoms", [gap]):
        if g.geom_type != "Polygon" or g.area < 25:
            continue
        core = g.buffer(-0.9)
        width = 2 * g.area / max(g.length, 1)
        if width < 1.0 or width > 45:
            continue
        g = g.simplify(0.15)
        strips.append({"poly": g, "main": g.distance(main_axis) < 3, "width": width, "sunk": not core.is_empty and width > 2.2})
    strip_u = unary_union([s["poly"] for s in strips]) if strips else Polygon()

    # ---- plots
    road_tree = STRtree([r["line"] for r in roads])
    road_list = [r["line"].buffer(r["width"] / 2 + 0.3) for r in roads]
    road_grid = Grid()
    for g in road_list:
        road_grid.add(g)
    for s in strips:
        road_grid.add(s["poly"])
    taken, plots = Grid(), []
    dropped = {"road": 0, "overlap": 0}
    prints.sort(key=lambda t: -t[1].area)
    for bid, p, high in prints:
        mr = p.minimum_rotated_rectangle
        c = list(mr.exterior.coords)
        e = max(((c[i], c[i + 1]) for i in range(4)), key=lambda e: math.dist(*e))
        ang = math.atan2(e[1][1] - e[0][1], e[1][0] - e[0][0])
        near = roads[road_tree.nearest(p.centroid)]
        at = near["line"].project(p.centroid)
        q0, q1 = near["line"].interpolate(max(0, at - 3)), near["line"].interpolate(at + 3)
        street = math.atan2(q1.y - q0.y, q1.x - q0.x)
        turn = (street - ang + math.pi / 4) % (math.pi / 2) - math.pi / 4   # house angle nearest to the street's
        ang = street if abs(turn) < math.radians(14) else ang
        k = round((street - ang) / (math.pi / 2))
        ang += k * math.pi / 2                                             # w runs along the street
        loc = affinity.rotate(p, -ang, origin=(0, 0), use_radians=True)
        lx0, ly0, lx1, ly1 = loc.bounds
        W, D = lx1 - lx0, ly1 - ly0
        fill = p.area / (W * D)
        big = p.area > 420 and min(W, D) > 13 and fill > 0.7 and W < 60 and D < 60 and (RANK[near["class"]] >= 2 or rnd(bid) < 0.25)
        plot_w = 5.6 + 3.2 * rnd(bid, 1)
        nw = 1 if big or W < 10.5 else max(1, round(W / plot_w))
        nd = 1 if big or D < 17.5 else max(1, round(D / (10 + 3.5 * rnd(bid, 2))))
        if big and W > 34:
            nw = round(W / 24)
        cw, cd = W / nw, D / nd
        for i in range(nw):
            for j in range(nd):
                cell = box(lx0 + i * cw, ly0 + j * cd, lx0 + (i + 1) * cw, ly0 + (j + 1) * cd)
                part = cell.intersection(loc)
                if part.area < 0.5 * cell.area and nw * nd > 1:
                    continue
                m = Point(cell.centroid)
                ww, dd = cw, cd
                if nw * nd == 1 and fill < 0.8:      # a leaning footprint: keep its area
                    ww, dd = W * math.sqrt(fill), D * math.sqrt(fill)
                m = affinity.rotate(m, ang, origin=(0, 0), use_radians=True)
                r = [m.x, m.y, ww, dd, ang]
                g = rect(*r)
                r = trim(r, road_grid.near(g))
                if r is None:
                    dropped["road"] += 1
                    continue
                r = trim(r, taken.near(rect(*r)))
                if r is None or r[2] * r[3] < 12:
                    dropped["overlap"] += 1
                    continue
                g = rect(*r)
                taken.add(g.buffer(-0.02))
                plots.append({"r": r, "g": g, "id": f"{bid}.{i}.{j}", "big": big, "floors": max(1, min(7, round(high / 3.2)))})

    # ---- which side looks at the street
    ptree = STRtree([q["g"] for q in plots])
    for n, q in enumerate(plots):
        cx, cy, w, d, a = q["r"]
        best = None
        for side in range(4):
            sa = a - math.pi / 2 + side * math.pi / 2       # side 0 looks across the street direction, downwards
            half = (d if side % 2 == 0 else w) / 2
            ray = LineString([(cx + math.cos(sa) * (half + 0.05), cy + math.sin(sa) * (half + 0.05)),
                              (cx + math.cos(sa) * (half + 28), cy + math.sin(sa) * (half + 28))])
            hits = [plots[k]["g"].intersection(ray) for k in ptree.query(ray) if k != n]
            wall = min((Point(ray.coords[0]).distance(h) for h in hits if not h.is_empty), default=99)
            for k in road_tree.query(ray):
                x = roads[k]["line"].intersection(ray)
                if x.is_empty:
                    continue
                t = Point(ray.coords[0]).distance(x) - roads[k]["width"] / 2
                if t > wall:
                    continue
                score = t - 2.5 * RANK[roads[k]["class"]]
                if best is None or score < best[0]:
                    best = (score, side, k, max(0.0, t))
        if best is None:
            near = roads[road_tree.nearest(q["g"].centroid)]
            t = near["line"].interpolate(near["line"].project(q["g"].centroid))
            v = math.atan2(t.y - cy, t.x - cx) - (a - math.pi / 2)
            best = (0, round(v / (math.pi / 2)) % 4, road_tree.nearest(q["g"].centroid), 6.0)
        _, side, k, apron = best
        # From here on: w is the street front, "face" the angle in which the front looks
        q["face"] = (a - math.pi / 2 + side * math.pi / 2) % (2 * math.pi)
        q["w"], q["d"] = (w, d) if side % 2 == 0 else (d, w)
        q["rank"], q["apron"] = RANK[roads[k]["class"]], apron
        q["free"] = []                                       # sides without a neighbour: left, right, back
        for turn in (-1, 1, 2):
            sa = q["face"] + turn * math.pi / 2
            half = (q["d"] if turn == 2 else q["w"]) / 2 + 0.5
            t = Point(cx + math.cos(sa) * half, cy + math.sin(sa) * half)
            q["free"].append(int(not any(plots[k]["g"].contains(t) for k in ptree.query(t) if k != n)))

    # ---- edge: walls on open ground, road works on roads; houses close the rest
    houses = unary_union([q["g"].buffer(0.15) for q in plots])
    edge = LineString(play.exterior.coords)
    shut = edge.difference(houses)
    walls, blocks = [], []
    road_edge = surface.buffer(0.4).union(strip_u)
    for g in getattr(shut, "geoms", [shut]):
        for on, part in ((True, g.intersection(road_edge)), (False, g.difference(road_edge))):
            for h in getattr(part, "geoms", [part]):
                if h.geom_type != "LineString":
                    continue
                cs = list(h.coords)
                for s, t in zip(cs, cs[1:]):
                    if math.dist(s, t) > 0.05:
                        (blocks if on else walls).append([*s, *t])

    # ---- ground: flat, strips sunk
    ground = box(x0, y0, x1, y1)
    sunk = [s for s in strips if s["sunk"]]
    flat = ground.difference(unary_union([s["poly"] for s in sunk])) if sunk else ground
    verts, index, faces = [], {}, []

    def vertex(x, y, z):
        k = (round(x, 2), round(y, 2), round(z, 2))
        if k not in index:
            index[k] = len(verts)
            verts.append(k)
        return index[k]

    def fill_poly(g, z):
        for t in shapely.constrained_delaunay_triangles(g).geoms:
            c = list(shapely.geometry.polygon.orient(t).exterior.coords)[:3]
            faces.append([vertex(*p, z(p) if callable(z) else z) for p in c])
    fill_poly(flat, 0.0)
    for s in sunk:
        outer = s["poly"]
        inner = outer.buffer(-0.8, join_style="mitre")
        rim = outer.exterior
        depth = -0.35 if s["width"] > 4 else -0.18
        fill_poly(outer.difference(inner), lambda p: 0.0 if min(r.distance(Point(p)) for r in [rim, *outer.interiors]) < 0.05 else depth)
        for h in getattr(inner, "geoms", [inner]):
            if not h.is_empty:
                fill_poly(h, depth)

    # ---- ground picture, one metre a dot
    up = 4
    wpx, hpx = x1 - x0, y1 - y0

    def raster(shape):
        im = Image.new("L", (wpx * up, hpx * up), 0)
        dr = ImageDraw.Draw(im)
        q = lambda cs: [((x - x0) * up, (y1 - y) * up) for x, y in cs]
        for g in getattr(shape, "geoms", [shape]):
            if g.is_empty:
                continue
            dr.polygon(q(g.exterior.coords), fill=1)
            for h in g.interiors:
                dr.polygon(q(h.coords), fill=0)
        a = np.asarray(im, bool)
        sd = distance_transform_edt(a) - distance_transform_edt(~a)
        sd = sd.reshape(hpx, up, wpx, up).mean((1, 3)) / up
        return np.clip(128 + sd * SDF_SCALE, 0, 255).astype(np.uint8)
    # Lanes that somebody has laid with pavers from wall to wall. No source says which: chosen by number, grade C
    paved = []
    for r in roads:
        mid = r["line"].interpolate(0.5, normalized=True)
        if r["class"] == "residential" and r["width"] < 6.3 and rnd(f"{round(mid.x / 60)},{round(mid.y / 60)}") < 0.42:
            paved.append(r["line"].buffer(r["width"] / 2 + 0.8, cap_style="flat"))
    laid = raster(unary_union(paved)) if paved else np.zeros((hpx, wpx), np.uint8)
    pic = np.dstack([raster(surface), raster(strip_u), raster(unary_union([q["g"] for q in plots])), np.where(laid > 128, 128, 255).astype(np.uint8)])
    out = ROOT / "public/packs"
    out.mkdir(parents=True, exist_ok=True)
    Image.fromarray(pic).save(out / f"s{number:02d}-ground.png", optimize=True)

    # ---- graph
    nodes, nidx, edges = [], {}, []

    def node(c):
        k = (round(c[0], 1), round(c[1], 1))
        if k not in nidx:
            nidx[k] = len(nodes)
            nodes.append(k)
        return nidx[k]
    names = []
    for r in roads:
        cs = list(r["line"].coords)
        nm = r["name"]
        if nm and nm not in names:
            names.append(nm)
        mid = r["line"].interpolate(0.5, normalized=True)
        edges.append({"a": node(cs[0]), "b": node(cs[-1]), "p": [round(v, 2) for c in cs for v in c], "w": r["width"], "k": r["class"],
                      "o": int(r["oneway"]), "n": names.index(nm) if nm else -1, "in": int(play.contains(mid))})

    # ---- named public places, lamps, pylons
    spots, lamps, pylons = [], [], []
    for s in load("infrastructure"):
        g = s["geometry"]
        if g["type"] != "Point":
            continue
        x, y = xy(g["coordinates"])
        if not area.contains(Point(x, y)):
            continue
        if s["class"] == "street_lamp":
            lamps.append([round(x, 1), round(y, 1)])
        elif s["class"] == "power_tower":
            pylons.append([round(x, 1), round(y, 1)])
        elif s["subtype"] == "transit":
            spots.append({"x": round(x, 1), "y": round(y, 1), "k": s["class"], "n": (s.get("names") or {}).get("primary")})

    # y points north in the map; in the game z does
    inside = [play.contains(q["g"].centroid) for q in plots]
    pack = {
        "version": 1, "sector": number, "origin": [lat0, lon0], "bounds": [x0, y0, x1, y1],
        "licence": "Map data © OpenStreetMap contributors, ODbL 1.0, via Overture Maps 2026-12-16.0. Buildings and heights: Google Open Buildings v3 and 2.5D Temporal (2023), CC BY 4.0",
        "sdf": SDF_SCALE, "play": [round(v, 1) for c in play.exterior.simplify(0.2).coords[:-1] for v in c],
        "names": names, "nodes": [v for n in nodes for v in n], "roads": edges,
        "strips": [{"p": [round(v, 1) for c in s["poly"].exterior.coords[:-1] for v in c], "main": int(s["main"]), "w": round(s["width"], 1), "sunk": int(s["sunk"])} for s in strips],
        "ground": {"v": [v for p in verts for v in p], "f": [i for f in faces for i in f]},
        # cx, cy, w, d, face, rank, apron, free sides as bits (left 1, right 2, back 4), big, inside, seed, floors
        "plots": [[round(q["r"][0], 2), round(q["r"][1], 2), round(q["w"], 2), round(q["d"], 2), round(q["face"], 4), q["rank"], round(q["apron"], 1),
                   q["free"][0] + 2 * q["free"][1] + 4 * q["free"][2], int(q["big"]), int(i), zlib.crc32(q["id"].encode()), q["floors"]] for q, i in zip(plots, inside)],
        "walls": [[round(v, 2) for v in w] for w in walls], "blocks": [[round(v, 2) for v in b] for b in blocks],
        "lamps": lamps, "pylons": pylons, "spots": spots, "start": list(cfg["start"]), "bazaars": cfg.get("bazaars", []),
    }
    file = out / f"s{number:02d}.json"
    file.write_text(json.dumps(pack, ensure_ascii=False, separators=(",", ":")))
    km = sum(r["line"].length for r in roads if play.contains(r["line"].interpolate(0.5, normalized=True))) / 1000
    print(f"play area {play.area / 1e6:.2f} km2, footprints {len(prints)}, plots {len(plots)} ({sum(inside)} inside), dropped {dropped}")
    print(f"roads {len(roads)}, {km:.1f} km inside; strips {len(strips)} ({len(sunk)} sunk); walls {len(walls)}, blocks {len(blocks)}; ground {len(faces)} triangles")
    print(f"{file.name} {file.stat().st_size / 1024:.0f} KB, gzip {len(zlib.compress(file.read_bytes(), 9)) / 1024:.0f} KB; ground picture {(out / f's{number:02d}-ground.png').stat().st_size / 1024:.0f} KB")

    if "--picture" in sys.argv:
        z = 1.6
        im = Image.new("RGB", (int(wpx * z), int(hpx * z)), "#d9cdb4")
        dr = ImageDraw.Draw(im)
        t = lambda cs: [((x - x0) * z, (y1 - y) * z) for x, y in cs]
        for g in getattr(surface, "geoms", [surface]):
            dr.polygon(t(g.exterior.coords), fill="#8a8580")
            for h in g.interiors:
                dr.polygon(t(h.coords), fill="#d9cdb4")
        for s in strips:
            dr.polygon(t(s["poly"].exterior.coords), fill="#5a9a4a" if s["sunk"] else "#9a9")
        for q, i in zip(plots, inside):
            dr.polygon(t(q["g"].exterior.coords), fill=("#b5523b" if q["big"] else "#c9906a") if i else "#a99", outline="#433")
            m = q["r"]
            f = q["face"]
            dr.line(t([(m[0], m[1]), (m[0] + math.cos(f) * q["d"] / 2, m[1] + math.sin(f) * q["d"] / 2)]), fill="black")
        for w in walls:
            dr.line(t([w[:2], w[2:]]), fill="#00c", width=3)
        for b in blocks:
            dr.line(t([b[:2], b[2:]]), fill="red", width=4)
        im.save(sys.argv[sys.argv.index("--picture") + 1])


if __name__ == "__main__":
    main()
