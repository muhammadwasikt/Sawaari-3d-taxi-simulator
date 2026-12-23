"""Building parts and street furniture of the New York streets. Everything is invented; nothing copies a brand."""
import math

from shapes import CLOTH, LAMP, LITE, PAINT, SHOP, SIGN, STONE, WALL, WINDOW, Part

W = H = 3.2   # one window bay, one floor
G = 4.0       # a shop unit and the ground floor
D = 0.2       # how far this skin stands in front of the plain wall behind it
GLASS = 0.045
FRAME = 'd9dbd8'
DARK = '24282b'
LIME = 'cfc6b2'
IRON = '1d2022'


def sash(p, x0, x1, y0, y1, colour=FRAME, u=(0, 1)):
    """Double-hung window: the upper half stands in front of the lower one."""
    m = (y0 + y1) / 2
    t = 0.055
    v = lambda y: (y - y0) / (y1 - y0)
    p.box(x0, x0 + t, y0, y1, 0.02, 0.115, colour, skip='flbt')
    p.box(x1 - t, x1, y0, y1, 0.02, 0.115, colour, skip='frbt')
    p.box(x0 + t, x1 - t, y1 - t, y1, 0.02, 0.115, colour, skip='flrt')
    p.box(x0 + t, x1 - t, y0, y0 + t * 1.3, 0.02, 0.095, colour, skip='flrb')
    p.box(x0 + t, x1 - t, m - 0.025, m + 0.03, 0.02, 0.095, colour, skip='flr')
    p.pane(x0 + t, x1 - t, m, y1 - t, 0.075, WINDOW, (u[0], v(m), u[1], 1))
    p.pane(x0 + t, x1 - t, y0 + t, m, GLASS, WINDOW, (u[0], 0, u[1], v(m)))


def punched(stone=LIME):
    p = Part()
    a, b, c, d = 0.65, 2.55, 0.775, 2.625
    p.wall(W, H, [(a, b, c, d)], D, 0.03)
    p.box(1.55, 1.65, c, d, 0.03, 0.17, 'ffffff', WALL, skip='fbt')
    sash(p, a, 1.55, c, d, u=(0, 0.48))
    sash(p, 1.65, b, c, d, u=(0.52, 1))
    p.box(a - 0.14, b + 0.14, d, d + 0.27, D - 0.01, D + 0.055, stone, STONE, 0.018, 'f')
    p.box(1.48, 1.72, d - 0.02, d + 0.33, D, D + 0.09, stone, STONE, 0.018, 'f')
    p.box(a - 0.1, b + 0.1, c - 0.12, c, 0.05, D + 0.13, stone, STONE, 0.018, 'f')
    return p


def ribbon():
    p = Part()
    a, b, c, d = 0.125, 3.075, 0.7, 2.5
    p.wall(W, H, [(a, b, c, d)], D, 0.03)
    t = 0.05
    edges = [a, a + 0.98, b - 0.98, b]
    for x in edges:
        x0 = min(max(x - t / 2, a), b - t)
        p.box(x0, x0 + t, c, d, 0.03, 0.11, '4a5058', skip='fbt')
    for y in (c, d - t):
        p.box(a, b, y, y + t, 0.03, 0.11, '4a5058', skip='flr')
    p.box(edges[1], edges[2], d - 0.52, d - 0.48, 0.03, 0.1, '4a5058', skip='flr')
    for i in range(3):
        p.pane(edges[i], edges[i + 1], c, d, GLASS, WINDOW, ((edges[i] - a) / (b - a), 0, (edges[i + 1] - a) / (b - a), 1))
    p.box(a - 0.03, b + 0.03, c - 0.07, c, 0.05, D + 0.07, 'aeb2b3', PAINT, 0.01, 'f')
    # Joints between the wall panels
    p.box(0, W, 0.02, 0.04, D, D + 0.004, '5b5a56', PAINT, skip='flrbt')
    return p


