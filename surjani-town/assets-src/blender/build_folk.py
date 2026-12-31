"""People near the eye, from the originals of Microsoft Rocketbox (MIT), dressed and coloured for Karachi.
python3 build_folk.py <clone of the Rocketbox repository> [name ...]  ->  public/packs/folk/<name>.glb
Bones: body, fingers and eyes. Face: shapes for blinking, talking, smiling. Movements: the recorded ones of the library, laid on each body.
"""
import glob, os, sys, tempfile
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
BOX, WANT = sys.argv[1], sys.argv[2:]
OUT = os.path.join(HERE, "../../public/packs/folk")
TMP = tempfile.mkdtemp()
EDGE = 1.752
SHAPES = {"AK_09_EyeBlinkLeft": "blinkL", "AK_10_EyeBlinkRight": "blinkR", "AK_25_JawOpen": "jaw", "AA_VI_10_aa": "aa", "AA_VI_13_O": "oh", "AA_VI_01_PP": "pp", "AA_VI_12_I": "ih",
          "AK_44_MouthSmileLeft": "smileL", "AK_45_MouthSmileRight": "smileR", "AK_03_BrowInnerUp": "brow"}

FOLK = {
    # the player: a young man, cap, slate blue kameez shalwar
    "player": dict(body="Male_Adult_15", head="Male_Adult_17", cloth=(0.30, 0.37, 0.43), skin=(0.95, 0.90, 0.86),
                   clips={"idle": "m_idle_neutral_02", "talk": "m_gestic_talk_neutral_02:480-860", "walk": "m_walk_neutral"}),
    # the elder: grey beard, embroidered cap, white kameez shalwar, waistcoat
    "elder": dict(body="Male_Adult_15", head="Male_Adult_05", cap="Male_Adult_15", cloth=(0.80, 0.785, 0.75), skin=(0.66, 0.535, 0.42), eyes=(0.62, 0.30, 0.13), vest=(0.055, 0.052, 0.05),
                  clips={"idle": "m_idle_neutral_03:0-600", "talk": "m_gestic_talk_relaxed_01", "walk": "m_walk_slow_01"}),
    # a woman in dupatta
    "woman": dict(body="Female_Adult_06", head="Female_Adult_06", kameez=(0.07, 0.25, 0.26), dupatta=(0.80, 0.42, 0.36), skin=(0.90, 0.82, 0.76),
                  clips={"idle": "f_idle_neutral_01", "talk": "f_gestic_talk_neutral_02:0-600", "walk": "f_walk_neutral_01"}),
}

# where the picture of the eye lies in the head's sheet, if not at the usual place
EYE = {"Male_Adult_17": (0.188, 0.715)}


# ---------------------------------------------------------------- pictures

def tga(name, part, kind):
    d = glob.glob(f"{BOX}/Assets/Avatars/*/{name}/Textures/*_{part}_{kind}.tga")
    im = Image.open(d[0]); return np.asarray(im.convert("RGBA" if kind == "color" and "A" in im.getbands() else "RGB")).astype(np.float32) / 255


lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
gam = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-6) ** (1 / 2.4) - 0.055)
soft = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def blur(a, r):
    return np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255


def hue(c):
    mx, mn = c[..., :3].max(-1), c[..., :3].min(-1); return (mx - mn) / np.maximum(mx, 1e-3), mx


def is_skin(c):
    """red over green over blue, neither grey nor black"""
    s, v = hue(c); return blur(soft(0.22, 0.38, s) * soft(0.16, 0.34, v) * (c[..., 0] > c[..., 1]) * (c[..., 1] > c[..., 2] * 0.98), 1.5)


def print_cloth(shape, step, seed, two=False):
    """A small block print, sown in rows: petals round a dot. 0 cloth, 1 print"""
    h, w = shape; y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    row = np.floor(y / step); u = (x + (row % 2) * step / 2) % step - step / 2; v = y % step - step / 2
    r, a = np.hypot(u, v) / step, np.arctan2(v, u)
    f = soft(0.03, 0.0, r - 0.17 - 0.09 * np.cos(5 * a)) * soft(0.055, 0.075, r) + soft(0.045, 0.03, r)
    if two:  # and a fine stem between the rows
        f = np.maximum(f, 0.8 * soft(0.02, 0.0, np.abs(v / step - 0.5 + 0.06 * np.sin(u / step * 12.57)) - 0.012) + 0.8 * soft(0.02, 0.0, np.abs(v / step + 0.5 + 0.06 * np.sin(u / step * 12.57)) - 0.012))
    return np.clip(f, 0, 1)


