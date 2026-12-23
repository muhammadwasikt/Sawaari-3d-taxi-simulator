"""Cairo: sand-coloured blocks with louvred shutters, balconies, dishes and tanks on the roofs."""
import math

import kit_newyork as ny
from kit_newyork import D, G, GLASS, H, IRON, W
from shapes import CLOTH, LAMP, PAINT, SHOP, STONE, WALL, WINDOW, Part

SAND = 'dccaa6'
WOOD = '6b4a2e'
GREEN = '3f5a45'


def louvres(p, x0, x1, y0, y1, z, colour, slats=11):
    t = 0.05
    for x in (x0, x1 - t):
        p.box(x, x + t, y0, y1, z, z + 0.04, colour, PAINT, skip='fbt')
    for y in (y0, (y0 + y1) / 2, y1 - t):
        p.box(x0, x1, y, y + t, z, z + 0.04, colour, PAINT, skip='flr')
    for i in range(slats):
        a = y0 + t + (y1 - y0 - 2 * t) * i / slats
        b = y0 + t + (y1 - y0 - 2 * t) * (i + 1) / slats
        p.quad([(x0 + t, a, z + 0.035), (x1 - t, a, z + 0.035), (x1 - t, b, z + 0.005), (x0 + t, b, z + 0.005)], colour, PAINT)


def shuttered(colour=GREEN):
    p = Part()
    a, b, c, d = 0.95, 2.25, 0.775, 2.625
    p.wall(W, H, [(a, b, c, d)], D, 0.03)
    m = (a + b) / 2
    for x0, x1, u0, u1 in ((a, m, 0.0, 0.5), (m, b, 0.5, 1.0)):
        for x in (x0, x1 - 0.05):
            p.box(x, x + 0.05, c, d, 0.02, 0.09, 'e9e2d2', skip='fbt')
        for y in (c, d - 0.5, d - 0.05):
            p.box(x0, x1, y, y + 0.05, 0.02, 0.09, 'e9e2d2', skip='flr')
        p.pane(x0, x1, c, d, GLASS, WINDOW, (u0, 0, u1, 1))
    # Shutters folded back against the wall
    louvres(p, a - 0.66, a - 0.02, c, d, D + 0.01, colour)
    louvres(p, b + 0.02, b + 0.66, c, d, D + 0.01, colour)
    p.box(a - 0.08, b + 0.08, d, d + 0.14, D - 0.01, D + 0.07, SAND, STONE, 0.018, 'f')
    p.profile(a - 0.12, b + 0.12, [(D, c - 0.14), (D + 0.1, c - 0.06), (D + 0.12, c), (0.05, c)], SAND)
    return p


def enclosed():
    """A loggia that somebody has closed with sliding glass."""
    p = Part()
    a, b, c, d = 0.125, 3.075, 0.7, 2.5
    p.wall(W, H, [(a, b, c, d)], D, 0.03)
    n = 4
    for i in range(n + 1):
        x = a + (b - a - 0.05) * i / n
        p.box(x, x + 0.05, c, d, 0.03, 0.13, 'a7a397', skip='fbt')
        if i < n:
            p.pane(x, x + (b - a) / n, c, d, GLASS + 0.02 * (i % 2), WINDOW, (i / n, 0, (i + 1) / n, 1))
    for y in (c, d - 0.06):
        p.box(a, b, y, y + 0.06, 0.03, 0.14, 'a7a397', skip='flr')
    p.profile(a - 0.1, b + 0.1, [(D, c - 0.16), (D + 0.14, c - 0.07), (D + 0.16, c), (0.05, c)], SAND)
    # A screen of small openings below the glass
    for i in range(12):
        x = 0.3 + i * 0.22
        p.box(x, x + 0.1, 0.18, 0.4, D - 0.001, D + 0.002, '6f624d', PAINT, skip='flrbt')
    return p


def baluster(p, x, y, z, h=0.62):
    p.lathe(x, z, [(0.05, y), (0.035, y + h * 0.15), (0.075, y + h * 0.4), (0.03, y + h * 0.8), (0.05, y + h)], SAND, STONE, 6)