def tall(balcony=False, stone=LIME):
    p = Part()
    a, b, c, d = 0.875, 2.325, 0.5, 2.9
    p.wall(W, H, [(a, b, c, d)], D, 0.03)
    t, m, top = 0.06, (a + b) / 2, d - 0.55
    for x0, x1 in ((a, a + t), (b - t, b), (m - 0.05, m + 0.05)):
        p.box(x0, x1, c, d, 0.03, 0.11, FRAME, skip='fbt')
    for y in (c, top - t / 2, d - t):
        p.box(a, b, y, y + t, 0.03, 0.115, FRAME, skip='flr')
    p.pane(a, m, c, d, GLASS, WINDOW, (0, 0, 0.5, 1))
    p.pane(m, b, c, d, GLASS, WINDOW, (0.5, 0, 1, 1))
    # Stone surround with a small hood
    p.box(a - 0.17, a, c, d, D - 0.01, D + 0.045, stone, STONE, 0.014, 'fbt')
    p.box(b, b + 0.17, c, d, D - 0.01, D + 0.045, stone, STONE, 0.014, 'fbt')
    p.box(a - 0.17, b + 0.17, d, d + 0.15, D - 0.01, D + 0.05, stone, STONE, 0.014, 'f')
    p.profile(a - 0.25, b + 0.25, [(D, d + 0.13), (D + 0.1, d + 0.16), (D + 0.19, d + 0.22), (D + 0.19, d + 0.26), (D, d + 0.28)], stone)
    p.box(a - 0.2, b + 0.2, c - 0.13, c, 0.05, D + 0.12, stone, STONE, 0.018, 'f')
    if balcony:
        x0, x1, z = a - 0.25, b + 0.25, D + 0.5
        p.box(x0, x1, c - 0.17, c - 0.07, D, z, stone, STONE, 0.02, 'f')
        for x in (x0 + 0.12, x1 - 0.22):
            p.profile(x, x + 0.1, [(D, c - 0.5), (D + 0.1, c - 0.42), (D + 0.34, c - 0.17), (D, c - 0.17)], stone)
        for y in (c + 0.02, c + 0.82):
            p.rod((x0 + 0.03, y, z - 0.04), (x1 - 0.03, y, z - 0.04), 0.014, IRON, sides=4)
            for x in (x0 + 0.03, x1 - 0.03):
                p.rod((x, y, D), (x, y, z - 0.04), 0.014, IRON, sides=4)
        n = 13
        for i in range(n + 1):
            x = x0 + 0.03 + (x1 - x0 - 0.06) * i / n
            p.rod((x, c - 0.07, z - 0.04), (x, c + 0.82, z - 0.04), 0.008, IRON, sides=3)
    return p


def curtain():
    """Two glass panels between thin fins, with the dark edge of the floor below."""
    p = Part()
    for x0, u in ((0, 0), (1.6, 0.5)):
        p.pane(x0, x0 + 1.6, 0.6, H, GLASS, WINDOW, (u, 0, u + 0.5, 1))
        p.box(x0 - 0.03, x0 + 0.03, 0, H, 0.03, 0.17, '8f989f', skip='fbt')
    p.pane(0, W, 0.03, 0.6, 0.06, PAINT, colour='39424a')
    p.box(0, W, 0.58, 0.64, 0.03, 0.12, '8f989f', skip='flr')
    p.box(0, W, 0.0, 0.05, 0.03, 0.12, '8f989f', skip='flrb')
    return p


def quoin():
    p = Part()
    p.box(-D - 0.02, 0.2, 0, H, 0, D + 0.03, 'ffffff', WALL, 0.02, 'fbt')
    return p


def cornice():
    """Pressed-metal cornice on brackets, higher than the roof behind it."""
    p = Part()
    c = 'b9ae97'
    p.box(0, W, 0, 0.42, 0, D + 0.04, c, STONE, skip='flrb')
    p.box(0, W, 0.02, 0.09, 0, D + 0.1, c, STONE, 0.015, 'flr')
    for i in range(4):
        x = 0.3 + i * 0.8
        p.profile(x, x + 0.16, [(D, 0.1), (D + 0.1, 0.12), (D + 0.17, 0.27), (D + 0.42, 0.4), (D + 0.46, 0.55), (D, 0.55)], c)
        p.box(x + 0.28, x + 0.68, 0.16, 0.36, D, D + 0.07, c, STONE, 0.02, 'f')
    p.profile(0, W, [(D, 0.46), (D + 0.5, 0.53), (D + 0.52, 0.62), (D + 0.62, 0.72), (D + 0.66, 0.8), (D + 0.66, 0.86), (0, 0.94), (-0.3, 0.94)], c, ends=False)
    p.box(0, W, 0.3, 0.94, -0.3, -0.25, c, STONE, skip='nlrbt')
    return p


def parapet():
    p = Part()
    p.box(0, W, 0, 0.98, -0.1, D, 'ffffff', WALL, skip='lrbt')
    p.box(0, W, 0.98, 1.08, -0.16, D + 0.07, 'c6c1b5', STONE, 0.015, 'lr')
    return p


def belt():
    p = Part()
    p.profile(0, W, [(0, -0.16), (D + 0.03, -0.14), (D + 0.05, -0.04), (D + 0.14, 0.02), (D + 0.17, 0.1), (D + 0.17, 0.15), (0, 0.2)], LIME, ends=False)
    return p


