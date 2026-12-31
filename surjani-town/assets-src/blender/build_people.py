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
from scipy.spatial import ConvexHull

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "../../public")
SRC = sys.argv[1]
BONES = ["hips", "spine", "chest", "neck", "head"] + [f"{b}_{s}" for s in "lr" for b in ("clavicle", "arm", "forearm", "hand", "thigh", "shin", "foot", "toe")]
BID = {b: i for i, b in enumerate(BONES)}
FPS = 30
CELL = 512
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
            f = np.arange(len(pos)).reshape(-1, 3)[:, ::-1].reshape(-1)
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


def sleeves(d, slot, wrist=0.045, end=0.96, colour=(1, 1, 1)):
    for s in "lr":
        limb(d, (f"arm_{s}", f"forearm_{s}", f"hand_{s}"), (0.066, 0.056, wrist), slot, colour, K=12, n=15, t0=-0.1, t1=end, folds=0.006, bunch=0.05, top_r=0.056, both=False, root=f"clavicle_{s}")


def shalwar(d, slot, colour=(1, 1, 1), cuff=0.058, wide=1.0):
    for s in "lr":
        limb(d, (f"thigh_{s}", f"shin_{s}", f"foot_{s}"), (0.098 * wide, 0.092 * wide, cuff), slot, colour, K=12, n=14, t0=0.12, t1=1.0, folds=0.009, root="hips", bunch=0.13)


def collar(d, slot, colour=(1, 1, 1)):
    b = d.b
    neck = b.v[b.of("neck", "chest", "head")]
    z = b.head["neck"][2]
    G = []
    for h, e in ((0.042, 0.007), (0.02, 0.009), (-0.004, 0.022), (-0.035, 0.05)):
        r = ring_of(neck[np.abs(neck[:, 0]) < 0.085], z + h - 0.015, z + h + 0.015, e, 20)
        G.append(np.column_stack([r, np.full(20, z + h) - 0.35 * (r[:, 1] < r[:, 1].mean()) * 0.06]))
    Q = np.array([[W(neck=1 - i * 0.28, chest=i * 0.28)] * 20 for i in range(4)])
    d.sheet(np.array(G), Q, slot, colour, both=True)


def veil(d, slot, colour=(1, 1, 1), face="open", cape=0.3, ease=0.014, over=0.05):
    """Dupatta or hijab: over the head, around the face, down on shoulders and chest"""
    b = d.b
    head = b.v[b.of("head", "neck")]
    top = head[:, 2].max()
    neck = b.head["neck"][2]
    K = 28
    G, Q = [], []
    zs = [top + 0.012, top - 0.004, top - 0.022, top - 0.05, top - 0.085, top - 0.115, top - 0.145, top - 0.175, top - 0.205, top - 0.235, top - 0.265]
    c0 = None
    for i, z in enumerate(zs):
        r = ring_of(head, z - 0.012, z + 0.012, ease, K) if i > 1 else None
        if r is None:
            r = ring_of(head, top - 0.034, top - 0.012, 0, K)
            c = r.mean(0)
            r = c + (r - c) * (0.02 if i == 0 else 0.72)
        if i > 7:                                        # under the chin it falls straight
            back = np.arange(K)
            m = 0.5
            r = last * m + r * (1 - m)
        last = r
        G.append(np.column_stack([r, np.full(K, z)]))
        t = smooth(top - 0.2, top - 0.3, z)
        Q.append([W(head=1 - t, neck=t)] * K)
    trunk = b.v[b.of("chest", "neck", "clavicle_l", "clavicle_r", "spine", "arm_l", "arm_r")]
    trunk = trunk[np.abs(trunk[:, 0]) < b.head["arm_l"][0] + 0.05]
    zs2 = np.arange(neck + 0.03, neck - cape, -0.045)
    for z in zs2:
        r = ring_of(trunk, z - 0.03, z + 0.03, over, K)
        if r is None:
            continue
        r = np.maximum(np.linalg.norm(r - r.mean(0), axis=1), 0)[:, None] * (r - r.mean(0)) / (np.linalg.norm(r - r.mean(0), axis=1)[:, None] + 1e-9) + r.mean(0)
        reach = 0.075 + over * 0.9 + max(0.0, neck + 0.03 - z) * 1.7
        r[:, 0] = np.clip(r[:, 0], -reach, reach)
        t = smooth(neck + 0.05, neck - 0.06, z)
        ang = np.arange(K) / K * math.tau
        r = r.mean(0) + (r - r.mean(0)) * (1 + 0.03 * np.sin(ang * 6 + z * 20) * t)[:, None]
        drop = 0.11 * smooth(neck - 0.02, neck - cape, z) * np.cos(ang)      # longer in the middle than on the shoulders
        G.append(np.column_stack([r, z - drop]))
        side = smooth(0.07, 0.2, np.abs(r[:, 0])) * t * 0.5
        Q.append([W(neck=1 - t, chest=t * 1.0) * (1 - s) + W(**{("clavicle_l" if x > 0 else "clavicle_r"): 1.0}) * s for s, x in zip(side, r[:, 0])])
    eyes = top - 0.115
    G = np.array(G)

    def hole(i, k):
        z = (G[i, 0, 2] + G[i + 1, 0, 2]) / 2
        a = min(k + 0.5, K - k - 0.5) / K * 360
        if face == "open":
            return a < 58 and eyes + 0.052 > z > top - 0.232
        return a < 50 and eyes + 0.022 > z > eyes - 0.02
    d.sheet(G, np.array(Q), slot, colour, both=True, hole=hole)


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