def weave(shape, seed=1):
    r = np.random.default_rng(seed); h, w = shape
    warp, weft = r.normal(0, 1, (1, w)), r.normal(0, 1, (h, 1)); y, x = np.mgrid[0:h, 0:w]
    return (1 + 0.018 * warp * (x + y & 1) + 0.018 * weft * (x + y + 1 & 1) + 0.012 * r.normal(0, 1, (h, w))).astype(np.float32)[..., None]


def save(a, name, size, data=False):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).resize(size if isinstance(size, tuple) else (size, size), Image.LANCZOS)
    p = f"{TMP}/{name}.png"; im.save(p)
    i = bpy.data.images.load(p); i.name = name
    if data: i.colorspace_settings.name = "Non-Color"
    return i


def rough(spec, base, k):
    """The library's gloss picture: bright is smooth. Red: shade, green: roughness, blue: metal"""
    s = spec.max(-1); g = np.clip(base - s * k, 0.28, 1); return np.stack([np.ones_like(g), g, np.zeros_like(g)], -1)


def dye(c, mask, to):
    """The folds stay, the colour changes"""
    l = lin(c[..., :3]); lum = l @ np.array([0.3, 0.59, 0.11], np.float32); mid = np.median(lum[mask > 0.5])
    k = (lum / mid) ** 1.12
    out = np.array(to, np.float32) * k[..., None]
    return l * (1 - mask[..., None]) + out * mask[..., None]


# ---------------------------------------------------------------- bodies

def bring(path):
    before = set(bpy.data.objects); acts = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    return new, [a for a in bpy.data.actions if a not in acts]


def avatar(name):
    new, acts = bring(glob.glob(f"{BOX}/Assets/Avatars/*/{name}/Export/{name}_facial.fbx")[0])
    arm = next(o for o in new if o.type == "ARMATURE"); me = next(o for o in new if o.type == "MESH")
    for o in new: o.animation_data_clear()
    if me.data.shape_keys: me.data.shape_keys.animation_data_clear()
    for a in acts: bpy.data.actions.remove(a)
    bpy.context.view_layer.update()
    A, M = arm.matrix_world.copy(), me.matrix_world.copy()
    for m in me.modifiers: m.show_viewport = False
    me.parent = None; me.data.transform(M, shape_keys=True); me.matrix_world = Matrix()
    arm.data.transform(A); arm.matrix_world = Matrix()
    return arm, me


def keep_faces(me, test):
    bm = bmesh.new(); bm.from_mesh(me.data); uv = bm.loops.layers.uv.active
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not test(f, uv)], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(me.data); bm.free()


def shift(me, by):
    me.data.transform(Matrix.Translation(by), shape_keys=True)


def slim_keys(me):
    ks = me.data.shape_keys
    if not ks: return
    for k in list(ks.key_blocks)[1:]:
        if k.name in SHAPES: k.name = SHAPES[k.name]
        else: me.shape_key_remove(k)
    ks.key_blocks[0].name = "Basis"


FACE = lambda n: any(w in n for w in ("Jaw", "Lip", "Tongue", "Mouth", "Masseter", "Caninus", "Blink", "Cheek", "yebrow", "MNose")) or n.endswith("Nub")


def slim_bones(arm, meshes):
    gone = [b.name for b in arm.data.bones if FACE(b.name)]
    for me in meshes:
        head = me.vertex_groups.get("Bip01 Head") or me.vertex_groups.new(name="Bip01 Head"); ids = {g.index for g in me.vertex_groups if g.name in gone}
        for v in me.data.vertices:
            w = sum(g.weight for g in v.groups if g.group in ids)
            if w > 0: head.add([v.index], w, "ADD")
        for n in gone:
            if g := me.vertex_groups.get(n): me.vertex_groups.remove(g)
    bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode="EDIT")
    for n in gone: arm.data.edit_bones.remove(arm.data.edit_bones[n])
    bpy.ops.object.mode_set(mode="OBJECT")