def balcony(iron=False):
    p = Part()
    a, b, c, d = 0.875, 2.325, 0.12, 2.75
    p.wall(W, H, [(a, b, c, d)], D, 0.03)
    m = (a + b) / 2
    for x0, x1, u0, u1 in ((a, m, 0.0, 0.5), (m, b, 0.5, 1.0)):
        for x in (x0, x1 - 0.06):
            p.box(x, x + 0.06, c, d, 0.02, 0.1, WOOD, skip='fbt')
        for y in (c, 0.95, d - 0.6, d - 0.06):
            p.box(x0, x1, y, y + 0.06, 0.02, 0.1, WOOD, skip='flr')
        p.pane(x0, x1, c, d, GLASS, WINDOW, (u0, 0, u1, 1))
    louvres(p, a - 0.6, a, c, d, D + 0.01, WOOD, 14)
    louvres(p, b, b + 0.6, c, d, D + 0.01, WOOD, 14)
    # Shallow arch over the door
    n = 8
    for i in range(n):
        x0, x1 = a - 0.1 + (b - a + 0.2) * i / n, a - 0.1 + (b - a + 0.2) * (i + 1) / n
        f = lambda x: d + 0.05 + 0.2 * math.sin((x - a + 0.1) / (b - a + 0.2) * math.pi)
        p.quad([(x0, f(x0), D + 0.05), (x1, f(x1), D + 0.05), (x1, f(x1) + 0.13, D + 0.05), (x0, f(x0) + 0.13, D + 0.05)], SAND, STONE)
        p.quad([(x0, f(x0) + 0.13, D + 0.05), (x1, f(x1) + 0.13, D + 0.05), (x1, f(x1) + 0.13, D), (x0, f(x0) + 0.13, D)], SAND, STONE)
        p.quad([(x0, f(x0), D), (x1, f(x1), D), (x1, f(x1), D + 0.05), (x0, f(x0), D + 0.05)], SAND, STONE)
    x0, x1, z = 0.22, W - 0.22, D + 0.95
    p.box(x0, x1, -0.12, 0.08, D, z, SAND, STONE, 0.025, 'f')
    for x in (x0 + 0.25, x1 - 0.4):
        p.profile(x, x + 0.15, [(D, -0.6), (D + 0.12, -0.55), (D + 0.3, -0.3), (D + 0.72, -0.12), (D, -0.12)], SAND)
    if iron:
        for y in (0.2, 1.0):
            p.rod((x0 + 0.04, y, z - 0.05), (x1 - 0.04, y, z - 0.05), 0.016, IRON, sides=4)
            for x in (x0 + 0.04, x1 - 0.04):
                p.rod((x, y, D), (x, y, z - 0.05), 0.016, IRON, sides=4)
        for i in range(17):
            x = x0 + 0.04 + (x1 - x0 - 0.08) * i / 16
            p.rod((x, 0.08, z - 0.05), (x, 1.0, z - 0.05), 0.009, IRON, sides=3)
    else:
        for i in range(10):
            baluster(p, x0 + 0.14 + (x1 - x0 - 0.28) * i / 9, 0.18, z - 0.1)
        p.box(x0, x1, 0.08, 0.18, z - 0.18, z - 0.02, SAND, STONE, 0.012)
        p.box(x0, x1, 0.8, 0.93, z - 0.2, z, SAND, STONE, 0.018)
        for x in (x0, x1 - 0.14):
            p.box(x, x + 0.14, 0.08, 0.93, D, z - 0.02, SAND, STONE, 0.012, 'f')
    return p


def corner():
    p = Part()
    p.box(-D - 0.02, 0.22, 0, H, 0, D + 0.03, 'ffffff', WALL, 0.02, 'fbt')
    return p


def cornice():
    p = Part()
    p.profile(0, W, [(D, 0), (D + 0.05, 0.05), (D + 0.05, 0.2), (D + 0.2, 0.32), (D + 0.42, 0.42), (D + 0.42, 0.56), (0, 0.6)], SAND, ends=False)
    p.box(0, W, 0.56, 1.35, -0.1, D, 'ffffff', WALL, skip='lrb')
    p.box(0, W, 1.35, 1.45, -0.15, D + 0.07, SAND, STONE, 0.02, 'lr')
    for i in range(4):
        x = 0.25 + i * 0.8
        p.box(x, x + 0.3, 0.75, 1.15, D - 0.002, D + 0.004, '9a8763', PAINT, skip='flrbt')
    return p


