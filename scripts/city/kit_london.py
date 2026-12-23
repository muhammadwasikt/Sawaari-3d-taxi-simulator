"""London: brick and stucco terraces, sash windows with glazing bars, iron railings, chimneys."""
import math

import kit_newyork as ny
from kit_newyork import D, G, GLASS, H, IRON, W
from shapes import CLOTH, LAMP, PAINT, STONE, WALL, WINDOW, Part

WHITE = 'eeeae0'
STUCCO = 'e6dfcf'
BLACK = '17191b'


def bars(p, x0, x1, y0, y1, columns, rows, z, colour=WHITE, r=0.012):
    for i in range(1, columns):
        x = x0 + (x1 - x0) * i / columns
        p.box(x - r, x + r, y0, y1, z - 0.02, z + 0.014, colour, skip='ftb')
    for j in range(1, rows):
        y = y0 + (y1 - y0) * j / rows
        p.box(x0, x1, y - r, y + r, z - 0.02, z + 0.012, colour, skip='flr')


def sashes():
    p = Part()
    a, b, c, d = 0.65, 2.55, 0.775, 2.625
    p.wall(W, H, [(a, 1.52, c, d), (1.68, b, c, d)], D, 0.03)
    for i, (x0, x1) in enumerate(((a, 1.52), (1.68, b))):
        ny.sash(p, x0, x1, c, d, WHITE, (i * 0.5, i * 0.5 + 0.48))
        m = (c + d) / 2
        bars(p, x0 + 0.05, x1 - 0.05, m, d - 0.05, 3, 2, 0.085)
        bars(p, x0 + 0.05, x1 - 0.05, c + 0.05, m, 3, 2, 0.055)
        # Flat arch of rubbed brick, and a slim sill
        p.quad([(x0 - 0.06, d, D + 0.004), (x1 + 0.06, d, D + 0.004), (x1 + 0.14, d + 0.26, D + 0.004), (x0 - 0.14, d + 0.26, D + 0.004)], 'b5714f', STONE)
        p.box(x0 - 0.08, x1 + 0.08, c - 0.1, c, 0.05, D + 0.09, STUCCO, STONE, 0.012, 'f')
    return p


def office():
    """Portland stone: three lights between slim piers."""
    p = Part()
    a, b, c, d = 0.125, 3.075, 0.7, 2.5
    p.wall(W, H, [(a, b, c, d)], D, 0.03)
    for x in (a + 0.92, b - 1.04):
        p.box(x, x + 0.12, c, d, 0.03, D - 0.03, STUCCO, STONE, 0.012, 'fbt')
    edges = [(a, a + 0.92), (a + 1.04, b - 1.04), (b - 0.92, b)]
    for i, (x0, x1) in enumerate(edges):
        for x in (x0, x1 - 0.045):
            p.box(x, x + 0.045, c, d, 0.03, 0.1, '3a3f3d', skip='fbt')
        for y in (c, d - 0.6, d - 0.045):
            p.box(x0, x1, y, y + 0.045, 0.03, 0.1, '3a3f3d', skip='flr')
        p.pane(x0, x1, c, d, GLASS, WINDOW, (i / 3, 0, (i + 1) / 3, 1))
    p.box(a - 0.06, b + 0.06, c - 0.12, c, 0.05, D + 0.1, STUCCO, STONE, 0.015, 'f')
    p.box(a, b, 0.14, 0.46, D - 0.01, D + 0.03, STUCCO, STONE, 0.02, 'f')
    p.box(0, W, 2.86, 2.98, D - 0.01, D + 0.05, STUCCO, STONE, 0.015, 'flr')
    return p


