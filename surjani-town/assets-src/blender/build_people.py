"""Dresses licensed bodies in the clothes of Surjani and bakes their movements.

Usage: python3 assets-src/blender/build_people.py <folder of tools/decode-people.mjs> [--sheet out.png]
Heads, hands and feet come from Microsoft Rocketbox (MIT); kameez, shalwar, waistcoat, abaya, dupatta, cap and beard
are made here, as lofts around the measured body. Writes public/packs/people.json, people.bin, public/textures/people.webp.
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from PIL import Image, ImageEnhance
from scipy.ndimage import gaussian_filter
from scipy.spatial import ConvexHull

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "../../public")
SRC = sys.argv[1]
BONES = ["hips", "spine", "chest", "neck", "head"] + [f"{b}_{s}" for s in "lr" for b in ("clavicle", "arm", "forearm", "hand", "thigh", "shin", "foot", "toe")]
BID = {b: i for i, b in enumerate(BONES)}
FPS = 30
CELL = 384
ROWS = 7      # height of the picture in cells: four rows of two bodies, then their cloth without colour
SHIRT, SECOND, FIXED = 1, 2, 0
rng = np.random.default_rng(3)

bpy.ops.wm.read_factory_settings(use_empty=True)


def coarse(n):
    if n.startswith("finger"):
        return "hand_" + n[-1]
    if n.startswith("twist"):
        return "forearm_" + n[-1]
    return n


class Body:
    def __init__(self, name):
        self.name = name
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, name + ".glb"))
        new = set(bpy.data.objects) - before
        self.arm = next(o for o in new if o.type == "ARMATURE")
        mesh = next(o for o in new if o.type == "MESH" and o.name.startswith("person") and "far" not in o.name)
        self.clips = {}
        for t in list(self.arm.animation_data.nla_tracks):
            self.clips[t.name.split(".")[0]] = t.strips[0].action
            self.arm.animation_data.nla_tracks.remove(t)
        self.arm.animation_data.action = None
        me = mesh.data
        me.calc_loop_triangles()
        to = self.arm.matrix_world.inverted() @ mesh.matrix_world
        self.v = np.array([to @ v.co for v in me.vertices])
        self.low = float(self.v[:, 2].min())
        names = [g.name for g in mesh.vertex_groups]
        self.w = np.zeros((len(self.v), len(BONES)))
        for v in me.vertices:
            for g in v.groups:
                self.w[v.index, BID[coarse(names[g.group])]] += g.weight
        self.w /= np.maximum(self.w.sum(1, keepdims=True), 1e-9)
        uv = me.uv_layers[0].data
        self.tri = np.array([t.vertices[:] for t in me.loop_triangles])
        self.uv = np.array([[uv[i].uv[:] for i in t.loops] for t in me.loop_triangles])
        self.nor = np.array([[me.corner_normals[i].vector[:] for i in t.loops] for t in me.loop_triangles])
        self.main = self.w.argmax(1)
        self.head = {b: np.array(self.arm.data.bones[b].head_local) for b in BONES}
        image = next(n.image for n in me.materials[0].node_tree.nodes if n.type == "TEX_IMAGE")
        px = np.array(image.pixels[:]).reshape(image.size[1], image.size[0], 4)[::-1]
        self.image = Image.fromarray((px * 255).astype(np.uint8)).resize((2 * CELL, CELL * 5 // 4), Image.LANCZOS)
        for o in new:
            if o.type == "MESH":
                bpy.data.objects.remove(o)

    def mean_colour(self):
        px = np.asarray(self.image.convert("RGB"), float) / 255
        h, w = px.shape[:2]
        uv = self.uv.mean(1)
        return px[np.clip(((1 - uv[:, 1]) * h).astype(int), 0, h - 1), np.clip((uv[:, 0] * w).astype(int), 0, w - 1)]

    def to_cloth(self, uv):
        """From the body's own picture to the same place in its picture without colour; both in shares of the whole sheet"""
        x, y = self.cloth_at
        u, v = uv[:, 0] * 2, (1 - uv[:, 1]) * 1.25          # in cells: the body's part is the first one
        return np.column_stack([-(x + np.clip(u, 0, 1)) - 1, y + np.clip(v, 0, 1)])   # below nought: already placed

    def of(self, *names):
        return np.isin(self.main, [BID[n] for n in names])


class Dress:
    """Triangles of one person: corner arrays of position, normal, uv, colour, slot, weights"""

    def __init__(self, body):
        self.b, self.parts = body, []

    def add(self, pos, nor, uv, col, slot, w, lining=False):
        n = len(pos)
        col = np.broadcast_to(np.asarray(col, float), (n, 3))
        self.parts.append((pos, nor, uv, col, np.full(n, slot), w, lining))

    def skin(self, keep, tone, only_head=False):
        b = self.b
        t = b.tri[keep]
        flat = t.reshape(-1)
        # only the skin is toned; what the body picture shows of cloth is not kept, except for people in shirts
        self.add(b.v[flat], b.nor[keep].reshape(-1, 3), b.uv[keep].reshape(-1, 2), tone, FIXED, b.w[flat])

    def sheet(self, G, W, slot, colour=(1, 1, 1), close_top=False, hole=None, both=False, wrap=True, shade=None):
        """Skin over a grid of rings G[ring, k] with weights W[ring, k]; rings go from top to bottom, k against the clock seen from above."""
        nr, nk = G.shape[:2]
        P = np.concatenate([G, G[:, :1]], 1) if wrap else G
        Q = np.concatenate([W, W[:, :1]], 1) if wrap else W
        du, dv = np.zeros_like(P), np.zeros_like(P)
        if wrap:
            ext = np.concatenate([P[:, -2:-1], P, P[:, 1:2]], 1)
            du = ext[:, 2:] - ext[:, :-2]
        else:
            du = np.gradient(P, axis=1)
        dv = np.gradient(P, axis=0)
        N = np.cross(dv, du)
        N /= np.linalg.norm(N, axis=2, keepdims=True) + 1e-9
        # folds darken where the sheet runs inwards
        shade = np.ones(P.shape[:2]) if shade is None else np.concatenate([shade, shade[:, :1]], 1) if wrap else shade
        idx = []
        for i in range(nr - 1):
            for k in range(P.shape[1] - 1):
                if hole is not None and hole(i, k):
                    continue
                a, b, c, d = (i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1)
                idx += [a, b, c, a, c, d]
        I = np.array(idx)
        pos, nor, w = P[I[:, 0], I[:, 1]], N[I[:, 0], I[:, 1]], Q[I[:, 0], I[:, 1]]
        u = np.stack([I[:, 1] / (P.shape[1] - 1), I[:, 0] / max(1, nr - 1)], 1)
        uv = np.stack([CLOTH[0] + u[:, 0] * CLOTH[2], CLOTH[1] + u[:, 1] * CLOTH[3]], 1)
        self.add(pos, nor, uv, np.asarray(colour) * shade[I[:, 0], I[:, 1]][:, None], slot, w)
        if both:
            f = np.arange(len(pos)).reshape(-1, 3)[:, ::-1]
            if callable(both):                          # only near the edges, elsewhere nobody sees it
                f = f[[both(*I[t * 3]) for t in range(len(f))]]
            f = f.reshape(-1)
            self.add(pos[f], -nor[f], uv[f], np.asarray(colour) * 0.55, slot, w[f], True)


# where cloth is found in the picture: white weave right of the hair
CLOTH = (0.3, 0.03, 0.65, 0.14)


def ring_of(points, z0, z1, ease, K, centre=None, power=1.0):
    """Outline of a slice of the body, widened, at K even angles"""
    p = points[(points[:, 2] >= z0) & (points[:, 2] <= z1)][:, :2]
    if len(p) < 8:
        return None
    h = p[ConvexHull(p).vertices]
    c = np.array([0.0, h[:, 1].mean()]) if centre is None else centre      # bodies stand straight: the middle is the middle
    out = np.zeros((K, 2))
    a, b = h, np.roll(h, -1, 0)
    for k in range(K):
        t = k / K * math.tau
        d = np.array([math.sin(t), -math.cos(t)])   # k = 0 looks ahead (-y), turning to the left hand (+x)
        best = 0
        for p0, p1 in zip(a, b):
            e = p1 - p0
            den = d[0] * e[1] - d[1] * e[0]
            if abs(den) < 1e-9:
                continue
            q = p0 - c
            s = (q[0] * e[1] - q[1] * e[0]) / den
            u = (q[0] * d[1] - q[1] * d[0]) / den
            if s > 0 and -1e-6 <= u <= 1 + 1e-6:
                best = max(best, s)
        out[k] = c + d * (best + ease)
    return out


smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def W(**k):
    w = np.zeros(len(BONES))
    for n, v in k.items():
        w[BID[n]] = v
    return w


def torso(d, top, hem, ease, slot, colour=(1, 1, 1), K=28, step=0.045, flare=0.05, long=False, both=True, folds=0.011, open_front=False):
    """Kameez, waistcoat or abaya: rings around the trunk, below the hips around both legs"""
    b = d.b
    trunk = b.v[b.of("hips", "spine", "chest", "neck", "clavicle_l", "clavicle_r", "arm_l", "arm_r", "thigh_l", "thigh_r")]
    shoulder = b.head["arm_l"][0]
    trunk = trunk[np.abs(trunk[:, 0]) < shoulder + 0.008]
    hip = b.head["hips"][2]
    zs = np.arange(top, hem - 1e-6, -step)
    G, Q, last, dark = [], [], None, []
    for i, z in enumerate(zs):
        low = z < hip - 0.12
        r = ring_of(trunk, z - 0.028, z + 0.028, ease + 0.022 * smooth(hip + 0.12, hip - 0.05, z), K) if not low else None
        if r is None:
            r = last.copy()
        if low:                                      # hangs from the seat, a little wider at every ring
            c = last.mean(0)
            r = c + (last - c) * (1 + flare * step / 0.1 * 0.55)
        reach = 0.082 + ease + max(0.0, b.head['neck'][2] + 0.012 - z) * 1.6   # shoulders fall away from the neck
        r = r.copy()
        r[:, 0] = np.clip(r[:, 0], -reach, reach)
        last = r
        f = folds * (0.35 + 1.4 * smooth(hip + 0.25, hip - 0.35, z))
        ang = np.arange(K) / K * math.tau
        wob = 1 + f / 0.15 * (np.sin(ang * 7 + z * 5) * 0.6 + np.sin(ang * 11 - z * 9 + 1) * 0.4)
        dark.append(np.clip(0.93 + (wob - 1) * 7, 0.68, 1.08))
        c = r.mean(0)
        ring = np.column_stack([c + (r - c) * wob[:, None], np.full(K, z)])
        w = np.zeros((K, len(BONES)))
        for k in range(K):
            x = ring[k, 0]
            t = smooth(hip - 0.02, hip - 0.42, z)
            left = smooth(-0.09, 0.09, x)
            down = smooth(b.head["shin_l"][2] + 0.05, b.head["shin_l"][2] - 0.3, z) if long else 0
            leg = t * (0.72 if long else 0.82)
            w[k, BID["thigh_l"]] = leg * left * (1 - down * 0.6)
            w[k, BID["thigh_r"]] = leg * (1 - left) * (1 - down * 0.6)
            w[k, BID["shin_l"]] = leg * left * down * 0.6
            w[k, BID["shin_r"]] = leg * (1 - left) * down * 0.6
            rest = 1 - w[k].sum()
            s1, s2 = smooth(b.head["hips"][2], b.head["spine"][2] + 0.06, z), smooth(b.head["spine"][2] + 0.08, b.head["chest"][2] + 0.05, z)
            w[k, BID["hips"]] += rest * (1 - s1)
            w[k, BID["spine"]] += rest * s1 * (1 - s2)
            up = smooth(b.head["arm_l"][2] - 0.02, b.head["neck"][2], z) * 0.35
            side = smooth(shoulder * 0.45, shoulder * 1.0, abs(x)) * smooth(b.head["chest"][2], b.head["arm_l"][2] + 0.02, z) * 0.55
            m = rest * s1 * s2
            w[k, BID["clavicle_l" if x > 0 else "clavicle_r"]] += m * side
            w[k, BID["neck"]] += m * (1 - side) * up
            w[k, BID["chest"]] += m * (1 - side) * (1 - up)
        G.append(ring)
        Q.append(w)
    hole = (lambda i, k: k in (0, K - 1) and i > 1) if open_front else None
    d.sheet(np.array(G), np.array(Q), slot, colour, both=both, hole=hole, shade=np.array(dark))
    return np.array(G)


def limb(d, joints, radii, slot, colour=(1, 1, 1), K=12, n=14, t0=0.0, t1=1.0, folds=0.004, root=None, both=True, bunch=0.0, top_r=None):
    """A sleeve or trouser leg along two bones. radii at 0, middle joint, end"""
    b = d.b
    a, m, e = (b.head[j] for j in joints)
    la, lb = np.linalg.norm(m - a), np.linalg.norm(e - m)
    G, Q, dark = [], [], []
    for i in range(n):
        s = t0 + (t1 - t0) * i / (n - 1)
        q = s * (la + lb)
        k1 = smooth(la - 0.07, la + 0.07, q)
        p = a + (m - a) * (q / la) if q < la else m + (e - m) * ((q - la) / lb)
        dr = (m - a) / la * (1 - k1) + (e - m) / lb * k1
        dr /= np.linalg.norm(dr)
        x = np.cross(dr, [0, 1, 0]); x /= np.linalg.norm(x)      # across, then ahead
        y = np.cross(x, dr)
        r = np.interp(q, [0, la, la + lb], radii)
        if top_r:
            r = min(r, np.interp(q, [-0.05, 0.03, 0.1], [top_r, (top_r + radii[0]) / 2, radii[0]]))
        r *= 1 + bunch * math.sin(i * 2.4) * smooth(0.75, 1.0, s)
        ring, w, tone = [], [], []
        for k in range(K):
            t = k / K * math.tau
            f = r + folds * math.sin(t * 4 + i * 1.3) + folds * 0.6 * math.sin(t * 7 - i * 2.1)
            tone.append(np.clip(0.93 + (f - r) * 22 + bunch * 0.7 * math.sin(i * 2.4) * smooth(0.75, 1.0, s), 0.66, 1.06))
            ring.append(p + (x * math.cos(t) - y * math.sin(t)) * f)
            v = np.zeros(len(BONES))
            v[BID[joints[0]]], v[BID[joints[1]]] = 1 - k1, k1
            if root:
                h = min(0.9, 0.55 * smooth(0.16, 0.0, q) + 0.45 * smooth(0.0, -0.05, q))
                v *= 1 - h
                v[BID[root]] += h
            w.append(v)
        G.append(ring)
        Q.append(w)
        dark.append(tone)
    G, dark = np.array(G), np.array(dark)
    # rings must run against the clock seen from above, as in torso()
    c = G[0].mean(0)
    turn = np.cross(G[0, 0] - c, G[0, 1] - c) @ (b.head[joints[1]] - b.head[joints[0]])
    if turn > 0:
        G, Q, dark = G[:, ::-1], np.array(Q)[:, ::-1], dark[:, ::-1]
    d.sheet(G, np.array(Q), slot, colour, both=both, shade=dark)
    return G, np.array(Q)


def shalwar(d, slot, colour=(1, 1, 1), cuff=0.058, wide=1.0, t0=0.4):
    """Begins under the kameez: what nobody sees cannot come through it"""
    for s in "lr":
        limb(d, (f"thigh_{s}", f"shin_{s}", f"foot_{s}"), (0.098 * wide, 0.092 * wide, cuff), slot, colour, K=12, n=14, t0=t0, t1=1.05, folds=0.009, root="hips", bunch=0.13)


def cap(d, colour=(0.85, 0.83, 0.78)):
    b = d.b
    head = b.v[b.of("head")]
    top = head[:, 2].max()
    G = []
    for z, s in ((top + 0.028, 0.05), (top + 0.026, 0.8), (top + 0.018, 0.97), (top - 0.045, 1.0)):
        r = ring_of(head, top - 0.06, top - 0.035, 0.007, 22)
        c = r.mean(0)
        G.append(np.column_stack([c + (r - c) * s, np.full(22, z)]))
    d.sheet(np.array(G), np.array([[W(head=1)] * 22] * 4), FIXED, colour, both=True)