def beard(d, colour, long=0.0):
    """The jaw once more, a few millimetres out, in the colour of hair"""
    b = d.b
    h = b.v[b.of("head")]
    top, front = h[:, 2].max(), h[:, 1].min()
    chin = top - 0.232
    c = b.v[b.tri].mean(1)
    n = b.nor.mean(1)
    on = (b.main[b.tri] == BID["head"]).all(1) & (c[:, 2] < chin + 0.055 - 0.35 * np.maximum(0, 0.045 - (np.abs(c[:, 0])))) & (c[:, 2] > chin - 0.02) & (c[:, 1] < front + 0.115)
    on &= ~((np.abs(c[:, 0]) < 0.03) & (c[:, 2] > chin + 0.034))
    t = b.tri[on].reshape(-1)
    nor = b.nor[on].reshape(-1, 3)
    p = b.v[t] + nor * 0.006
    p[:, 2] -= long * smooth(front + 0.09, front + 0.02, p[:, 1]) * smooth(chin + 0.03, chin - 0.01, p[:, 2])
    d.add(p, nor, np.tile([CLOTH[0] + 0.1, CLOTH[1] + 0.05], (len(p), 1)), colour, FIXED, b.w[t])


# ---------------------------------------------------------------- the people
def dressed(b, kind, tone, grey=False):
    d = Dress(b)
    m = b.main[b.tri]
    is_ = lambda *names: np.isin(m, [BID[n] for n in names]).all(1)
    neck = b.head["neck"][2]
    hem = b.head["shin_l"][2]
    top = neck - 0.035
    c = b.v[b.tri].mean(1)
    head = np.isin(m, [BID["head"], BID["neck"]]).any(1) & (c[:, 2] > neck - 0.045)
    ankle = b.head['foot_l'][2]
    hands, feet = is_("hand_l", "hand_r"), np.isin(m, [BID[n] for n in ("foot_l", "foot_r", "toe_l", "toe_r")]).any(1) & (c[:, 2] < ankle + 0.035)
    wrist = np.zeros(len(m), bool)
    for s in "lr":
        a, e = b.head[f"forearm_{s}"], b.head[f"hand_{s}"]
        q = ((c - a) @ (e - a)) / ((e - a) @ (e - a))
        wrist |= np.isin(m, [BID[f"forearm_{s}"], BID[f"hand_{s}"]]).all(1) & (q > 0.86)
    white = (0.86, 0.84, 0.8)
    if kind == "shirt":
        d.skin(np.isin(m, [BID["head"], BID["neck"], BID["hand_l"], BID["hand_r"]]).any(1) & (head | hands | wrist), tone)
        d.skin(~(np.isin(m, [BID["head"], BID["neck"], BID["hand_l"], BID["hand_r"]]).any(1) & (head | hands | wrist)), (0.92, 0.92, 0.92))
        return d
    d.skin(head | hands | wrist, tone)
    d.skin(feet, (0.55, 0.42, 0.33))
    if kind in ("kameez", "waistcoat", "elder", "boy"):
        torso(d, top, hem - 0.07, 0.016, SHIRT)
        sleeves(d, SHIRT)
        shalwar(d, SHIRT)
        collar(d, SHIRT)
        if kind == "waistcoat":
            torso(d, top - 0.03, b.head["hips"][2] - 0.02, 0.052, SECOND, open_front=True, folds=0)
        if kind == "elder":
            cap(d)
            beard(d, (0.62, 0.6, 0.57), 0.05)
        if kind == "waistcoat":
            beard(d, (0.035, 0.028, 0.024), 0.015)
    elif kind == "kurta":
        torso(d, top, hem + 0.03, 0.018, SHIRT)
        sleeves(d, SHIRT)
        shalwar(d, SECOND, cuff=0.075, wide=0.85)
        collar(d, SHIRT)
        cap(d, (0.1, 0.1, 0.11))
        beard(d, (0.035, 0.028, 0.024), 0.03)
    elif kind in ("abaya", "niqab"):
        black = (0.028, 0.028, 0.032)
        torso(d, top, b.head["foot_l"][2] - 0.03, 0.03, FIXED, black, long=True, flare=0.032, folds=0.009, K=30, step=0.055)
        sleeves(d, FIXED, 0.075, 1.0, black)
        veil(d, FIXED if kind == "niqab" else SHIRT, black if kind == "niqab" else (0.8, 0.8, 0.8), "open" if kind == "abaya" else "slit", 0.3, over=0.062)
    elif kind in ("dupatta", "girl", "dupatta_low"):
        torso(d, top, hem + (-0.05 if kind != "girl" else 0.08), 0.018, SHIRT, flare=0.075)
        sleeves(d, SHIRT)
        shalwar(d, SECOND)
        if kind == "dupatta_low":
            torso(d, neck + 0.02, b.head["chest"][2] + 0.03, 0.05, SECOND, folds=0.016)
        elif kind == "dupatta":
            veil(d, SECOND, cape=0.36, ease=0.02)
        else:
            collar(d, SHIRT)
    return d