def fire_escape():
    p = Part()
    x0, x1, y, z0, z1 = -0.35, W + 0.35, 0.42, D + 0.02, D + 1.02
    for z in (z0 + 0.03, z1 - 0.03):
        p.box(x0, x1, y - 0.07, y, z - 0.03, z + 0.03, IRON)
    for i in range(9):
        z = z0 + 0.1 + i * 0.1
        p.box(x0, 0.35 if i > 3 else x1, y - 0.02, y, z, z + 0.035, IRON, skip='lr')
        if i > 3:
            p.box(1.15, x1, y - 0.02, y, z, z + 0.035, IRON, skip='lr')
    for h in (0.5, 0.95):
        p.rod((x0, y + h, z1), (x1, y + h, z1), 0.016, IRON, sides=4)
        for x in (x0, x1):
            p.rod((x, y + h, z0), (x, y + h, z1), 0.016, IRON, sides=4)
    for i in range(20):
        x = x0 + (x1 - x0) * i / 19
        p.rod((x, y, z1), (x, y + 0.95, z1), 0.009, IRON, sides=3)
    for x in (x0 + 0.15, x1 - 0.15):
        p.rod((x, y - 0.75, D), (x, y - 0.05, z1 - 0.08), 0.02, IRON, sides=4)
    # Stair up to the next platform, through its opening
    a, b = (2.75, y, z1 - 0.32), (0.75, y + H, z1 - 0.32)
    for dz in (0.0, 0.42):
        p.rod((a[0], a[1], a[2] - dz + 0.15), (b[0], b[1], b[2] - dz + 0.15), 0.024, IRON, sides=4)
    for i in range(1, 12):
        k = i / 12
        x, yy = a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k
        p.box(x - 0.1, x + 0.1, yy - 0.015, yy + 0.015, z1 - 0.58, z1 - 0.18, IRON)
    return p


def air_conditioner():
    p = Part()
    p.box(-0.3, 0.3, 0, 0.4, 0.02, D + 0.32, 'c4c6c2', PAINT, 0.012, 'f')
    for i in range(6):
        p.box(-0.25, 0.25, 0.05 + i * 0.052, 0.075 + i * 0.052, D + 0.32, D + 0.326, '70757a', skip='flr')
    return p


def fascia(p, x0, x1, y0=2.93, y1=3.62, colour='2e3235'):
    p.box(x0, x1, y0, y1, 0.05, D + 0.05, colour, PAINT, skip='f')
    p.pane(x0 + 0.05, x1 - 0.05, y0 + 0.05, y1 - 0.05, D + 0.056, SIGN)
    p.profile(x0 - 0.02, x1 + 0.02, [(D, y1), (D + 0.1, y1 + 0.03), (D + 0.16, y1 + 0.1), (D + 0.16, y1 + 0.14), (0, y1 + 0.17)], 'a79f8f')


def shop(awning=False):
    p = Part()
    for x in (0, G - 0.24):
        p.box(x, x + 0.24, 0, G, 0, D + 0.02, 'ffffff', WALL, 0.02, 'fbt')
        p.box(x - 0.02, x + 0.26, 0, 0.35, 0, D + 0.05, '8d877b', STONE, 0.02, 'fb')
    p.box(0.24, G - 0.24, 3.6, G, 0, D, 'ffffff', WALL, skip='flrt')
    a, m, b = 0.24, 2.62, G - 0.24
    # Shop window over a panelled stall riser
    p.box(a, m, 0, 0.5, 0, D - 0.02, '37424a', CLOTH, skip='flrb')
    for i in range(3):
        x = a + 0.1 + i * 0.77
        p.box(x, x + 0.66, 0.1, 0.4, D - 0.02, D, '4c5963', CLOTH, 0.015, 'f')
    p.box(a, m, 0.5, 0.57, 0.02, D + 0.03, 'aeb3b5', PAINT, 0.01, 'flr')
    for x in (a, m - 0.06):
        p.box(x, x + 0.06, 0.57, 2.93, 0.02, D - 0.04, DARK, skip='fbt')
    p.box(a + 0.06, m - 0.06, 2.3, 2.35, 0.03, D - 0.06, DARK, skip='flr')
    p.pane(a + 0.06, m - 0.06, 0.57, 2.93, 0.06, SHOP, ((a + 0.06) / G, 0.57 / G, (m - 0.06) / G, 2.93 / G))
    # Door, set back, with a light over it
    p.box(m, b, 0, 0.09, 0, D - 0.02, '9a958a', STONE, skip='flrb')
    p.box(m, m + 0.08, 0.09, 2.93, 0.0, D - 0.09, DARK, skip='flbt')
    p.box(b - 0.08, b, 0.09, 2.93, 0.0, D - 0.09, DARK, skip='frbt')
    p.box(m + 0.08, b - 0.08, 0.09, 0.36, 0.0, 0.07, DARK, skip='flrb')
    p.box(m + 0.08, b - 0.08, 2.32, 2.4, 0.0, 0.09, DARK, skip='flr')
    p.pane(m + 0.08, b - 0.08, 0.36, 2.93, 0.03, SHOP, ((m + 0.08) / G, 0.36 / G, (b - 0.08) / G, 2.93 / G))
    p.rod((m + 0.2, 0.95, 0.12), (m + 0.2, 1.5, 0.12), 0.016, 'c9ccce')
    fascia(p, 0.2, G - 0.2)
    if awning:
        z1, y0, y1 = D + 1.15, 2.42, 3.0
        n = 14
        for i in range(n):
            x0, x1 = 0.16 + (G - 0.32) * i / n, 0.16 + (G - 0.32) * (i + 1) / n
            k = CLOTH if i % 2 else STONE
            p.quad([(x0, y0, z1), (x1, y0, z1), (x1, y1, D + 0.06), (x0, y1, D + 0.06)], 'ffffff' if k == CLOTH else 'e9e4d8', k)
            p.quad([(x1, y0 - 0.01, z1), (x0, y0 - 0.01, z1), (x0, y1 - 0.01, D + 0.06), (x1, y1 - 0.01, D + 0.06)], 'a8a8a8' if k == CLOTH else '9a968d', k)
            mid = (x0 + x1) / 2
            p.quad([(x0, y0 - 0.2, z1), (mid, y0 - 0.26, z1), (x1, y0 - 0.2, z1), (x1, y0, z1), (x0, y0, z1)], 'ffffff' if k == CLOTH else 'e9e4d8', k)
        for x in (0.16, G - 0.16):
            tri = [(x, y0, z1), (x, y1, D + 0.06), (x, y0, D + 0.06)]
            p.quad(tri, 'd0d0d0', CLOTH)
            p.quad(tri[::-1], 'd0d0d0', CLOTH)
    return p