def beard(d, colour, tone, long=0.0):
    """The jaw once more, a few millimetres out, in the colour of hair"""
    b = d.b
    h = b.v[b.of("head")]
    top, front = h[:, 2].max(), h[:, 1].min()
    chin = h[h[:, 1] < front + 0.05][:, 2].min() + 0.006
    c = b.v[b.tri].mean(1)
    n = b.nor.mean(1)
    on = (b.main[b.tri] == BID["head"]).all(1) & (c[:, 2] < chin + 0.03 + 0.95 * np.maximum(0, np.abs(c[:, 0]) - 0.03)) & (c[:, 2] > chin - 0.02) & (c[:, 1] < front + 0.115)
    grey = np.asarray(colour)
    t = b.tri[on].reshape(-1)
    nor = b.nor[on].reshape(-1, 3)
    p = b.v[t] + nor * 0.006
    p[:, 2] -= long * smooth(front + 0.09, front + 0.02, p[:, 1]) * smooth(chin + 0.03, chin - 0.01, p[:, 2])
    # Towards its edge it thins out: the colour of the skin beneath comes through, and there it lies on the skin
    v = b.v[t]
    edge = chin + 0.03 + 0.95 * np.maximum(0, np.abs(v[:, 0]) - 0.03) - v[:, 2]
    full = smooth(-0.004, 0.024, edge + 0.006 * np.sin(v[:, 0] * 900 + v[:, 2] * 700)) * smooth(front + 0.118, front + 0.085, v[:, 1])
    p = p - nor * (0.0052 * (1 - full))[:, None]
    px = np.asarray(b.image.convert("RGB"), float) / 255
    uv = b.uv[on].reshape(-1, 2)
    under = px[np.clip(((1 - uv[:, 1]) * px.shape[0]).astype(int), 0, px.shape[0] - 1), np.clip((uv[:, 0] * px.shape[1]).astype(int), 0, px.shape[1] - 1)] ** 2 * np.asarray(tone)
    strands = 0.82 + 0.3 * np.abs(np.sin(v[:, 0] * 620 + np.sin(v[:, 2] * 260) * 2))
    dye = under * (1 - full)[:, None] + grey * (full * strands)[:, None]
    d.add(p, nor, np.tile([CLOTH[0] + 0.1, CLOTH[1] + 0.05], (len(p), 1)), dye, FIXED, b.w[t])


SLEEVE = {"man_a": 1.45, "man_b": 1.92, "man_c": 1.95, "woman_a": 1.9, "woman_b": 1.9, "woman_c": 0.75}


