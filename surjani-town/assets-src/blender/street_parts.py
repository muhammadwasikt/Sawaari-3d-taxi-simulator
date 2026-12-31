"""Shops, poles, wires' ends, heaps, barriers and trees, after the owner's video of Sector 7B."""
import math
import random

from house_parts import KIT, ONGROUND, bump, part  # noqa: F401
from shapes import *  # noqa: F403

green, white, red, yellow = Look("2f8f63"), Look("e9e6da"), Look("b3322a"), Look("e8b62a")
wood = Look("8a6a48", PLAIN)
bamboo = Look("a88d62", PLAIN)


def picture(k):
    """Quarter k of the goods layer: shelves, packets, tyres, bales"""
    u, v = (k % 2) / 2, 0.5 - (k // 2) / 2
    return (u + 0.005, v + 0.005, u + 0.495, v + 0.495)


goods = Look(layer=GOODS)


def cloth(p, pts, look):
    """Seen from both sides. The under side hangs a finger lower: faces with the same corners would be welded into one"""
    p.quad(pts, look)
    p.quad([(x, y - 0.012, z) for x, y, z in pts][::-1], look)


# ---- shops: opening 2.4 wide, 2.5 high
def room(p, back, k, deep=1.9, w=2.4, h=2.5):
    lit = Look("8f8779", PLASTER)
    p.pane(-w / 2, w / 2, 0.02, h, -deep, back, picture(k))
    p.quad([(-w / 2, 0, 0), (-w / 2, 0, -deep), (-w / 2, h, -deep), (-w / 2, h, 0)][::-1], lit)
    p.quad([(w / 2, 0, 0), (w / 2, 0, -deep), (w / 2, h, -deep), (w / 2, h, 0)], lit)
    p.quad([(-w / 2, 0.02, 0), (w / 2, 0.02, 0), (w / 2, 0.02, -deep), (-w / 2, 0.02, -deep)], Look("9a8f7c", CEMENT))
    p.quad([(-w / 2, h, 0), (w / 2, h, 0), (w / 2, h, -deep), (-w / 2, h, -deep)][::-1], Look("6f6a60", PLASTER))
    p.box(-w / 2, w / 2, h - 0.28, h, -0.16, 0.04, Look("9aa09c", SHUTTER), "f")  # rolled-up shutter


@part("shop_store", True)
def shop_store():
    """General store: shelves, counter with jars, strips of packets hanging at the front"""
    p = Part()
    room(p, goods, 0)
    p.box(-1.1, 0.55, 0, 0.95, -0.55, -0.05, Look("7d5a3c"), "b", 0.015)
    p.box(-1.12, 0.57, 0.95, 0.99, -0.58, -0.02, Look("c9c3b4", MARBLE), "b")
    for k in range(6):
        c = ["c9402f", "e4b43a", "d8d2c0", "7a4b2a", "4f8a4c", "e07a35"][k]
        p.lathe(-0.95 + k * 0.27, -0.25, [(0.075, 0.99), (0.08, 1.02), (0.08, 1.17), (0.05, 1.2)], Look(c), 9)
        p.lathe(-0.95 + k * 0.27, -0.25, [(0.055, 1.2), (0.055, 1.235), (0, 1.235)], red, 9)
    u0, v0, u1, v1 = picture(1)
    for k in range(9):
        x = -1.08 + k * 0.27
        n = k % 7
        a = u0 + (u1 - u0) * (n * 2) / 16
        for z, face in ((0.02, 1), (0.015, -1)):
            q = [(x - 0.1, 1.45, z), (x + 0.1, 1.45, z), (x + 0.1, 2.2, z), (x - 0.1, 2.2, z)]
            uv = [(a, v0 + 0.1), (a + 0.031, v0 + 0.1), (a + 0.031, v1), (a, v1)]
            p.quad(q[::face], goods, uv[::face])
    p.box(0.7, 1.15, 0, 1.75, -0.6, -0.05, Look("b8352c"), "b", 0.02)  # cooler
    p.pane(0.75, 1.1, 0.55, 1.65, -0.045, goods, picture(0))
    return p


@part("shop_tyres", True)
def shop_tyres():
    """Tyres stacked and hung, compressor"""
    p = Part()
    room(p, goods, 2)
    rub = Look("1c1c1d")

    def tyre(x, y, z, r=0.29, flat=True):
        n = 11 if not LITE[0] else 6
        prof = [(r - 0.09, -0.05), (r - 0.01, -0.055), (r, 0.0), (r - 0.01, 0.055), (r - 0.09, 0.05)] if not LITE[0] else [(r - 0.08, -0.05), (r, -0.05), (r, 0.05), (r - 0.08, 0.05)]
        for (r0, h0), (r1, h1) in zip(prof, prof[1:]):
            for k in range(n):
                a, b = k / n * math.tau, (k + 1) / n * math.tau
                f = (lambda t, q, h: (x + math.sin(t) * q, y + h, z + math.cos(t) * q)) if flat else (lambda t, q, h: (x + math.sin(t) * q, y + math.cos(t) * q, z - h))
                q = [f(a, r0, h0), f(b, r0, h0), f(b, r1, h1), f(a, r1, h1)]
                p.quad(q if flat else q, rub)
    for k in range(5):
        tyre(0.8, 0.07 + k * 0.125, 0.35)
    for k in range(3):
        tyre(1.35, 0.07 + k * 0.125, 0.45, 0.26)
    for k in range(4):
        tyre(-0.9 + k * 0.6, 2.05, 0.09, 0.27, False)
    p.rod((-0.95, 0.35, 0.3), (-0.25, 0.35, 0.3), 0.17, Look("c2571f"), 10, caps=True, keep=True)  # compressor
    p.box(-0.8, -0.45, 0.52, 0.72, 0.2, 0.42, Look("2a4a6a"), "b", 0.01)
    for x in (-0.85, -0.35):
        p.box(x - 0.03, x + 0.03, 0, 0.25, 0.15, 0.45, iron, "b")
    return p


@part("shop_cloth", True)
def shop_cloth():
    p = Part()
    room(p, goods, 3)
    p.box(-1.15, 1.15, 0, 0.45, -1.3, -0.05, Look("e3ddcc", PLASTER), "bf")
    for k, c in enumerate(("a5304a", "2f6f8f", "d9a53a", "5a7f4a")):
        x = -0.85 + k * 0.56
        for f in (1, -1):
            q = [(x - 0.2, 1.05, -0.1), (x + 0.2, 1.05, -0.1), (x + 0.2, 2.15, -0.12), (x - 0.2, 2.15, -0.12)]
            p.quad(q[::f], Look(c, PLASTER))
    return p


@part("shop_kitchen", True)
def shop_kitchen():
    """Hotel or biryani: big pots on a tiled counter at the front"""
    p = Part()
    room(p, Look("a39a86", MARBLE), 0)
    p.box(-1.15, 0.35, 0, 0.85, -0.1, 0.6, Look("d7d2c4", MARBLE), "b", 0.01)
    steel = Look("b5b7b6", METAL)
    for x, r in ((-0.8, 0.27), (-0.18, 0.3)):
        p.lathe(x, 0.24, [(r * 0.8, 0.85), (r, 0.93), (r * 0.98, 1.2), (r * 1.08, 1.22), (r * 1.08, 1.24), (r * 0.5, 1.3), (0.03, 1.33), (0.03, 1.38), (0, 1.38)], steel, 14)
    p.box(0.6, 1.1, 0, 0.8, -0.9, -0.3, Look("6f4a30"), "b")
    return p


@part("shop_shut", True)
def shop_shut():
    p = Part()
    p.pane(-1.2, 1.2, 0, 2.5, -0.05, Look(layer=SHUTTER, slot=GATE))
    for s in (-1, 1):
        p.box(*sorted((s * 1.2, s * 1.14)), 0, 2.5, -0.05, 0.02, iron, "f")
    p.box(-1.2, 1.2, 0, 0.07, -0.05, 0.0, iron, "f")
    p.box(-1.2, 1.2, 2.3, 2.52, -0.05, 0.1, Look("a4a7a2", METAL), "f")
    for x in (-0.8, 0.8):
        p.box(x - 0.05, x + 0.05, 0.04, 0.13, 0.0, 0.05, iron, "f")
    return p


@part("canopy_tin", True)
def canopy_tin():
    """Corrugated sheet on bamboo, 2.8 wide, 2.2 deep; stands before a shop"""
    p = Part()
    n = 1
    q = [(-1.45, 2.42, 2.2), (1.45, 2.42, 2.2), (1.45, 2.85, 0.0), (-1.45, 2.85, 0.0)]
    r = 0.76
    uv = [(0, 0), (2.9 / r, 0), (2.9 / r, 2.24 / r), (0, 2.24 / r)]
    look = Look("e6e2dc", IRON)
    p.quad(q, look, uv)
    p.quad([(x, y - 0.012, z) for x, y, z in q[::-1]], look, uv[::-1])
    for x in (-1.35, 0, 1.35):
        p.rod((x, 2.8, 0.02), (x + 0.02, 2.36, 2.25), 0.03, bamboo, 5)
    for x in (-1.35, 1.35):
        p.rod((x, 0, 2.02), (x + 0.03, 2.42, 2.05), 0.035, bamboo, 6, keep=True)
    p.rod((-1.5, 2.4, 2.05), (1.5, 2.4, 2.05), 0.03, bamboo, 5)
    return p


@part("canopy_cloth", True)
def canopy_cloth():
    """Sagging tarpaulin on poles"""
    p = Part()
    nx, nz = (6, 4) if not LITE[0] else (2, 2)
    f = lambda i, j: (-1.45 + 2.9 * i / nx, 2.85 - 0.45 * j / nz - 0.16 * math.sin(math.pi * i / nx) * math.sin(math.pi * (j / nz * 0.9 + 0.05)), 2.3 * j / nz)
    look = Look(layer=PLASTER, slot=TRIM)
    for i in range(nx):
        for j in range(nz):
            q = [f(i, j + 1), f(i + 1, j + 1), f(i + 1, j), f(i, j)]
            cloth(p, q, look)
    for i in range(nx):
        a, b = f(i, nz), f(i + 1, nz)
        h = 0.18 + 0.06 * (i % 2)
        q = [(a[0], a[1] - h, a[2] + 0.02), (b[0], b[1] - 0.24, b[2] + 0.02), b, a]
        p.quad(q, look)
        p.quad(q[::-1], look)
    for x in (-1.42, 1.42):
        p.rod((x, 0, 2.28), (x, 2.45, 2.28), 0.032, bamboo, 6, keep=True)
        p.rod((x, 2.42, 2.28), (x, 2.84, 0), 0.025, bamboo, 5)
    return p


@part("signboard")
def signboard():
    """Board of 2.8 by 0.7; the picture is moved to the sign wanted"""
    p = Part()
    p.pane(-1.4, 1.4, 0, 0.7, 0.09, Look(layer=SIGNS), (0.002, 0.8765, 0.498, 0.9985))
    p.box(-1.4, 1.4, 0, 0.7, 0, 0.088, iron, "nf")
    return p


@part("chair", True)
def chair():
    p = Part()
    c = Look("c02a26")
    p.box(-0.22, 0.22, 0.4, 0.44, -0.2, 0.22, c, "", 0.01)
    for x in (-0.19, 0.19):
        p.rod((x * 1.15, 0, 0.24), (x, 0.42, 0.2), 0.02, c, 4, keep=True)
        p.rod((x * 1.15, 0, -0.26), (x, 0.42, -0.18), 0.02, c, 4, keep=True)
        p.path([(x * 1.1, 0.42, 0.2), (x * 1.2, 0.64, 0.18), (x * 1.2, 0.66, -0.18)], 0.02, c, 4)
    for k in range(4):
        x = -0.165 + k * 0.11
        p.box(x - 0.04, x + 0.04, 0.46, 0.84, -0.25, -0.225, c, "")
    p.box(-0.22, 0.22, 0.82, 0.88, -0.255, -0.22, c, "")
    return p


@part("table", True)
def table():
    p = Part()
    p.box(-0.55, 0.55, 0.7, 0.74, -0.35, 0.35, Look("d8d2c2", MARBLE), "")
    for x in (-0.48, 0.48):
        for z in (-0.29, 0.29):
            p.rod((x, 0, z), (x, 0.7, z), 0.018, iron, 4, keep=True)
    p.lathe(0.1, 0.05, [(0.05, 0.74), (0.07, 0.78), (0.06, 0.9), (0.02, 0.93), (0, 0.93)], Look("a8adb0"), 9)
    for x, z in ((-0.25, 0.12), (-0.1, -0.15), (0.35, 0.1)):
        p.lathe(x, z, [(0.025, 0.74), (0.032, 0.81)], Look("a86a3a"), 7)
    return p


@part("cart", True)
def cart():
    """Fruit seller's barrow (thela) on four bicycle wheels"""
    p = Part()
    p.box(-0.95, 0.95, 0.82, 0.88, -0.55, 0.55, wood, "")
    p.box(-0.95, 0.95, 0.88, 0.98, 0.51, 0.55, green, "b")
    p.box(-0.95, 0.95, 0.88, 0.98, -0.55, -0.51, green, "b")
    for x in (-0.6, 0.6):
        for z in (-0.5, 0.5):
            n = 14 if not LITE[0] else 7
            for r, t, c in ((0.3, 0.018, black),):
                p.path([(x + math.cos(k / n * math.tau) * r, 0.31 + math.sin(k / n * math.tau) * r, z) for k in range(n + 1)], t, c, 4, keep=True)
            for k in range(8):
                p.rod((x, 0.31, z), (x + math.cos(k / 8 * math.tau) * 0.3, 0.31 + math.sin(k / 8 * math.tau) * 0.3, z), 0.004, iron, 3)
            p.rod((x, 0.31, z), (x, 0.82, z), 0.02, iron, 4)
    rnd = random.Random(4)
    fruits = [("e0862a", 0.045), ("c8352c", 0.042), ("e3c43c", 0.05), ("7fa23c", 0.05)]
    for g, (c, r) in enumerate(fruits):
        for k in range(15 if not LITE[0] else 0):
            x, z = -0.7 + g * 0.47 + rnd.uniform(-0.17, 0.17), rnd.uniform(-0.38, 0.38)
            y = 0.9 + max(0, 0.13 - 0.3 * abs(z))
            ball(p, x, y, z, r, Look(c))
        if LITE[0]:
            p.box(-0.9 + g * 0.47, -0.48 + g * 0.47, 0.88, 1.0, -0.4, 0.4, Look(c), "b")
    for x in (-0.9, 0.9):
        p.rod((x, 0.88, -0.5), (x, 2.26, -0.5), 0.02, bamboo, 5, keep=True)
        p.rod((x, 0.88, 0.5), (x, 2.0, 0.5), 0.02, bamboo, 5, keep=True)
    red = Look("c8452f", PLASTER)
    cloth(p, [(-1.0, 1.98, 0.65), (1.0, 1.98, 0.65), (1.0, 2.3, -0.6), (-1.0, 2.3, -0.6)], red)
    # The edge hangs down in front
    p.pane(-1.0, 1.0, 1.8, 1.98, 0.655, red)
    p.quad([(1.0, 1.8, 0.645), (-1.0, 1.8, 0.645), (-1.0, 1.97, 0.645), (1.0, 1.97, 0.645)], red)
    return p



def ball(p, x, y, z, r, look):
    """A fruit: its lower half lies in the heap"""
    p.lathe(x, z, [(r * 0.92, y), (r * 0.9, y + r * 0.65), (r * 0.5, y + r * 1.2), (0, y + r * 1.36)], look, 7)


def heap_of(p, x0, x1, y, z0, z1, look, rnd, n, r, high=0.1):
    """Fruit or vegetables on a board: a low hill of small lumps; from afar one block"""
    if LITE[0]:
        p.box(x0, x1, y, y + high, z0, z1, look, "b")
        return
    p.quad([(x0, y + 0.01, z1), (x1, y + 0.01, z1), (x1, y + high * 0.8, z0), (x0, y + high * 0.8, z0)], look)
    for _ in range(n):
        x, t = rnd.uniform(x0 + r, x1 - r), rnd.random()
        z, yy = z1 - r + (z0 - z1 + 2 * r) * t, y + high * 0.8 * t
        ball(p, x, yy, z, r, look)


@part("stall_veg", True)
def stall_veg():
    """Vegetable stand: crates on a sloping board, a tarpaulin on four bamboos"""
    p = Part()
    rnd = random.Random(11)
    kinds = [("c23b2c", 0.045), ("5f8a3a", 0.06), ("b98a55", 0.05), ("7a3f63", 0.055), ("dfe0c8", 0.06), ("e07a2c", 0.04), ("4f7a34", 0.05), ("cfae5a", 0.05)]
    p.box(-1.25, 1.25, 0, 0.5, -0.5, 0.0, Look("8d7a5c", PLAIN), "b")
    p.box(-1.25, 1.25, 0, 0.32, 0.0, 0.5, Look("7d6b50", PLAIN), "b")
    for k, (c, r) in enumerate(kinds):
        x0, z1, y = -1.22 + (k % 4) * 0.615, 0.0 if k < 4 else 0.5, 0.52 if k < 4 else 0.34
        x1, z0 = x0 + 0.58, z1 - 0.46
        for a in ((x0, x1, y, y + 0.1, z1 - 0.02, z1), (x0, x0 + 0.02, y, y + 0.12, z0, z1), (x1 - 0.02, x1, y, y + 0.12, z0, z1)):
            p.box(*a, wood, "b")
        heap_of(p, x0 + 0.02, x1 - 0.02, y + 0.02, z0, z1 - 0.02, Look(c), rnd, 11, r, 0.17)
    for x in (-1.3, 1.3):
        p.rod((x, 0, -0.75), (x, 2.25, -0.75), 0.022, bamboo, 5, keep=True)
        p.rod((x, 0, 0.75), (x, 1.95, 0.75), 0.022, bamboo, 5, keep=True)
    n = 5 if not LITE[0] else 1
    for k in range(n):
        a, b = -1.4 + 2.8 * k / n, -1.4 + 2.8 * (k + 1) / n
        sag = lambda x: 0.09 * (1 - (x / 1.4) ** 2)
        cloth(p, [(a, 1.92 - sag(a), 0.9), (b, 1.92 - sag(b), 0.9), (b, 2.27 - sag(b), -0.85), (a, 2.27 - sag(a), -0.85)], Look("3f6fa0" if k % 2 == 0 or LITE[0] else "e4ded0", PLASTER))
    # The scales
    p.box(-0.12, 0.12, 0.62, 0.7, -0.62, -0.44, Look("9aa0a2", METAL), "b")
    p.lathe(0, -0.53, [(0.02, 0.7), (0.14, 0.78), (0.15, 0.8)], Look("c4c8c8", METAL), 10)
    return p


@part("stall_juice", True)
def stall_juice():
    """Barrow with jars of cold drinks under a big umbrella"""
    p = Part()
    rnd = random.Random(5)
    p.box(-0.75, 0.75, 0.3, 0.9, -0.45, 0.45, Look("c9402f", METAL), "b", 0.015)
    p.box(-0.8, 0.8, 0.9, 0.94, -0.5, 0.5, Look("dfe2e0", METAL), "")
    p.box(-0.6, 0.6, 0.42, 0.78, 0.452, 0.456, Look("f0e6c4"), "f")
    for x in (-0.55, 0.55):
        for z in (-0.4, 0.4):
            p.lathe(x, z, [(0.05, 0), (0.05, 0.3)], black, 6)
            p.path([(x, 0.16 + math.sin(k / 8 * math.tau) * 0.15, z + math.cos(k / 8 * math.tau) * 0.15) for k in range(9)], 0.02, black, 4, keep=True)
    for k, c in enumerate(("d8792a", "c43a4a", "7f9a3c", "e6d9b0")):
        x = -0.55 + k * 0.3
        p.lathe(x, 0.18, [(0.11, 0.94), (0.12, 1.0), (0.12, 1.24), (0.07, 1.3)], Look(c), 10)
        p.lathe(x, 0.18, [(0.08, 1.3), (0.08, 1.34), (0, 1.35)], Look("d9dcda", METAL), 8)
        if LITE[0]:
            p.box(x - 0.1, x + 0.1, 0.94, 1.28, 0.08, 0.28, Look(c), "b")
    for k in range(7):
        p.lathe(0.62 - rnd.uniform(0, 0.2), -0.35 + k * 0.1, [(0.03, 0.94), (0.036, 1.06)], Look("dfe6e4"), 6)
    p.rod((0, 0.9, -0.3), (0, 2.45, -0.3), 0.022, iron, 6, keep=True)
    n = 10 if not LITE[0] else 6
    for k in range(n):
        a, b = k / n * math.tau, (k + 1) / n * math.tau
        rim = lambda t: (math.sin(t) * 1.25, 2.08, -0.3 + math.cos(t) * 1.25)
        cloth(p, [rim(a), rim(b), (0, 2.5, -0.3)], Look(["d8412f", "f0dc9a"][k % 2], PLASTER))
    return p


@part("stall_sacks", True)
def stall_sacks():
    """Pulses, rice and spices in open sacks, two rows, on a mat; a sunshade behind"""
    p = Part()
    rnd = random.Random(21)
    p.box(-1.25, 1.25, 0, 0.05, -0.6, 0.6, Look("7a6a54", PLAIN), "b")
    p.box(-1.25, 1.25, 0.05, 0.3, -0.6, -0.05, Look("80694a"), "b")
    grain = ["d9a441", "a8492c", "ede3cb", "6d7a3a", "c9762f", "57301d", "e6cf8a", "8f2f22", "c7b184", "efe9dc"]
    for k, c in enumerate(grain):
        x, z, y = -1.0 + (k % 5) * 0.5, -0.32 if k < 5 else 0.3, 0.3 if k < 5 else 0.05
        sack, h = Look("cdbf9c", PLASTER), 0.34 + rnd.uniform(-0.04, 0.04)
        if LITE[0]:
            p.box(x - 0.2, x + 0.2, y, y + h, z - 0.2, z + 0.2, sack, "bt")
            p.quad([(x - 0.2, y + h, z + 0.2), (x + 0.2, y + h, z + 0.2), (x + 0.2, y + h, z - 0.2), (x - 0.2, y + h, z - 0.2)], Look(c))
            continue
        p.lathe(x, z, [(0.17, y), (0.22, y + h * 0.45), (0.2, y + h), (0.235, y + h + 0.03), (0.2, y + h + 0.045), (0.19, y + h + 0.01)], sack, 11)
        p.lathe(x, z, [(0.195, y + h), (0.12, y + h + 0.09), (0, y + h + 0.14)], Look(c), 11)
    for x in (-1.3, 1.3):
        p.rod((x, 0, -0.7), (x, 2.3, -0.7), 0.022, bamboo, 5, keep=True)
        p.rod((x, 0, 0.6), (x, 2.05, 0.6), 0.022, bamboo, 5, keep=True)
    cloth(p, [(-1.4, 2.03, 0.75), (1.4, 2.03, 0.75), (1.4, 2.32, -0.8), (-1.4, 2.32, -0.8)], Look("c9b98d", PLASTER))
    return p


@part("stall_cloth", True)
def stall_cloth():
    """A rail of ready-made clothes and folded cloth on a table"""
    p = Part()
    rnd = random.Random(8)
    colours = ["b03a58", "2f6f86", "d19a35", "5b7f45", "7b4a8a", "d8d2c4", "c7532e", "34506f", "a77b9c", "3d8a7a"]
    p.box(-1.2, 1.2, 0.62, 0.68, -0.1, 0.55, wood, "")
    for x in (-1.1, 1.1):
        for z in (0.0, 0.48):
            p.rod((x, 0, z), (x, 0.62, z), 0.025, wood, 4, keep=True)
        p.rod((x * 1.12, 0, -0.5), (x * 1.12, 2.1, -0.5), 0.025, iron, 5, keep=True)
    p.rod((-1.25, 2.08, -0.5), (1.25, 2.08, -0.5), 0.02, iron, 5, keep=True)
    for k in range(6):
        for j in range(3):
            x = -0.98 + k * 0.39
            p.box(x - 0.17, x + 0.17, 0.68 + j * 0.07, 0.745 + j * 0.07, 0.05, 0.45, Look(colours[(k * 3 + j) % 10], PLASTER), "b")
    for k in range(9 if not LITE[0] else 4):
        x, w = -1.05 + k * (0.262 if not LITE[0] else 0.7), 0.17 if not LITE[0] else 0.3
        lean, c = rnd.uniform(-0.03, 0.03), Look(colours[k], PLASTER)
        cloth(p, [(x - w * 0.8, 0.95, -0.46 + lean), (x + w * 0.8, 0.95, -0.46 + lean), (x + w, 1.82, -0.5), (x - w, 1.82, -0.5)], c)
        cloth(p, [(x - w, 1.82, -0.5), (x + w, 1.82, -0.5), (x + w * 0.35, 2.0, -0.5), (x - w * 0.35, 2.0, -0.5)], c)
    return p


@part("tarp", True)
def tarp():
    """A big tarpaulin tied over the way between shops and stalls: from the wall (z 0, high) out to two bamboos"""
    p = Part()
    nx, nz = (8, 5) if not LITE[0] else (3, 2)
    f = lambda i, j: (-2.3 + 4.6 * i / nx, 3.05 - 0.4 * j / nz - 0.3 * math.sin(math.pi * i / nx) * math.sin(math.pi * j / nz) - 0.05 * math.sin(i * 2.1 + j), 3.6 * j / nz)
    for i in range(nx):
        for j in range(nz):
            cloth(p, [f(i, j + 1), f(i + 1, j + 1), f(i + 1, j), f(i, j)], Look(layer=PLASTER, slot=TRIM))
    for x in (-2.3, 2.3):
        p.rod((x, 0, 3.6), (x * 0.99, 2.75, 3.6), 0.035, bamboo, 6, keep=True)
        p.rod((x, 2.66, 3.6), (x * 1.16, 1.7, 4.0), 0.008, Look("d8d2c0"), 3)
    return p


@part("kettle")
def kettle():
    """Enamel tea kettle as it hangs from the hand: the grip lies at nought"""
    p = Part()
    blue, rim, tin = Look("2f6f9e"), Look("e9e6da"), Look("c4c8c8", METAL)
    p.path([(math.cos(t) * 0.085, math.sin(t) * 0.075 - 0.075, 0) for t in [k / 8 * math.pi for k in range(9)]], 0.006, tin, 5, keep=True)
    prof = [(0.03, -0.29), (0.078, -0.285), (0.098, -0.24), (0.1, -0.19), (0.088, -0.13), (0.06, -0.1)]
    LITE_was, LITE[0] = LITE[0], False
    p.lathe(0, 0, prof, blue, 14)
    p.lathe(0, 0, [(0.062, -0.102), (0.064, -0.094), (0.045, -0.08), (0.012, -0.074), (0.014, -0.062), (0, -0.058)], rim, 14)
    p.path([(0.09, -0.22, 0), (0.13, -0.19, 0), (0.15, -0.14, 0)], 0.014, blue, 7, keep=True)
    LITE[0] = LITE_was
    return p


@part("eggs")
def eggs():
    """Trays of eggs, tied one on the other"""
    p = Part()
    tray, egg = Look("9b8f7d", PLASTER), Look("efe3cf")
    LITE_was, LITE[0] = LITE[0], False
    for k in range(5):
        p.box(-0.15, 0.15, k * 0.055, k * 0.055 + 0.045, -0.15, 0.15, tray, "", 0.006)
    for i in range(5):
        for j in range(5):
            p.lathe(-0.112 + i * 0.056, -0.112 + j * 0.056, [(0.021, 0.265), (0.021, 0.283), (0.012, 0.302), (0, 0.306)], egg, 6)
    LITE[0] = LITE_was
    return p


@part("kite")
def kite():
    """Paper kite of red and green with a fork tail and the end of its line"""
    p = Part()
    LITE_was, LITE[0] = LITE[0], False
    top, low, l, r, mid = (0, 0.48, 0), (0, -0.48, 0), (-0.52, 0.06, -0.05), (0.52, 0.06, -0.05), (0, 0.06, 0.05)
    for tri, c in (((top, l, mid), "ff5a48"), ((top, mid, r), "3fd07a"), ((l, low, mid), "3fd07a"), ((mid, low, r), "ff5a48")):
        q = [*tri, tri[2]]
        n = len(p.verts)
        for pts, off in ((tri, 0.0), (tri[::-1], -0.012)):
            n = len(p.verts)
            p.verts += [(x, y, z + off) for x, y, z in pts]
            p.faces.append((n, n + 1, n + 2)); p.looks.append(Look(c)); p.uvs.append([(x, y) for x, y, _ in pts])
    p.rod(low, top, 0.006, bamboo, 4, keep=True)
    p.path([l, (0, 0.2, 0.02), r], 0.005, bamboo, 4, keep=True)
    for s in (-1, 1):
        cloth(p, [(s * 0.02, -0.46, 0), (s * 0.14, -0.72, 0), (s * 0.08, -0.74, 0), (s * -0.01, -0.5, 0)][::s], Look("ffd84a"))
    p.path([(0, 0.06, 0.05), (0.05, -0.8, 0.2), (0.02, -1.8, 0.1), (0.1, -2.9, 0.22)], 0.012, Look("f4efe2"), 4, keep=True)
    p.verts = [(x * 1.4, y * (1.4 if y > -0.8 else 1), z * 1.4) for x, y, z in p.verts]
    LITE[0] = LITE_was
    return p


def tube(p, rings, look, sides=9):
    """A skin over ovals: (z, y, half width, half height)"""
    for (z0, y0, w0, h0), (z1, y1, w1, h1) in zip(rings, rings[1:]):
        for k in range(sides):
            a, b = k / sides * math.tau, (k + 1) / sides * math.tau
            f = lambda t, z, y, w, h: (math.sin(t) * w, y + math.cos(t) * h, z)
            p.quad([f(a, z0, y0, w0, h0), f(b, z0, y0, w0, h0), f(b, z1, y1, w1, h1), f(a, z1, y1, w1, h1)][::-1], look)


@part("goat")
def goat():
    """Rani: a brown goat, white belly and blaze, a red ribbon with a brass bell. Looks towards z; the legs are a part of their own"""
    p = Part()
    LITE_was, LITE[0] = LITE[0], False
    coat, pale, horn = Look("7a4a2b", PLASTER), Look("e8dcc6", PLASTER), Look("4a4038")
    tube(p, [(-0.45, 0.6, 0.01, 0.02), (-0.43, 0.59, 0.07, 0.085), (-0.37, 0.585, 0.112, 0.13), (-0.28, 0.575, 0.128, 0.15), (-0.18, 0.55, 0.128, 0.15), (-0.06, 0.53, 0.15, 0.172), (0.06, 0.535, 0.146, 0.17), (0.17, 0.56, 0.13, 0.162), (0.26, 0.59, 0.108, 0.142), (0.32, 0.62, 0.07, 0.1), (0.35, 0.64, 0.02, 0.04)], coat, 16)
    tube(p, [(-0.25, 0.47, 0.09, 0.09), (0.0, 0.445, 0.11, 0.1), (0.2, 0.47, 0.09, 0.09)], pale, 9)
    p.rod((0, 0.62, 0.24), (0, 0.86, 0.42), 0.085, coat, 9, 0.055, keep=True)
    tube(p, [(0.36, 0.93, 0.03, 0.03), (0.4, 0.92, 0.06, 0.07), (0.5, 0.89, 0.056, 0.062), (0.6, 0.85, 0.036, 0.042), (0.65, 0.835, 0.026, 0.03), (0.662, 0.832, 0.002, 0.002)], coat, 9)
    p.quad([(-0.018, 0.958, 0.47), (0.018, 0.958, 0.47), (0.014, 0.893, 0.63), (-0.014, 0.893, 0.63)][::-1], pale)
    for s in (-1, 1):
        p.path([(s * 0.03, 0.97, 0.41), (s * 0.045, 1.07, 0.37), (s * 0.06, 1.12, 0.28)], 0.013, horn, 6, keep=True)
        q = [(s * 0.05, 0.945, 0.42), (s * 0.13, 0.9, 0.42), (s * 0.15, 0.79, 0.43), (s * 0.075, 0.85, 0.44)]
        p.quad(q, coat); p.quad([(x, y, z - 0.012) for x, y, z in q][::-1], coat)
        p.lathe(s * 0.053, 0.485, [(0, 0.897), (0.011, 0.905), (0, 0.915)], black, 6)
    p.rod((0, 0.66, -0.41), (0, 0.74, -0.47), 0.02, coat, 6, 0.01, keep=True)
    p.rod((0, 0.835, 0.655), (0, 0.77, 0.6), 0.012, coat, 5, 0.003, keep=True)
    p.path([(math.sin(t) * 0.082, 0.735 + math.cos(t) * 0.05, 0.345 + math.cos(t) * -0.055) for t in [k / 10 * math.tau for k in range(11)]], 0.011, Look("c8302a"), 5, keep=True)
    p.lathe(0, 0.41, [(0.028, 0.625), (0.026, 0.65), (0.016, 0.675), (0, 0.68)], Look("d9a534", METAL), 9)
    LITE[0] = LITE_was
    return p


@part("ladder")
def ladder():
    """Bamboo ladder of the lineman, 4.4 m, foot at nought"""
    p = Part()
    LITE_was, LITE[0] = LITE[0], False
    for x in (-0.24, 0.24):
        p.rod((x, 0, 0), (x * 0.86, 4.4, 0), 0.034, bamboo, 7, 0.027, keep=True)
    for k in range(13):
        y = 0.35 + k * 0.32
        p.rod((-0.27, y, 0.02), (0.27, y, 0.02), 0.017, wood, 5, keep=True)
    LITE[0] = LITE_was
    return p


@part("bag")
def bag():
    """Shopping bag of blue and white stripes, held at nought"""
    p = Part()
    LITE_was, LITE[0] = LITE[0], False
    for k in range(5):
        a, b = -0.16 + k * 0.064, -0.16 + (k + 1) * 0.064
        c = Look("3f6fa0" if k % 2 == 0 else "e9e4d6", PLASTER)
        for z in (-0.07, 0.07):
            q = [(a, -0.44, z), (b, -0.44, z), (b, -0.15, z * 0.8), (a, -0.15, z * 0.8)]
            p.quad(q if z > 0 else q[::-1], c)
    side = Look("3f6fa0", PLASTER)
    for x in (-0.16, 0.16):
        q = [(x, -0.44, 0.07), (x, -0.44, -0.07), (x, -0.15, -0.056), (x, -0.15, 0.056)]
        p.quad(q if x > 0 else q[::-1], side)
    p.quad([(-0.15, -0.17, 0.055), (0.15, -0.17, 0.055), (0.15, -0.17, -0.055), (-0.15, -0.17, -0.055)], Look("8a5a34", PLASTER))
    for z in (-0.045, 0.045):
        p.path([(-0.08, -0.15, z), (-0.04, -0.01, 0), (0.04, -0.01, 0), (0.08, -0.15, z)], 0.007, side, 4, keep=True)
    LITE[0] = LITE_was
    return p


@part("tyre")
def tyre():
    """Motorcycle tyre in the hand"""
    p = Part()
    LITE_was, LITE[0] = LITE[0], False
    p.path([(math.cos(t) * 0.27, -0.27 + math.sin(t) * 0.27, 0) for t in [k / 18 * math.tau for k in range(19)]], 0.042, black, 7, keep=True)
    LITE[0] = LITE_was
    return p


@part("dhol")
def dhol():
    """Drum before the belly, on a strap; nought is the ground under the drummer"""
    p = Part()
    LITE_was, LITE[0] = LITE[0], False
    prof = [(-0.27, 0.13), (-0.2, 0.155), (0, 0.175), (0.2, 0.155), (0.27, 0.13)]
    for (x0, r0), (x1, r1) in zip(prof, prof[1:]):
        p.rod((x0, 1.02, 0.08), (x1, 1.02, 0.08), r0, Look("8e3a1f"), 12, r1, keep=True)
    for s in (-1, 1):
        p.rod((s * 0.262, 1.02, 0.08), (s * 0.278, 1.02, 0.08), 0.132, Look("eadfc6", PLASTER), 12, caps=True, keep=True)
    for k in range(6):
        t = k / 6 * math.tau
        p.path([(-0.26, 1.02 + math.cos(t) * 0.135, 0.08 + math.sin(t) * 0.135), (0, 1.02 + math.cos(t + 0.25) * 0.182, 0.08 + math.sin(t + 0.25) * 0.182), (0.26, 1.02 + math.cos(t) * 0.135, 0.08 + math.sin(t) * 0.135)], 0.006, Look("f0dca8"), 4, keep=True)
    p.path([(-0.2, 1.16, 0.02), (-0.14, 1.45, -0.14), (0.02, 1.5, -0.24)], 0.014, Look("c8302a"), 5, keep=True)
    LITE[0] = LITE_was
    return p


@part("garland")
def garland():
    """Roses and gold paper round the neck of the groom"""
    p = Part()
    LITE_was, LITE[0] = LITE[0], False
    for k in range(17):
        t = k / 16 * math.tau
        x, y, z = math.sin(t) * 0.135, 1.2 + math.cos(t) * 0.27, 0.15 - 0.17 * max(0, math.cos(t)) ** 1.2
        ball(p, x, y, z, 0.036, Look("c21f3a" if k % 4 else "ffd45a"))
    LITE[0] = LITE_was
    return p


@part("goat_leg")
def goat_leg():
    """Hangs from its hip at nought"""
    p = Part()
    coat = Look("7a4a2b", PLASTER)
    p.rod((0, 0.13, 0), (0, 0.02, 0.005), 0.05, coat, 9, 0.058, keep=True)
    p.rod((0, 0.02, 0.005), (0, -0.2, -0.01), 0.058, coat, 9, 0.024, keep=True)
    p.rod((0, -0.2, -0.01), (0, -0.4, 0.0), 0.022, Look("e8dcc6", PLASTER), 7, 0.018, keep=True)
    p.rod((0, -0.4, 0.0), (0, -0.44, 0.008), 0.024, Look("2b2320"), 7, 0.027, caps=True, keep=True)
    return p


@part("crates", True)
def crates():
    """Bottle crates and sacks before a shop"""
    p = Part()
    for x, y, z, c in ((-0.3, 0, 0, "c22f28"), (-0.3, 0.27, 0.01, "c22f28"), (-0.31, 0.54, 0, "2d5fa0"), (0.12, 0, 0.02, "2d5fa0"), (0.12, 0.27, 0, "c22f28")):
        p.box(x - 0.2, x + 0.2, y, y + 0.26, z - 0.15, z + 0.15, Look(c), "b", 0.01)
        p.box(x - 0.15, x + 0.15, y + 0.08, y + 0.19, z + 0.151, z + 0.153, dark, "f")
    for x, z, h in ((0.62, 0.05, 0.62), (0.95, -0.05, 0.5)):
        p.lathe(x, z, [(0.15, 0), (0.22, 0.12), (0.22, h - 0.16), (0.12, h - 0.04), (0.16, h)], Look("cbbf9f", PLASTER), 10)
        if LITE[0]:
            p.box(x - 0.18, x + 0.18, 0, h, z - 0.18, z + 0.18, Look("cbbf9f", PLASTER), "b")
    return p


@part("charpai", True)
def charpai():
    """The string bed on which one sits before the house"""
    p = Part()
    for x in (-0.92, 0.92):
        for z in (-0.42, 0.42):
            p.lathe(x, z, [(0.03, 0), (0.045, 0.12), (0.035, 0.2), (0.05, 0.34), (0.045, 0.5), (0, 0.52)], wood, 7)
    for z in (-0.42, 0.42):
        p.rod((-0.92, 0.42, z), (0.92, 0.42, z), 0.03, wood, 6, keep=True)
    for x in (-0.92, 0.92):
        p.rod((x, 0.42, -0.42), (x, 0.42, 0.42), 0.03, wood, 6, keep=True)
    web = Look("d6c8a4", PLASTER)
    p.quad([(-0.9, 0.43, 0.4), (0, 0.38, 0.4), (0, 0.38, -0.4), (-0.9, 0.43, -0.4)], web)
    p.quad([(0, 0.38, 0.4), (0.9, 0.43, 0.4), (0.9, 0.43, -0.4), (0, 0.38, -0.4)], web)
    p.quad([(-0.9, 0.42, -0.4), (0.9, 0.42, -0.4), (0.9, 0.42, 0.4), (-0.9, 0.42, 0.4)], Look("8f8468", PLASTER))
    return p


@part("drum", True)
def drum():
    """Blue water drum with its lid"""
    p = Part()
    p.lathe(0, 0, [(0.27, 0), (0.29, 0.04), (0.29, 0.28), (0.3, 0.3), (0.29, 0.32), (0.29, 0.56), (0.3, 0.58), (0.29, 0.6), (0.29, 0.86), (0.26, 0.9), (0, 0.9)], Look("2f5f9e"), 14)
    return p


# ---- poles
def pole_foot(p, r):
    p.box(-0.3, 0.3, 0, 0.55, -0.3, 0.3, raw, "b", 0.03)
    for k in range(4):
        p.rod((0, 0.5 + k * 0.38, 0), (0, 0.88 + k * 0.38, 0), r + 0.006, green if k % 2 else white, 8, keep=True)


def insulator(p, x, y, z):
    p.lathe(x, z, [(0.02, y), (0.055, y + 0.09), (0.03, y + 0.13), (0.055, y + 0.15), (0, y + 0.22)], Look("5a3a28"), 6)


@part("pole", True)
def pole():
    """Tapered steel pole, 9 m, two crossarms. Wires end at x -0.6, 0, 0.6 and y 8.62 (and 7.4 low wires)"""
    p = Part()
    g = Look("8b8d88", METAL)
    p.rod((0, 0, 0), (0, 4.6, 0), 0.115, g, 8, 0.1, keep=True)
    p.rod((0, 4.6, 0), (0, 8.7, 0), 0.085, g, 8, 0.07, caps=True, keep=True)
    pole_foot(p, 0.117)
    for y in (8.35, 7.35):
        p.box(-0.75, 0.75, y, y + 0.09, -0.05, 0.05, g, "")
        for s in (-1, 1):
            p.rod((0, y - 0.45, 0), (s * 0.55, y, 0), 0.02, g, 4)
            insulator(p, s * 0.62, y + 0.09, 0)
    insulator(p, 0.0, 8.66, 0)
    for k in range(4):                                     # a coil of left-over wire
        a = k * 0.35
        p.ring(0.13, 6.2 + 0.02 * math.sin(k * 2.0), 0.02 * math.cos(k * 1.7), 0.2 + 0.02 * k, 0.012, black, 10, sides=3)
    p.box(-0.16, 0.16, 5.1, 5.5, 0.09, 0.26, Look("b8b9b2"), "", 0.01)
    return p


@part("lamp", True)
def lamp():
    """Street light with one arm over the road (towards z)"""
    p = Part()
    g = Look("9a9d9c", METAL)
    p.rod((0, 0, 0), (0, 7.6, 0), 0.085, g, 7, 0.05, keep=True)
    p.path([(0, 7.55, 0), (0, 7.9, 0.35), (0, 8.05, 1.0), (0, 8.1, 1.6)], 0.032, g, 5, keep=True)
    p.box(-0.13, 0.13, 8.02, 8.13, 1.45, 2.05, g, "", 0.02)
    p.quad([(-0.1, 8.015, 1.52), (0.1, 8.015, 1.52), (0.1, 8.015, 2.0), (-0.1, 8.015, 2.0)], Look("fff3d0", GLOW))
    p.box(-0.22, 0.22, 0, 0.3, -0.22, 0.22, raw, "b", 0.02)
    return p


@part("transformer", True)
def transformer():
    """Tank with fins on a platform between two poles"""
    p = Part()
    g, tank = Look("8b8d88", METAL), Look("6f7a78", METAL)
    for x in (-1.1, 1.1):
        p.rod((x, 0, 0), (x, 8.2, 0), 0.115, g, 8, 0.08, keep=True)
        p.box(x - 0.28, x + 0.28, 0, 0.5, -0.28, 0.28, raw, "b", 0.03)
        for k in range(4):
            p.rod((x, 0.5 + k * 0.38, 0), (x, 0.88 + k * 0.38, 0), 0.122, green if k % 2 else white, 8, keep=True)
    for z in (-0.35, 0.35):
        p.box(-1.3, 1.3, 3.5, 3.62, z - 0.05, z + 0.05, g, "")
    p.box(-0.5, 0.5, 3.62, 4.72, -0.32, 0.32, tank, "b", 0.02)
    for s in (-1, 1):
        for k in range(8):
            x = -0.42 + k * 0.12
            p.box(x - 0.015, x + 0.015, 3.75, 4.6, *sorted((s * 0.32, s * 0.5)), tank, "")
    p.rod((-0.45, 4.95, 0.15), (0.45, 4.95, 0.15), 0.13, tank, 9, caps=True, keep=True)
    for x in (-0.3, 0, 0.3):
        insulator(p, x, 4.72, -0.12)
        p.path([(x, 4.94, -0.12), (x * 1.3, 5.9, -0.05), (x * 2, 7.4, 0)], 0.008, black, 3)
    for y in (6.3, 7.4, 8.0):
        p.box(-1.5, 1.5, y, y + 0.09, -0.05, 0.05, g, "")
        for x in (-0.6, 0, 0.6):
            insulator(p, x, y + 0.09, 0)
    p.box(-0.25, 0.25, 1.6, 2.4, 0.12, 0.35, Look("a9aba4", METAL), "", 0.01)
    p.rod((0, 2.4, 0.2), (0, 3.6, 0.2), 0.03, black, 5)
    return p


@part("pylon", True)
def pylon():
    """High-voltage lattice tower, 30 m"""
    p = Part()
    g = Look("70767a", METAL)
    at = lambda y: 2.6 * (1 - y / 22) + 0.55 if y < 20 else 0.6 * (1 - (y - 20) / 11) + 0.08
    ys = [0, 4.5, 8.5, 12, 15, 17.5, 20, 23, 26, 30]
    for y0, y1 in zip(ys, ys[1:]):
        a, b = at(y0), at(y1)
        for sx, sz in ((1, 1), (1, -1), (-1, -1), (-1, 1)):
            p.rod((sx * a, y0, sz * a), (sx * b, y1, sz * b), 0.09, g, 4, keep=True)
            nx, nz = (sx, -sz) if sx == sz else (-sx, sz)
            p.rod((sx * a, y0, sz * a), (nx * b, y1, nz * b), 0.045, g, 3, keep=True)
            p.rod((nx * a, y0, nz * a), (sx * b, y1, sz * b), 0.045, g, 3)
            p.rod((sx * b, y1, sz * b), (nx * b, y1, nz * b), 0.045, g, 3)
    for y, l in ((20, 4.2), (23.2, 3.6), (26.4, 3.0)):
        for s in (-1, 1):
            for z in (-0.4, 0.4):
                p.rod((0, y, z), (s * l, y + 0.35, 0), 0.06, g, 3, keep=True)
            p.rod((0, y + 1.3, 0), (s * l, y + 0.35, 0), 0.05, g, 3, keep=True)
            p.rod((s * l, y + 0.35, 0), (s * l, y - 1.0, 0), 0.07, Look("7a4a34"), 5)
    return p


@part("car_cover", True)
def car_cover():
    """A car asleep under a grey cloth"""
    p = Part()
    cloth = Look("a9a9a4", PLASTER)
    K, S = (20, 9) if not LITE[0] else (10, 5)
    top = lambda t: float(__import__("numpy").interp(t, [0, 0.08, 0.3, 0.42, 0.72, 0.9, 1], [0.5, 0.74, 0.86, 1.36, 1.4, 0.92, 0.55]))
    G = []
    for i in range(K + 1):
        t = i / K
        z, h = -1.72 + 3.44 * t, top(t)
        w = 0.74 * (1 - 0.18 * abs(2 * t - 1) ** 6)
        row = []
        for k in range(S * 2 + 1):
            a = -1 + k / S
            y = h * (1 - abs(a) ** 5) if abs(a) < 0.97 else 0.06 + 0.03 * math.sin(i * 2.1)
            row.append((w * (0.99 * math.copysign(abs(a) ** 0.62, a)) + 0.015 * math.sin(i * 1.9 + k * 1.3), max(0.06, y + 0.012 * math.sin(i * 1.3 + k * 2.1)), z))
        G.append(row)
    for i in range(K):
        for k in range(S * 2):
            p.quad([G[i][k], G[i + 1][k], G[i + 1][k + 1], G[i][k + 1]], cloth)
    for row, turn in ((G[0], False), (G[-1], True)):
        base = [(x, 0.06, z) for x, y, z in row]
        for k in range(S * 2):
            q = [base[k], row[k], row[k + 1], base[k + 1]]
            p.quad(q if not turn else q[::-1], cloth)
    for z in (-1.05, 1.05):
        p.box(-0.66, 0.66, 0, 0.3, z - 0.25, z + 0.25, Look("1d1d1e"), "bt")
    return p


# ---- edges and heaps
@part("roadblock", True)
def roadblock():
    """Iron police barrier on feet, 2 m"""
    p = Part()
    y = 0.45
    p.box(-1.0, 1.0, y, 1.15, -0.025, 0.025, white, "")
    for k in range(5):
        x = -1.0 + k * 0.4
        for f, z in ((1, 0.027), (-1, -0.027)):
            q = [(x, y, z), (x + 0.2, y, z), (x + 0.4, 1.15, z), (x + 0.2, 1.15, z)]
            p.quad(q[::f], red)
    for x in (-0.9, 0.9):
        p.rod((x, 0.02, 0), (x, 1.2, 0), 0.03, iron, 5, keep=True)
        p.rod((x, 0.04, -0.4), (x, 0.04, 0.4), 0.03, iron, 5, keep=True)
    return p


@part("jersey", True)
def jersey():
    p = Part()
    prof = [(-0.3, 0), (0.3, 0), (0.3, 0.1), (0.14, 0.38), (0.09, 0.85), (-0.09, 0.85), (-0.14, 0.38), (-0.3, 0.1)]
    for (z0, y0), (z1, y1) in zip(prof[1:], prof[2:]):
        p.quad([(-0.95, y0, z0), (0.95, y0, z0), (0.95, y1, z1), (-0.95, y1, z1)], cement)
    for s in (1, -1):
        p.quad([(0.95 * s, y, z) for z, y in prof][:: -s], cement)
    p.pane(-0.9, 0.9, 0.45, 0.75, 0.145, yellow)
    return p


def heap(p, r, h, look, seed, n=18, rings=5, rough=0.18):
    rnd = random.Random(seed)
    if LITE[0]:
        n, rings = 8, 2
    lob = [rnd.uniform(0.75, 1.2) for _ in range(5)]
    f = {}
    for i in range(rings + 1):
        t = i / rings
        for k in range(n):
            a = k / n * math.tau
            m = sum(l * math.cos((j + 1) * a + l * 9) for j, l in enumerate(lob)) * 0.08 + 1
            q = r * m * (1 - t) ** 0.8
            f[i, k] = (math.cos(a) * q, h * (t ** 1.1) * (1 + rough * rnd.uniform(-1, 1) * (1 - t)) if i else -0.02, math.sin(a) * q * 0.8)
    for i in range(rings):
        for k in range(n):
            m = (k + 1) % n
            q = [f[i, m], f[i, k], f[i + 1, k], f[i + 1, m]] if i < rings - 1 else [f[i, m], f[i, k], f[i + 1, k]]
            r0 = REPEAT[look.layer]
            p.quad(q, look, [(x / r0, z / r0) for x, y, z in q])


@part("heap_sand", True)
def heap_sand():
    p = Part()
    heap(p, 1.7, 0.95, Look("efe6d6", SAND), 3, rough=0.08)
    return p


@part("heap_rubble", True)
def heap_rubble():
    p = Part()
    heap(p, 1.5, 0.55, Look("cfc8bc", LITTER), 5)
    rnd = random.Random(8)
    for k in range(26):
        a, q = rnd.uniform(0, math.tau), rnd.uniform(0.1, 1.55)
        s = rnd.uniform(0.07, 0.2)
        b = Part()
        b.box(-s, s, -s * 0.5, s * 0.5, -s * 0.6, s * 0.6, Look(rnd.choice(["b5ad9c", "a39c8e", "c7c0b0", "9c6a52"]), BLOCK), "b")
        t = rnd.uniform(-0.5, 0.5)
        b.verts = [(x * math.cos(t) - y * math.sin(t), x * math.sin(t) + y * math.cos(t), z) for x, y, z in b.verts]
        p.add(b, math.cos(a) * q, 0.52 * max(0, 1 - q / 1.5) + 0.05, math.sin(a) * q * 0.8, rnd.uniform(0, 6))
    return p


@part("heap_trash", True)
def heap_trash():
    p = Part()
    heap(p, 1.2, 0.3, Look("d8cfbe", LITTER), 9, rough=0.4)
    rnd = random.Random(12)
    for k in range(16 if not LITE[0] else 0):
        a, q, r = rnd.uniform(0, math.tau), rnd.uniform(0, 1.2), rnd.uniform(0.07, 0.17)
        c = rnd.choice(["e6e4de", "2a2a2c", "3b74b5", "d8d2c4", "4f9a63", "c9503f", "e6e4de"])
        p.lathe(math.cos(a) * q, math.sin(a) * q * 0.8, [(r * 0.7, 0.0), (r, r * 0.6), (r * 0.6, r * 1.2), (0.03, r * 1.6), (0, r * 1.7)], Look(c, PLASTER), 6)
    return p


@part("blocks", True)
def blocks():
    """Stack of new building blocks"""
    p = Part()
    rnd = random.Random(2)
    for j in range(4):
        for i in range(5):
            for k in range(2):
                if j == 3 and rnd.random() < 0.5:
                    continue
                x, z = -1.0 + i * 0.41 + rnd.uniform(-0.01, 0.01), -0.21 + k * 0.42
                p.box(x, x + 0.4, j * 0.2, j * 0.2 + 0.195, z - 0.2, z + 0.2, Look("c4bcab", CEMENT), "b" if j else "b")
    return p


@part("manhole", True)
def manhole():
    p = Part()
    p.lathe(0, 0, [(0.62, -0.02), (0.55, 0.09), (0.4, 0.1), (0.4, 0.08), (0, 0.085)], cement, 16)
    for k in range(3):
        p.box(-0.28, 0.28, 0.085, 0.095, -0.16 + k * 0.15, -0.12 + k * 0.15, raw, "b")
    return p


@part("fence", True)
def fence():
    """Grey steel railing of the bus road, 2 m, 1.5 high with points"""
    p = Part()
    g = Look("9da3a8", METAL)
    p.box(-1.0, 1.0, 0, 0.15, -0.12, 0.12, cement, "b")
    p.box(-1.03, -0.97, 0.1, 1.62, -0.03, 0.03, g, "b")
    for y in (0.32, 1.35):
        p.box(-1.0, 1.0, y, y + 0.045, -0.015, 0.015, g, "")
    for k in range(13):
        x = -0.88 + k * 0.146
        p.box(x - 0.012, x + 0.012, 0.22, 1.5, -0.008, 0.008, g, "b")
        if not LITE[0]:
            p.quad([(x - 0.03, 1.46, 0), (x + 0.03, 1.46, 0), (x, 1.56, 0)], g)
            p.quad([(x + 0.03, 1.46, 0), (x - 0.03, 1.46, 0), (x, 1.56, 0)], g)
    if LITE[0]:
        for x in (-0.6, -0.2, 0.2, 0.6):
            p.pane(x - 0.03, x + 0.03, 0.2, 1.5, 0, g)
            p.quad([(x + 0.03, 0.2, 0), (x - 0.03, 0.2, 0), (x - 0.03, 1.5, 0), (x + 0.03, 1.5, 0)], g)
    return p


@part("pillar_red", True)
def pillar_red():
    """Pillar of the park wall, red top, the ground's own mark of Surjani"""
    p = Part()
    p.box(-0.22, 0.22, 0, 1.25, -0.22, 0.22, cement, "b", 0.01)
    p.box(-0.24, 0.24, 1.25, 1.85, -0.24, 0.24, Look("a5322c", PLASTER), "b", 0.02)
    return p


@part("steps", True)
def steps():
    """One flight 1.3 wide, 0.45 high in three steps; stretched to the plinth"""
    p = Part()
    for k in range(3):
        p.box(-0.65, 0.65, 0, 0.15 * (3 - k), 0.28 * k, 0.28 * (k + 1), Look("cfc8ba", MARBLE), "bf")
    return p


# ---- trees: wood here, leaves as crossed cards (layer LEAF is another material)
LEAF = 63
leaf = lambda c: Look(c, LEAF)
REPEAT.extend([1] * (LEAF + 1 - len(REPEAT)))


def card(p, x, y, z, w, h, turn, lean, cell, look):
    """One card with a bunch of leaves. Cells of the leaf picture: 0 neem, 1 keekar, 2 almond, 3 conocarpus"""
    u, v = (cell % 2) / 2, 0.5 - (cell // 2) / 2
    c, s, cl, sl = math.cos(turn), math.sin(turn), math.cos(lean), math.sin(lean)
    pts = []
    for a, b in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)):
        px, py, pz = a * w, b * h * cl, b * h * sl
        pts.append((x + c * px + s * pz, y + py, z - s * px + c * pz))
    p.quad(pts, look, [(u + 0.004, v + 0.004), (u + 0.496, v + 0.004), (u + 0.496, v + 0.496), (u + 0.004, v + 0.496)])