def shutter(sign=True):
    p = Part()
    for x in (0, G - 0.24):
        p.box(x, x + 0.24, 0, G, 0, D + 0.02, 'ffffff', WALL, 0.02, 'fbt')
    p.box(0.24, G - 0.24, 3.0 if not sign else 3.6, G, 0, D, 'ffffff', WALL, skip='flr')
    for x in (0.24, G - 0.32):
        p.box(x, x + 0.08, 0, 2.93, 0.02, D - 0.03, '6a7075', skip='fbt')
    p.box(0.24, G - 0.24, 2.66, 3.0, 0.02, D, '7d8489', PAINT, 0.02, 'f')
    n = 1 if LITE[0] else 22
    for i in range(n):
        y0, y1 = 0.06 + 2.6 * i / n, 0.06 + 2.6 * (i + 1) / n
        p.profile(0.32, G - 0.32, [(0.07, y0), (0.1, y0 + 0.03), (0.1, y1 - 0.03), (0.07, y1)], '99a0a4', PAINT, ends=False)
    p.box(0.32, G - 0.32, 0, 0.07, 0.02, 0.13, '565b60', skip='flrb')
    if sign:
        fascia(p, 0.2, G - 0.2)
    return p


def entrance():
    """House door with side lights, a step and a flat canopy."""
    p = Part()
    a, b, h = 1.1, 2.9, 2.75
    p.wall(G, G, [(a, b, 0.0, h)], D, 0.0)
    p.box(0, a - 0.2, 0, 0.55, 0, D + 0.06, '8d877b', STONE, 0.02, 'fb')
    p.box(b + 0.2, G, 0, 0.55, 0, D + 0.06, '8d877b', STONE, 0.02, 'fb')
    for x in (a - 0.2, b):
        p.box(x, x + 0.2, 0, h, D - 0.01, D + 0.07, LIME, STONE, 0.02, 'fb')
    p.box(a - 0.26, b + 0.26, h, h + 0.32, D - 0.01, D + 0.1, LIME, STONE, 0.02, 'f')
    p.box(a, b, 0, 0.16, 0, D + 0.42, 'a29d92', STONE, 0.02, 'fb')
    p.box(a - 0.1, b + 0.1, 0, 0.08, 0, D + 0.75, 'a29d92', STONE, 0.02, 'fb')
    m0, m1 = a + 0.42, b - 0.42
    for x in (a, m0 - 0.06, m1, b - 0.06):
        p.box(x, x + 0.06, 0.16, h, 0.01, 0.12, '3a2c22', skip='fbt')
    p.box(a, b, 2.26, 2.34, 0.01, 0.12, '3a2c22', skip='flr')
    for x0, x1 in ((a + 0.06, m0 - 0.06), (m1 + 0.06, b - 0.06)):
        p.pane(x0, x1, 0.16, 2.26, 0.04, WINDOW, (0.1, 0.1, 0.2, 0.7))
    p.pane(a + 0.06, b - 0.06, 2.34, h, 0.04, LAMP, colour='ffd9a0')
    # Two-leaf panelled door
    mid = (m0 + m1) / 2
    p.box(m0, m1, 0.16, 2.26, 0.01, 0.06, 'ffffff', CLOTH, skip='flrb')
    for x0, x1 in ((m0 + 0.07, mid - 0.05), (mid + 0.05, m1 - 0.07)):
        p.box(x0, x1, 0.35, 0.95, 0.06, 0.08, 'e2e2e2', CLOTH, 0.012, 'f')
        p.pane(x0, x1, 1.1, 2.12, 0.066, WINDOW, (0.3, 0.3, 0.45, 0.6))
    p.rod((mid - 0.03, 1.0, 0.11), (mid - 0.03, 1.25, 0.11), 0.014, 'c9a25a')
    # Canopy hung on two rods
    p.box(a - 0.35, b + 0.35, 2.98, 3.12, D, D + 1.25, '2e3438', PAINT, 0.02, 'f')
    p.box(a - 0.1, b + 0.1, 2.965, 2.98, D + 0.2, D + 1.0, 'ffe2b4', LAMP, skip='nflrt')
    for x in (a - 0.2, b + 0.2):
        p.rod((x, 3.75, D), (x, 3.12, D + 1.05), 0.014, IRON, sides=4)
    return p