def cut(b, faces, planes=(), offset=0.0, calm=0):
    """A piece of the body's own surface as cloth: cut clean by planes (point, way that falls off), calmed, and held off the
    skin by an offset. It keeps the weights of the body, so it moves as the body moves. Gives corners like Dress.add."""
    import bmesh
    from mathutils.bvhtree import BVHTree
    t = b.tri[faces]
    key, inv = np.unique(np.round(b.v[t.reshape(-1)], 4), axis=0, return_inverse=True)
    first = np.zeros(len(key), int)
    first[inv.reshape(-1)] = t.reshape(-1)
    bm = bmesh.new()
    layers = [bm.verts.layers.float.new(n) for n in BONES]
    uv = bm.loops.layers.uv.new("uv")
    vs = []
    for k, p in enumerate(key):
        v = bm.verts.new(p)
        for l, w in zip(layers, b.w[first[k]]):
            v[l] = w
        vs.append(v)
    for ids, u in zip(inv.reshape(-1, 3), b.uv[faces]):
        if len(set(ids)) < 3:
            continue
        try:
            f = bm.faces.new([vs[q] for q in ids])
        except ValueError:
            continue
        for l, c in zip(f.loops, u):
            l[uv].uv = c
    for co, no in planes:
        bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=co, plane_no=no, clear_outer=True)
    bm.normal_update()
    if calm:
        skin = BVHTree.FromPolygons([tuple(p) for p in b.v], [tuple(q) for q in b.tri.tolist()])
        rim = {v for e in bm.edges if len(e.link_faces) < 2 for v in e.verts}
        for _ in range(calm):
            bmesh.ops.smooth_vert(bm, verts=[v for v in bm.verts if v not in rim], factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        for v in bm.verts:
            co, no, _, _ = skin.find_nearest(v.co)
            if co is not None and (v.co - co).dot(no) < offset:
                v.co = co + no * offset
        bm.normal_update()
    elif offset:
        move = [(v, v.normal * offset) for v in bm.verts]
        for v, m in move:
            v.co += m
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.normal_update()
    P, N, U, Wt = [], [], [], []
    for f in bm.faces:
        for l in f.loops:
            P.append(l.vert.co[:]); N.append(l.vert.normal[:]); U.append(l[uv].uv[:]); Wt.append([l.vert[q] for q in layers])
    bm.free()
    w = np.array(Wt)
    return np.array(P), np.array(N), np.array(U), w / np.maximum(w.sum(1, keepdims=True), 1e-9)


# ---------------------------------------------------------------- loose clothes of women
class Stand:
    """The body as it stands with its arms down. Loose cloth is hung on it there and then taken back to the pose of binding,
    so that it falls right in the pose one sees most."""

    def __init__(self, b):
        scene, arm = bpy.context.scene, b.arm
        a = b.clips["idle"]
        arm.animation_data.action = a
        if a.slots:
            arm.animation_data.action_slot = a.slots[0]
        scene.frame_set(int(a.frame_range[0]))
        bpy.context.view_layer.update()
        self.m = np.array([np.array(arm.pose.bones[n].matrix @ arm.data.bones[n].matrix_local.inverted()) for n in BONES])
        self.head = {n: np.array(arm.pose.bones[n].head) for n in BONES}
        arm.animation_data.action = None
        for q in arm.pose.bones:
            q.matrix_basis = Matrix()
        self.b = b
        self.v = self.move(b.v, b.w)

    def blend(self, w):
        return np.einsum("nb,bij->nij", w, self.m)

    def move(self, p, w):
        return np.einsum("nij,nj->ni", self.blend(w), np.column_stack([p, np.ones(len(p))]))[:, :3]

    def back(self, p, w):
        return np.einsum("nij,nj->ni", np.linalg.inv(self.blend(w)), np.column_stack([p, np.ones(len(p))]))[:, :3]


def lay(d, st, G, Q, slot, colour, **more):
    n = G.shape[:2]
    d.sheet(st.back(G.reshape(-1, 3), Q.reshape(-1, len(BONES))).reshape(*n, 3), Q, slot, colour, **more)


def gown(d, st, top, hem, slot, colour, ease=0.03, flare=0.12, K=36, long=False):
    """Kameez or abaya that falls straight from chest and shoulder blades: a ring is never narrower than the one above"""
    b = d.b
    at = st.head
    trunk = st.v[b.of("hips", "spine", "chest", "clavicle_l", "clavicle_r", "thigh_l", "thigh_r")]
    hip, knee, chest = at["hips"][2], at["shin_l"][2], at["chest"][2]
    c = np.array([0.0, trunk[np.abs(trunk[:, 2] - chest) < 0.1][:, 1].mean()])
    ang = np.arange(K) / K * math.tau
    way = np.column_stack([np.sin(ang), -np.cos(ang)])
    G, Q, dark, wide = [], [], [], np.zeros(K)
    start = at["arm_l"][2] - 0.05
    for z in np.linspace(start, hem, 30):
        r = ring_of(trunk, z - 0.025, z + 0.025, ease, K, centre=c) if z > hip - 0.2 else None
        if r is not None:
            q = np.linalg.norm(r - c, axis=1)
            q = np.convolve(np.r_[q[-3:], q, q[:3]], np.ones(7) / 7, "valid") * 0.6 + q * 0.4
            wide = np.maximum(wide, q)
        if z > top:
            continue
        t = smooth(start, hem, z)
        f = 0.045 * smooth(chest, hem, z) * (np.sin(ang * 7 + 0.6) * 0.6 + np.sin(ang * 12 + 2 + z * 1.5) * 0.4)
        far = wide * (1 + flare * t + f) + t * (0.045 * np.maximum(0, np.cos(ang)) + 0.02 * np.maximum(0, -np.cos(ang)))   # room for the stride
        G.append(np.column_stack([c + way * far[:, None], np.full(K, z)]))
        dark.append(np.clip(0.86 + f * 3.4, 0.64, 1.02))
        w = np.zeros((K, len(BONES)))
        t = smooth(hip + 0.02, hip - 0.32, z) * (0.74 if long else 0.9)
        left = smooth(-0.13, 0.13, G[-1][:, 0])
        down = smooth(knee + 0.06, knee - 0.32, z) * 0.55 if long else 0
        s1, s2 = smooth(hip, at["spine"][2] + 0.06, z), smooth(at["spine"][2] + 0.08, chest + 0.05, z)
        w[:, BID["thigh_l"]], w[:, BID["thigh_r"]] = t * left * (1 - down), t * (1 - left) * (1 - down)
        w[:, BID["shin_l"]], w[:, BID["shin_r"]] = t * left * down, t * (1 - left) * down
        w[:, BID["hips"]], w[:, BID["spine"]], w[:, BID["chest"]] = (1 - t) * (1 - s1), (1 - t) * s1 * (1 - s2), (1 - t) * s1 * s2
        Q.append(w)
    G, Q = np.array(G), np.array(Q)
    n = len(G)
    lay(d, st, G, Q, slot, colour, both=lambda i, k: i > n - 5, shade=np.array(dark))
    return G


def drape(d, st, under, arms, slot, colour, face="open", front=0.36, K=60):
    """A dupatta: laid over head, shoulders and upper arms, then let fall by Blender's cloth. face: open, slit, or back when it is set back and shows the hair over the forehead. under, arms: gown and sleeves it falls on"""
    from scipy.spatial import cKDTree
    b, at = d.b, st.head
    skull = st.v[b.of("head", "neck")]
    top, neck = skull[:, 2].max(), at["neck"][2]
    mid = np.array([0.0, st.v[b.of("chest", "clavicle_l", "clavicle_r")][:, 1].mean()])
    elbow = min(at["forearm_l"][2], at["forearm_r"][2])
    body = st.v[b.of("chest", "spine", "clavicle_l", "clavicle_r", "arm_l", "arm_r", "neck")]
    body = body[body[:, 2] > elbow - 0.02]
    body = np.concatenate([body, under.reshape(-1, 3), *[a.reshape(-1, 3)[a.reshape(-1, 3)[:, 2] > elbow - 0.02] for a in arms]])
    ang = np.arange(K) / K * math.tau
    rings = []
    c0 = skull[skull[:, 2] > top - 0.12][:, :2].mean(0)
    crown = ring_of(skull, top - 0.05, top - 0.03, 0.016, K, centre=c0)
    for z, q in ((top + 0.017, 0.03), (top + 0.015, 0.4), (top + 0.004, 0.72), (top - 0.018, 0.92)):
        rings.append((z, c0 + (crown - c0) * q))
    wide = np.zeros(K)
    for z in np.arange(top - 0.04, neck + 0.035, -0.021):
        r = ring_of(skull, z - 0.014, z + 0.014, 0.016, K, centre=c0)
        if r is not None:
            q = np.linalg.norm(r - c0, axis=1)
            wide = np.maximum(wide * (0.985 if z < top - 0.15 else 1), q)     # from the widest place it falls, it does not close in round the throat
        rings.append((z, c0 + np.column_stack([np.sin(ang), -np.cos(ang)]) * wide[:, None]))
    # Over the shoulders: by the way out, not by height, so that the slope gets its share of rings
    z = rings[-1][0]
    last = rings[-1][1]
    end = neck - front
    hull = [(y, ring_of(body, y - 0.012, 9, 0.013, K, centre=mid)) for y in np.arange(z, end, -0.006)]
    seen = None
    for y, r in hull:
        if r is None:
            continue
        r = np.where((np.linalg.norm(r - mid, axis=1) > np.linalg.norm(last - mid, axis=1))[:, None], r, last)
        if seen is None or np.max(np.linalg.norm(r - last, axis=1)) > 0.024 or seen - y > 0.024:
            rings.append((y + 0.012, r))
            last, seen = r, y
    n0 = len(rings)
    G = np.array([np.column_stack([r, np.full(K, y)]) for y, r in rings])
    low = G[:, 0, 2] < neck - 0.02
    # Fuller towards the hem: this is what folds
    for i in np.flatnonzero(low):
        t = (neck - 0.02 - G[i, 0, 2]) / (front - 0.02)
        G[i, :, :2] = mid + (G[i, :, :2] - mid) * (1 + 0.07 * t + 0.035 * t * np.sin(ang * 9 + 1) + 0.02 * t * np.sin(ang * 14))[:, None]
        G[i, :, 2] -= 0.10 * t * np.cos(ang) ** 2 * (1.0 if front > 0.3 else 0.6)              # longer before and behind than over the arms
    n = len(G)
    eyes = top - 0.115

    def hole(i, k):
        h = (G0[i, 0, 2] + G0[i + 1, 0, 2]) / 2
        a = min(k % K + 0.5, K - k % K - 0.5) / K * 360
        if face == "slit":
            return a < 48 and eyes + 0.024 > h > eyes - 0.02
        return a < (52 if face == "back" else 46) and eyes + (0.085 if face == "back" else 0.05) > h > top - 0.236
    G0 = G.copy()

    # ---- let it fall
    scene = bpy.context.scene
    objects = []

    def mesh(name, verts, faces):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in verts], [], [tuple(int(i) for i in f) for f in faces])
        o = bpy.data.objects.new(name, me)
        scene.collection.objects.link(o)
        objects.append(o)
        return o
    key, inv = np.unique(np.round(st.v, 4), axis=0, return_inverse=True)
    f = inv.reshape(-1)[b.tri]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    figure = mesh("figure", key, f)
    m, k = under.shape[:2]
    dress = mesh("dress", under.reshape(-1, 3), [(i * k + j, (i + 1) * k + j, (i + 1) * k + (j + 1) % k, i * k + (j + 1) % k) for i in range(m - 1) for j in range(k)])
    tubes = [mesh("sleeve", a.reshape(-1, 3), [(i * a.shape[1] + j, (i + 1) * a.shape[1] + j, (i + 1) * a.shape[1] + (j + 1) % a.shape[1], i * a.shape[1] + (j + 1) % a.shape[1]) for i in range(len(a) - 1) for j in range(a.shape[1])]) for a in arms]
    for o in (figure, dress, *tubes):
        o.modifiers.new("c", "COLLISION")
        o.collision.thickness_outer = 0.009
        o.collision.cloth_friction = 12
        o.collision.use_culling = False
    cloth = mesh("cloth", G.reshape(-1, 3), [(i * K + j, (i + 1) * K + j, (i + 1) * K + (j + 1) % K, i * K + (j + 1) % K) for i in range(n - 1) for j in range(K)])
    pin = cloth.vertex_groups.new(name="pin")
    held = [i * K + j for i in range(n) for j in range(K) if G[i, 0, 2] > top - 0.2]
    pin.add(held, 1.0, "REPLACE")
    c = cloth.modifiers.new("cloth", "CLOTH")
    q = c.settings
    q.quality, q.mass, q.air_damping, q.vertex_group_mass = 10, 0.25, 2.0, "pin"
    q.tension_stiffness = q.compression_stiffness = 14
    q.shear_stiffness, q.bending_stiffness = 6, 0.25
    c.collision_settings.collision_quality, c.collision_settings.distance_min = 4, 0.008
    c.point_cache.frame_start, c.point_cache.frame_end = 1, 45
    scene.frame_set(1)
    for t in range(2, 46):
        scene.frame_set(t)
        ev = cloth.evaluated_get(bpy.context.evaluated_depsgraph_get())
    X = np.array([v.co[:] for v in ev.data.vertices]).reshape(n, K, 3)
    if not np.isfinite(X).all() or np.abs(X - G).max() > 0.4:
        raise SystemExit(f"cloth of {b.name} went astray by {np.abs(X - G).max():.2f} m")
    for o in objects:
        bpy.data.objects.remove(o)
    P = np.concatenate([X[:, -1:], X, X[:, :1]], 1)              # threads and corners of the net are not seen in real cloth
    X = X * 0.5 + (P[:, 2:] + P[:, :-2]) * 0.25
    X[2:-1] = X[2:-1] * 0.5 + (X[1:-2] + X[3:]) * 0.25

    # ---- it goes with what lies beneath it
    use = ~b.of("head", "hand_l", "hand_r", "forearm_l", "forearm_r")
    dist, near = cKDTree(st.v[use]).query(X.reshape(-1, 3), 10)
    g = np.exp(-(dist / 0.05) ** 2) + 1e-6
    w = np.einsum("nk,nkb->nb", g / g.sum(1, keepdims=True), b.w[use][near]).reshape(n, K, -1)
    for _ in range(9):
        e = np.concatenate([w[:, -1:], w, w[:, :1]], 1)
        up, dn = np.concatenate([w[:1], w[:-1]]), np.concatenate([w[1:], w[-1:]])
        w = (w * 2 + e[:, 2:] + e[:, :-2] + up + dn) / 6
    t = smooth(neck + 0.1, neck - 0.03, G[:, 0, 2])[:, None, None]
    crown = np.zeros_like(w)
    crown[..., BID["head"]] = 1
    w = crown * (1 - t) + w * t
    w /= w.sum(2, keepdims=True)
    # Folds are dark where the cloth lies deeper than the cloth around it
    r = np.linalg.norm(X[:, :, :2] - mid, axis=2)
    e = np.concatenate([r[:, -4:], r, r[:, :4]], 1)
    deep = r - np.mean([e[:, i:i + K] for i in range(9)], 0)
    shade = np.clip(0.93 + deep * 14, 0.62, 1.05)
    edge = lambda i, k: i > n - 6 or G0[i, 0, 2] > neck
    lay(d, st, X, w, slot, colour, both=edge, hole=hole, shade=shade)
    return float(X[-1, :, 2].max())