def tall(balcony=False):
    p = Part()
    a, b, c, d = 0.98, 2.22, 0.5, 2.85
    p.wall(W, H, [(a, b, c, d)], D, 0.03)
    ny.sash(p, a, b, c, d, WHITE)
    m = (c + d) / 2
    bars(p, a + 0.05, b - 0.05, m, d - 0.05, 3, 2, 0.085)
    bars(p, a + 0.05, b - 0.05, c + 0.05, m, 3, 2, 0.055)
    for x in (a - 0.19, b):
        p.box(x, x + 0.19, c, d, D - 0.01, D + 0.05, STUCCO, STONE, 0.014, 'fbt')
    p.box(a - 0.19, b + 0.19, d, d + 0.16, D - 0.01, D + 0.055, STUCCO, STONE, 0.014, 'f')
    p.profile(a - 0.27, b + 0.27, [(D, d + 0.14), (D + 0.09, d + 0.16), (D + 0.17, d + 0.22), (D + 0.17, d + 0.26), (D, d + 0.3)], STUCCO)
    p.box(a - 0.22, b + 0.22, c - 0.12, c, 0.05, D + 0.1, STUCCO, STONE, 0.015, 'f')
    if balcony:
        x0, x1, z = a - 0.4, b + 0.4, D + 0.42
        p.box(x0, x1, c - 0.13, c - 0.03, D, z, STUCCO, STONE, 0.018, 'f')
        for y in (c + 0.05, c + 0.78):
            p.box(x0, x1, y, y + 0.025, z - 0.05, z - 0.02, BLACK)
        for i in range(8):
            x = x0 + 0.02 + (x1 - x0 - 0.04) * i / 7
            p.rod((x, c - 0.03, z - 0.035), (x, c + 0.8, z - 0.035), 0.01, BLACK, sides=3)
            if i < 7:
                # Crossed ironwork between the uprights
                step = (x1 - x0 - 0.04) / 7
                p.rod((x, c + 0.08, z - 0.035), (x + step, c + 0.76, z - 0.035), 0.007, BLACK, sides=3)
                p.rod((x + step, c + 0.08, z - 0.035), (x, c + 0.76, z - 0.035), 0.007, BLACK, sides=3)
        for x in (x0 + 0.01, x1 - 0.01):
            for y in (c + 0.05, c + 0.78):
                p.rod((x, y + 0.012, D), (x, y + 0.012, z - 0.035), 0.012, BLACK, sides=3)
    return p


def quoin():
    """Alternating corner stones."""
    p = Part()
    n = 8
    for i in range(n):
        long = 0.08 if i % 2 else 0.0
        y0, y1 = H * i / n + 0.012, H * (i + 1) / n - 0.012
        p.box(-D - 0.03 - long, 0.2 + long, y0, y1, 0, D + 0.045, STUCCO, STONE, 0.018, 'f')
    p.box(-D - 0.01, 0.19, 0, H, 0, D + 0.02, 'b9b0a0', STONE, skip='fbt')
    return p


def cornice():
    p = Part()
    c = STUCCO
    p.box(0, W, 0, 0.3, 0, D + 0.04, c, STONE, skip='flrb')
    n = 14
    for i in range(n):
        x = W * (i + 0.25) / n
        p.box(x, x + W / n * 0.5, 0.26, 0.4, D, D + 0.17, c, STONE, skip='ft')
    p.profile(0, W, [(D, 0.4), (D + 0.22, 0.42), (D + 0.26, 0.5), (D + 0.36, 0.56), (D + 0.36, 0.63), (0, 0.69)], c, ends=False)
    # Balustrade on the roof edge
    p.box(0, W, 0.66, 0.78, -0.02, D + 0.06, c, STONE, skip='flrb')
    for i in range(9):
        x = W * (i + 0.5) / 9
        p.lathe(x, D / 2 + 0.02, [(0.05, 0.78), (0.08, 0.92), (0.035, 1.1), (0.06, 1.22)], c, STONE, 6)
    p.box(0, W, 1.22, 1.34, -0.06, D + 0.08, c, STONE, 0.015, 'lr')
    p.box(-0.12, 0.12, 0.78, 1.34, -0.04, D + 0.07, c, STONE, 0.015, 'b')
    return p


def railings(p, x0, x1, z, y0=0.0):
    p.box(x0, x1, y0, y0 + 0.16, z - 0.09, z + 0.09, 'a29d92', STONE, 0.015)
    p.box(x0, x1, y0 + 0.95, y0 + 0.985, z - 0.02, z + 0.02, BLACK)
    n = max(2, round((x1 - x0) / 0.13))
    for i in range(n + 1):
        x = x0 + 0.03 + (x1 - x0 - 0.06) * i / n
        p.rod((x, y0 + 0.16, z), (x, y0 + 1.06, z), 0.011, BLACK, sides=4)
        p.rod((x, y0 + 1.06, z), (x, y0 + 1.16, z), 0.02, BLACK, sides=4, r2=0.001)