def ground_windows():
    p = Part()
    holes = [(0.47, 1.81, 1.05, 2.8), (2.19, 3.53, 1.05, 2.8)]
    p.wall(G, G, holes, D, 0.03)
    p.box(0, G, 0, 0.6, 0, D + 0.06, '8d877b', STONE, 0.025, 'flrb')
    for i, (a, b, c, d) in enumerate(holes):
        sash(p, a, b, c, d, u=(i * 0.5, i * 0.5 + 0.48))
        p.box(a - 0.12, b + 0.12, d, d + 0.26, D - 0.01, D + 0.055, LIME, STONE, 0.018, 'f')
        p.box(a - 0.1, b + 0.1, c - 0.12, c, 0.05, D + 0.12, LIME, STONE, 0.018, 'f')
        for k in range(8):
            x = a + 0.08 + (b - a - 0.16) * k / 7
            p.rod((x, c, D - 0.03), (x, d - 0.04, D - 0.03), 0.01, IRON, sides=4)
        for y in (c + 0.25, d - 0.3):
            p.box(a, b, y, y + 0.03, D - 0.045, D - 0.015, IRON, skip='lr')
    return p


# ---- On the roofs --------------------------------------------------------------------

def water_tank():
    p = Part()
    r, y0, y1 = 1.75, 3.0, 6.4
    for sx in (-1, 1):
        for sz in (-1, 1):
            p.box(sx * 1.15 - 0.08, sx * 1.15 + 0.08, 0, y0, sz * 1.15 - 0.08, sz * 1.15 + 0.08, '4a3a33')
        p.rod((sx * 1.15, 0.2, -1.15), (sx * 1.15, y0 - 0.2, 1.15), 0.03, '4a3a33', sides=4)
        p.rod((-1.15, 0.2, sx * 1.15), (1.15, y0 - 0.2, sx * 1.15), 0.03, '4a3a33', sides=4)
    p.box(-1.5, 1.5, y0 - 0.16, y0, -1.5, 1.5, '54433a')
    p.lathe(0, 0, [(r, y0), (r, y1)], '6b4f3a', PAINT, 20)
    for k in range(6):
        y = y0 + 0.25 + k * 0.58
        p.lathe(0, 0, [(r + 0.015, y), (r + 0.015, y + 0.05)], '2f2622', PAINT, 20)
    p.lathe(0, 0, [(r + 0.16, y1 - 0.02), (0.12, y1 + 1.15), (0, y1 + 1.25)], '4d3b30', PAINT, 20)
    p.rod((0.5, 0, 0.5), (0.5, y0, 0.5), 0.09, '8a8f92')
    return p


def roof_plant():
    p = Part()
    p.box(-1.5, 1.5, 0, 0.18, -0.9, 0.9, '55595c')
    p.box(-1.4, 1.4, 0.18, 1.35, -0.8, 0.8, 'a9adac', PAINT, 0.03)
    for i in range(9):
        p.box(-1.2, -0.1, 0.32 + i * 0.1, 0.37 + i * 0.1, 0.8, 0.815, '6c7173', skip='flr')
    for x in (-0.7, 0.7):
        p.lathe(x, 0, [(0.52, 1.35), (0.52, 1.5), (0.45, 1.5), (0.45, 1.4), (0, 1.4)], '7b8082', PAINT, 14)
        for k in range(4):
            a = k * math.pi / 4
            c, s = math.cos(a) * 0.44, math.sin(a) * 0.44
            p.rod((x - c, 1.46, -s), (x + c, 1.46, s), 0.02, '2b2f31', sides=3)
    p.rod((1.4, 0.7, 0), (2.6, 0.7, 0), 0.16, '9aa0a2', sides=8)
    p.rod((2.6, 0.75, 0), (2.6, 0, 0), 0.16, '9aa0a2', sides=8)
    return p


