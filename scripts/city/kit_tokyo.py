"""Tokyo: narrow mixed blocks with balconies, outside stairs, machines and signs at the kerb."""
import math

import kit_newyork as ny
from kit_newyork import D, G, GLASS, H, IRON, W
from shapes import CLOTH, LAMP, PAINT, SHOP, SIGN, STONE, WALL, WINDOW, Part

ALU = 'b7bcbe'
BRONZE = '4a443d'


def slider(p, x0, x1, y0, y1, colour=ALU, panes=2, u=(0, 1)):
    """Sliding aluminium window: one leaf runs in front of the other."""
    t = 0.045
    p.box(x0, x0 + t, y0, y1, 0.02, 0.12, colour, skip='fbt')
    p.box(x1 - t, x1, y0, y1, 0.02, 0.12, colour, skip='fbt')
    p.box(x0, x1, y1 - t, y1, 0.02, 0.12, colour, skip='flr')
    p.box(x0, x1, y0, y0 + t, 0.02, 0.12, colour, skip='flr')
    w = (x1 - x0) / panes
    for i in range(panes):
        z = 0.085 if i % 2 else 0.05
        a, b = x0 + i * w, x0 + (i + 1) * w
        for x in (a, b - 0.035):
            p.box(x, x + 0.035, y0 + t, y1 - t, z - 0.02, z + 0.02, colour, skip='fbt')
        p.pane(a, b, y0 + t, y1 - t, z, WINDOW, (u[0] + (u[1] - u[0]) * i / panes, 0, u[0] + (u[1] - u[0]) * (i + 1) / panes, 1))


def cooler(p, x, y, z, turn=False):
    """The outdoor half of an air conditioner."""
    p.box(x - 0.38, x + 0.38, y, y + 0.56, z - 0.14, z + 0.14, 'd5d6d0', PAINT, 0.015)
    for r in (0.21, 0.13):
        for k in range(10):
            a, b = k / 10 * math.tau, (k + 1) / 10 * math.tau
            p.rod((x - 0.1 + math.cos(a) * r, y + 0.28 + math.sin(a) * r, z + 0.15), (x - 0.1 + math.cos(b) * r, y + 0.28 + math.sin(b) * r, z + 0.15), 0.007, '55595b', sides=3)
    p.pane(x - 0.31, x + 0.11, y + 0.07, y + 0.49, z + 0.143, PAINT, colour='3c4143')


def small_window():
    p = Part()
    a, b, c, d = 0.65, 2.55, 0.775, 2.625
    p.wall(W, H, [(a, b, c, d)], D, 0.03)
    slider(p, a, b, c, d)
    p.box(a - 0.05, b + 0.05, c - 0.05, c, 0.05, D + 0.05, ALU, PAINT, 0.01, 'f')
    p.box(a - 0.08, b + 0.08, d + 0.03, d + 0.08, D, D + 0.3, ALU, PAINT, 0.01, 'f')
    # Low guard rail before the glass
    for y in (c + 0.18, c + 0.34, c + 0.5):
        p.box(a, b, y, y + 0.025, D + 0.02, D + 0.045, ALU, skip='lr')
    for x in (a + 0.02, (a + b) / 2, b - 0.04):
        p.box(x, x + 0.02, c, c + 0.54, D, D + 0.045, ALU, skip='b')
    # Downpipe
    p.rod((0.16, 0, D + 0.06), (0.16, H, D + 0.06), 0.04, 'a9a59a', sides=6)
    return p


def office():
    p = Part()
    a, b, c, d = 0.125, 3.075, 0.7, 2.5
    p.wall(W, H, [(a, b, c, d)], D, 0.03, tone(), WALL)
    slider(p, a, b, c, d, BRONZE, 4)
    p.box(a, b, d - 0.5, d - 0.46, 0.03, 0.12, BRONZE, skip='flr')
    # Tiles: fine joints across the wall
    for y in (0.16, 0.33, 0.5, 2.68, 2.85, 3.02):
        p.box(0, W, y, y + 0.012, D, D + 0.002, '8d8a82', PAINT, skip='flrbt')
    p.box(a - 0.02, b + 0.02, c - 0.05, c, 0.05, D + 0.05, BRONZE, PAINT, 0.01, 'f')
    return p


def tone():
    return 'ffffff'