def front_door():
    """Panelled door under a fanlight between columns, with steps and railings."""
    p = Part()
    a, b, h = 1.35, 2.65, 2.95
    p.wall(G, G, [(a, b, 0.0, h)], D, 0.0, STUCCO, STONE)
    for y in (0.62, 1.24, 1.86, 2.48, 3.1):
        for x0, x1 in ((0, a - 0.36), (b + 0.36, G)):
            p.box(x0, x1, y, y + 0.03, D, D + 0.003, '9f9788', PAINT, skip='flrbt')
    p.box(a - 0.5, b + 0.5, 0, 0.16, 0, D + 0.95, 'a8a397', STONE, 0.02, 'fb')
    p.box(a - 0.4, b + 0.4, 0.16, 0.32, 0, D + 0.65, 'a8a397', STONE, 0.02, 'fb')
    for x in (a - 0.2, b + 0.2):
        p.lathe(x, D + 0.34, [(0.17, 0.32), (0.17, 0.4), (0.13, 0.45), (0.115, 2.75), (0.16, 2.82), (0.16, 2.9)], WHITE, STONE, 12)
    p.box(a - 0.5, b + 0.5, 2.9, 3.2, 0.1, D + 0.6, WHITE, STONE, 0.02, 'f')
    p.profile(a - 0.58, b + 0.58, [(D + 0.6, 3.18), (D + 0.7, 3.24), (D + 0.72, 3.32), (0.1, 3.36)], WHITE)
    t = 0.07
    for x in (a, b - t):
        p.box(x, x + t, 0.32, h, 0.0, 0.1, WHITE, skip='fbt')
    p.box(a, b, 2.42, 2.5, 0.0, 0.1, WHITE, skip='flr')
    p.pane(a + t, b - t, 2.5, h, 0.04, LAMP, colour='f2c98c')
    m = (a + b) / 2
    for k in range(1, 6):
        an = k * math.pi / 6
        p.rod((m, 2.5, 0.05), (m + math.cos(an) * 0.6, 2.5 + math.sin(an) * 0.44, 0.05), 0.01, WHITE, sides=3)
    p.box(a + t, b - t, 0.32, 2.42, 0.0, 0.05, 'ffffff', CLOTH, skip='flrb')
    for x0, x1 in ((a + 0.17, m - 0.05), (m + 0.05, b - 0.17)):
        for y0, y1 in ((0.5, 1.0), (1.15, 1.75), (1.88, 2.28)):
            p.box(x0, x1, y0, y1, 0.05, 0.07, 'dcdcdc', CLOTH, 0.014, 'f')
    p.rod((m, 1.35, 0.05), (m, 1.35, 0.1), 0.035, 'caa24f', sides=8, caps=True)
    railings(p, 0.05, a - 0.55, D + 0.75)
    railings(p, b + 0.55, G - 0.05, D + 0.75)
    return p


def ground_windows():
    p = Part()
    holes = [(0.52, 1.72, 1.0, 2.85), (2.28, 3.48, 1.0, 2.85)]
    p.wall(G, G, holes, D, 0.03, STUCCO, STONE)
    for y in (0.62, 3.1, 3.55):
        p.box(0, G, y, y + 0.03, D, D + 0.003, '9f9788', PAINT, skip='flrbt')
    for i, (a, b, c, d) in enumerate(holes):
        ny.sash(p, a, b, c, d, WHITE, (i * 0.5, i * 0.5 + 0.48))
        m = (c + d) / 2
        bars(p, a + 0.05, b - 0.05, m, d - 0.05, 3, 2, 0.085)
        bars(p, a + 0.05, b - 0.05, c + 0.05, m, 3, 2, 0.055)
        p.box(a - 0.1, b + 0.1, c - 0.12, c, 0.05, D + 0.1, WHITE, STONE, 0.015, 'f')
        p.box(a - 0.08, b + 0.08, d, d + 0.2, D - 0.01, D + 0.05, WHITE, STONE, 0.015, 'f')
    railings(p, 0.05, G - 0.05, D + 0.75)
    return p


def shop(awning=False):
    """Painted timber front: pilasters with corbels, small lights over the window."""
    p = ny.shop(awning)
    for x in (0.02, G - 0.22):
        p.box(x, x + 0.2, 0.3, 2.93, D, D + 0.07, 'ffffff', CLOTH, 0.014, 'fb')
        p.box(x + 0.05, x + 0.15, 0.6, 2.7, D + 0.07, D + 0.085, 'd6d6d6', CLOTH, 0.01, 'f')
        p.profile(x - 0.02, x + 0.22, [(D, 2.9), (D + 0.12, 2.95), (D + 0.2, 3.2), (D + 0.26, 3.6), (D + 0.26, 3.72), (D, 3.76)], 'ffffff', CLOTH)
    bars(p, 0.3, 2.56, 2.35, 2.9, 6, 1, 0.075, '2b2f31')
    return p