def trim_vest(bm):
    """Four buttons and three pocket edges, set on the cloth where it is and moving with it. Their colours lie in two corners of the sheet that the waistcoat does not use."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromBMesh(bm); deform = bm.verts.layers.deform.active; uv = bm.loops.layers.uv.active; cloth = list(bm.verts)
    def add(rows, spot, close=False):
        made = []
        for co in rows:
            v = bm.verts.new(co); w = min(cloth, key=lambda q: (q.co - v.co).length_squared)
            for g, k in w[deform].items(): v[deform][g] = k
            made.append(v)
        return made
    def face(vs, spot, front=True):
        f = bm.faces.new(vs); f.normal_update()
        if (f.normal.y > 0) == front: f.normal_flip()
        for l in f.loops: l[uv].uv = spot
    def hit(x, z):
        at, n, *_ = tree.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0))); return at
    for z in (0.90, 0.98, 1.06, 1.135):
        c = hit(0.030, z)
        if not c: continue
        ring = lambda r, out: add([c + Vector((r * np.cos(a), -out, r * np.sin(a))) for a in np.linspace(0, 2 * np.pi, 11)[:-1]], None)
        a, b, d = ring(0.0095, -0.001), ring(0.0088, 0.0045), ring(0.0050, 0.0030)
        for q, r in ((a, b), (b, d)):
            for i in range(10): face([q[i], q[(i + 1) % 10], r[(i + 1) % 10], r[i]], (0.01, 0.01))
        face(d, (0.01, 0.01))
    for x0, x1, z, tilt in ((0.062, 0.150, 0.955, 0.012), (-0.150, -0.062, 0.955, -0.012), (0.075, 0.140, 1.255, 0.008)):
        xs = np.linspace(x0, x1, 7); rows = []
        for dz, out in ((-0.001, -0.001), (0.0, 0.0045), (0.013, 0.0045), (0.014, -0.001)):
            pts = [hit(x, z + dz + tilt * (x - x0) / (x1 - x0)) for x in xs]
            if not all(pts): break
            rows.append(add([q + Vector((0, -out, 0)) for q in pts], None))
        for a, b in zip(rows, rows[1:]):
            for i in range(6): face([a[i], a[i + 1], b[i + 1], b[i]], (0.05, 0.01))


def waistcoat(body):
    """A shell over the kameez, cut along straight seams"""
    new = body.copy(); new.data = body.data.copy(); new.name = "vest"; bpy.context.scene.collection.objects.link(new)
    if new.data.shape_keys: new.shape_key_clear()
    names = {g.index: g.name for g in new.vertex_groups}
    arm_of = [sum(g.weight for g in v.groups if any(k in names[g.group] for k in ("UpperArm", "Forearm", "Hand", "Finger"))) for v in new.data.vertices]
    bm = bmesh.new(); bm.from_mesh(new.data); bm.verts.ensure_lookup_table(); lay = bm.verts.layers.float.new("arm")
    for v in bm.verts: v[lay] = arm_of[v.index]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < 0.70 or f.calc_center_median().z > 1.60 or sum(v[lay] for v in f.verts) / len(f.verts) > 0.9], context="FACES")
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=1, smooth=0.25, use_grid_fill=True)
    front = lambda co: co.y < -0.02
    def cut(co, no, only=None):
        g = [f for f in bm.faces if not only or only(f.calc_center_median())]; geom = g + list({e for f in g for e in f.edges}) + list({v for f in g for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=Vector(no).normalized(), clear_outer=False, clear_inner=False)
        side = lambda f: (f.calc_center_median() - Vector(co)).dot(Vector(no)) > 0
        return side
    # hem, front opening with a V at the neck, armholes
    s = cut((0, 0, 0.80), (0, 0, -1)); drop = [f for f in bm.faces if s(f)]
    bmesh.ops.delete(bm, geom=drop, context="FACES")
    for sign in (1, -1):
        # the V: from the third button up to the side of the neck
        n = Vector((-sign * 0.36, 0, 0.085)); at = Vector((sign * 0.012, 0, 1.16))
        cut(at, n, front)
        cut(Vector((sign * 0.012, 0, 0)), (-sign, 0, 0), front)
    def open_(f):
        c = f.calc_center_median()
        if not front(c): return False
        x = abs(c.x); return x < 0.012 or (c.z > 1.16 and x < 0.012 + (c.z - 1.16) * 0.085 / 0.36)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if open_(f)], context="FACES")
    for sign in (1, -1): cut(Vector((sign * 0.205, 0, 1.40)), (sign, 0, 0.30))
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if (abs(f.calc_center_median().x) - 0.205) + (f.calc_center_median().z - 1.40) * 0.30 > 0], context="FACES")
    # round the neck, below the collar
    for i in range(12):
        a = i / 12 * 6.2832; cut(Vector((0.082 * np.cos(a), 0.012 + 0.088 * np.sin(a), 1.5)), (-np.cos(a), -np.sin(a), 0), lambda c: c.z > 1.38)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z > 1.38 and np.hypot(f.calc_center_median().x / 0.082, (f.calc_center_median().y - 0.012) / 0.088) < 1.0], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.normal_update()
    # away from the body, smoothed so that it hangs like thicker cloth
    for v in bm.verts: v.co += v.normal * (0.016 + 0.010 * max(0, 1.05 - v.co.z))
    inner = [v for v in bm.verts if not v.is_boundary]
    for _ in range(5): bmesh.ops.smooth_vert(bm, verts=inner, factor=0.4, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    rim = bmesh.ops.extrude_edge_only(bm, edges=[e for e in bm.edges if e.is_boundary])
    for v in [g for g in rim["geom"] if isinstance(g, bmesh.types.BMVert)]:
        q = sum((e.other_vert(v).normal for e in v.link_edges if not e.is_boundary), Vector()); v.co -= q.normalized() * 0.013 if q.length > 0 else Vector()
    trim_vest(bm)
    bm.to_mesh(new.data); bm.free()
    for p in new.data.polygons: p.use_smooth = True
    # what lies beneath gives way
    for v, a in zip(body.data.vertices, arm_of):
        k = min(1, max(0, (1.43 - v.co.z) / 0.05)) * min(1, max(0, (v.co.z - 0.84) / 0.06)) * min(1, max(0, (0.21 - abs(v.co.x)) / 0.05)) * (1 if v.co.y > -0.02 else min(1, max(0, (abs(v.co.x) - 0.09) / 0.04)))
        v.co -= v.normal * 0.02 * k
    return new


# ---------------------------------------------------------------- movements

# how far a hand at ease is bent at its three joints, degrees; the recordings keep the fingers almost straight
EASE = {"1": (30, 32, 22), "2": (38, 38, 24), "3": (43, 40, 26), "4": (46, 42, 28)}


def motion(arm, name, spec):
    """Turns of the recorded skeleton, laid on this one; places come from this one's own bones. A walk stays on the spot, its speed is written down."""
    file, _, cut = spec.partition(":")
    new, acts = bring(glob.glob(f"{BOX}/Assets/Animations/*/{file}.max.fbx")[0]); src = next(o for o in new if o.type == "ARMATURE"); s = bpy.context.scene
    n0, n1 = 1, int(src.animation_data.action.frame_range[1])
    if cut: a, b = map(int, cut.split("-")); n0, n1 = 1 + a, min(n1, 1 + b)
    s.render.fps = 30
    rest = {b.name: b.matrix_local.copy() for b in arm.data.bones}; order = [b.name for b in arm.data.bones]; up = {b.name: b.parent and b.parent.name for b in arm.data.bones}
    pb = arm.pose.bones; act = bpy.data.actions.new(name); arm.animation_data_create(); arm.animation_data.action = act
    if act.slots: arm.animation_data.action_slot = act.slots[0]
    walk = name == "walk"; frames = []
    for f in range(n0, n1 + 1):
        s.frame_set(f); frames.append({b: (src.matrix_world @ src.pose.bones[b].matrix) for b in order if b in src.pose.bones})
    a, b = frames[0]["Bip01 Pelvis"].translation, frames[-1]["Bip01 Pelvis"].translation; way = b - a if walk else Vector()
    for i, fr in enumerate(frames):
        done = {}
        for bn in order:
            local = rest[up[bn]].inverted() @ rest[bn] if up[bn] else rest[bn]; base = done[up[bn]] @ local if up[bn] else local
            if bn in fr and "Eye" not in bn:
                turn = fr[bn].to_quaternion(); at = base.translation.copy()
                if bn == "Bip01 Pelvis":
                    p = fr[bn].translation - way * (i / (len(frames) - 1)); at = Vector((p.x - a.x, p.y - a.y, p.z * rest[bn].translation.z / 0.90 if False else p.z))
                if "Finger" in bn and bn[-1].isdigit() and bn.split("Finger")[1][0] in EASE:
                    j = bn.split("Finger")[1]; k = 0 if len(j) == 1 else int(j[1]); own = fr[up[bn]].to_quaternion().inverted() @ turn; bent = np.degrees(own.to_euler("XYZ").z)
                    turn = done[up[bn]].to_quaternion() @ own @ Quaternion((0, 0, 1), np.radians(0.7 * max(0, EASE[j[0]][k] - bent)))
                want = Matrix.LocRotScale(at, turn, None)
            else: want = base
            done[bn] = want; q = base.inverted() @ want; pb[bn].rotation_mode = "QUATERNION"
            r = q.to_quaternion(); old = pb[bn].rotation_quaternion
            if i and old.dot(r) < 0: r.negate()
            pb[bn].rotation_quaternion = r; pb[bn].keyframe_insert("rotation_quaternion", frame=i)
            if bn == "Bip01 Pelvis": pb[bn].location = q.translation; pb[bn].keyframe_insert("location", frame=i)
    low = min(min(fr["Bip01 L Toe0"].translation.z, fr["Bip01 R Toe0"].translation.z) for fr in frames)
    for o in new: bpy.data.objects.remove(o)
    for q in acts: bpy.data.actions.remove(q)
    speed = way.length / ((len(frames) - 1) / 30)
    print("   ", name, file, len(frames), "frames", f"{speed:.2f} m/s", f"toe {low:.3f}")
    t = arm.animation_data.nla_tracks.new(); t.name = name; st = t.strips.new(name, 0, act); st.name = name
    if act.slots: st.action_slot = act.slots[0]
    arm.animation_data.action = None
    return speed