def flat(balcony=True):
    """A flat with a full-width balcony: solid front, rail, washing pole and cooler."""
    p = Part()
    a, b, c, d = 0.6, 2.6, 0.12, 2.35
    p.wall(W, H, [(a, b, c, d)], D, 0.03)
    slider(p, a, b, c, d)
    z = D + 0.95
    p.box(0, W, -0.08, 0.1, D, z, 'c9c6bd', STONE, 0.012, 'flr')
    if balcony:
        p.box(0, W, 0.1, 0.98, z - 0.1, z, 'ffffff', WALL, skip='lrb')
        p.box(0, W, 0.98, 1.03, z - 0.13, z + 0.03, 'c9c6bd', STONE, 0.01, 'lr')
    else:
        for y in (0.3, 0.52, 0.74, 0.98):
            p.box(0, W, y, y + 0.045, z - 0.06, z - 0.02, BRONZE, skip='lr')
        for i in range(5):
            x = W * i / 5
            p.box(x, x + 0.04, 0.1, 1.02, z - 0.07, z - 0.01, BRONZE, skip='b')
    p.box(0, W, 1.12, 1.16, z - 0.09, z - 0.05, ALU, skip='lr')
    p.box(0, 0.05, 1.03, 1.14, z - 0.09, z - 0.05, ALU)
    # Thin wall to the neighbour, pole for the washing
    p.box(0, 0.04, 0.1, H - 0.1, D, z - 0.02, 'dedcd2', PAINT, skip='fbt')
    p.rod((0.1, 2.05, z - 0.3), (W, 2.05, z - 0.3), 0.016, 'd7dadb', sides=5)
    cooler(p, 2.68, 0.12, D + 0.3)
    if balcony:
        for i, (x, w, colour) in enumerate(((0.5, 0.42, 'f3f1ea'), (1.05, 0.34, '8fa9c4'), (1.5, 0.5, 'e9d8d3'))):
            p.quad([(x, 1.42 + 0.1 * i, z - 0.29), (x + w, 1.42 + 0.1 * i, z - 0.29), (x + w, 2.05, z - 0.3), (x, 2.05, z - 0.3)], colour, PAINT)
            p.quad([(x + w, 1.42 + 0.1 * i, z - 0.31), (x, 1.42 + 0.1 * i, z - 0.31), (x, 2.05, z - 0.3), (x + w, 2.05, z - 0.3)], colour, PAINT)
    return p


def cooler_on_wall():
    p = Part()
    cooler(p, 0, 0.05, D + 0.18)
    for x in (-0.3, 0.3):
        p.rod((x, 0.04, D), (x, 0.04, D + 0.34), 0.014, IRON, sides=4)
        p.rod((x, -0.22, D), (x, 0.04, D + 0.32), 0.012, IRON, sides=4)
    p.rod((0.42, 0.3, D + 0.05), (0.42, 1.0, D + 0.05), 0.03, 'd5d6d0', sides=5)
    return p


def stairs():
    """Steel stairs that zigzag up the outside, one floor for each part."""
    p = Part()
    c = '6f7d74'
    z0, z1 = D + 0.05, D + 1.15
    for x0, x1, y in ((-0.15, 0.7, 0.0), (2.5, 3.35, H / 2)):
        p.box(x0, x1, y - 0.08, y, z0, z1, c)
        for dz in (z1 - 0.02,):
            p.box(x0, x1, y + 0.92, y + 0.96, dz - 0.02, dz + 0.02, c)
            for i in range(5):
                x = x0 + (x1 - x0) * i / 4
                p.rod((x, y, dz), (x, y + 0.94, dz), 0.01, c, sides=3)
    for (xa, ya), (xb, yb), z in (((0.7, 0.0), (2.5, H / 2), z1 - 0.3), ((2.5, H / 2), (0.7, H), z0 + 0.28)):
        for dz in (-0.24, 0.24):
            p.quad([(xa, ya - 0.13, z + dz), (xb, yb - 0.13, z + dz), (xb, yb + 0.05, z + dz), (xa, ya + 0.05, z + dz)], c, PAINT)
            p.quad([(xb, yb - 0.13, z + dz), (xa, ya - 0.13, z + dz), (xa, ya + 0.05, z + dz), (xb, yb + 0.05, z + dz)], c, PAINT)
        for i in range(8):
            k = (i + 0.5) / 8
            x, y = xa + (xb - xa) * k, ya + (yb - ya) * k
            p.box(x - 0.13, x + 0.13, y - 0.02, y + 0.01, z - 0.24, z + 0.24, 'a9b0ab')
        p.rod((xa, ya + 0.9, z + 0.24), (xb, yb + 0.9, z + 0.24), 0.02, c, sides=4)
        for i in range(5):
            k = i / 4
            x, y = xa + (xb - xa) * k, ya + (yb - ya) * k
            p.rod((x, y, z + 0.24), (x, y + 0.9, z + 0.24), 0.01, c, sides=3)
    for x in (-0.12, 3.32):
        p.box(x - 0.05, x + 0.05, -0.1, H - 0.1, z1 - 0.06, z1 + 0.04, c, skip='bt')
    return p