def shop(awning=True, goods=True):
    """An open front with a shutter box, goods on stands outside and a cloth for shade."""
    p = Part()
    for x in (0, G - 0.26):
        p.box(x, x + 0.26, 0, G, 0, D + 0.02, 'ffffff', WALL, 0.02, 'fbt')
    p.box(0.26, G - 0.26, 3.62, G, 0, D, 'ffffff', WALL, skip='flrt')
    p.box(0.26, G - 0.26, 0, 0.12, 0, D + 0.12, '9b8f7a', STONE, 0.015, 'fb')
    p.box(0.26, G - 0.26, 2.62, 2.95, 0.02, D, '7d8489', PAINT, 0.02, 'f')
    p.pane(0.26, G - 0.26, 0.12, 2.62, 0.03, SHOP, (0.07, 0.03, 0.93, 0.65))
    for x in (0.26, G - 0.32):
        p.box(x, x + 0.06, 0.12, 2.62, 0.02, D - 0.03, '6a7075', PAINT, skip='fbt')
    ny.fascia(p, 0.2, G - 0.2)
    if awning:
        z1, y0, y1 = D + 1.5, 2.3, 2.98
        n = 10
        for i in range(n):
            x0, x1 = 0.1 + (G - 0.2) * i / n, 0.1 + (G - 0.2) * (i + 1) / n
            # Cloth sags between its poles
            s = lambda x: 0.1 * math.sin((x - 0.1) / (G - 0.2) * math.pi * 2) ** 2
            q = [(x0, y0 - s(x0), z1), (x1, y0 - s(x1), z1), (x1, y1, D + 0.06), (x0, y1, D + 0.06)]
            p.quad(q, 'ffffff', CLOTH)
            p.quad([(x, y - 0.01, z) for x, y, z in q[::-1]], 'a5a5a5', CLOTH)
            p.quad([(x0, y0 - 0.2 - s(x0), z1), (x1, y0 - 0.2 - s(x1), z1), (x1, y0 - s(x1), z1), (x0, y0 - s(x0), z1)], 'e6e6e6', CLOTH)
        for x in (0.14, G - 0.14):
            p.rod((x, 0, z1 - 0.03), (x, y0, z1 - 0.03), 0.02, '8d9295', sides=5)
    if goods:
        colours = ['d9822b', 'c8372d', '7fa03a', 'e0b93a', '8a4a7a', 'c9b48a']
        for k, x in enumerate((0.55, 1.35, 2.15, 2.95)):
            for row in range(2):
                y, z = 0.28 + row * 0.3, D + 0.75 - row * 0.38
                p.box(x - 0.36, x + 0.36, y - 0.18, y, z - 0.18, z + 0.18, 'a9794a', PAINT, 0.01)
                for i in range(6):
                    for j in range(2):
                        gx, gz = x - 0.28 + i * 0.112, z - 0.08 + j * 0.16
                        p.lathe(gx, gz, [(0.055, y), (0.06, y + 0.04), (0, y + 0.1)], colours[(k * 2 + row) % 6], PAINT, 5)
    return p


