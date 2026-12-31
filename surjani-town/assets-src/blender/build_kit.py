"""Builds the kit in Blender, bakes the shade of corners into it, writes public/packs/kit.json and kit.bin.

Usage: python3 assets-src/blender/build_kit.py [--sheet folder] [--only name,name]
Every part comes twice: full and light (LOD1). Needs `pip install bpy`.
"""
import json
import math
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import shapes  # noqa: E402
from street_parts import KIT, LEAF, ONGROUND  # noqa: E402

args = sys.argv[1:]
only = args[args.index("--only") + 1].split(",") if "--only" in args else list(KIT)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 24
scene.world = bpy.data.worlds.new("sky")
scene.world.light_settings.distance = 0.7
scene.render.bake.target = "VERTEX_COLORS"


def plane(name, pts):
    m = bpy.data.meshes.new(name)
    m.from_pydata(pts, [], [(0, 1, 2, 3)])
    o = bpy.data.objects.new(name, m)
    scene.collection.objects.link(o)
    return o


# Blender: z up, y into the wall. Both stand only for the shade they throw
floor = plane("floor", [(-40, -40, -0.004), (40, -40, -0.004), (40, 40, -0.004), (-40, 40, -0.004)])
wall = plane("wall", [(-9, 0.005, -9), (9, 0.005, -9), (9, 0.005, 40), (-9, 0.005, 40)])
HOLES = ("gate", "door", "vent", "window", "shop")  # set into an opening: no wall behind


def to_object(name, part):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(x, -z, y) for x, y, z in part.verts], [], part.faces)
    for n, k in (("face_no", "INT"),):
        a = me.attributes.new(n, k, "FACE")
        a.data.foreach_set("value", list(range(len(part.faces))))
    uv = me.uv_layers.new(name="UV")
    uv.data.foreach_set("uv", [c for f in part.uvs for p in f for c in p])
    # Weld, so that round things get round normals and bakes share corners
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.set_sharp_from_angle(angle=math.radians(38))
    me.color_attributes.new("AO", "FLOAT_COLOR", "CORNER")
    me.color_attributes.active_color_index = me.color_attributes.render_color_index = 0
    me.materials.append(bpy.data.materials.new(name))
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


blob, table = bytearray(), {}


def export(name, part, obj):
    me = obj.data
    me.calc_loop_triangles()
    numbers = np.zeros(len(me.polygons), int)
    me.attributes["face_no"].data.foreach_get("value", numbers)
    ao = np.zeros(len(me.loops) * 4)
    me.color_attributes["AO"].data.foreach_get("color", ao)
    ao = ao.reshape(-1, 4)[:, 0]
    uv = np.zeros(len(me.loops) * 2)
    me.uv_layers["UV"].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    keys, verts, solid, leaves = {}, [], [], []
    for t in me.loop_triangles:
        look = part.looks[numbers[t.polygon_index]]
        ids = []
        for li in t.loops:
            v, n = me.vertices[me.loops[li].vertex_index].co, me.corner_normals[li].vector
            shade = 1.0 if look.layer == LEAF else 0.25 + 0.75 * min(1, ao[li])
            if look.layer == LEAF:  # leaves are lit as the ball they form
                c = np.array([v.x, v.y, v.z - me["mid"]])
                n = c / (np.linalg.norm(c) or 1)
                shade = 0.55 + 0.45 * min(1, np.linalg.norm(c / np.array([me["wide"], me["wide"], me["tall"]])))
            row = (round(v.x, 4), round(v.z, 4), round(-v.y, 4), round(n[0], 2), round(n[2], 2), round(-n[1], 2), round(uv[li][0], 4), round(uv[li][1], 4),
                   *(round(c, 4) for c in look.colour), round(float(shade), 2), look.layer, look.slot)
            if row not in keys:
                keys[row] = len(verts)
                verts.append(row)
            ids.append(keys[row])
        (leaves if look.layer == LEAF else solid).append(ids)
    a = np.array(verts, float)
    entry = {"v": len(a), "at": len(blob)}
    blob.extend(a[:, 0:3].astype("<f4").tobytes())
    blob.extend(a[:, 6:8].astype("<f4").tobytes())
    blob.extend(np.round(a[:, 3:6] * 127).astype("<i1").tobytes())
    blob.extend(np.round(np.sqrt(a[:, 8:12]) * 255).clip(0, 255).astype("<u1").tobytes())  # square roots keep the darks
    blob.extend(a[:, 12:14].astype("<u1").tobytes())
    while len(blob) % 4:
        blob.append(0)
    entry["i"], entry["solid"], entry["leaf"] = len(blob), len(solid) * 3, len(leaves) * 3
    blob.extend(np.array([i for t in solid + leaves for i in t], "<u2").tobytes())
    while len(blob) % 4:
        blob.append(0)
    lo, hi = a[:, 0:3].min(0), a[:, 0:3].max(0)
    entry["box"] = [round(float(v), 3) for v in (*lo, *hi)]
    return entry


objects = {}
for name in only:
    for lod in (0, 1):
        shapes.LITE[0] = lod == 1
        part = KIT[name]()
        if not part.faces:
            continue
        key = name if lod == 0 else name + "_1"
        o = to_object(key, part)
        leafy = [v for f, l in zip(part.faces, part.looks) if l.layer == LEAF for v in f]
        if leafy:
            p = np.array([part.verts[i] for i in leafy])
            o.data["mid"] = float((p[:, 1].min() * 0.6 + p[:, 1].max() * 0.4))
            o.data["wide"] = float(np.abs(p[:, [0, 2]]).max())
            o.data["tall"] = float((p[:, 1].max() - p[:, 1].min()) / 2)
        floor.hide_render = name not in ONGROUND
        wall.hide_render = name in ONGROUND or name.startswith(HOLES)
        for x in scene.objects:
            x.select_set(False)
            if x not in (floor, wall):
                x.hide_render = x is not o
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(type="AO")
        table[key] = export(key, part, o)
        objects[key] = (o, part)

if "--only" not in args:
    out = os.path.join(HERE, "../../public/packs")
    with open(os.path.join(out, "kit.bin"), "wb") as f:
        f.write(blob)
    with open(os.path.join(out, "kit.json"), "w") as f:
        json.dump(table, f, separators=(",", ":"))
print(f"{len(table)} meshes, {len(blob) / 1024:.0f} KB")
for k in only:
    a, b = table[k], table.get(k + "_1")
    print(f"{k}: {(a['solid'] + a['leaf']) // 3} / {(b['solid'] + b['leaf']) // 3 if b else 0}", end="; ")
print()

if "--sheet" in args:
    from sheet import render_sheet
    render_sheet(scene, objects, [floor, wall], args[args.index("--sheet") + 1], LEAF)