def corner():
    p = Part()
    p.box(-D - 0.01, 0.12, 0, H, 0, D + 0.015, 'ffffff', WALL, 0.012, 'fbt')
    return p


def roof_edge():
    """Low wall with a rail for whoever hangs up washing on the roof."""
    p = Part()
    p.box(0, W, 0, 0.55, -0.06, D, 'ffffff', WALL, skip='lrbt')
    p.box(0, W, 0.55, 0.6, -0.1, D + 0.04, 'aeb2b0', PAINT, 0.01, 'lr')
    for y in (0.82, 1.1):
        p.box(0, W, y, y + 0.035, 0.04, 0.075, ALU, skip='lr')
    for i in range(3):
        x = W * i / 3
        p.box(x, x + 0.035, 0.6, 1.12, 0.04, 0.075, ALU, skip='b')
    return p


def ledge():
    p = Part()
    p.box(0, W, -0.1, 0.08, 0, D + 0.16, 'c2c0b8', STONE, 0.015, 'flr')
    return p


def lantern(p, x, y, z):
    p.lathe(x, z, [(0.07, y), (0.16, y + 0.06), (0.19, y + 0.24), (0.16, y + 0.42), (0.07, y + 0.48)], 'd6362a', LAMP, 10)
    for yy in (y - 0.02, y + 0.47):
        p.lathe(x, z, [(0.085, yy), (0.085, yy + 0.05)], '1c1a18', PAINT, 10)


def restaurant():
    """Sliding lattice doors behind a short curtain, lanterns beside them."""
    p = Part()
    p.box(0, G, 2.55, G, 0, D, 'ffffff', WALL, skip='flrb')
    for x in (0, G - 0.2):
        p.box(x, x + 0.2, 0, 2.55, 0, D, '4a3626', PAINT, 0.015, 'fbt')
    a, b = 0.2, G - 0.2
    p.box(a, 1.75, 0, 0.75, 0, D - 0.03, '6a4c33', PAINT, skip='flrb')
    for i in range(10):
        x = a + 0.05 + i * 0.152
        p.box(x, x + 0.05, 0.08, 0.72, D - 0.03, D - 0.01, '4a3626', PAINT, skip='f')
    p.pane(a, 1.75, 0.75, 2.4, 0.05, SHOP, (0.05, 0.19, 0.44, 0.6))
    p.pane(1.75, b, 0.1, 2.4, 0.04, SHOP, (0.44, 0.02, 0.95, 0.6))
    for i in range(12):
        x = 1.75 + i * (b - 1.75) / 12
        p.box(x, x + 0.03, 0.08, 2.4, 0.05, 0.085, '5b412c', PAINT, skip='fbt')
    for y in (0.75, 1.55, 2.38):
        p.box(a, b, y, y + 0.05, 0.05, 0.1, '4a3626', PAINT, skip='flr')
    for i in range(6):
        x = a + 0.05 + i * 0.29
        p.box(x, x + 0.03, 0.8, 2.4, 0.05, 0.08, '5b412c', PAINT, skip='fbt')
    p.box(0, G, 2.4, 2.55, 0.05, D + 0.04, '3c2b1e', PAINT, 0.015, 'f')
    # Eave of small tiles
    for i in range(20):
        x = 0.05 + i * (G - 0.1) / 20
        p.rod((x + 0.1, 2.95, D), (x + 0.1, 2.68, D + 0.62), 0.05, '3b4246', sides=5, caps=True)
    p.quad([(0, 2.66, D + 0.6), (G, 2.66, D + 0.6), (G, 2.93, D), (0, 2.93, D)], '2c3134', PAINT)
    # Curtain in four strips
    for i in range(4):
        x = 1.85 + i * 0.47
        p.quad([(x, 1.85, D + 0.12), (x + 0.44, 1.85, D + 0.12), (x + 0.44, 2.42, D + 0.08), (x, 2.42, D + 0.08)], 'ffffff', CLOTH)
        p.quad([(x + 0.44, 1.85, D + 0.11), (x, 1.85, D + 0.11), (x, 2.42, D + 0.07), (x + 0.44, 2.42, D + 0.07)], '9a9a9a', CLOTH)
    ny.fascia(p, 0.3, G - 0.3, 3.05, 3.72)
    for x in (0.35, G - 0.32):
        lantern(p, x, 1.75, D + 0.3)
    return p