def stair_hut():
    p = Part()
    p.box(-1.4, 1.4, 0, 2.6, -1.8, 1.8, 'ffffff', WALL, 0, 'b')
    p.box(-1.55, 1.55, 2.6, 2.74, -1.95, 1.95, '9d998f', STONE, 0.02)
    p.box(-0.45, 0.45, 0.05, 2.1, 1.8, 1.84, '5a6165', PAINT, 0.012, 'f')
    p.lathe(0.9, -0.9, [(0.12, 2.74), (0.12, 3.3), (0.2, 3.32), (0.2, 3.42), (0, 3.5)], '8a8f92', PAINT, 10)
    return p


# ---- On the pavement -----------------------------------------------------------------

def hydrant():
    p = Part()
    c = 'b3261e'
    p.lathe(0, 0, [(0.16, 0), (0.16, 0.05), (0.11, 0.07), (0.1, 0.5), (0.135, 0.52), (0.135, 0.57), (0.11, 0.59), (0.09, 0.68), (0.03, 0.74), (0.03, 0.79), (0, 0.79)], c, PAINT, 12)
    for a, b, r in (((-0.2, 0.42, 0), (0.2, 0.42, 0), 0.055), ((0, 0.4, 0), (0, 0.4, 0.21), 0.07)):
        p.rod(a, b, r, 'c9ccce', sides=8, caps=True)
    return p


def bin_():
    p = Part()
    c = '2e4a38'
    for k in range(18):
        a = k / 18 * math.tau
        p.rod((math.cos(a) * 0.24, 0.06, math.sin(a) * 0.24), (math.cos(a) * 0.31, 0.86, math.sin(a) * 0.31), 0.012, c, sides=3)
    p.lathe(0, 0, [(0.23, 0.03), (0.25, 0.05), (0.25, 0.1)], c, PAINT, 14)
    p.lathe(0, 0, [(0.28, 0.45), (0.285, 0.5)], c, PAINT, 14)
    p.lathe(0, 0, [(0.31, 0.83), (0.33, 0.85), (0.33, 0.9), (0.29, 0.9), (0.27, 0.6), (0, 0.55)], c, PAINT, 14)
    p.lathe(0, 0, [(0.22, 0.05), (0.265, 0.62)], '15181a', PAINT, 14)
    return p


def mailbox():
    p = Part()
    c = '1f3f77'
    for x in (-0.2, 0.2):
        for z in (-0.17, 0.17):
            p.box(x - 0.025, x + 0.025, 0, 0.2, z - 0.025, z + 0.025, c)
    p.box(-0.27, 0.27, 0.18, 1.0, -0.24, 0.24, c, PAINT, 0.015)
    n = 8
    arc = [(0.24 * math.cos(k / n * math.pi), 1.0 + 0.24 * math.sin(k / n * math.pi)) for k in range(n + 1)]
    p.profile(-0.27, 0.27, arc, c, PAINT)
    p.box(-0.2, 0.2, 1.02, 1.1, 0.2, 0.26, '16305e', PAINT, 0.01)
    p.box(-0.18, 0.18, 0.55, 0.8, 0.24, 0.247, 'd9dbd8', PAINT, skip='f')
    return p


def news_box():
    p = Part()
    p.box(-0.22, 0.22, 0, 0.12, -0.2, 0.2, '2b2f31')
    p.box(-0.05, 0.05, 0.1, 0.42, -0.05, 0.05, '2b2f31')
    p.box(-0.25, 0.25, 0.42, 1.08, -0.2, 0.2, 'ffffff', CLOTH, 0.015)
    p.box(-0.2, 0.2, 0.62, 0.98, 0.2, 0.206, 'cfd3d4', PAINT, skip='f')
    return p


def bench():
    p = Part()
    for x in (-0.85, 0, 0.85):
        p.box(x - 0.03, x + 0.03, 0, 0.43, -0.22, -0.16, IRON)
        p.box(x - 0.03, x + 0.03, 0, 0.43, 0.18, 0.24, IRON)
        p.box(x - 0.03, x + 0.03, 0.38, 0.43, -0.22, 0.24, IRON)
        p.rod((x, 0.4, -0.2), (x, 0.86, -0.32), 0.028, IRON, sides=4)
    for i in range(5):
        p.box(-1, 1, 0.43, 0.465, -0.17 + i * 0.085, -0.1 + i * 0.085, '7d5636', PAINT, 0.008)
    for i in range(3):
        y, z = 0.55 + i * 0.11, -0.215 - i * 0.03
        p.box(-1, 1, y, y + 0.08, z - 0.03, z, '7d5636', PAINT, 0.008)
    return p