def house_door():
    p = Part()
    a, b, h = 1.15, 2.85, 2.9
    p.wall(G, G, [(a, b, 0, h)], D, 0.0)
    p.box(0, a - 0.22, 0, 0.7, 0, D + 0.05, 'b39c74', STONE, 0.02, 'fb')
    p.box(b + 0.22, G, 0, 0.7, 0, D + 0.05, 'b39c74', STONE, 0.02, 'fb')
    for x in (a - 0.22, b):
        p.box(x, x + 0.22, 0, h, D - 0.01, D + 0.08, SAND, STONE, 0.02, 'fb')
    p.profile(a - 0.32, b + 0.32, [(D, h), (D + 0.12, h + 0.06), (D + 0.14, h + 0.3), (D + 0.24, h + 0.4), (D, h + 0.46)], SAND)
    p.box(a, b, 0, 0.17, 0, D + 0.45, 'c9bda3', STONE, 0.02, 'fb')
    p.pane(a, b, 0.17, h, 0.02, SHOP, (0.29, 0.04, 0.71, 0.72))
    m = (a + b) / 2
    for x in (a, m - 0.04, b - 0.08):
        p.box(x, x + 0.08, 0.17, h, 0.02, 0.12, '23282a', skip='fbt')
    for y in (0.17, 0.95, 2.2, h - 0.06):
        p.box(a, b, y, y + 0.06, 0.02, 0.12, '23282a', skip='flr')
    for i in range(12):
        x = a + 0.12 + (b - a - 0.24) * i / 11
        p.rod((x, 1.0, 0.09), (x, 2.2, 0.09), 0.01, '23282a', sides=3)
    for x0, x1 in ((a + 0.08, m - 0.04), (m + 0.04, b - 0.08)):
        cx, cy = (x0 + x1) / 2, 1.6
        for k in range(8):
            t0, t1 = k / 8 * math.tau, (k + 1) / 8 * math.tau
            p.rod((cx + math.cos(t0) * 0.2, cy + math.sin(t0) * 0.2, 0.11), (cx + math.cos(t1) * 0.2, cy + math.sin(t1) * 0.2, 0.11), 0.012, 'b08d45', sides=3)
    return p


def dish():
    p = Part()
    p.rod((0, 0, 0), (0, 0.9, 0), 0.035, '7f8689', sides=6)
    n = 14
    tilt = 0.75
    c, s = math.cos(tilt), math.sin(tilt)
    place = lambda r, a, d: (math.cos(a) * r, 1.15 + math.sin(a) * r * c + d * s, math.sin(a) * -r * s + d * c)
    rings = [(0, 0.0), (0.3, 0.035), (0.58, 0.13)]
    for (r0, d0), (r1, d1) in zip(rings, rings[1:]):
        for k in range(n):
            a, b = k / n * math.tau, (k + 1) / n * math.tau
            q = [place(r0, a, d0), place(r1, a, d1), place(r1, b, d1), place(r0, b, d0)]
            if r0 == 0:
                q.pop(3)
            p.quad(q, 'd9d6cb', PAINT)
            p.quad(q[::-1], 'a9a69b', PAINT)
    p.rod(place(0.5, -math.pi / 2, 0.1), place(0, 0, 0.55), 0.012, '7f8689', sides=3)
    p.rod(place(0, 0, 0.5), place(0, 0, 0.6), 0.04, '5b6063', sides=6, caps=True)
    return p


def dishes():
    p = Part()
    p.add(dish(), 0, 0, 0)
    p.add(dish(), 1.5, 0, 0.5)
    p.add(dish(), -1.3, 0, 0.8)
    return p


def tanks():
    """Drums on a low frame, as on every roof here."""
    p = Part()
    for i, colour in enumerate(('c9ccca', '8fa7b8')):
        x = -0.75 + i * 1.5
        p.lathe(x, 0, [(0.6, 0.5), (0.6, 1.75), (0.55, 1.85), (0.2, 2.0), (0.2, 2.08), (0, 2.1)], colour, PAINT, 14)
        for y in (0.8, 1.15, 1.5):
            p.lathe(x, 0, [(0.615, y), (0.615, y + 0.04)], '9da19f', PAINT, 14)
        for sx in (-0.45, 0.45):
            for z in (-0.45, 0.45):
                p.box(x + sx - 0.04, x + sx + 0.04, 0, 0.5, z - 0.04, z + 0.04, '6d6a60')
    p.box(-1.45, 1.45, 0.42, 0.5, -0.6, 0.6, '6d6a60')
    p.rod((0, 0, 0.5), (0, 1.0, 0.5), 0.03, '7f8689', sides=5)
    return p