def convenience():
    """Bright glass front with a sign across its whole width."""
    p = Part()
    p.box(0, G, 3.62, G, 0, D, 'ffffff', WALL, skip='flrt')
    for x in (0, G - 0.1):
        p.box(x, x + 0.1, 0, 3.62, 0, D, 'd9dbda', PAINT, 0.01, 'fbt')
    p.box(0.1, G - 0.1, 0, 0.12, 0, D - 0.04, '8b8f90', PAINT, skip='flrb')
    p.pane(0.1, G - 0.1, 0.12, 2.75, 0.05, SHOP, (0.03, 0.03, 0.97, 0.69))
    for x in (1.35, 2.0, 2.65):
        p.box(x - 0.025, x + 0.025, 0.12, 2.75, 0.03, 0.1, 'd9dbda', PAINT, skip='fbt')
    p.box(0.1, G - 0.1, 2.3, 2.35, 0.03, 0.1, 'd9dbda', PAINT, skip='flr')
    p.box(0, G, 2.75, 3.62, 0.02, D + 0.22, 'f4f4ef', LAMP, 0.02, 'f')
    p.pane(0.5, G - 0.5, 2.86, 3.5, D + 0.226, SIGN)
    p.pane(0, G, 2.77, 2.85, D + 0.227, CLOTH)
    for i, colour in enumerate(('f1efe8', 'd6362a', 'f0c53a')):
        p.pane(0.25 + i * 0.36, 0.53 + i * 0.36, 1.5, 1.95, 0.056, PAINT, colour=colour)
    return p


def lobby():
    p = Part()
    a, b, h = 1.2, 3.0, 2.6
    p.wall(G, G, [(a, b, 0, h)], D, 0.0, '8c8379', WALL)
    p.box(a - 0.25, b + 0.25, 0, 0.12, 0, D + 0.7, 'a9a59b', STONE, 0.015, 'fb')
    p.pane(a, b, 0.12, h, 0.03, SHOP, (0.3, 0.03, 0.75, 0.65))
    for x in (a, (a + b) / 2 - 0.03, b - 0.06):
        p.box(x, x + 0.06, 0.12, h, 0.02, 0.1, BRONZE, skip='fbt')
    p.box(a - 0.45, b + 0.45, h + 0.1, h + 0.26, D, D + 1.0, 'c9c6bd', STONE, 0.015, 'f')
    p.box(a, b, h + 0.085, h + 0.1, D + 0.2, D + 0.8, 'fff1d6', LAMP, skip='nflrt')
    for j in range(4):
        for i in range(3):
            p.box(0.3 + i * 0.25, 0.53 + i * 0.25, 1.0 + j * 0.17, 1.15 + j * 0.17, D, D + 0.03, ALU, PAINT, 0.008, 'f')
    return p


def panel_tank():
    """Square roof tank of ribbed panels on a steel frame."""
    p = Part()
    for x in (-0.9, 0.9):
        for z in (-0.7, 0.7):
            p.box(x - 0.05, x + 0.05, 0, 0.9, z - 0.05, z + 0.05, '7c8486')
    p.box(-1.05, 1.05, 0.85, 0.95, -0.85, 0.85, '7c8486')
    p.box(-1.0, 1.0, 0.95, 2.35, -0.8, 0.8, 'dcd9c8', PAINT, 0.03)
    for x in (-0.34, 0.33):
        p.box(x - 0.02, x + 0.02, 0.98, 2.32, -0.83, 0.83, 'bdb9a6')
    p.box(-1.03, 1.03, 1.62, 1.68, -0.83, 0.83, 'bdb9a6')
    p.lathe(0.5, 0.3, [(0.25, 2.35), (0.25, 2.45), (0, 2.48)], 'c9c5b3', PAINT, 10)
    p.rod((1.15, 0, 0), (1.15, 2.2, 0), 0.05, '9aa0a2', sides=6)
    return p


