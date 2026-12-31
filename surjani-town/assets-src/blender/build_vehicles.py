"""Vehicles of the street, own designs without a maker's name, after the owner's video. See docs/REFERENCES.md for sizes.

Usage: python3 assets-src/blender/build_vehicles.py
Writes public/packs/cars.json and cars.bin. Bodies are cages of cross sections, rounded by Blender's subdivision and
bevel; the shade of corners is baked by Cycles. Each vehicle: body, wheel, steer (what turns with the handlebar), three
levels of detail. Axes while modelling as in the game: x right, y up, z ahead; origin on the road between the axles.
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from shapes import GLASS, GLOW, METAL, PAINT, PLAIN, PLASTER, Look, srgb  # noqa: E402

CARPAINT = 25   # takes the colour of the single vehicle
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 24
scene.world = bpy.data.worlds.new("sky")
scene.world.light_settings.distance = 0.5
scene.render.bake.target = "VERTEX_COLORS"

paint = Look("ffffff", CARPAINT)
glass, black, rubber = Look("1c2529", GLASS), Look("1a1a1b", PLAIN), Look("222223", PLAIN)
chrome, steel, dark = Look("b9bcbe", PAINT), Look("8d9193", METAL), Look("101112")
white, amber, redlamp, lamp = Look("dedbd2"), Look("d9791f", PAINT), Look("8e1512", PAINT), Look("e9e6da", GLOW)
seat = Look("2a2526", PLASTER)
LOOKS = []


def look_id(l):
    k = (l.colour, l.layer)
    if k not in LOOKS:
        LOOKS.append(k)
    return LOOKS.index(k)


def material(l):
    n = f"look{look_id(l)}"
    return bpy.data.materials.get(n) or bpy.data.materials.new(n)


def mesh(name, verts, faces, looks, sub=0, bevel=0.0, smooth=38, mirror=False, crease=None):
    """verts in game axes; faces against the clock from outside; one look or one per face"""
    me = bpy.data.meshes.new(name)
    me.from_pydata([(-x, -z, y) for x, y, z in verts], [], faces)
    looks = looks if isinstance(looks, list) else [looks] * len(faces)
    used = []
    for l in looks:
        if look_id(l) not in used:
            used.append(look_id(l))
            me.materials.append(material(l))
    me.polygons.foreach_set("material_index", [used.index(look_id(l)) for l in looks])
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    if bevel:
        m = o.modifiers.new("b", "BEVEL")
        m.width, m.segments, m.limit_method, m.angle_limit = bevel, 2, "ANGLE", math.radians(30)
        bpy.ops.object.modifier_apply(modifier="b")
    if sub:
        m = o.modifiers.new("s", "SUBSURF")
        m.levels = sub
        bpy.ops.object.modifier_apply(modifier="s")
    o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons))
    o.data.set_sharp_from_angle(angle=math.radians(smooth))
    return o


def box(x0, x1, y0, y1, z0, z1, look, bevel=0.01, taper=0.0):
    t = taper
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), (x0 + t, y1, z0 + t), (x1 - t, y1, z0 + t), (x1 - t, y1, z1 - t), (x0 + t, y1, z1 - t)]
    f = [(0, 1, 2, 3), (7, 6, 5, 4), (3, 2, 6, 7), (1, 0, 4, 5), (0, 3, 7, 4), (2, 1, 5, 6)]
    return mesh("box", v, [q[::-1] for q in f], look, bevel=bevel)


def tube(pts, r, look, sides=8, closed=False, caps=True):
    pts = [Vector(p) for p in pts]
    v, f, up = [], [], None
    n = len(pts)
    for i, p in enumerate(pts):
        a = pts[(i - 1) % n] if closed or i else p
        b = pts[(i + 1) % n] if closed or i < n - 1 else p
        d = (b - a).normalized()
        if up is None:
            up = Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((0, 0, 1))
        s = d.cross(up).normalized()
        up = s.cross(d)
        q = r[i] if isinstance(r, (list, tuple)) else r
        for k in range(sides):
            t = k / sides * math.tau
            v.append(tuple(p + (s * math.cos(t) + up * math.sin(t)) * q))
    m = n if closed else n - 1
    for i in range(m):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            c, d = ((i + 1) % n) * sides + (k + 1) % sides, ((i + 1) % n) * sides + k
            f.append((a, d, c, b))
    if caps and not closed:
        f += [tuple(range(sides)), tuple(reversed(range((n - 1) * sides, n * sides)))]
    return mesh("tube", v, f, look, smooth=50)


def turned(prof, look, axis="x", at=(0, 0, 0), sides=24, looks=None):
    """(radius, along) pairs turned round the x axis (wheels), y or z"""
    v, f, ls = [], [], []
    for r, h in prof:
        for k in range(sides):
            t = k / sides * math.tau
            c, s = math.cos(t) * r, math.sin(t) * r
            p = {"x": (h, c, s), "y": (s, h, c), "z": (c, s, h)}[axis]
            v.append(tuple(p[i] + at[i] for i in range(3)))
    for i in range(len(prof) - 1):
        for k in range(sides):
            m = (k + 1) % sides
            f.append((i * sides + k, i * sides + m, (i + 1) * sides + m, (i + 1) * sides + k))
            ls.append(looks[i] if looks else look)
    return mesh("turned", v, f, ls, smooth=40)


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    objs[0].name = name
    return objs[0]


# ---- a car body from cross sections, front to back
def shell(sections, looks, sub=1):
    """sections: (z, [(x, y) from the sill up to the middle of the roof]); both sides are made; looks(i, j) gives the look of a face"""
    m = len(sections[0][1])
    v, f, ls = [], [], []
    for z, half in sections:
        zz = z if isinstance(z, (list, tuple)) else [z] * m
        v += [(x, y, zz[j]) for j, (x, y) in enumerate(half)]
        v += [(-x, y, zz[j]) for j, (x, y) in enumerate(half)]
    for i in range(len(sections) - 1):
        for j in range(m - 1):
            a, b = i * 2 * m + j, (i + 1) * 2 * m + j
            f.append((a, a + 1, b + 1, b)); ls.append(looks(i, j))
            f.append((a + m, b + m, b + m + 1, a + m + 1)); ls.append(looks(i, j))
        # across the middle: roof and floor
        a, b = i * 2 * m, (i + 1) * 2 * m
        f.append((a + m - 1, a + 2 * m - 1, b + 2 * m - 1, b + m - 1)); ls.append(looks(i, m - 2))
        f.append((a, b, b + m, a + m)); ls.append(dark)
    for i, turn in ((0, False), (len(sections) - 1, True)):
        a = i * 2 * m
        for j in range(m - 1):
            q = (a + j, a + m + j, a + m + j + 1, a + j + 1)
            f.append(q[::-1] if turn else q); ls.append(looks(-1 if not turn else 99, j))
    return v, f, ls


def outward(o, cut=0.0):
    """Faces look out; long edges are divided, so that the baked shade has corners to live on"""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for _ in range(3 if cut else 0):
        e = [e for e in bm.edges if e.calc_length() > cut]
        if e:
            bmesh.ops.subdivide_edges(bm, edges=e, cuts=1, use_grid_fill=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()


def arches(body, wheels, r, x, look=dark):
    """Cuts round wells for the wheels; their inside is dark"""
    outward(body, 0.3)
    for z in wheels:
        c = turned([(0.0001, -2), (r, -2), (r, 2), (0.0001, 2)], look, "x", (0, r - 0.045, z), 28)
        outward(c)
        m = body.modifiers.new("a", "BOOLEAN")
        m.object, m.operation, m.solver = c, "DIFFERENCE", "EXACT"
        m.material_mode = "TRANSFER"
        bpy.context.view_layer.objects.active = body
        bpy.ops.object.modifier_apply(modifier="a")
        bpy.data.objects.remove(c)
    body.data.set_sharp_from_angle(angle=math.radians(34))


def open_up(body, holes):
    """Gives the shell a thickness and a dark inside, then cuts the windows through it"""
    bpy.context.view_layer.objects.active = body
    body.data.materials.append(material(Look("2a2624")))
    m = body.modifiers.new("t", "SOLIDIFY")
    m.thickness, m.offset, m.material_offset, m.material_offset_rim = 0.022, -1, 9, 0
    bpy.ops.object.modifier_apply(modifier="t")
    for q in holes:
        p = [Vector(v) for v in q]
        n = (p[1] - p[0]).cross(p[2] - p[0]).normalized()
        k = len(p)
        v = [tuple(a + n * 0.12) for a in p] + [tuple(a - n * 0.12) for a in p]
        f = [tuple(range(k)), tuple(reversed(range(k, 2 * k)))] + [(i, k + i, k + (i + 1) % k, (i + 1) % k) for i in range(k)]
        c = mesh("cutter", v, f, black)
        outward(c)
        b = body.modifiers.new("w", "BOOLEAN")
        b.object, b.operation, b.solver, b.material_mode = c, "DIFFERENCE", "EXACT", "TRANSFER"
        bpy.context.view_layer.objects.active = body
        bpy.ops.object.modifier_apply(modifier="w")
        bpy.data.objects.remove(c)
    body.data.set_sharp_from_angle(angle=math.radians(34))


def cabin(floor_y, z0, z1, rows, dash_z, wheel_at):
    """Seats, dashboard and steering wheel"""
    grey = Look("4a4542", PLASTER)
    o = [box(-0.6, 0.6, floor_y - 0.03, floor_y, z0, z1, dark, 0), box(-0.6, 0.6, dash_z[1] - 0.2, dash_z[1], dash_z[0] - 0.16, dash_z[0] + 0.16, Look("26262a"), 0.03)]
    for z, y in rows:
        for x in (-0.32, 0.32):
            o += seats(z, y - 0.09, 0.46, x, 0.58, grey)
    x, y, z = wheel_at
    ring = [(x + math.cos(t) * 0.17, y + math.sin(t) * 0.155, z + math.sin(t) * -0.07) for t in [k / 18 * math.tau for k in range(18)]]
    o += [tube(ring, 0.012, black, 6, closed=True), tube([(x, y, z), (x, y - 0.08, z + 0.2)], 0.02, black, 6), box(x - 0.15, x + 0.15, y - 0.012, y + 0.012, z - 0.012, z + 0.012, black, 0)]
    return o


def pane(pts, look, lift=0.004):
    """A flat piece laid just over a surface"""
    p = [Vector(q) for q in pts]
    n = (p[1] - p[0]).cross(p[2] - p[0]).normalized() * lift
    return mesh("pane", [tuple(q + n) for q in p], [tuple(reversed(range(len(p))))], look)


def seal(q, wide=0.02):
    """Black rubber round a window"""
    p = [Vector(a) for a in q]
    n = (p[1] - p[0]).cross(p[2] - p[0]).normalized() * 0.012
    m = sum(p, Vector()) / len(p)
    out = [a + (a - m).normalized() * wide * 1.4 + n for a in p]
    inn = [a - (a - m).normalized() * 0.004 + n for a in p]
    k = len(p)
    v = [tuple(a) for a in out + inn]
    return [mesh("seal", v, [((i + 1) % k, i, k + i, k + (i + 1) % k) for i in range(k)], black)]


def both(f):
    """Makes a thing on the right and its mirror on the left"""
    out = []
    for s in (1, -1):
        out += f(s)
    return out


def wheel_car(r=0.27, w=0.15, hub="b4b7b9"):
    h = w / 2
    rim = Look(hub, METAL)
    prof = [(0.0001, h - 0.02), (0.05, h - 0.015), (0.06, h - 0.045), (r * 0.52, h - 0.05), (r * 0.6, h - 0.015), (r * 0.66, h - 0.005), (r * 0.7, h), (r * 0.94, h - 0.004), (r, h - 0.025), (r, -h + 0.025), (r * 0.94, -h + 0.004), (r * 0.66, -h), (r * 0.6, -h + 0.05), (0.0001, -h + 0.05)]
    looks = [rim] * 5 + [rubber] * 6 + [dark] * 2
    o = [turned(prof, rim, "x", sides=26, looks=looks)]
    for k in range(8):
        t = k / 8 * math.tau
        o.append(pane([(h - 0.046, math.cos(t + a) * q, math.sin(t + a) * q) for q, a in ((0.075, -0.16), (0.075, 0.16), (r * 0.46, 0.13), (r * 0.46, -0.13))][::-1], dark))
    return o


def seats(z, y, w, x=0.0, back=0.55, look=seat):
    return [box(x - w / 2, x + w / 2, y - 0.12, y, z - 0.24, z + 0.26, look, 0.03), box(x - w / 2, x + w / 2, y - 0.02, y + back, z - 0.36, z - 0.22, look, 0.035)]


# ================================================================ small hatchback of the eighties, 3.3 x 1.4 x 1.4
def hatchback():
    w = 0.7
    # from the sill: sill, flank, belt, foot of the glass, top of the glass, roof edge, roof middle
    S = [
        (1.66, [(0.60, 0.30), (0.62, 0.42), (0.62, 0.55), (0.60, 0.63), (0.56, 0.665), (0.40, 0.675), (0.0, 0.68)]),
        (1.58, [(0.66, 0.24), (0.685, 0.42), (0.685, 0.60), (0.665, 0.70), (0.62, 0.735), (0.42, 0.748), (0.0, 0.755)]),
        (1.2, [(0.67, 0.21), (w, 0.42), (w, 0.64), (0.68, 0.745), (0.63, 0.785), (0.42, 0.805), (0.0, 0.812)]),
        (0.72, [(0.67, 0.21), (w, 0.42), (w, 0.67), (0.685, 0.79), (0.64, 0.835), (0.42, 0.862), (0.0, 0.872)]),
        (0.66, [(0.67, 0.21), (w, 0.42), (w, 0.67), (0.685, 0.80), (0.645, 0.86), (0.42, 0.885), (0.0, 0.895)]),
        ([0.5, 0.5, 0.5, 0.46, 0.12, 0.10, 0.10], [(0.67, 0.21), (w, 0.42), (w, 0.68), (0.685, 0.82), (0.575, 1.33), (0.50, 1.375), (0.0, 1.395)]),
        ([0.3, 0.3, 0.3, 0.3, 0.02, 0.0, 0.0], [(0.67, 0.21), (w, 0.42), (w, 0.68), (0.685, 0.825), (0.58, 1.345), (0.50, 1.395), (0.0, 1.415)]),
        (-0.42, [(0.67, 0.21), (w, 0.42), (w, 0.69), (0.685, 0.83), (0.58, 1.355), (0.50, 1.405), (0.0, 1.425)]),
        (-0.50, [(0.67, 0.21), (w, 0.42), (w, 0.69), (0.685, 0.83), (0.58, 1.355), (0.50, 1.405), (0.0, 1.425)]),
        ([-1.16, -1.16, -1.16, -1.16, -1.05, -1.04, -1.04], [(0.67, 0.21), (w, 0.42), (w, 0.69), (0.68, 0.835), (0.575, 1.335), (0.49, 1.385), (0.0, 1.405)]),
        ([-1.40, -1.40, -1.42, -1.42, -1.16, -1.14, -1.14], [(0.66, 0.24), (0.69, 0.42), (0.69, 0.69), (0.665, 0.835), (0.56, 1.31), (0.47, 1.355), (0.0, 1.375)]),
        ([-1.54, -1.56, -1.56, -1.52, -1.24, -1.20, -1.20], [(0.62, 0.30), (0.65, 0.42), (0.65, 0.70), (0.62, 0.84), (0.53, 1.27), (0.45, 1.33), (0.0, 1.35)]),
    ]

    def looks(i, j):
        return paint
    v, f, ls = shell(S, looks)
    body = mesh("body", v, f, ls, bevel=0.03, smooth=42)
    outward(body, 0.3)
    screens = []
    # glass: windscreen, back, sides, each with a black seal round it
    ws = [(-0.585, 0.925, 0.635), (0.585, 0.925, 0.635), (0.50, 1.345, 0.185), (-0.50, 1.345, 0.185)]
    grow = lambda q, k: [tuple(Vector(p) + (Vector(p) - sum((Vector(a) for a in q), Vector()) / len(q)) * k) for p in q]
    def window(q):
        screens.append(q)
        return seal(q)
    o = []
    o += window(ws)
    o += window([(0.52, 0.89, -1.505), (-0.52, 0.89, -1.505), (-0.44, 1.27, -1.262), (0.44, 1.27, -1.262)])

    def sides(s):
        a = [(s * 0.676, 0.865, 0.33), (s * 0.676, 0.865, -0.40), (s * 0.592, 1.30, -0.40), (s * 0.592, 1.30, 0.03)]
        b = [(s * 0.676, 0.868, -0.50), (s * 0.674, 0.868, -1.06), (s * 0.592, 1.295, -1.0), (s * 0.592, 1.30, -0.50)]
        q = window(a if s > 0 else a[::-1]) + window(b if s > 0 else b[::-1])
        # door lines, handle, mirror, rubbing strip
        for z in (0.42, -0.45, -1.02):
            q.append(box(*sorted((s * 0.694, s * 0.7035)), 0.27, 0.80, z - 0.004, z + 0.004, dark, 0))
        for z in (-0.33, -0.93):
            q.append(box(*sorted((s * 0.70, s * 0.718)), 0.70, 0.728, z - 0.06, z + 0.06, black, 0.005))
        q.append(box(*sorted((s * 0.695, s * 0.712)), 0.44, 0.48, -0.74, 0.72, black, 0.004))
        q.append(box(*sorted((s * 0.70, s * 0.84)), 0.87, 0.97, 0.34, 0.40, black, 0.02))
        # lamps
        q.append(box(*sorted((s * 0.36, s * 0.60)), 0.52, 0.645, 1.60, 1.675, lamp, 0.012))
        q.append(box(*sorted((s * 0.605, s * 0.672)), 0.52, 0.645, 1.55, 1.66, amber, 0.01))
        q.append(box(*sorted((s * 0.42, s * 0.665)), 0.60, 0.76, -1.60, -1.50, redlamp, 0.012))
        q.append(box(*sorted((s * 0.42, s * 0.50)), 0.60, 0.76, -1.605, -1.50, amber, 0.008))
        return q
    o += both(sides)
    o.append(box(-0.35, 0.35, 0.52, 0.64, 1.62, 1.672, black, 0.008))
    for k in range(3):
        o.append(box(-0.33, 0.33, 0.535 + k * 0.034, 0.546 + k * 0.034, 1.665, 1.682, steel, 0))
    o.append(box(-0.69, 0.69, 0.30, 0.42, 1.62, 1.75, black, 0.03))
    o.append(box(-0.69, 0.69, 0.30, 0.43, -1.68, -1.52, black, 0.03))
    o.append(box(-0.24, 0.24, 0.32, 0.41, 1.75, 1.757, white, 0))
    o.append(box(-0.24, 0.24, 0.46, 0.56, -1.586, -1.56, white, 0))
    for x in (-0.2, 0.25):
        o.append(tube([(x, 0.90, 0.66), (x - 0.38, 0.945, 0.60)], 0.007, black, 4))
    for s in (-1, 1):      # lips over the wheels, gutter, fog lamps
        for z in (1.05, -1.1):
            o.append(tube([(s * 0.70, 0.27 + math.sin(t) * 0.325, z + math.cos(t) * 0.325) for t in [math.pi * k / 10 for k in range(11)]], 0.014, paint, 6))
        o.append(tube([(s * 0.60, 1.355, 0.02), (s * 0.60, 1.368, -0.45), (s * 0.59, 1.345, -1.05)], 0.009, black, 5))
        o.append(turned([(0.0001, 0.02), (0.045, 0.018), (0.05, 0)], lamp, "z", (s * 0.42, 0.36, 1.75), 12))
    o.append(tube([(-0.62, 0.76, 1.55), (-0.66, 0.80, 0.70)], 0.004, dark, 4))
    o.append(tube([(0.62, 0.76, 1.55), (0.66, 0.80, 0.70)], 0.004, dark, 4))
    o += cabin(0.24, -1.2, 0.55, ((-0.12, 0.42), (-0.85, 0.42)), (0.52, 0.86), (0.32, 0.77, 0.30))
    arches(body, (1.05, -1.1), 0.315, w)
    open_up(body, screens)
    return {"body": [body, *o], "wheel": wheel_car(0.265, 0.145), "glass": [pane(q, glass, 0.002) for q in screens]}, {
        "wheels": [[0.6, 0.265, 1.05, 1], [-0.6, 0.265, 1.05, 1], [0.6, 0.265, -1.1, 0], [-0.6, 0.265, -1.1, 0]], "r": 0.265,
        "size": [0.71, 0.7, 1.68], "seats": [["drive", 0.32, 0.43, -0.12], ["sit", -0.32, 0.43, -0.12], ["sit", 0.3, 0.43, -0.85], ["sit", -0.3, 0.43, -0.85]], "door": [1.25, -0.05]}


# ================================================================ high-roof van (the little one everybody has), 3.25 x 1.4 x 1.85
def van():
    w = 0.7
    S = [
        ([1.60, 1.62, 1.60, 1.54, 1.33, 1.27, 1.25], [(0.60, 0.32), (0.64, 0.52), (0.64, 0.80), (0.615, 0.98), (0.55, 1.55), (0.45, 1.66), (0.0, 1.69)]),
        ([1.44, 1.44, 1.42, 1.36, 1.12, 1.04, 1.02], [(0.66, 0.24), (0.69, 0.52), (0.69, 0.82), (0.675, 1.0), (0.605, 1.60), (0.505, 1.735), (0.0, 1.775)]),
        ([0.80, 0.80, 0.80, 0.80, 0.70, 0.66, 0.66], [(0.67, 0.21), (w, 0.52), (w, 0.86), (0.69, 1.02), (0.625, 1.62), (0.52, 1.775), (0.0, 1.815)]),
        (0.28, [(0.67, 0.21), (w, 0.52), (w, 0.86), (0.69, 1.02), (0.63, 1.63), (0.525, 1.795), (0.0, 1.835)]),
        (-0.62, [(0.67, 0.21), (w, 0.52), (w, 0.86), (0.69, 1.02), (0.63, 1.63), (0.525, 1.80), (0.0, 1.84)]),
        (-1.40, [(0.67, 0.21), (w, 0.52), (w, 0.86), (0.69, 1.02), (0.625, 1.62), (0.52, 1.79), (0.0, 1.83)]),
        ([-1.58, -1.60, -1.60, -1.59, -1.52, -1.48, -1.48], [(0.64, 0.28), (0.665, 0.52), (0.665, 0.86), (0.65, 1.02), (0.585, 1.59), (0.48, 1.73), (0.0, 1.765)]),
    ]
    v, f, ls = shell(S, lambda i, j: paint)
    body = mesh("body", v, f, ls, bevel=0.03, smooth=42)
    outward(body, 0.3)
    o = []
    mid = lambda q: sum((Vector(a) for a in q), Vector()) / len(q)
    grow = lambda q, k: [tuple(Vector(p) + (Vector(p) - mid(q)) * k) for p in q]
    screens = []

    def window(q):
        screens.append(q)
        return seal(q)
    o += window([(-0.575, 1.0, 1.545), (0.575, 1.0, 1.545), (0.51, 1.52, 1.352), (-0.51, 1.52, 1.352)])
    o += window([(0.55, 1.06, -1.594), (-0.55, 1.06, -1.594), (-0.51, 1.55, -1.53), (0.51, 1.55, -1.53)])

    def sides(s):
        q = []
        for z0, z1, z2, z3 in ((1.30, 0.42, 0.42, 1.13), (0.28, -0.56, -0.56, 0.28), (-0.68, -1.42, -1.38, -0.68)):
            a = [(s * 0.688, 1.05, z0), (s * 0.688, 1.05, z1), (s * 0.637, 1.53, z2), (s * 0.637, 1.53, z3)]
            q += window(a if s > 0 else a[::-1])
        for z in (0.35, -0.62):
            q.append(box(*sorted((s * 0.694, s * 0.7035)), 0.30, 1.0, z - 0.005, z + 0.005, dark, 0))
        q.append(box(*sorted((s * 0.695, s * 0.712)), 0.90, 0.925, -1.42, 0.30, black, 0))
        q.append(box(*sorted((s * 0.70, s * 0.72)), 0.80, 0.83, 0.42, 0.55, black, 0.005))
        q.append(box(*sorted((s * 0.70, s * 0.72)), 0.80, 0.83, -0.56, -0.43, black, 0.005))
        q.append(tube([(s * 0.68, 1.0, 1.25), (s * 0.80, 1.06, 1.33), (s * 0.80, 1.16, 1.33)], 0.012, black, 5))
        q.append(box(*sorted((s * 0.74, s * 0.87)), 1.06, 1.24, 1.32, 1.355, black, 0.015))
        q.append(turned([(0.0001, 0.05), (0.075, 0.045), (0.09, 0.0), (0.1, -0.05)], lamp, "z", (s * 0.46, 0.67, 1.615), 18, [lamp, chrome, chrome]))
        q.append(box(*sorted((s * 0.36, s * 0.58)), 0.50, 0.545, 1.60, 1.632, amber, 0.008))
        q.append(box(*sorted((s * 0.56, s * 0.655)), 0.62, 0.92, -1.625, -1.56, redlamp, 0.01))
        return q
    o += both(sides)
    o.append(box(-0.33, 0.33, 0.60, 0.73, 1.60, 1.632, black, 0.01))
    o.append(box(-0.68, 0.68, 0.29, 0.43, 1.58, 1.70, white, 0.03))
    o.append(box(-0.68, 0.68, 0.29, 0.41, -1.70, -1.55, black, 0.03))
    o.append(box(-0.24, 0.24, 0.31, 0.41, 1.70, 1.706, white, 0))
    o.append(box(-0.24, 0.24, 0.50, 0.60, -1.622, -1.60, white, 0))
    for x in (-0.15, 0.3):
        o.append(tube([(x, 0.99, 1.575), (x - 0.36, 1.04, 1.545)], 0.007, black, 4))
    # carrier on the roof
    for z in (0.6, -0.2, -1.0):
        o.append(tube([(-0.55, 1.80, z), (-0.55, 1.90, z), (0.55, 1.90, z), (0.55, 1.80, z)], 0.013, steel, 5))
    for x in (-0.55, -0.18, 0.18, 0.55):
        o.append(tube([(x, 1.915, 0.7), (x, 1.915, -1.1)], 0.012, steel, 5))
    for s in (-1, 1):
        for z in (1.0, -0.88):
            o.append(tube([(s * 0.70, 0.265 + math.sin(t) * 0.32, z + math.cos(t) * 0.32) for t in [math.pi * k / 10 for k in range(11)]], 0.014, paint, 6))
        o.append(tube([(s * 0.625, 1.655, 1.0), (s * 0.64, 1.665, 0.0), (s * 0.63, 1.65, -1.4)], 0.01, black, 5))
    o += cabin(0.42, -1.3, 1.25, ((0.62, 0.66), (-0.4, 0.66), (-1.05, 0.66)), (1.28, 1.02), (0.32, 1.0, 1.02))
    arches(body, (1.0, -0.88), 0.31, w)
    open_up(body, screens)
    return {"body": [body, *o], "wheel": wheel_car(0.26, 0.145, "d6d4cc"), "glass": [pane(q, glass, 0.002) for q in screens]}, {
        "wheels": [[0.6, 0.26, 1.0, 1], [-0.6, 0.26, 1.0, 1], [0.6, 0.26, -0.88, 0], [-0.6, 0.26, -0.88, 0]], "r": 0.26,
        "size": [0.72, 0.9, 1.68], "seats": [["drive", 0.32, 0.67, 0.62], ["sit", -0.32, 0.67, 0.62], ["sit", 0.3, 0.67, -0.4], ["sit", -0.3, 0.67, -0.4]], "door": [1.25, 0.75]}


# ================================================================ 70 cc motorcycle, 1.9 m
def motorcycle():
    r, ax, bx = 0.285, 0.59, -0.60
    o = []
    # frame
    o.append(tube([(0, 0.86, 0.36), (0, 0.72, 0.30), (0, 0.42, 0.16), (0, 0.30, 0.05)], 0.019, black))
    o.append(tube([(0, 0.84, 0.36), (0, 0.74, 0.05), (0, 0.70, -0.25)], 0.021, black))
    for s in (-1, 1):
        o.append(tube([(s * 0.09, 0.70, -0.2), (s * 0.11, 0.69, -0.6), (s * 0.09, 0.70, -0.82)], 0.013, black, 6))
        o.append(tube([(s * 0.07, 0.68, -0.18), (s * 0.08, 0.32, -0.05)], 0.014, black, 6))
        o.append(tube([(s * 0.075, 0.32, -0.06), (s * 0.085, 0.29, bx)], 0.016, black, 6))
        o.append(tube([(s * 0.115, 0.30, bx + 0.01), (s * 0.12, 0.68, -0.50)], 0.026, chrome, 10))      # shock absorber
        o.append(tube([(s * 0.115, 0.32, bx + 0.02), (s * 0.12, 0.55, -0.53)], 0.034, dark, 8))
        o.append(tube([(s * 0.06, 0.27, 0.10), (s * 0.27, 0.26, 0.10)], 0.012, black, 6))
        o.append(tube([(s * 0.18, 0.26, 0.10), (s * 0.28, 0.26, 0.10)], 0.021, rubber, 8))
        o.append(tube([(s * 0.10, 0.36, -0.42), (s * 0.24, 0.35, -0.42)], 0.018, rubber, 7))
        # side covers
        o.append(mesh("cover", [(s * 0.115, 0.66, 0.02), (s * 0.115, 0.66, -0.34), (s * 0.13, 0.50, -0.26), (s * 0.13, 0.46, -0.04)], [(0, 1, 2, 3) if s > 0 else (3, 2, 1, 0)], paint))
        o.append(tube([(s * 0.10, 0.60, -0.86), (s * 0.17, 0.60, -0.86)], [0.03, 0.036], amber, 8))
    # tank: rounded rings along z
    v, f = [], []
    rings = [(0.36, 0.05, 0.80, 0.03), (0.33, 0.085, 0.80, 0.065), (0.24, 0.118, 0.79, 0.092), (0.10, 0.125, 0.785, 0.098), (-0.02, 0.11, 0.775, 0.085), (-0.10, 0.075, 0.76, 0.06), (-0.12, 0.03, 0.755, 0.03)]
    K = 14
    for z, a, y, h in rings:
        for k in range(K):
            t = k / K * math.tau
            c, s = math.cos(t), math.sin(t)
            v.append((math.copysign(abs(c) ** 0.75, c) * a, y + math.copysign(abs(s) ** 0.8, s) * h, z))
    for i in range(len(rings) - 1):
        for k in range(K):
            m = (k + 1) % K
            f.append((i * K + k, (i + 1) * K + k, (i + 1) * K + m, i * K + m))
    f += [tuple(range(K)), tuple(reversed(range((len(rings) - 1) * K, len(rings) * K)))]
    f = [q[::-1] for q in f]
    o.append(mesh("tank", v, f, paint, sub=1))
    for s in (-1, 1):   # stripe, no name
        o.append(mesh("stripe", [(s * 0.1245, 0.80, 0.22), (s * 0.1285, 0.80, 0.02), (s * 0.1285, 0.77, 0.02), (s * 0.1245, 0.765, 0.22)], [(0, 1, 2, 3) if s > 0 else (3, 2, 1, 0)], white))
    o.append(turned([(0.0001, 0.012), (0.035, 0.012), (0.038, 0.0)], chrome, "y", (0, 0.888, 0.20), 14))
    # seat, long and flat
    v, f = [], []
    for z, a, y in ((-0.10, 0.09, 0.775), (-0.16, 0.115, 0.79), (-0.45, 0.13, 0.785), (-0.76, 0.12, 0.805), (-0.84, 0.10, 0.80)):
        v += [(a, y - 0.07, z), (a, y - 0.012, z), (a * 0.8, y, z), (-a * 0.8, y, z), (-a, y - 0.012, z), (-a, y - 0.07, z)]
    for i in range(4):
        for k in range(6):
            m = (k + 1) % 6
            f.append((i * 6 + k, i * 6 + m, (i + 1) * 6 + m, (i + 1) * 6 + k))
    f += [tuple(reversed(range(6))), tuple(range(24, 30))]
    o.append(mesh("seat", v, [q[::-1] for q in f], black, sub=1))
    # engine, flat cylinder, exhaust, chain cover
    o.append(box(-0.12, 0.12, 0.24, 0.42, -0.10, 0.12, steel, 0.03))
    for s in (-1, 1):
        o.append(turned([(0.0001, 0.02), (0.075, 0.018), (0.085, 0)], steel, "x", (0, 0, 0), 16) if s > 0 else turned([(0.085, 0), (0.075, -0.018), (0.0001, -0.02)], steel, "x", (0, 0, 0), 16))
        for vtx in o[-1].data.vertices:
            vtx.co += Vector((-s * 0.12, 0.0, 0.33))
    for k in range(7):
        o.append(box(-0.062, 0.062, 0.375 - 0.055, 0.375 + 0.055, 0.13 + k * 0.022, 0.137 + k * 0.022, steel, 0))
    o.append(box(-0.045, 0.045, 0.335, 0.415, 0.12, 0.31, steel, 0.01))
    o.append(tube([(0.02, 0.33, 0.27), (0.05, 0.22, 0.26), (0.10, 0.17, 0.12), (0.12, 0.17, -0.2), (0.125, 0.21, -0.35)], 0.016, chrome, 8))
    o.append(tube([(0.125, 0.21, -0.33), (0.13, 0.23, -0.40), (0.135, 0.31, -0.85)], [0.018, 0.036, 0.034], chrome, 12))
    o.append(tube([(-0.105, 0.355, -0.02), (-0.105, 0.35, bx)], 0.022, chrome, 6))
    # mudguard at the back, lamp, plate, stand
    arc = [(0.345 * math.cos(math.radians(t)), 0.345 * math.sin(math.radians(t))) for t in range(35, 185, 15)]
    v, f = [], []
    for c, s in arc:
        v += [(-0.062, r + s, bx + c), (-0.03, r + s + 0.015, bx + c * 1.03), (0.03, r + s + 0.015, bx + c * 1.03), (0.062, r + s, bx + c)]
    for i in range(len(arc) - 1):
        for k in range(3):
            q = (i * 4 + k, i * 4 + k + 1, i * 4 + 5 + k, i * 4 + 4 + k)
            f += [q[::-1], q]
    o.append(mesh("guard", v, f, chrome))
    o.append(box(-0.05, 0.05, 0.62, 0.70, -0.95, -0.87, redlamp, 0.012))
    o.append(box(-0.09, 0.09, 0.44, 0.56, -0.975, -0.965, white, 0))
    o.append(tube([(-0.09, 0.28, -0.05), (-0.20, 0.03, -0.12)], 0.011, black, 6))
    for s in (-1, 1):
        o.append(tube([(s * 0.10, 0.74, -0.80), (s * 0.12, 0.80, -0.90), (s * 0.07, 0.82, -0.96)], 0.009, chrome, 6))
    # what turns: fork, bar, lamp, front guard; its origin is on the steering axis at the ground
    st = []
    for s in (-1, 1):
        st.append(tube([(s * 0.075, r, ax), (s * 0.075, 0.56, 0.475), (s * 0.075, 0.90, 0.345)], [0.021, 0.024, 0.017], chrome, 10))
        st.append(tube([(s * 0.075, r, ax), (s * 0.075, 0.50, 0.498)], 0.029, Look("9a9d9f", METAL), 10))
        st.append(tube([(s * 0.03, 0.915, 0.345), (s * 0.10, 0.96, 0.345), (s * 0.24, 1.0, 0.30), (s * 0.36, 0.985, 0.20)], 0.011, chrome, 7))
        st.append(tube([(s * 0.255, 0.999, 0.288), (s * 0.375, 0.983, 0.19)], 0.017, rubber, 8))
        st.append(tube([(s * 0.23, 1.0, 0.32), (s * 0.26, 1.10, 0.33)], 0.006, chrome, 5))
        st.append(turned([(0.0001, -0.012), (0.05, -0.012), (0.053, 0.006), (0.0001, 0.012)], black, "z", (s * 0.275, 1.15, 0.33), 14, [glass, chrome, black]))
        st.append(tube([(s * 0.08, 0.80, 0.42), (s * 0.15, 0.80, 0.42)], [0.026, 0.032], amber, 8))
    st.append(tube([(-0.09, 0.90, 0.35), (0.09, 0.90, 0.35)], 0.022, chrome, 8))
    st.append(turned([(0.0001, 0.105), (0.072, 0.09), (0.085, 0.07), (0.088, 0.03), (0.06, -0.04), (0.0001, -0.055)], lamp, "z", (0, 0.86, 0.43), 18, [lamp, chrome, paint, paint, paint]))
    st.append(turned([(0.0001, 0.02), (0.045, 0.018), (0.048, -0.01)], black, "y", (0, 0.965, 0.40), 14, [glass, black]))
    arc = [(0.335 * math.cos(math.radians(t)), 0.335 * math.sin(math.radians(t))) for t in range(18, 160, 14)]
    v, f = [], []
    for c, s in arc:
        v += [(-0.055, r + s, ax + c), (-0.028, r + s + 0.013, ax + c * 1.02), (0.028, r + s + 0.013, ax + c * 1.02), (0.055, r + s, ax + c)]
    for i in range(len(arc) - 1):
        for k in range(3):
            q = (i * 4 + k, i * 4 + k + 1, i * 4 + 5 + k, i * 4 + 4 + k)
            f += [q[::-1], q]
    st.append(mesh("guard", v, f, paint))
    # wheel with spokes
    w = [turned([(r - 0.055, -0.024), (r - 0.03, -0.034), (r - 0.006, -0.02), (r, 0.0), (r - 0.006, 0.02), (r - 0.03, 0.034), (r - 0.055, 0.024), (r - 0.062, 0.018), (r - 0.062, -0.018), (r - 0.055, -0.024)], rubber, "x", (0, 0, 0), 28, [rubber] * 6 + [chrome] * 3)]
    w.append(turned([(0.0001, -0.05), (0.052, -0.045), (0.055, 0.045), (0.0001, 0.05)], steel, "x", (0, 0, 0), 14))
    for k in range(18):
        a, b = k / 18 * math.tau, (k + (0.7 if k % 2 else -0.7)) / 18 * math.tau
        x = 0.03 if k % 2 else -0.03
        w.append(tube([(x, math.cos(a) * 0.05, math.sin(a) * 0.05), (0, math.cos(b) * (r - 0.06), math.sin(b) * (r - 0.06))], 0.0028, chrome, 3, caps=False))
    return {"body": o, "steer": st, "wheel": w}, {
        "wheels": [[0, r, ax, 1], [0, r, bx, 0]], "r": r, "axis": [0.5, 0.36], "size": [0.3, 0.45, 0.92],
        "seats": [["ride", 0, 0.80, -0.22], ["pillion", 0, 0.81, -0.58], ["pillion", 0, 0.81, -0.86]], "door": [0.8, -0.1]}


# ================================================================ the rickshaw of the first game, in the colours of Surjani
def rickshaw():
    bpy.ops.object.select_all(action="DESELECT")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, "rickshaw.glb"))
    new = [o for o in bpy.data.objects if o not in before]
    kinds = {"paint_body": paint, "body": Look("17171a", PAINT), "dull": Look("3a3a3c", PLAIN), "chrome": chrome, "canopy": Look("1d1b1b", PLASTER), "glass_tinted": glass,
             "lens": Look("c9cdcf", PAINT), "headlight_l": lamp, "headlight_r": lamp, "indicator_l": amber, "indicator_r": amber, "taillight": redlamp, "brakelight": redlamp, "sticker": Look("17171a", PAINT), "flower": Look("e8c23a")}
    parts = {"body": [], "steer": [], "wheel": []}
    wheels = {}
    for o in list(new):
        if o.type != "MESH":
            bpy.data.objects.remove(o)
            continue
        old = [m.name.split(".")[0] for m in o.data.materials]
        if "flower" in old:  # a blank yellow card on the windscreen that nobody could explain
            import bmesh
            bm = bmesh.new(); bm.from_mesh(o.data)
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if old[f.material_index] == "flower"], context="FACES")
            bm.to_mesh(o.data); bm.free()
        ca = o.data.color_attributes.active_color
        name = o.name
        # white means "colour comes from the material"; other colours are kept as looks of their own
        cols = np.zeros(len(ca.data) * 4)
        ca.data.foreach_get("color", cols)
        cols = cols.reshape(-1, 4)
        step = [p.loop_start for p in o.data.polygons] if ca.domain == "CORNER" else [o.data.loops[p.loop_start].vertex_index for p in o.data.polygons]
        picks, names = [], []
        for p, i in zip(o.data.polygons, step):
            l = kinds[old[p.material_index]]
            c = cols[i, :3]
            if old[p.material_index] in ("body", "dull", "canopy"):
                l = Look(tuple(float(round(v * 12) / 12) for v in np.sqrt(np.clip(c, 0, 1)) ** 2) if c.max() > 0.05 else (0.012, 0.012, 0.013), l.layer)
                if c[0] > 0.6 and c[1] > 0.25 and c[2] < 0.1:
                    l = paint
            n = look_id(l)
            if n not in names:
                names.append(n)
            picks.append(names.index(n))
        o.data.materials.clear()
        for n in names:
            o.data.materials.append(bpy.data.materials.get(f"look{n}") or bpy.data.materials.new(f"look{n}"))
        o.data.polygons.foreach_set("material_index", picks)
        o.parent = None
        bpy.context.view_layer.update()
        M = o.matrix_world.copy()
        if name.startswith("wheel"):
            wheels[name] = M.translation.copy()
            if name.startswith("wheel_rl"):
                M.translation = (0, 0, 0)
                o.data.transform(M); o.matrix_world.identity()
                parts["wheel"].append(o)
            else:
                bpy.data.objects.remove(o)
            continue
        o.data.transform(M)
        o.matrix_world.identity()
        parts["steer" if name.startswith("steering") else "body"].append(o)
    print("rickshaw wheels", {k: tuple(round(c, 3) for c in v) for k, v in wheels.items()})
    # white lozenges along the edge of the hood
    for s in (-1, 1):
        for k in range(9):
            z = 0.55 - k * 0.15
            q = [(s * 0.672, 1.56, z + 0.055), (s * 0.672, 1.60, z), (s * 0.672, 1.56, z - 0.055), (s * 0.672, 1.52, z)]
            parts["body"].append(mesh("lozenge", q, [(0, 1, 2, 3) if s > 0 else (3, 2, 1, 0)], white))
    for k in range(8):
        x = -0.49 + k * 0.14
        parts["body"].append(mesh("lozenge", [(x + 0.055, 1.06, -1.395), (x, 1.10, -1.395), (x - 0.055, 1.06, -1.395), (x, 1.02, -1.395)], [(0, 1, 2, 3)], white))
    return parts, {
        "wheels": [[0, 0.215, 1.05, 1], [0.555, 0.215, -1.05, 0], [-0.555, 0.215, -1.05, 0]], "r": 0.215, "axis": [0.97, 0.74], "fork": 1.05, "size": [0.66, 0.85, 1.38],
        "seats": [["rickshaw", 0, 0.72, 0.10], ["sit", 0.27, 0.70, -0.62], ["sit", -0.27, 0.70, -0.62]], "door": [1.25, 0.1]}


# ---------------------------------------------------------------- out
floor = bpy.data.meshes.new("floor")
floor.from_pydata([(-6, -6, 0), (6, -6, 0), (6, 6, 0), (-6, 6, 0)], [], [(0, 1, 2, 3)])
floor = bpy.data.objects.new("floor", floor)
scene.collection.objects.link(floor)
blob, table = bytearray(), {}


def lighter(o, count):
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n <= count:
        return o
    c = o.copy()
    c.data = o.data.copy()
    scene.collection.objects.link(c)
    bpy.ops.object.select_all(action="DESELECT")
    c.select_set(True)
    bpy.context.view_layer.objects.active = c
    # single pieces are not joined: weld first, or thin parts tear
    m = c.modifiers.new("w", "WELD"); m.merge_threshold = 0.001
    bpy.ops.object.modifier_apply(modifier="w")
    m = c.modifiers.new("d", "DECIMATE"); m.ratio = count / n; m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier="d")
    c.data.set_sharp_from_angle(angle=math.radians(38))
    return c


def bake(o, stands):
    me = o.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    me.color_attributes.new("AO", "FLOAT_COLOR", "CORNER")
    me.color_attributes.active_color_index = me.color_attributes.render_color_index = 0
    for x in scene.objects:
        x.hide_render = x is not o and not (stands and x is floor)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type="AO")


def export(o):
    me = o.data
    me.calc_loop_triangles()
    ao = np.zeros(len(me.loops) * 4)
    me.color_attributes["AO"].data.foreach_get("color", ao)
    ao = ao.reshape(-1, 4)[:, 0]
    looks = [LOOKS[int(m.name.split(".")[0][4:])] for m in me.materials]
    keys, verts, idx = {}, [], []
    for t in me.loop_triangles:
        colour, layer = looks[me.polygons[t.polygon_index].material_index]
        for li in t.loops:
            v, n = me.vertices[me.loops[li].vertex_index].co, me.corner_normals[li].vector
            g = (-v.x, v.z, -v.y)
            a = (abs(n[0]), abs(n[2]), abs(n[1]))
            k = a.index(max(a))
            uv = ((g[2] if k == 0 else g[0]) / 2, (g[2] if k == 1 else g[1]) / 2)
            shade = 0.3 + 0.7 * min(1, ao[li])
            row = (*(round(c, 4) for c in g), round(-n[0], 2), round(n[2], 2), round(-n[1], 2), round(uv[0], 2), round(uv[1], 2), *(round(math.sqrt(max(0, min(1, c)) * shade) * 255) for c in colour), layer)
            if row not in keys:
                keys[row] = len(verts)
                verts.append(row)
            idx.append(keys[row])
    a = np.array(verts)
    e = {"v": len(a), "at": len(blob)}
    blob.extend(a[:, 0:3].astype("<f4").tobytes())
    blob.extend(a[:, 6:8].astype("<f4").tobytes())
    blob.extend(np.column_stack([np.round(a[:, 3:6] * 127), np.zeros(len(a))]).astype("<i1").tobytes())
    blob.extend(a[:, 8:12].astype("<u1").tobytes())
    e["idx"], e["i"] = len(blob), len(idx)
    blob.extend(np.array(idx, "<u2").tobytes())
    while len(blob) % 4:
        blob.append(0)
    return e


BUDGET = {"body": (18000, 3400, 620), "steer": (4200, 900, 150), "wheel": (1700, 260, 48), "glass": (400, 40, 20)}
# They stand in rows before the shops, so their second form has to be cheap
SMALL = {"body": (2600, 1250, 420), "steer": (1000, 380, 110), "wheel": (700, 150, 40)}
for name, make in (("motorcycle", motorcycle), ("rickshaw", rickshaw), ("hatchback", hatchback), ("van", van)):
    parts, info = make()
    entry = {**info, "parts": {}}
    for k, objs in parts.items():
        if not objs:
            continue
        whole = join(objs, f"{name}_{k}")
        lods = []
        for count in (SMALL if name == "motorcycle" else BUDGET)[k]:
            o = lighter(whole, count)
            bake(o, k in ("body", "steer"))
            lods.append(export(o))
        entry["parts"][k] = lods
    table[name] = entry
    print(name, {k: [l["i"] // 3 for l in v] for k, v in entry["parts"].items()})
out = os.path.join(HERE, "../../public/packs")
with open(os.path.join(out, "cars.bin"), "wb") as f:
    f.write(blob)
with open(os.path.join(out, "cars.json"), "w") as f:
    json.dump(table, f, separators=(",", ":"))
print(f"{len(blob) / 1024:.0f} KB")