def cafe():
    """Two chairs at a small brass table."""
    p = Part()
    p.lathe(0, 0, [(0.2, 0), (0.03, 0.05), (0.03, 0.66), (0.36, 0.68), (0.36, 0.71), (0, 0.71)], 'b08d45', PAINT, 14)
    for s in (-1, 1):
        x = s * 0.72
        for dx in (-0.2, 0.2):
            for dz in (-0.2, 0.2):
                p.rod((x + dx, 0, dz), (x + dx, 0.45, dz), 0.018, WOOD, sides=4)
            p.rod((x + 0.2 * s, 0.45, dx), (x + 0.26 * s, 0.95, dx), 0.018, WOOD, sides=4)
        p.box(x - 0.23, x + 0.23, 0.43, 0.47, -0.23, 0.23, 'c2a06a', PAINT, 0.01)
        for y in (0.62, 0.76, 0.9):
            p.box(x + 0.2 * s, x + 0.24 * s + 0.02, y, y + 0.06, -0.22, 0.22, WOOD) if s > 0 else p.box(x - 0.26, x - 0.2, y, y + 0.06, -0.22, 0.22, WOOD)
    return p


def kiosk():
    p = Part()
    p.box(-1.1, 1.1, 0, 1.05, -0.7, 0.7, '3f6d73', PAINT, 0.02)
    for x in (-1.06, 1.06):
        for z in (-0.66, 0.66):
            p.box(x - 0.04, x + 0.04, 1.05, 2.3, z - 0.04, z + 0.04, '3f6d73')
    p.box(-1.1, 1.1, 1.05, 2.3, -0.7, -0.64, '2f5257', PAINT)
    p.box(-1.0, 1.0, 1.05, 2.1, -0.63, -0.3, 'c9b48a', PAINT)
    colours = ['c8372d', 'e0b93a', '2d6fb0', 'e6e6e0', '7fa03a']
    for r in range(3):
        for i in range(9):
            p.box(-0.95 + i * 0.21, -0.79 + i * 0.21, 1.12 + r * 0.32, 1.34 + r * 0.32, -0.3, -0.2, colours[(i * 3 + r) % 5], PAINT, skip='f')
    p.box(-1.35, 1.35, 2.3, 2.42, -0.95, 1.15, 'c9c2ae', PAINT, 0.02)
    for i in range(7):
        x = -0.95 + i * 0.32
        p.quad([(x, 0.62, 0.72), (x + 0.24, 0.62, 0.72), (x + 0.24, 0.98, 0.705), (x, 0.98, 0.705)], colours[i % 5], PAINT)
    return p


def crates():
    p = Part()
    for x, y, z in ((0, 0, 0), (0.62, 0, 0.05), (0.1, 0.32, 0.02)):
        for k in range(3):
            yy = y + 0.02 + k * 0.1
            p.box(x - 0.28, x + 0.28, yy, yy + 0.07, z - 0.2, z + 0.2, 'a9794a', PAINT, skip='bt')
        p.box(x - 0.27, x + 0.27, y + 0.02, y + 0.05, z - 0.19, z + 0.19, '8a5f36', PAINT)
    return p


KIT = {**{k: ny.KIT[k] for k in ('glass', 'plant', 'hut', 'belt', 'bin', 'bench', 'utility', 'sign', 'planter', 'manhole', 'shelter', 'parapet')},
       'win0': shuttered(), 'win1': enclosed(), 'win2': balcony(), 'win2b': balcony(True), 'quoin': corner(), 'cornice': cornice(), 'ac': ny.KIT['ac'],
       'shop0': shop(True, True), 'shop1': shop(False, True), 'shop2': shop(True, False), 'shop3': shop(False, False), 'shutter': ny.shutter(), 'garage': ny.shutter(False),
       'entry': house_door(), 'gwin': ny.KIT['gwin'], 'tank': tanks(), 'dish': dishes(), 'cafe': cafe(), 'kiosk': kiosk(), 'crates': crates()}
STANDING = {'shop0', 'shop1', 'shop2', 'shop3', 'shutter', 'garage', 'entry', 'gwin', 'tank', 'dish', 'plant', 'hut', 'bin', 'bench', 'utility', 'sign', 'planter', 'shelter', 'cafe', 'kiosk', 'crates'}