CAST = {  # name: body, clothes, tone of the skin (linear, on the picture), size, head size
    "man_kameez": ("man_a", "kameez", (0.66, 0.55, 0.47), 1.0, 1.0),
    "man_waistcoat": ("medic_b", "waistcoat", (1.3, 1.2, 1.12), 1.0, 1.0),
    "man_kurta": ("officer", "kurta", (0.6, 0.49, 0.41), 0.97, 1.0),
    "man_shirt": ("man_c", "shirt", (0.72, 0.6, 0.51), 0.98, 1.0),
    "man_shirt2": ("man_a", "shirt", (0.64, 0.53, 0.45), 1.0, 1.0),
    "man_elder": ("officer", "elder", (0.66, 0.55, 0.47), 0.95, 1.0),
    "woman_abaya": ("woman_a", "abaya", (0.84, 0.74, 0.66), 1.0, 1.0),
    "woman_niqab": ("woman_b", "niqab", (0.8, 0.7, 0.62), 0.98, 1.0),
    "woman_dupatta": ("woman_b", "dupatta", (0.86, 0.76, 0.68), 0.97, 1.0),
    "woman_dupatta2": ("woman_a", "dupatta", (0.72, 0.62, 0.55), 0.95, 1.0),
    "woman_low": ("woman_a", "dupatta_low", (0.86, 0.76, 0.68), 0.98, 1.0),
    "boy_kameez": ("man_a", "boy", (0.7, 0.6, 0.52), 0.7, 1.22),
    "boy_shirt": ("man_c", "shirt", (0.72, 0.6, 0.51), 0.64, 1.26),
    "girl_frock": ("woman_a", "girl", (0.84, 0.74, 0.66), 0.66, 1.24),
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
    still("drive", seat(-0.18, ((0.16, -0.95, 0.05), (0.03, -0.55, -0.85)), (0.17, -0.42, 0.33), (0.7, 0.2, -0.8)))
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
    from scipy.spatial import cKDTree
    pieces = [p for p in d.parts if not p[6]]
    total = [len(p[0]) / 3 * (2.2 if p[4][0] == FIXED and i == 0 else 1) for i, p in enumerate(pieces)]
    out = Dress(d.b)
    for (pos, nor, uv, col, slot, w, _), size in zip(pieces, total):
        n = len(pos) // 3
        share = min(1, count * size / sum(total) / n)
        key = np.round(np.column_stack([pos, uv * 0.5]), 4)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        me = bpy.data.meshes.new("lod")
        me.from_pydata(pos[first].tolist(), [], inv.reshape(-1, 3).tolist())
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
        near = first[cKDTree(pos[first]).query(p2)[1]]
        t2 = t2[np.ptp(uv[near][t2], axis=1).max(1) < 0.35].reshape(-1)
        k = near[t2]
        out.parts.append((p2[t2], nor[k], uv[k], col[k], slot[k], w[k], False))
    return out


blob, table = bytearray(), {"people": {}, "bones": len(BONES)}


def put(a, kind):
    at = len(blob)
    blob.extend(np.ascontiguousarray(a).astype(kind).tobytes())
    while len(blob) % 4:
        blob.append(0)
    return at


bodies, picture, all_rows, preview = {}, Image.new("RGBA", (4 * CELL, 5 * CELL)), [], []
order = ["man_a", "medic_b", "officer", "man_c", "woman_a", "woman_b"]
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
picture.save(os.path.join(OUT, "textures/people.webp"), quality=82, method=6, exact=True)

for name, (base, kind, tone, size, head) in CAST.items():
    b = bodies[base]
    person = dressed(b, kind, tone)
    mesh = weld(person, size)
    rows, clips = bake(b, size, head, mesh)
    lods = []
    for count in (None, 2400, 620):
        pos, nor, uv, col, slot, bi, bw, tri = weld(lighter(person, count), size) if count else mesh
        g = np.column_stack([-pos[:, 0], pos[:, 2] - b.low, -pos[:, 1]])
        n = np.column_stack([-nor[:, 0], nor[:, 2], -nor[:, 1]])
        u = np.column_stack([(b.cell % 2 + uv[:, 0]) / 2, 1 - (b.cell // 2 * 1.25 + (1 - uv[:, 1]) * 1.25) / 5])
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