def sandals(d, tone, K=16):
    """Flat sandals with a foot in them; the figures themselves came in heels"""
    b = d.b
    for s, m in (("l", 1), ("r", -1)):
        toe, ankle = b.head[f"toe_{s}"], b.head[f"foot_{s}"]
        own = b.v[b.of(f"foot_{s}", f"toe_{s}") & (b.v[:, 0] * m > 0)]
        front, back = own[:, 1].min(), own[:, 1].max()
        mid, long, x = (front + back) / 2, (back - front) / 2, own[:, 0].mean()
        ang = np.arange(K) / K * math.tau
        def ring(z, wide, length, dy=0.0, dx=0.0):
            nose = 1 + 0.12 * np.cos(ang)                       # broader before than behind
            return np.column_stack([x + dx + np.sin(ang) * wide * nose, mid + dy - np.cos(ang) * length, np.full(K, z)])
        def weights(G):
            t = smooth(toe[1] + 0.02, toe[1] - 0.02, G[:, :, 1])
            Q = np.zeros((*G.shape[:2], len(BONES)))
            Q[..., BID[f"toe_{s}"]], Q[..., BID[f"foot_{s}"]] = t, 1 - t
            return Q
        low = b.low
        sole = np.array([ring(low + 0.018, 0.002, 0.004), ring(low + 0.018, 0.042, long), ring(low + 0.002, 0.043, long + 0.002)])
        d.sheet(sole, weights(sole), FIXED, (0.16, 0.09, 0.05))
        dy, dx = ankle[1] - mid, ankle[0] - x
        foot = np.array([ring(low + 0.13, 0.034, 0.042, dy, dx), ring(low + 0.09, 0.034, 0.046, dy * 0.95, dx), ring(low + 0.065, 0.035, long * 0.62, dy * 0.42, dx * 0.4), ring(low + 0.042, 0.037, long * 0.9, 0.004), ring(low + 0.019, 0.038, long * 0.95)])
        d.sheet(foot, weights(foot), FIXED, np.asarray(tone) * np.array([0.62, 0.42, 0.31]))
        strap = foot[2:4] + (foot[2:4] - foot[2:4].mean(1, keepdims=True)) * np.array([0.09, 0.03, 0]) + np.array([0, 0, 0.004])
        d.sheet(strap, weights(strap), FIXED, (0.16, 0.09, 0.05), hole=lambda i, k: not (k < 3 or k > K - 4))


def woman(d, kind):
    """Loose from the shoulder down, and the cloth over head, shoulders and chest"""
    b = d.b
    st = Stand(b)
    at = st.head
    black, pale = (0.03, 0.03, 0.034), (0.95, 0.95, 0.95)
    long = kind in ("abaya", "niqab")
    front = {"abaya": 0.34, "niqab": 0.42, "dupatta": 0.38, "shawl": 0.34}[kind]
    slot, dye = (FIXED, black) if long else (SHIRT, (1, 1, 1))
    hem = at["foot_l"][2] - 0.015 if long else at["shin_l"][2] - 0.10
    shape = Dress(b)                                        # the whole gown for the cloth to fall on; of it only what shows is kept
    whole = gown(shape, st, 9, hem, slot, dye, 0.017, 0.17 if long else 0.12, long=long)
    gown(d, st, at["neck"][2] - front + 0.14, hem, slot, dye, 0.017, 0.17 if long else 0.12, long=long)
    arms = []
    for s in "lr":
        for to, t0 in ((shape, 0.05), (d, 0.4)):
            G, Q = limb(to, (f"arm_{s}", f"forearm_{s}", f"hand_{s}"), (0.057, 0.062, 0.054), slot, dye, K=14, n=13, t0=t0, t1=0.99, folds=0.006, bunch=0.04, both=False)
            if to is shape:
                arms.append(st.move(G.reshape(-1, 3), Q.reshape(-1, len(BONES))).reshape(G.shape))
    if not long:
        shalwar(d, SECOND, wide=1.05, t0=0.47)
    drape(d, st, whole, arms, FIXED if kind == "niqab" else SHIRT if kind == "abaya" else SECOND, black if kind == "niqab" else pale, {"niqab": "slit", "shawl": "back"}.get(kind, "open"), front)