def billboard():
    p = Part()
    for x in (-1.9, 0, 1.9):
        p.rod((x, 0, 0), (x, 3.6, 0), 0.06, '6d7376', sides=5)
        p.rod((x, 0, -1.3), (x, 2.7, 0), 0.045, '6d7376', sides=4)
    for y in (0.9, 2.2, 3.5):
        p.rod((-2.2, y, 0), (2.2, y, 0), 0.04, '6d7376', sides=4)
    p.box(-2.3, 2.3, 1.2, 3.7, 0.05, 0.2, 'e9e9e4', PAINT, 0.02)
    p.pane(-2.15, 2.15, 1.75, 3.15, 0.206, SIGN)
    return p


def vending_machine():
    p = Part()
    p.box(-0.5, 0.5, 0.04, 1.83, -0.36, 0.3, 'ffffff', CLOTH, 0.02)
    p.box(-0.47, 0.47, 0, 0.06, -0.33, 0.27, '1f2224')
    p.pane(-0.43, 0.43, 0.88, 1.72, 0.303, LAMP, colour='dfe9ee')
    colours = ['c8372d', '2d6fb0', '3f8f4d', 'e0a92e', '6a4b8a', 'e6e6e0']
    for r in range(3):
        for i in range(8):
            x, y = -0.38 + i * 0.1, 0.96 + r * 0.26
            p.box(x, x + 0.06, y, y + 0.17, 0.303, 0.33, colours[(i * 5 + r * 2) % 6], PAINT, skip='fb')
    p.box(-0.3, 0.3, 0.22, 0.42, 0.29, 0.306, '15181a', PAINT, skip='f')
    p.box(0.28, 0.42, 0.55, 0.82, 0.29, 0.31, '9ca2a5', PAINT, skip='f')
    return p


def cone():
    p = Part()
    p.box(-0.19, 0.19, 0, 0.04, -0.19, 0.19, 'd1481c')
    p.lathe(0, 0, [(0.13, 0.04), (0.1, 0.24)], 'd1481c', PAINT, 10)
    p.lathe(0, 0, [(0.1, 0.24), (0.072, 0.42)], 'f1f1ec', PAINT, 10)
    p.lathe(0, 0, [(0.072, 0.42), (0.03, 0.7), (0, 0.7)], 'd1481c', PAINT, 10)
    return p


def bicycle(p, x, z=0.0, colour='2f4d78'):
    for dz in (-0.52, 0.52):
        for k in range(12):
            a, b = k / 12 * math.tau, (k + 1) / 12 * math.tau
            p.rod((x, 0.33 + math.sin(a) * 0.31, z + dz + math.cos(a) * 0.31), (x, 0.33 + math.sin(b) * 0.31, z + dz + math.cos(b) * 0.31), 0.018, '1b1c1d', sides=3)
        for k in range(4):
            a = k / 4 * math.pi
            p.rod((x, 0.33 - math.sin(a) * 0.3, z + dz - math.cos(a) * 0.3), (x, 0.33 + math.sin(a) * 0.3, z + dz + math.cos(a) * 0.3), 0.004, 'a8adaf', sides=3)
    for a, b in (((0.33, -0.52), (0.3, -0.05)), ((0.3, -0.05), (0.78, -0.18)), ((0.3, -0.05), (0.72, 0.36)), ((0.33, -0.52), (0.7, -0.16)), ((0.33, 0.52), (0.92, 0.36))):
        p.rod((x, a[0], z + a[1]), (x, b[0], z + b[1]), 0.017, colour, sides=5)
    p.box(x - 0.07, x + 0.07, 0.78, 0.84, z - 0.3, z - 0.08, '1b1c1d', PAINT, 0.01)
    p.rod((x - 0.25, 0.96, z + 0.3), (x + 0.25, 0.96, z + 0.3), 0.014, 'a8adaf', sides=4)
    p.box(x - 0.16, x + 0.16, 0.66, 0.88, z + 0.44, z + 0.7, '8c9194', PAINT, skip='')