def chimneys():
    p = Part()
    p.box(-0.45, 0.45, 0, 2.3, -1.3, 1.3, 'ffffff', WALL, 0, 'b')
    p.box(-0.55, 0.55, 2.05, 2.2, -1.4, 1.4, 'b8afa0', STONE, 0.02)
    p.box(-0.5, 0.5, 2.3, 2.42, -1.35, 1.35, 'b8afa0', STONE, 0.02, 'b')
    for i in range(5):
        z = -1.0 + i * 0.5
        p.lathe(0.0, z, [(0.15, 2.42), (0.13, 2.85), (0.16, 2.9), (0.16, 2.98), (0.1, 2.98), (0.1, 2.8)], 'a4583a', PAINT, 9)
    p.rod((0.3, 2.4, 1.2), (0.3, 4.2, 1.2), 0.015, '8c9194', sides=3)
    for i in range(5):
        p.rod((0.3, 3.5 + i * 0.15, 0.85 + i * 0.03), (0.3, 3.5 + i * 0.15, 1.55 - i * 0.03), 0.008, '8c9194', sides=3)
    return p


def pillar_box():
    p = Part()
    c = 'b0171f'
    p.lathe(0, 0, [(0.25, 0), (0.25, 0.18), (0.225, 0.2)], '17191b', PAINT, 16)
    p.lathe(0, 0, [(0.225, 0.2), (0.225, 1.35), (0.27, 1.39), (0.28, 1.46), (0.22, 1.54), (0, 1.6)], c, PAINT, 16)
    p.box(-0.12, 0.12, 1.2, 1.26, 0.2, 0.235, '17191b', PAINT)
    p.box(-0.1, 0.1, 0.92, 1.12, 0.21, 0.23, 'f1efe6', PAINT, skip='f')
    return p


def bollard():
    p = Part()
    p.lathe(0, 0, [(0.1, 0), (0.1, 0.12), (0.07, 0.16), (0.06, 0.75), (0.085, 0.78), (0.085, 0.86), (0.05, 0.92), (0.06, 0.98), (0, 1.03)], BLACK, PAINT, 10)
    p.lathe(0, 0, [(0.066, 0.62), (0.064, 0.7)], WHITE, PAINT, 10)
    return p


def beacon():
    """Striped post with an amber globe beside a crossing."""
    p = Part()
    for i in range(8):
        p.lathe(0, 0, [(0.045, i * 0.33), (0.045, (i + 1) * 0.33)], '1b1d1f' if i % 2 else 'f1f1ee', PAINT, 10)
    pts = [(0.17 * math.sin(k / 7 * math.pi), 2.8 - 0.17 * math.cos(k / 7 * math.pi)) for k in range(8)]
    p.lathe(0, 0, pts, 'ffa51f', LAMP, 12)
    return p


def bin_():
    p = Part()
    p.box(-0.28, 0.28, 0, 1.05, -0.22, 0.22, BLACK, PAINT, 0.02)
    p.box(-0.22, 0.22, 0.72, 0.92, 0.2, 0.225, '060707', PAINT, skip='f')
    p.box(-0.3, 0.3, 1.05, 1.12, -0.24, 0.24, BLACK, PAINT, 0.015)
    p.box(-0.18, 0.18, 0.4, 0.6, 0.22, 0.224, 'b99a4a', PAINT, skip='f')
    return p


KIT = {**{k: ny.KIT[k] for k in ('glass', 'parapet', 'belt', 'plant', 'hut', 'bench', 'rack', 'shelter', 'utility', 'sign', 'planter', 'manhole')},
       'win0': sashes(), 'win1': office(), 'win2': tall(), 'win2b': tall(True), 'quoin': quoin(), 'cornice': cornice(),
       'shop0': shop(), 'shop1': shop(True).mirrored(G), 'shop2': shop().mirrored(G), 'shop3': shop(True), 'shutter': ny.shutter(), 'garage': ny.shutter(False),
       'entry': front_door(), 'gwin': ground_windows(), 'chimney': chimneys(),
       'mailbox': pillar_box(), 'bollard': bollard(), 'beacon': beacon(), 'bin': bin_()}
STANDING = {'shop0', 'shop1', 'shop2', 'shop3', 'shutter', 'garage', 'entry', 'gwin', 'chimney', 'plant', 'hut', 'mailbox', 'bollard', 'beacon', 'bin', 'bench', 'rack', 'shelter', 'utility', 'sign', 'planter'}
