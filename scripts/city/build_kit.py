"""Builds the parts of a city in Blender, bakes the soft shade of their corners into the
vertex colours and writes them out for `pack-kit.mjs`.

Usage: python build_kit.py <kit module, e.g. kit_newyork> <out folder> [--picture file.png]
Needs the `bpy` package (Blender 5.3 as a Python module). A tool for the build only.
"""
import importlib
import json
import math
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
name, out = sys.argv[1], sys.argv[2]
import shapes  # noqa: E402

parts = dict(importlib.import_module(name).KIT)
STANDING = set(importlib.import_module(name).STANDING)
# Once more with the light versions of what makes up a wall
WALL_PARTS = ('win', 'glass', 'quoin', 'cornice', 'parapet', 'belt', 'shop', 'shutter', 'garage', 'entry', 'gwin')
shapes.LITE[0] = True
for module in ('kit_newyork', name):
    if module in sys.modules:
        importlib.reload(sys.modules[module])
for key, part in sys.modules[name].KIT.items():
    if key.startswith(WALL_PARTS):
        parts[key + '_lite'] = part
        if key in STANDING:
            STANDING.add(key + '_lite')

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 48
scene.world = bpy.data.worlds.new('sky')
scene.world.light_settings.distance = 0.9
scene.render.bake.target = 'VERTEX_COLORS'

ground = bpy.data.meshes.new('ground')
ground.from_pydata([(-9, -9, -0.001), (9, -9, -0.001), (9, 9, -0.001), (-9, 9, -0.001)], [], [(0, 1, 2, 3)])
ground = bpy.data.objects.new('ground', ground)
scene.collection.objects.link(ground)


def to_object(key, part):
    mesh = bpy.data.meshes.new(key)
    # Blender's z is up and its y runs into the wall
    mesh.from_pydata([(x, -z, y) for x, y, z in part.verts], [], part.faces)
    mesh.color_attributes.new('AO', 'FLOAT_COLOR', 'CORNER')
    mesh.color_attributes.active_color_index = 0
    mesh.color_attributes.render_color_index = 0
    material = bpy.data.materials.new(key)
    mesh.materials.append(material)
    obj = bpy.data.objects.new(key, mesh)
    scene.collection.objects.link(obj)
    return obj


manifest, blobs = {}, []
offset = 0
for key, part in parts.items():
    obj = to_object(key, part)
    ground.hide_render = key not in STANDING
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.bake(type='AO')
    mesh = obj.data
    ao = np.empty(len(mesh.loops) * 4, dtype=np.float32)
    mesh.color_attributes['AO'].data.foreach_get('color', ao)
    ao = ao.reshape(-1, 4)[:, 0]
    pos, normal, colour, uv, index = [], [], [], [], []
    for face, polygon in enumerate(mesh.polygons):
        n = polygon.normal
        base = len(pos)
        for k, loop in enumerate(polygon.loop_indices):
            v = part.verts[part.faces[face][k]]
            pos.append(v)
            normal.append((n.x, n.z, -n.y))
            # Never fully black: light also comes back from the street
            shade = 0.45 + 0.55 * min(1.0, float(ao[loop]) * 1.04)
            colour.append([c * shade for c in part.colours[face]] + [part.kinds[face]])
            uv.append(part.uvs[face][k])
        for k in range(1, len(polygon.loop_indices) - 1):
            index += [base, base + k, base + k + 1]
    entry = {'triangles': len(index) // 3}
    for label, data, kind in (('position', pos, np.float32), ('normal', normal, np.float32), ('color', colour, np.float32), ('uv', uv, np.float32), ('index', index, np.uint32)):
        blob = np.asarray(data, dtype=kind).tobytes()
        entry[label] = [offset, len(blob)]
        blobs.append(blob)
        offset += len(blob)
    manifest[key] = entry
    bpy.data.objects.remove(obj)
    print(key, entry['triangles'], 'triangles, shade', round(float(ao.min()), 2), '-', round(float(ao.max()), 2), flush=True)

os.makedirs(out, exist_ok=True)
with open(os.path.join(out, 'kit.bin'), 'wb') as f:
    f.write(b''.join(blobs))
with open(os.path.join(out, 'kit.json'), 'w') as f:
    json.dump(manifest, f)
print('total', sum(m['triangles'] for m in manifest.values()))