def bicycles():
    p = Part()
    for i, colour in enumerate(('2f4d78', 'b9bdbf', '7c2b2b', '3c5a44')):
        bicycle(p, -0.9 + i * 0.6, 0.05 * (i % 2), colour)
    return p


def post_box():
    p = Part()
    c = 'c2261f'
    p.box(-0.06, 0.06, 0, 0.7, -0.06, 0.06, '5b6063')
    p.box(-0.29, 0.29, 0.65, 1.3, -0.2, 0.2, c, PAINT, 0.025)
    for x in (-0.14, 0.14):
        p.box(x - 0.11, x + 0.11, 1.08, 1.14, 0.19, 0.206, '1a1b1c', PAINT, skip='f')
    p.box(-0.12, 0.12, 0.78, 0.96, 0.2, 0.206, 'f1efe6', PAINT, skip='f')
    return p


def board():
    """Folding sign on the pavement."""
    p = Part()
    for s in (1, -1):
        pts = [(-0.3, 0.02, 0.24 * s), (0.3, 0.02, 0.24 * s), (0.3, 0.95, 0.02 * s), (-0.3, 0.95, 0.02 * s)]
        back = [(x, y, z - 0.015 * s) for x, y, z in pts]
        p.quad(pts if s > 0 else pts[::-1], '20342b', PAINT)
        p.quad(back[::-1] if s > 0 else back, '5b412c', PAINT)
        for i in range(4):
            y = 0.25 + i * 0.16
            z = (0.24 - 0.22 * (y - 0.02) / 0.93) * s + 0.004 * s
            w = 0.2 - 0.03 * (i % 2)
            q = [(-w, y, z), (w, y, z), (w, y + 0.05, z - 0.012 * s), (-w, y + 0.05, z - 0.012 * s)]
            p.quad(q if s > 0 else q[::-1], 'e9e6da', PAINT)
    return p


def pots():
    p = Part()
    for i, (x, z, s) in enumerate(((-0.45, 0, 1.0), (-0.05, 0.08, 0.8), (0.32, -0.03, 1.15))):
        p.lathe(x, z, [(0.11 * s, 0), (0.16 * s, 0.26 * s), (0.18 * s, 0.26 * s), (0.18 * s, 0.3 * s), (0.14 * s, 0.3 * s), (0, 0.28 * s)], ['9a5a3c', '5c6468', '7d8a80'][i], PAINT, 9)
        for k in range(5):
            a = k * 1.3 + i
            r = 0.1 * s
            p.lathe(x + math.cos(a) * r, z + math.sin(a) * r, [(0, 0.28 * s), (0.13 * s, 0.42 * s), (0.1 * s, 0.6 * s), (0, 0.75 * s)], ['3f6a35', '557d3c', '38582d'][k % 3], PAINT, 6)
    return p


def barrier():
    p = Part()
    for x in (-0.9, 0.9):
        p.rod((x, 0, 0), (x, 0.8, 0), 0.04, 'e9ebea', sides=8)
    for y in (0.45, 0.78):
        p.rod((-0.9, y, 0), (0.9, y, 0), 0.03, 'e9ebea', sides=6)
    return p


KIT = {**{k: ny.KIT[k] for k in ('glass', 'plant', 'hut', 'utility', 'sign', 'manhole', 'shelter', 'bench')},
       'win0': small_window(), 'win1': office(), 'win2': flat(True), 'win2b': flat(False), 'quoin': corner(), 'cornice': roof_edge(), 'parapet': roof_edge(), 'belt': ledge(),
       'escape': stairs(), 'ac': cooler_on_wall(),
       'shop0': restaurant(), 'shop1': convenience(), 'shop2': ny.shop().mirrored(G), 'shop3': restaurant().mirrored(G), 'shutter': ny.shutter(), 'garage': ny.shutter(False),
       'entry': lobby(), 'gwin': ny.KIT['gwin'], 'tank': panel_tank(), 'billboard': billboard(),
       'vending': vending_machine(), 'cone': cone(), 'rack': bicycles(), 'mailbox': post_box(), 'board': board(), 'planter': pots(), 'barrier': barrier()}
STANDING = {'shop0', 'shop1', 'shop2', 'shop3', 'shutter', 'garage', 'entry', 'gwin', 'tank', 'billboard', 'plant', 'hut', 'vending', 'cone', 'rack', 'mailbox', 'board', 'planter', 'barrier', 'utility', 'sign', 'shelter', 'bench'}