# ---------------------------------------------------------------- the people
def dressed(b, kind, tone):
    """Upper cloth is cut from the figure's own shirt or jacket and dyed; only what hangs free is a loft."""
    d = Dress(b)
    m = b.main[b.tri]
    c = b.v[b.tri].mean(1)
    names = lambda *n: np.isin(m, [BID[q] for q in n])
    hip, neck, knee, ankle = b.head["hips"][2], b.head["neck"][2], b.head["shin_l"][2], b.head["foot_l"][2]
    colour = b.mean_colour()                                     # of every face, from the picture
    is_skin = (colour[:, 0] > colour[:, 1] * 1.14) & (colour[:, 1] > colour[:, 2] * 1.04) & (colour[:, 0] - colour[:, 2] > 0.13)
    head = names("head", "neck").any(1) & (c[:, 2] > neck - 0.03)
    hands = names("hand_l", "hand_r").all(1)
    # Where the sleeve ends, counted from the shoulder: 1 is the elbow, 2 the wrist. Near that line the picture decides
    along = np.zeros(len(m))
    for q in "lr":
        a, e, h = b.head[f"arm_{q}"], b.head[f"forearm_{q}"], b.head[f"hand_{q}"]
        side = c[:, 0] * (1 if q == "l" else -1) > 0
        up, lo = ((c - a) @ (e - a)) / ((e - a) @ (e - a)), ((c - e) @ (h - e)) / ((h - e) @ (h - e))
        along = np.where(side, np.where(lo > 0, 1 + lo, np.minimum(up, 1)), along)
    end = SLEEVE[b.name]
    limb_ = names("arm_l", "arm_r", "forearm_l", "forearm_r", "hand_l", "hand_r").any(1)
    fore = limb_ & ((along > end + 0.1) | ((along > end - 0.1) & is_skin))
    chest_skin = is_skin & names("chest", "neck", "clavicle_l", "clavicle_r").any(1) & (np.abs(c[:, 0]) < 0.1) & (c[:, 1] < 0.02) & (c[:, 2] > neck - 0.16) & (b.name != "woman_c")
    if kind in ("dupatta", "shawl", "abaya", "niqab"):          # long sleeves, whatever the figure wore
        fore, chest_skin = names("hand_l", "hand_r").any(1) & (along > 1.9), np.zeros(len(m), bool)
    skin = head | hands | fore | chest_skin
    feet = names("foot_l", "foot_r", "toe_l", "toe_r").any(1) | (c[:, 2] < ankle + 0.03)
    if kind == "shirt":
        d.skin(skin, tone)
        d.skin(~skin, (0.92, 0.92, 0.92))
        return d
    if kind in ("dupatta", "shawl", "abaya", "niqab"):     # hair under the cloth is not needed and would come through
        top, front = b.v[b.of("head")][:, 2].max(), b.v[b.of("head")][:, 1].min()
        skin &= ~(names("head", "neck").any(1) & ((c[:, 1] > front + (0.13 if kind == "shawl" else 0.1)) | (c[:, 2] > top - (0.012 if kind == "shawl" else 0.035))))
    if kind in ("dupatta", "shawl", "abaya", "niqab"):
        d.skin(skin, tone)
        sandals(d, tone)
        woman(d, kind)
        return d
    d.skin(skin, tone)
    P, N, U, Q = cut(b, feet & (c[:, 2] < ankle + 0.1), [((0, 0, ankle - 0.004), (0, 0, 1))])
    d.add(P, N, U, (0.5, 0.4, 0.32), FIXED, Q)
    upper = ~skin & ~feet & ~head & (c[:, 2] > hip - 0.12) & ~names("thigh_l", "thigh_r").all(1)

    def cloth(mask, planes, slot, dye=(1, 1, 1), offset=0.0, calm=0, plain=False):
        if not mask.any():
            return
        P, N, U, Q = cut(b, mask, planes, offset, calm)
        shade = np.ones(len(P))
        if plain:                                       # weave without the seams of what is worn beneath, with folds of its own
            f = np.sin(P[:, 0] * 46 + P[:, 2] * 17 + np.sin(P[:, 1] * 21) * 1.3) * 0.6 + np.sin(P[:, 0] * 23 - P[:, 2] * 41 + P[:, 1] * 15) * 0.4
            shade = 0.87 + 0.12 * f
            U = np.column_stack([CLOTH[0] + (P[:, 0] * 1.4 % 1) * CLOTH[2] * 0.98, np.full(len(P), CLOTH[1]) + (P[:, 2] * 1.4 % 1) * CLOTH[3] * 0.9])
            U = np.column_stack([np.clip(CLOTH[0] + (P[:, 0] + 0.6) / 1.2 * CLOTH[2], CLOTH[0], CLOTH[0] + CLOTH[2]), np.clip(CLOTH[1] + (P[:, 2] + 1) / 2 * CLOTH[3], CLOTH[1], CLOTH[1] + CLOTH[3])])
        else:
            U = b.to_cloth(U)
        d.add(P, N, U, np.asarray(dye) * shade[:, None], slot, Q)
    waist = [((0, 0, hip + 0.04), (0, 0, -1))]
    if kind == "jacket":
        pale = colour.mean(1) > 0.62
        cloth(upper & pale, waist, SHIRT)
        cloth(upper & ~pale, [((0, 0, hip + 0.02), (0, 0, -1))], SECOND, offset=0.004)
        skirt(d, hip + 0.09, knee - 0.05, SHIRT)
        shalwar(d, SHIRT)
    else:
        cloth(upper, waist, SHIRT)
        skirt(d, hip + 0.115, knee - (0.07 if kind != "kurta" else -0.02), SHIRT)
        shalwar(d, SECOND if kind == "kurta" else SHIRT)
    if kind in ("elder", "kurta"):
        if kind == "elder":
            cap(d)
        beard(d, (0.42, 0.4, 0.37) if kind == "elder" else (0.035, 0.028, 0.024), tone, 0.04 if kind == "elder" else 0.02)
    return d


def skirt(d, top, hem, slot, colour=(1, 1, 1), long=False, K=30):
    """What hangs from the waist: starts tight on the body, falls straight at the sides, a little fuller before and behind"""
    b = d.b
    hip, knee = b.head["hips"][2], b.head["shin_l"][2]
    trunk = b.v[b.of("hips", "spine", "chest", "thigh_l", "thigh_r")]
    n = 13 if not long else 18
    G, Q, dark, last = [], [], [], None
    ang = np.arange(K) / K * math.tau
    seat = ring_of(trunk, hip - 0.13, hip - 0.05, 0.012, K)
    for i, z in enumerate(np.linspace(top, hem, n)):
        r = ring_of(trunk, z - 0.02, z + 0.02, 0.003 + 0.011 * smooth(top, top - 0.07, z), K) if z > hip - 0.09 else None
        if r is not None and last is not None:
            r = np.where(np.abs(r) > np.abs(last) - 0.004, r, last)      # cloth does not follow the waist back in
        if r is None:
            t = (hip - 0.09 - z) / (hip - 0.09 - hem)
            base = np.maximum(np.abs(seat), np.abs(G[-1][:, :2]) * 0.985) * np.sign(seat)
            r = base * np.array([1 + (0.13 if long else 0.06) * t * 0.35, 1]) + np.column_stack([np.zeros(K), -np.cos(ang) * (0.05 if long else 0.04) * t])
            r = r if last is None else last * 0.45 + r * 0.55
        last = r
        f = 0.055 * smooth(hip + 0.02, hem, z) * (np.sin(ang * 8 + 0.6) * 0.55 + np.sin(ang * 13 + z * 3) * 0.45)
        c = r.mean(0)
        G.append(np.column_stack([c + (r - c) * (1 + f)[:, None], np.full(K, z)]))
        dark.append(np.clip(0.8 + f * 3.2, 0.6, 0.98))
        w = np.zeros((K, len(BONES)))
        t = smooth(hip + 0.05, hip - 0.27, z) * (0.78 if long else 0.96)
        left = smooth(-0.1, 0.1, G[-1][:, 0])
        down = smooth(knee + 0.04, knee - 0.32, z) * 0.55 if long else 0
        up = smooth(hip + 0.02, b.head["spine"][2] + 0.1, z)
        w[:, BID["thigh_l"]], w[:, BID["thigh_r"]] = t * left * (1 - down), t * (1 - left) * (1 - down)
        w[:, BID["shin_l"]], w[:, BID["shin_r"]] = t * left * down, t * (1 - left) * down
        w[:, BID["hips"]], w[:, BID["spine"]] = (1 - t) * (1 - up), (1 - t) * up
        Q.append(w)
    d.sheet(np.array(G), np.array(Q), slot, colour, both=True, shade=np.array(dark))


CAST = {  # name: body, clothes, tone of the skin (linear, on the picture)
    "man_kameez": ("man_a", "kameez", (0.7, 0.58, 0.49)),
    "man_kurta": ("man_c", "kurta", (0.76, 0.64, 0.54)),
    "man_jacket": ("man_b", "jacket", (1.45, 1.3, 1.18)),
    "man_elder": ("man_a", "elder", (0.6, 0.48, 0.39)),
    "man_shirt": ("man_c", "shirt", (0.72, 0.6, 0.51)),
    "man_shirt2": ("man_a", "shirt", (0.64, 0.53, 0.45)),
    "woman_abaya": ("woman_b", "abaya", (0.8, 0.7, 0.62)),
    "woman_niqab": ("woman_a", "niqab", (0.84, 0.74, 0.66)),
    "woman_dupatta": ("woman_c", "dupatta", (0.74, 0.61, 0.52)),
    "woman_dupatta2": ("woman_a", "dupatta", (0.76, 0.65, 0.57)),
    "woman_shawl": ("woman_b", "shawl", (0.84, 0.74, 0.65)),
}