def bike_rack():
    p = Part()
    pts = [(-0.4 * math.cos(k / 10 * math.pi), 0.55 + 0.32 * math.sin(k / 10 * math.pi)) for k in range(11)]
    line = [(-0.4, 0.0)] + pts + [(0.4, 0.0)]
    for (x0, y0), (x1, y1) in zip(line, line[1:]):
        p.rod((x0, y0, 0), (x1, y1, 0), 0.028, '8e9497')
    return p


def route_map(p, x):
    """A made-up bus map on both sides of a panel that faces along the street."""
    for s in (-1, 1):
        e = x + s * 0.004
        def patch(z0, z1, y0, y1, colour, lift=0.0):
            q = [(e + s * lift, y0, z0), (e + s * lift, y0, z1), (e + s * lift, y1, z1), (e + s * lift, y1, z0)]
            p.quad(q if s < 0 else q[::-1], colour, PAINT)
        patch(-0.56, 0.52, 2.0, 2.22, '20456b')
        patch(-0.5, -0.1, 2.07, 2.15, 'f3f3ee', 0.002)
        for i, (z, y, w, h) in enumerate(((-0.42, 0.95, 0.24, 0.2), (0.1, 1.45, 0.3, 0.24), (-0.3, 1.55, 0.2, 0.16), (0.2, 0.85, 0.2, 0.3))):
            patch(z, z + w, y, y + h, ('cfe0c4', 'd9e3ea', 'cfe0c4', 'e6dcc8')[i], 0.001)
        for y, colour in ((1.12, 'c8372d'), (1.62, '2d6fb0'), (0.72, '3f8f4d')):
            patch(-0.5, 0.46, y, y + 0.03, colour, 0.003)
        for z, colour in ((-0.18, 'e0a92e'), (0.24, 'c8372d')):
            patch(z, z + 0.03, 0.6, 1.85, colour, 0.004)
        for z, y in ((-0.18, 1.12), (0.24, 1.12), (-0.18, 1.62), (0.24, 1.62), (0.24, 0.72), (-0.4, 1.12), (0.4, 1.62)):
            patch(z - 0.012, z + 0.042, y - 0.012, y + 0.042, '1b1d1f', 0.005)
        patch(-0.5, 0.46, 0.36, 0.5, 'c9ccc6', 0.001)


def bus_shelter():
    p = Part()
    c = '3a4146'
    for x in (-2, 0, 2):
        p.box(x - 0.045, x + 0.045, 0, 2.45, -0.68, -0.59, c)
    for x in (-2, 2):
        p.box(x - 0.045, x + 0.045, 0, 2.45, 0.55, 0.64, c)
        glass = x < 0
        q = [(x, 0.25, 0.55), (x, 0.25, -0.59), (x, 2.25, -0.59), (x, 2.25, 0.55)]
        for r in (q, q[::-1]):
            p.quad(r, '9fb4b8' if glass else 'eef0ea', PAINT)
        if not glass:
            route_map(p, x)
    for x0 in (-1.95, 0.05):
        p.pane(x0, x0 + 1.9, 0.25, 2.25, -0.63, WINDOW, (0, 0, 1, 1))
        p.quad([(x0 + 1.9, 0.25, -0.64), (x0, 0.25, -0.64), (x0, 2.25, -0.64), (x0 + 1.9, 2.25, -0.64)], '8fa3a8', PAINT)
    p.box(-2.2, 2.2, 2.45, 2.58, -0.85, 0.95, c, PAINT, 0.03)
    p.box(-1.8, 1.8, 2.43, 2.45, -0.3, 0.4, 'fff0d2', LAMP, skip='nflrt')
    p.box(-1.5, 0.8, 0.44, 0.5, -0.5, -0.12, '7d8488', PAINT, 0.015)
    for x in (-1.3, 0.6):
        p.box(x - 0.04, x + 0.04, 0, 0.44, -0.35, -0.27, c)
    return p


def utility_box():
    p = Part()
    p.box(-0.55, 0.55, 0, 0.12, -0.3, 0.3, '8d8a82', STONE)
    p.box(-0.5, 0.5, 0.12, 1.35, -0.26, 0.26, '6f7d72', PAINT, 0.02)
    p.box(-0.02, 0.02, 0.2, 1.28, 0.26, 0.266, '4e5850', skip='f')
    for i in range(5):
        p.box(-0.42, -0.1, 0.25 + i * 0.05, 0.27 + i * 0.05, 0.26, 0.266, '4e5850', skip='f')
    return p