def material(name, colour, normal, orm, alpha=False, cloth=0):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; P = t.nodes["Principled BSDF"]
    def pic(im): n = t.nodes.new("ShaderNodeTexImage"); n.image = im; return n
    c = pic(colour); t.links.new(c.outputs[0], P.inputs["Base Color"])
    if alpha:
        t.links.new(c.outputs[1], P.inputs["Alpha"]); m.surface_render_method = "DITHERED"
    if normal:
        nm = t.nodes.new("ShaderNodeNormalMap"); t.links.new(pic(normal).outputs[0], nm.inputs["Color"]); t.links.new(nm.outputs[0], P.inputs["Normal"])
    if orm:
        sp = t.nodes.new("ShaderNodeSeparateColor"); t.links.new(pic(orm).outputs[0], sp.inputs[0]); t.links.new(sp.outputs[1], P.inputs["Roughness"]); t.links.new(sp.outputs[2], P.inputs["Metallic"])
    m.use_backface_culling = not alpha
    return m


def build(name, o):
    print("==", name)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    arm, body = avatar(o["body"]); arm.name = name
    mats = [m.name for m in body.data.materials]; at = lambda part: next((i for i, m in enumerate(mats) if part in m), -1)
    parts = []
    man = "vest" in o or "cloth" in o
    if o["head"] == o["body"]:
        head = body.copy(); head.data = body.data.copy(); bpy.context.scene.collection.objects.link(head); hm = mats
        keep_faces(head, lambda f, uv: "head" in hm[f.material_index])
        op = body.copy(); op.data = body.data.copy(); bpy.context.scene.collection.objects.link(op)
        keep_faces(op, lambda f, uv: "opacity" in hm[f.material_index]); parts.append((op, "opacity"))
    else:
        ha, head = avatar(o["head"]); hm = [m.name for m in head.data.materials]
        by = arm.data.bones["Bip01 Head"].head_local - ha.data.bones["Bip01 Head"].head_local; print("    head moves", tuple(round(v, 4) for v in by))
        shift(head, by)
        eyes = {n: (ha.data.bones[n].head_local + by, ha.data.bones[n].tail_local + by) for n in ("Bip01 LEye", "Bip01 REye")}
        bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode="EDIT")
        for n, (h, t) in eyes.items(): arm.data.edit_bones[n].head = h; arm.data.edit_bones[n].tail = t
        bpy.ops.object.mode_set(mode="OBJECT")
        if "cap" in o:
            cap = body.copy(); cap.data = body.data.copy(); bpy.context.scene.collection.objects.link(cap)
            on_cap = lambda f, uv: "head" in mats[f.material_index] and (lambda u, v: v < 0.38 and u > 0.12 and not (v < 0.17 and u < 0.37))(*(sum((l[uv].uv for l in f.loops), Vector((0, 0))) / len(f.loops)))
            keep_faces(cap, on_cap); parts.append((cap, "cap"))
        if "cap" in o:  # short hair that comes out under the edge of the cap
            op = head.copy(); op.data = head.data.copy(); bpy.context.scene.collection.objects.link(op)
            keep_faces(op, lambda f, uv: "opacity" in hm[f.material_index] and f.calc_center_median().z < EDGE); parts.append((op, "opacity")); print("    hair cards", len(op.data.polygons))
        keep_faces(head, lambda f, uv: "head" in hm[f.material_index])
    keep_faces(body, lambda f, uv: "body" in mats[f.material_index])
    body.shape_key_clear() if body.data.shape_keys else None
    slim_keys(head); parts += [(head, "head"), (body, "body")]
    for p, k in parts:
        if k in ("cap", "opacity") and p.data.shape_keys: p.shape_key_clear()
        p.name = k
    if "cap" in o:
        cap = next(p for p, k in parts if k == "cap"); vs = [v.co for v in cap.data.vertices]; mid = sum(vs, Vector()) / len(vs)
        for v in cap.data.vertices: v.co = mid + Vector(((v.co.x - mid.x) * 1.075, (v.co.y - mid.y) * 1.06, (v.co.z - mid.z) * 1.02)) + Vector((0, 0, o.get("lift", 0.0)))
    if "vest" in o: parts.append((waistcoat(body), "vest"))

    # colours
    skin = np.array(o["skin"], np.float32); S = 1024
    hc = tga(o["head"], "head", "color")[..., :3]; m = is_skin(hc)[..., None]; h = lin(hc); h = h * (1 - m) + h * skin * m
    # the eye lies in its own round: whites in the shade of the lids, the iris in the colour wanted
    eu, ev = EYE.get(o["head"], (0.262, 0.932)); H = hc.shape[0]; y, x = np.mgrid[0:H, 0:H]; r = np.hypot(x - eu * H, y - ev * H) / H
    white = soft(0.062, 0.045, r)[..., None]; h = h * (1 - white * (1 - np.array((0.50, 0.45, 0.41))))
    # teeth and gums lie in the shade of the lips, and no sky is mirrored in there
    mouth = blur(((x < 0.225 * H) & (y > 0.60 * H) & (r > 0.078)).astype(np.float32), 2)[..., None]; h = h * (1 - 0.72 * mouth)
    hr = rough(tga(o["head"], "head", "specular"), 0.74, 1.15); hr = hr * (1 - mouth) + np.array((1, 0.97, 0)) * mouth
    hr = np.maximum(hr, np.array((0, 0.62, 0)) * white)  # an eye under lids mirrors less sky than a ball in the open
    if "eyes" in o: ring = soft(0.0195, 0.0175, r)[..., None]; h = h * (1 - ring) + h.mean(-1, keepdims=True) * np.array(o["eyes"], np.float32) * ring
    if "dupatta" in o:
        s, v = hue(hc); w = blur(soft(0.17, 0.10, s) * soft(0.35, 0.5, v) * 1.0, 1.0); w[int(0.8 * len(w)):, : int(0.36 * len(w))] = 0
        d = dye(hc, w, o["dupatta"]); p = print_cloth(w.shape, 46, 1)[..., None] * w[..., None]; h = h * (1 - w[..., None]) + d * w[..., None]; h = h * (1 - 0.72 * p) + 0.72 * p * h * np.array((0.42, 0.16, 0.30)) * 1.6
    tex = {"head": (save(gam(h), name + "_head", S), save(tga(o["head"], "head", "normal"), name + "_head_n", S, True), save(hr, name + "_head_r", 512, True))}
    bc = tga(o["body"], "body", "color")[..., :3]; sk = is_skin(bc); H = len(bc)
    if man:
        zone = np.zeros(bc.shape[:2], np.float32); zone[int(0.70 * H):, : int(0.42 * H)] = 1; zone[int(0.70 * H):, int(0.58 * H):] = 1; zone[: int(0.835 * H)] = 0
        sa, va = hue(bc); mid = np.zeros_like(zone); mid[:, int(0.33 * H): int(0.67 * H)] = 1
        zone = zone * (1 - blur(mid * soft(0.24, 0.16, sa) * soft(0.40, 0.52, va), 2))  # the hem of the shirt reaches between hands and shoes
        cloth = 1 - zone; b = dye(bc, cloth, o["cloth"]) ; b = b * (1 - sk[..., None] * zone[..., None]) + b * skin * np.array((0.82, 0.86, 0.90)) * (sk * zone)[..., None]
    else:
        s, v = hue(bc); cloth = blur(soft(0.30, 0.42, s) * (bc[..., 0] - bc[..., 1] < 0.115) * soft(0.10, 0.2, v), 1.2); b = dye(bc, cloth, o["kameez"])
        p = print_cloth(cloth.shape, 64, 2, True)[..., None] * cloth[..., None]; b = b * (1 - 0.6 * p) + 0.6 * p * (b * 0.35 + np.array((0.55, 0.36, 0.13)) * (b.mean(-1, keepdims=True) / 0.2))
        b = b * (1 - sk[..., None] * (1 - cloth[..., None])) + b * skin * (sk * (1 - cloth))[..., None]
    b = b * (1 + (weave(cloth.shape) - 1) * cloth[..., None] * 2)
    tex["body"] = (save(gam(b), name + "_body", S * 2 if man else S * 2), save(tga(o["body"], "body", "normal"), name + "_body_n", S, True), save(rough(tga(o["body"], "body", "specular"), 0.95, 1.6), name + "_body_r", 512, True))
    if "cap" in o: tex["cap"] = (save(gam(lin(tga(o["cap"], "head", "color")[..., :3]) * np.array((1.35, 1.2, 1.0))), name + "_cap", 512), save(tga(o["cap"], "head", "normal"), name + "_cap_n", 512, True), None)
    if "vest" in o:
        r = np.random.default_rng(3); T = 2048; yy, xx = np.mgrid[0:T, 0:T]
        bone = ((np.where((xx // 12) % 2 == 0, xx + yy, xx - yy) % 6) < 3).astype(np.float32)  # herringbone
        wool = np.array(o["vest"], np.float32) * (0.72 + 0.62 * bone + 0.30 * blur(r.random((T, T)), 1.0))[..., None] * (1 + 0.5 * (blur(r.random((T, T)), 90)[..., None] - 0.5))
        fold = lin(bc).mean(-1, keepdims=True); wool = wool * (fold / np.median(fold)) ** 0.7
        n = T // 32; wool[-n:, :n] = (0.05, 0.028, 0.016); wool[-n:, n:3 * n] = np.array(o["vest"], np.float32) * 0.42  # buttons, pocket edges
        tex["vest"] = (save(gam(wool), name + "_vest", T), tex["body"][1], None)
    if "cap" in o: tex["opacity"] = (save(tga(o["head"], "opacity", "color"), name + "_opacity", (512, 512)), None, None)
    if "dupatta" in o:
        a = tga(o["head"], "opacity", "color"); s, v = hue(a); w = soft(0.17, 0.10, s) * soft(0.35, 0.5, v); d = dye(a, w, o["dupatta"]); rgb = gam(lin(a[..., :3]) * (1 - w[..., None]) + d * w[..., None])
        tex["opacity"] = (save(np.concatenate([rgb, a[..., 3:]], -1), name + "_opacity", (1024, 256)), None, None)

    slim_bones(arm, [p for p, _ in parts])
    for p, k in parts:
        c, n, r = tex[k]; p.data.materials.clear(); p.data.materials.append(material(f"{name}_{k}", c, n, r, k == "opacity"))
        for f in p.data.polygons: f.material_index = 0; f.use_smooth = True
        if not r: p.data.materials[0].node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.85
        p.parent = arm; p.modifiers.clear(); q = p.modifiers.new("arm", "ARMATURE"); q.object = arm
    arm["speed"] = {}
    speed = {c: motion(arm, c, f) for c, f in o["clips"].items()}
    arm["speed"] = speed["walk"]
    for ob in list(bpy.data.objects):
        if ob is not arm and ob not in [p for p, _ in parts]: bpy.data.objects.remove(ob)
    os.makedirs(OUT, exist_ok=True); f = os.path.join(OUT, name + ".glb")
    bpy.ops.export_scene.gltf(filepath=f, export_format="GLB", export_image_format="WEBP", export_image_quality=86, export_animation_mode="NLA_TRACKS", export_extras=True, export_optimize_animation_size=True,
                              export_morph_normal=False, export_morph_tangent=False, export_tangents=False, export_def_bones=False, export_force_sampling=False, export_yup=True)
    print("   ", f, os.path.getsize(f) // 1024, "KB", {k: sum(len(q.vertices) - 2 for q in p.data.polygons) for p, k in parts})


for n in WANT or FOLK: build(n, FOLK[n])