# ---------------------------------------------------------------- movements
def bake(b, size, head_size, mesh):
    """Rows of bone matrices for every clip, in the game's axes with the feet on the ground"""
    arm = b.arm
    pose, scene = arm.pose, bpy.context.scene
    rest = {n: arm.data.bones[n].matrix_local.copy() for n in BONES}
    A = Matrix(((-1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
    lift = Matrix.Translation((0, 0, -b.low))
    S = Matrix.Diagonal((size, size, size, 1))
    rows, clips = [], {}

    def snap():
        bpy.context.view_layer.update()
        out = []
        for n in BONES:
            m = pose.bones[n].matrix @ rest[n].inverted()
            if head_size != 1 and n == "head":
                p = Vector(b.head["head"])
                m = m @ Matrix.Translation(p) @ Matrix.Diagonal((head_size, head_size, head_size, 1)) @ Matrix.Translation(-p)
            m = A @ S @ lift @ m @ (A @ lift).inverted()
            out += [m[i][j] for i in range(3) for j in range(4)]
        rows.append(out)

    def clear():
        arm.animation_data.action = None
        for p in pose.bones:
            p.matrix_basis = Matrix()

    def use(action):
        arm.animation_data.action = action
        if action.slots:
            arm.animation_data.action_slot = action.slots[0]

    fps = scene.render.fps / scene.render.fps_base

    def play(name, source, seconds=None, extra=None, rate=FPS):
        a = b.clips[source]
        f0, f1 = a.frame_range
        n = max(2, round((f1 - f0) / fps * rate)) if seconds is None else round(seconds * rate)
        start = len(rows)
        use(a)
        feet = []
        for i in range(n):
            f = f0 + (f1 - f0) * ((i / n) % 1) if seconds is None else f0 + (i / rate * fps) % max(1, f1 - f0)
            scene.frame_set(int(f), subframe=f - int(f))
            if extra:
                bpy.context.view_layer.update()
                extra(i / n)
            snap()
            feet.append([np.array(pose.bones[t].tail)[:] for t in ("foot_l", "foot_r")])
        feet = np.array(feet)
        pace = 0
        if source in ("walk", "run"):  # speed of a foot while it is down
            v = np.diff(np.concatenate([feet, feet[:1]]), axis=0) * FPS
            down = feet[:, :, 2] < feet[:, :, 2].min() + 0.025
            pace = float(np.median(v[:, :, 1][down[:, :]])) * size
        clips[name] = [start, n, round(abs(pace), 3), rate]
        clear()

    def aim(name, child, direction):
        """Turns a bone so that its child lies in a direction"""
        bpy.context.view_layer.update()
        p = pose.bones[name]
        now = (pose.bones[child].head - p.head).normalized()
        q = now.rotation_difference(Vector(direction).normalized())
        h = p.head.copy()
        p.matrix = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ p.matrix

    def reach(s, target, elbow):
        """Hand to a point: two bones and an elbow that points somewhere"""
        bpy.context.view_layer.update()
        a = pose.bones[f"arm_{s}"].head.copy()
        l1 = (Vector(b.head[f"forearm_{s}"]) - Vector(b.head[f"arm_{s}"])).length
        l2 = (Vector(b.head[f"hand_{s}"]) - Vector(b.head[f"forearm_{s}"])).length
        v = Vector(target) - a
        dist = min(v.length, (l1 + l2) * 0.995)
        x = v.normalized()
        cos = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist)
        y = Vector(elbow) - x * Vector(elbow).dot(x)
        y.normalize()
        e = a + x * l1 * cos + y * l1 * math.sqrt(max(0, 1 - cos * cos))
        aim(f"arm_{s}", f"forearm_{s}", e - a)
        aim(f"forearm_{s}", f"hand_{s}", a + x * dist - e)

    def seat(lean, legs, hands, elbow, knees=0.0):
        """legs: thigh and shin directions for the left side; hands: left hand from the hips"""
        def f(_):
            for p in pose.bones:
                p.matrix_basis = Matrix()
            bpy.context.view_layer.update()
            aim("spine", "chest", (0, -math.sin(lean), math.cos(lean)))
            aim("chest", "neck", (0, -math.sin(lean * 0.8), math.cos(lean * 0.8)))
            aim("neck", "head", (0, -0.12, 1))
            hip = Vector(b.head["hips"])
            for s, m in (("l", 1), ("r", -1)):
                t, sh = legs
                aim(f"thigh_{s}", f"shin_{s}", (t[0] * m, t[1], t[2]))
                aim(f"shin_{s}", f"foot_{s}", (sh[0] * m, sh[1], sh[2]))
                aim(f"foot_{s}", f"toe_{s}", (0.05 * m, -1, -0.25))
                reach(s, hip + Vector((hands[0] * m, hands[1], hands[2])), (elbow[0] * m, elbow[1], elbow[2]))
        return f

    def still(name, f, n=1):
        start = len(rows)
        for i in range(n):
            clear()
            f(i / n)
            snap()
        clips[name] = [start, n, 0, 12]
        clear()

    def talk(t):
        a = math.sin(t * math.tau * 3) * 0.05
        hip = Vector(b.head["hips"])
        reach("r", hip + Vector((-0.2 - a * 0.6, -0.3, 0.26 + a)), (-0.6, 0.6, -0.6))
        reach("l", hip + Vector((0.2, -0.24 - a, 0.16 - a * 0.5)), (0.6, 0.6, -0.6))

    def jump(t):
        up = math.sin(min(1, t * 1.4) * math.pi / 2)
        for p in pose.bones:
            p.matrix_basis = Matrix()
        hip = Vector(b.head["hips"])
        aim("spine", "chest", (0, -0.12, 1))
        for s, m, k in (("l", 1, 1.0), ("r", -1, 0.35)):
            aim(f"thigh_{s}", f"shin_{s}", (0.08 * m, -0.8 * up * k, -1))
            aim(f"shin_{s}", f"foot_{s}", (0.02 * m, 0.75 * up, -1))
            reach(s, hip + Vector((0.42 * m, -0.18 * k, 0.12 + 0.1 * up)), (m, 0.6, -0.3))

    play("idle", "idle", 4.0, rate=10)
    play("walk", "walk")
    play("run", "run")
    play("talk", "idle", 4.0, talk, 10)
    play("sit", "sit", 1.0, rate=4)
    still("jump", jump, 8)
    still("ride", seat(0.16, ((0.3, -0.9, -0.42), (0.02, 0.42, -0.95)), (0.33, -0.56, 0.3), (0.8, 0.4, -0.5)))
    still("pillion", seat(0.03, ((0.34, -0.85, -0.4), (0.06, 0.35, -0.95)), (0.2, -0.34, 0.06), (0.8, 0.5, -0.3)))
    still("drive", seat(-0.18, ((0.15, -0.93, 0.3), (0.03, -0.72, -0.7)), (0.17, -0.42, 0.33), (0.7, 0.2, -0.8)))
    still("rickshaw", seat(0.05, ((0.24, -0.95, -0.1), (0.05, -0.12, -1)), (0.3, -0.45, 0.3), (0.8, 0.3, -0.6)))
    # Every clip is set down so that its lowest sole touches the ground; the height of the hips is kept for seats
    pos, bi, bw = mesh[0], mesh[5], mesh[6] / 255
    soles = np.isin(bi[:, 0], [BID[n] for n in ("foot_l", "foot_r", "toe_l", "toe_r")])
    P = np.column_stack([-pos[:, 0], pos[:, 2] - b.low, -pos[:, 1], np.ones(len(pos))])[soles]
    bi, bw = bi[soles], bw[soles]
    R = np.array(rows).reshape(-1, len(BONES), 3, 4)
    hip = np.array([-b.head["hips"][0], b.head["hips"][2] - b.low, -b.head["hips"][1], 1])
    for name, c in clips.items():
        part = R[c[0]:c[0] + c[1]]
        y = np.einsum("fvkj,vj,vk->fv", part[:, bi, 1, :], P, bw)
        down = y.min(1)
        # walking keeps its rise and fall, standing is set down once
        part[:, :, 1, 3] -= np.percentile(down, 10) if name in ("walk", "run") else down[:, None]
        c.append([round(float(v), 3) for v in part[0, 0, 1:, :] @ hip])
    return R.reshape(len(rows), -1).tolist(), clips


# ---------------------------------------------------------------- out
def weld(d, size):
    pos, nor, uv, col, slot, w = (np.concatenate([p[i] for p in d.parts]) for i in range(6))
    order = np.argsort(-w, 1)[:, :4]
    ww = np.take_along_axis(w, order, 1)
    ww = np.round(ww / ww.sum(1, keepdims=True) * 255)
    ww[:, 0] += 255 - ww.sum(1)
    keys = np.column_stack([np.round(pos, 4), np.round(nor, 1), np.round(uv, 4), np.round(col, 2), slot, order, ww])
    _, first, inv = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    return pos[first], nor[first], uv[first], col[first], slot[first], order[first], ww[first], inv.reshape(-1, 3)


def lighter(d, count):
    """Fewer triangles, piece by piece, so that a cheek never takes the colour of a collar. Linings are left out."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    from scipy.spatial import cKDTree
    pieces = [p for p in d.parts if not p[6]]
    total = [len(p[0]) / 3 * (2.2 if p[4][0] == FIXED and i == 0 else 1) for i, p in enumerate(pieces)]
    out = Dress(d.b)
    for (pos, nor, uv, col, slot, w, _), size in zip(pieces, total):
        n = len(pos) // 3
        share = min(1, max(count * size / sum(total), min(n, 36)) / n)  # a cap stays a cap
        # The shape is thinned as one closed skin; where the picture has its seams, they are found again afterwards
        _, first, inv = np.unique(np.round(pos, 4), axis=0, return_index=True, return_inverse=True)
        _, sf, sv = np.unique(np.round(np.column_stack([pos, uv * 0.5]), 4), axis=0, return_index=True, return_inverse=True)
        sv = sv.reshape(-1, 3)
        _, isle = connected_components(coo_matrix((np.ones(len(sv) * 2), (sv[:, [0, 1]].ravel(), sv[:, [1, 2]].ravel())), shape=(len(sf), len(sf))), directed=False)
        me = bpy.data.meshes.new("lod")
        faces = inv.reshape(-1, 3)
        q = pos[first][faces]
        whole = (np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) > 2e-7) & (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
        faces = faces[whole]                             # slivers can keep the decimation busy for ever
        faces = faces[np.unique(np.sort(faces, 1), axis=0, return_index=True)[1]]
        me.from_pydata(pos[first].tolist(), [], faces.tolist())
        me.validate()
        o = bpy.data.objects.new("lod", me)
        bpy.context.scene.collection.objects.link(o)
        m = o.modifiers.new("d", "DECIMATE")
        m.ratio = share
        m.use_collapse_triangulate = True
        ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        ev.calc_loop_triangles()
        p2 = np.array([v.co for v in ev.vertices])
        t2 = np.array([t.vertices[:] for t in ev.loop_triangles])
        bpy.data.objects.remove(o)
        if not len(t2):
            continue
        # each triangle belongs to the part of the picture that lies nearest to its middle, facing the same way
        mid, up = pos[sf][sv].mean(1), np.cross(pos[sf][sv[:, 1]] - pos[sf][sv[:, 0]], pos[sf][sv[:, 2]] - pos[sf][sv[:, 0]])
        up /= np.maximum(np.linalg.norm(up, axis=1, keepdims=True), 1e-9)
        q = p2[t2]; face = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]); face /= np.maximum(np.linalg.norm(face, axis=1, keepdims=True), 1e-9)
        src = cKDTree(np.column_stack([mid, up * 0.05])).query(np.column_stack([q.mean(1), face * 0.05]))[1]
        home, look = isle[sv[src, 0]], uv[sf][sv[src]].mean(1)
        k = np.empty(t2.shape, int)
        for i in np.unique(home):
            own = np.flatnonzero(isle == i); of = home == i; m = min(8, len(own))
            far, near = cKDTree(pos[sf[own]]).query(q[of].reshape(-1, 3), k=m); far, near = far.reshape(-1, m), near.reshape(-1, m)
            # at a seam two points of the picture share one place: take the one on this triangle's side, or a face would be smeared over the back of the head
            far = far + 0.03 * np.linalg.norm(uv[sf[own[near]]] - np.repeat(look[of], 3, 0)[:, None], axis=2)
            k[of] = sf[own[near[np.arange(len(near)), far.argmin(1)]]].reshape(-1, 3)
        t2, k = t2.reshape(-1), k.reshape(-1)
        out.parts.append((p2[t2], nor[k], uv[k], col[k], slot[k], w[k], False))
    return out


blob, table = bytearray(), {"people": {}, "bones": len(BONES)}


def put(a, kind):
    at = len(blob)
    blob.extend(np.ascontiguousarray(a).astype(kind).tobytes())
    while len(blob) % 4:
        blob.append(0)
    return at


bodies, picture, all_rows, preview = {}, Image.new("RGBA", (4 * CELL, ROWS * CELL)), [], []
order = ["man_a", "man_b", "man_c", "woman_a", "woman_b", "woman_c"]
weave = 235 + (rng.random((CELL // 4, CELL)) * 20)
for i, n in enumerate(order):
    b = bodies[n] = Body(n)
    im = b.image.copy()
    r, g, bl, al = im.split()                      # the light of the game is warm enough by itself
    im = Image.merge('RGBA', (*ImageEnhance.Color(Image.merge('RGB', (r, g, bl))).enhance(0.66).split(), al))
    x, y = CELL // 2, CELL
    im.paste(Image.fromarray(np.dstack([weave[:, : 2 * CELL - x]] * 3 + [np.full((CELL // 4, min(CELL, 2 * CELL - x)), 255)]).astype(np.uint8)), (x, y))
    im.paste(Image.fromarray(np.dstack([weave[:, : CELL // 2]] * 3 + [np.full((CELL // 4, CELL // 2), 255)]).astype(np.uint8)), (x + CELL, y))
    picture.paste(im, ((i % 2) * 2 * CELL, (i // 2) * CELL * 5 // 4))
    b.cell = i
    # Its clothes without their colour: only folds and seams are left, for dyeing
    L = np.asarray(b.image.convert("RGB").crop((0, 0, CELL, CELL)), float) @ np.array([0.3, 0.59, 0.11])
    wide = gaussian_filter(L, CELL / 22, mode="nearest") + 6
    L = np.clip(218 * (L + 6) / wide, 120, 255)
    b.cloth_at = (i % 4, 5 + i // 4)
    picture.paste(Image.fromarray(np.dstack([L, L, L, np.full_like(L, 255)]).astype(np.uint8)), (b.cloth_at[0] * CELL, b.cloth_at[1] * CELL))
picture.save(os.path.join(OUT, "textures/people.webp"), quality=82, method=6, exact=True)

for name, (base, kind, tone) in CAST.items():
    size = head = 1.0
    b = bodies[base]
    person = dressed(b, kind, tone)
    mesh = weld(person, size)
    rows, clips = bake(b, size, head, mesh)
    lods = []
    for count in (None, 2400, 620):
        pos, nor, uv, col, slot, bi, bw, tri = weld(lighter(person, count), size) if count else mesh
        g = np.column_stack([-pos[:, 0], pos[:, 2] - b.low, -pos[:, 1]])
        n = np.column_stack([-nor[:, 0], nor[:, 2], -nor[:, 1]])
        own = uv[:, 0] >= -0.5
        u = np.column_stack([np.where(own, (b.cell % 2 + uv[:, 0]) / 2, (-uv[:, 0] - 1) / 4), 1 - np.where(own, b.cell // 2 * 1.25 + (1 - uv[:, 1]) * 1.25, uv[:, 1]) / ROWS])
        c = np.column_stack([np.sqrt(np.clip(col, 0, 1.6) / 1.6) * 255, slot])
        lods.append({"v": len(g), "pos": put(np.column_stack([np.round(g * 1000), np.zeros(len(g))]), "<i2"), "nor": put(np.column_stack([np.round(n * 127), np.zeros(len(n))]), "<i1"), "uv": put(np.round(u.clip(0, 1) * 65535), "<u2"), "col": put(c.clip(0, 255), "<u1"),
                     "bone": put(bi, "<u1"), "weight": put(bw, "<u1"), "idx": put(tri.reshape(-1), "<u2"), "i": tri.size})
        assert len(g) < 65536
    table["people"][name] = {"lods": lods, "row": len(all_rows), "clips": clips, "tall": round(float(b.v[:, 2].max() - b.low) * size, 2)}
    all_rows += rows
    preview.append((name, b, mesh, rows, clips))
    print(name, [l["i"] // 3 for l in lods], clips)
table["rows"] = len(all_rows)
table["moves"] = put(np.array(all_rows), "<f2")
with open(os.path.join(OUT, "packs/people.bin"), "wb") as f:
    f.write(blob)
with open(os.path.join(OUT, "packs/people.json"), "w") as f:
    json.dump(table, f, separators=(",", ":"))
print(f"{len(blob) / 1024:.0f} KB, {len(all_rows)} rows")