def food_cart():
    p = Part()
    p.box(-0.95, 0.95, 0.42, 1.12, -0.42, 0.42, 'c3c8ca', PAINT, 0.02)
    p.box(-1.0, 1.0, 1.12, 1.18, -0.5, 0.5, 'dfe3e4', PAINT, 0.015)
    p.box(-0.85, 0.85, 0.5, 1.0, 0.42, 0.427, 'ffffff', CLOTH, skip='f')
    for x in (-0.6, 0.6):
        for z in (-0.45, 0.45):
            p.rod((x, 0.3, z - 0.04), (x, 0.3, z + 0.04), 0.28, '1c1e20', sides=12, caps=True)
    p.box(-0.8, -0.3, 1.18, 1.4, -0.25, 0.25, 'b9bfc1', PAINT, 0.015)
    p.rod((0.45, 1.18, 0), (0.45, 2.35, 0), 0.02, 'c9ccce')
    n = 8
    for k in range(n):
        a, b = k / n * math.tau, (k + 1) / n * math.tau
        o = lambda t, r, y: (0.45 + math.cos(t) * r, y, math.sin(t) * r)
        kind, c = (CLOTH, 'ffffff') if k % 2 else (STONE, 'e9e4d8')
        p.quad([o(b, 1.25, 2.12), o(a, 1.25, 2.12), o(a, 0.0, 2.55)], c, kind)
        p.quad([o(a, 1.25, 2.115), o(b, 1.25, 2.115), o(b, 0.0, 2.54)], c, kind)
        p.quad([o(b, 1.25, 1.98), o(a, 1.25, 1.98), o(a, 1.25, 2.12), o(b, 1.25, 2.12)], c, kind)
    return p


def street_sign():
    p = Part()
    p.rod((0, 0, 0), (0, 2.75, 0), 0.03, '7f8689')
    p.box(-0.23, 0.23, 2.05, 2.7, 0.035, 0.045, 'e7e8e6', PAINT, 0.004)
    p.box(-0.2, 0.2, 2.45, 2.67, 0.045, 0.048, 'b3261e', skip='f')
    p.box(-0.16, 0.16, 2.2, 2.24, 0.045, 0.048, '3a3f42', skip='f')
    p.box(-0.16, 0.16, 2.12, 2.16, 0.045, 0.048, '3a3f42', skip='f')
    return p


def planter():
    p = Part()
    p.box(-0.6, 0.6, 0, 0.55, -0.3, 0.3, '6d6a64', STONE, 0.03)
    p.box(-0.53, 0.53, 0.5, 0.56, -0.23, 0.23, '2c2118', skip='nflrb')
    for k in range(16):
        x, z, s = -0.45 + (k * 37 % 90) / 100, -0.16 + (k * 53 % 32) / 100, 0.16 + (k * 17 % 9) / 100
        p.lathe(x, z, [(0, 0.5), (s, 0.6 + s * 0.6), (s * 0.7, 0.62 + s * 1.5), (0, 0.66 + s * 1.9)], ['4b6b35', '5c7d3e', '3f5c2e'][k % 3], PAINT, 6)
    return p


def manhole():
    p = Part()
    p.lathe(0, 0, [(0.36, 0.0), (0.36, 0.006), (0.31, 0.006), (0.31, 0.003), (0.3, 0.007), (0, 0.007)], '3a3a39', PAINT, 20)
    for i in range(-3, 4):
        w = math.sqrt(0.27 ** 2 - (i * 0.075) ** 2)
        p.box(-w, w, 0.007, 0.011, i * 0.075 - 0.02, i * 0.075 + 0.02, '4a4a48', skip='b')
    return p


# name: (part, faces that never see daylight lie on the ground?)
KIT = {
    'win0': punched(), 'win1': ribbon(), 'win2': tall(), 'win2b': tall(True), 'glass': curtain(),
    'quoin': quoin(), 'cornice': cornice(), 'parapet': parapet(), 'belt': belt(), 'escape': fire_escape(), 'ac': air_conditioner(),
    'shop0': shop(), 'shop1': shop(True).mirrored(G), 'shop2': shop().mirrored(G), 'shop3': shop(True), 'shutter': shutter(), 'garage': shutter(False), 'entry': entrance(), 'gwin': ground_windows(),
    'tank': water_tank(), 'plant': roof_plant(), 'hut': stair_hut(),
    'hydrant': hydrant(), 'bin': bin_(), 'mailbox': mailbox(), 'news': news_box(), 'bench': bench(), 'rack': bike_rack(), 'shelter': bus_shelter(),
    'utility': utility_box(), 'cart': food_cart(), 'sign': street_sign(), 'planter': planter(), 'manhole': manhole(),
}
STANDING = {'shop0', 'shop1', 'shop2', 'shop3', 'shutter', 'garage', 'entry', 'gwin', 'tank', 'plant', 'hut', 'hydrant', 'bin', 'mailbox', 'news', 'bench', 'rack', 'shelter', 'utility', 'cart', 'sign', 'planter'}