def tree(seed, trunk, height, spread, cell, colours, cards, size, crown_low=0.35, squash=0.7, branches=6, bark="8d7a63", flat=0.0):
    p = Part()
    rnd = random.Random(seed)
    b = Look(bark, BARK)
    top = height * crown_low
    bend = rnd.uniform(-0.2, 0.2)
    pts = [(0, -0.1, 0), (bend * 0.5, top * 0.5, rnd.uniform(-0.1, 0.1)), (bend, top, rnd.uniform(-0.15, 0.15))]
    p.rod(pts[0], pts[1], trunk * 1.25, b, 8, trunk, keep=True)
    p.rod(pts[1], pts[2], trunk, b, 8, trunk * 0.8, keep=True)
    c0 = (bend, top + (height - top) * 0.45, 0)
    ends = []
    for k in range(branches):
        a = k / branches * math.tau + rnd.uniform(-0.3, 0.3)
        q = spread * rnd.uniform(0.5, 0.85)
        e = (bend + math.cos(a) * q, top + (height - top) * rnd.uniform(0.3, 0.75), math.sin(a) * q)
        m = tuple(pts[2][i] * 0.5 + e[i] * 0.5 + (0.1 if i == 1 else 0) for i in range(3))
        p.rod(pts[2], m, trunk * 0.5, b, 5, trunk * 0.35, keep=k < 3)
        p.rod(m, e, trunk * 0.35, b, 4, trunk * 0.12)
        ends.append(e)
    n = cards if not LITE[0] else max(5, cards // 5)
    grow = 1.0 if not LITE[0] else 1.75
    for k in range(n):
        # Fibonacci sphere, squashed; more on the outside
        y = 1 - 2 * (k + 0.5) / n
        r = math.sqrt(1 - y * y)
        a = k * 2.39996 + rnd.uniform(-0.3, 0.3)
        q = rnd.uniform(0.62, 1.0)
        y = max(y, -0.55)
        x, z = c0[0] + math.cos(a) * r * spread * q, c0[2] + math.sin(a) * r * spread * q
        yy = c0[1] + y * (height - top) * 0.5 * q * squash / 0.7 + flat * (1 - r)
        s = size * rnd.uniform(0.8, 1.25) * grow
        card(p, x, yy, z, s, s, rnd.uniform(0, math.tau), rnd.uniform(-0.6, 0.6), cell, leaf(colours[k % len(colours)]))
    return p


for name, args in {
    "neem_a": (1, 0.17, 6.5, 2.7, 0, ["8fae5a", "7d9c4c", "a3bd68"], 70, 1.7),
    "neem_b": (2, 0.22, 8.2, 3.4, 0, ["86a552", "769546", "9ab860"], 90, 1.9),
    "keekar_a": (3, 0.1, 3.9, 2.6, 1, ["9db56a", "8aa45c", "b0c27a"], 60, 1.5, 0.25, 0.55, 7),
    "almond_a": (4, 0.13, 4.8, 2.3, 2, ["6f9440", "86a84c", "5f8438"], 60, 1.25, 0.42, 0.45, 6),
    "cono_a": (5, 0.1, 5.2, 1.3, 3, ["6d8f42", "7f9f4e", "5d7f38"], 60, 1.15, 0.12, 1.0, 5),
}.items():
    KIT[name] = (lambda a: lambda: tree(*a))(args)
    ONGROUND.add(name)


@part("bush_a", True)
def bush_a():
    p = Part()
    rnd = random.Random(21)
    for k in range(22 if not LITE[0] else 7):
        a, q = rnd.uniform(0, math.tau), rnd.uniform(0, 1.0)
        s = rnd.uniform(0.9, 1.35) * (1 if not LITE[0] else 1.5)
        card(p, math.cos(a) * q, 0.35 + (1 - q) * 0.5, math.sin(a) * q, s, s, rnd.uniform(0, 6.3), rnd.uniform(-0.5, 0.5), 1, leaf(["93ad60", "a6bd72", "7f9a50"][k % 3]))
    return p
