"""Gates, doors, windows, railings and roof things, after the owner's video of Sector 7B. See docs/REFERENCES.md for sizes."""
import math

from shapes import *  # noqa: F403

KIT, ONGROUND = {}, set()


def part(name, ground=False):
    def deco(f):
        KIT[name] = f
        if ground:
            ONGROUND.add(name)
        return f
    return deco


# ---- gates: frame 2.6 x 2.35 m, two leaves of pressed sheet
GW, GH = 2.6, 2.35


def leaf_frame(p, x0, x1, y0, y1, z, t=0.05, look=gate):
    for a, b, c, d in ((x0, x1, y0, y0 + t), (x0, x1, y1 - t, y1), (x0, x0 + t, y0 + t, y1 - t), (x1 - t, x1, y0 + t, y1 - t)):
        p.box(a, b, c, d, z, z + 0.03, look, "f")


def gate_base(p, w=GW, h=GH):
    p.pane(-w / 2, w / 2, 0.06, h, 0.02, gate)
    p.pane(-w / 2, w / 2, 0, 0.06, 0.0, dark)
    for s in (-1, 1):
        p.box(*sorted((s * w / 2, s * (w / 2 + 0.07))), 0, h + 0.06, -0.02, 0.09, gate, "bf")
    p.box(-w / 2, w / 2, h, h + 0.06, -0.02, 0.09, gate, "f")
    for s in (-1, 1):
        a, b = sorted((s * 0.012, s * (w / 2 - 0.01)))
        leaf_frame(p, a, b, 0.07, h - 0.02, 0.02)
    # bolt, its loop and two pulls
    p.rod((-0.16, 1.12, 0.075), (0.16, 1.12, 0.075), 0.011, iron)
    for s in (-1, 1):
        p.box(s * 0.12 - 0.02, s * 0.12 + 0.02, 1.08, 1.16, 0.05, 0.085, iron, "f")
        p.ring(s * 0.25, 1.05, 0.07, 0.045, 0.007, iron, 8)


def boss(p, x, y, r, z=0.05, look=gate, n=10):
    """A pressed round knob"""
    if LITE[0]:
        return
    ring = lambda q, h: [(x + math.cos(k / n * math.tau) * q, y + math.sin(k / n * math.tau) * q, h) for k in range(n)]
    a, b = ring(r, z - 0.03), ring(r * 0.62, z + 0.012)
    for k in range(n):
        m = (k + 1) % n
        p.quad([a[k], a[m], b[m], b[k]], look)
    p.quad(b, look)


def bump(p, x0, x1, y0, y1, d=0.028, b=0.035, z=0.02, look=gate):
    """A pressed panel with sloping rim"""
    if LITE[0]:
        return
    o = [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
    i = [(x0 + b, y0 + b, z + d), (x1 - b, y0 + b, z + d), (x1 - b, y1 - b, z + d), (x0 + b, y1 - b, z + d)]
    p.quad(i, look)
    for k in range(4):
        m = (k + 1) % 4
        p.quad([o[k], o[m], i[m], i[k]], look)


def diamond(p, x, y, w, h, d=0.03, z=0.02, look=gate):
    if LITE[0]:
        return
    c = (x, y, z + d)
    q = [(x + w / 2, y, z), (x, y + h / 2, z), (x - w / 2, y, z), (x, y - h / 2, z)]
    for k in range(4):
        p.quad([q[k], q[(k + 1) % 4], c], look)


@part("gate_a", True)
def gate_a():
    """Three raised panels on each leaf with a diamond in the middle one, and the wicket door"""
    p = Part()
    gate_base(p)
    for s in (-1, 1):
        for y0, y1 in ((0.18, 0.72), (0.78, 1.55), (1.61, 2.24)):
            a, b = sorted((s * 0.1, s * 1.2))
            bump(p, a, b, y0, y1)
        diamond(p, s * 0.65, 1.165, 0.62, 0.52, 0.03, 0.048)
    leaf_frame(p, 0.3, 1.02, 0.1, 1.95, 0.05, 0.035)
    return p


@part("gate_b", True)
def gate_b():
    """Rays from a round knob, as on the red gate at 416 s"""
    p = Part()
    gate_base(p)
    cx, cy = 0, 1.2
    p.ring(cx, cy, 0.06, 0.26, 0.018, gate, 18, sides=5)
    boss(p, cx, cy, 0.13, 0.06, n=12)
    for k in range(20):
        t = (k + 0.5) / 20 * math.tau
        c, s = math.cos(t), math.sin(t)
        far = min(1.2 / max(abs(c), 1e-6), (1.02 if s > 0 else 1.08) / max(abs(s), 1e-6))
        p.rod((c * 0.28, cy + s * 0.28, 0.035), (c * far, cy + s * far, 0.035), 0.017, gate, 4)
    return p


@part("gate_c", True)
def gate_c():
    """Upright ribs with a belt of rounds"""
    p = Part()
    gate_base(p)
    for s in (-1, 1):
        for k in range(9):
            x = s * (0.12 + k * 0.132)
            p.box(x - 0.018, x + 0.018, 0.14, 0.92, 0.02, 0.05, gate, "fbt")
            p.box(x - 0.018, x + 0.018, 1.42, 2.26, 0.02, 0.05, gate, "fbt")
        for y in (0.95, 1.38):
            a, b = sorted((s * 0.07, s * 1.24))
            p.box(a, b, y - 0.02, y + 0.02, 0.02, 0.06, gate, "f")
        for k in range(3):
            boss(p, s * (0.28 + k * 0.37), 1.165, 0.13)
    return p


@part("gate_d", True)
def gate_d():
    """Long narrow pressed panels and bent white bars, as on the blue house at 377 s"""
    p = Part()
    gate_base(p)
    white = Look("e6e2d8")
    for s in (-1, 1):
        for k in range(4):
            x = s * (0.2 + k * 0.29)
            bump(p, x - 0.115, x + 0.115, 0.18, 2.2, 0.022, 0.03)
            pts = [(x + 0.045 * math.sin(j / 10 * math.tau), 0.45 + j * 0.15, 0.052) for j in range(11)]
            p.path(pts, 0.009, white, 3)
    return p


@part("gate_e", True)
def gate_e():
    """Leaning ribs meeting as arrows, brown and ochre gates"""
    p = Part()
    gate_base(p)
    for s in (-1, 1):
        for k in range(12):
            y = 0.2 + k * 0.17
            y1 = min(2.28, y + 0.42)
            t = (y1 - y) / 0.42
            p.rod((s * 0.08, y, 0.03), (s * (0.08 + 0.56 * t), y1, 0.03), 0.016, gate, 4)
            if y + 0.0 < 2.2:
                p.rod((s * 1.22, y, 0.03), (s * (1.22 - 0.56 * t), y1, 0.03), 0.016, gate, 4)
        diamond(p, s * 0.65, 1.2, 0.3, 0.42, 0.05)
    return p


# ---- doors 1.0 x 2.1
def door_base(p, w=1.0, h=2.1):
    for s in (-1, 1):
        p.box(*sorted((s * w / 2, s * (w / 2 + 0.06))), 0, h + 0.06, -0.03, 0.05, gate, "bf")
    p.box(-w / 2, w / 2, h, h + 0.06, -0.03, 0.05, gate, "f")
    p.pane(-w / 2, w / 2, 0, h, -0.01, gate)


@part("door_a", True)
def door_a():
    p = Part()
    door_base(p)
    for s in (-1, 1):
        for y0, y1 in ((0.1, 0.62), (0.7, 1.3), (1.38, 2.0)):
            a, b = sorted((s * 0.03, s * 0.46))
            bump(p, a, b, y0, y1, 0.022, 0.03, -0.01)
    p.box(-0.07, 0.07, 1.02, 1.06, 0.0, 0.03, iron, "f")
    return p


@part("door_b", True)
def door_b():
    """Iron lattice with sheet behind"""
    p = Part()
    door_base(p)
    for k in range(6):
        x = -0.42 + k * 0.168
        p.rod((x, 0.05, 0.02), (x, 2.05, 0.02), 0.011, gate, 4)
    for k in range(9):
        y = 0.2 + k * 0.22
        p.rod((-0.48, y, 0.03), (0.48, y, 0.03), 0.009, gate, 4)
    p.box(-0.48, 0.48, 0.9, 1.12, 0.0, 0.035, gate, "f")
    return p


# ---- grille over the gate, 2.6 x 0.55
@part("vent_a")
def vent_a():
    p = Part()
    p.pane(-1.3, 1.3, 0, 0.55, -0.1, dark)
    for k in range(9):
        x = -1.24 + k * 0.31
        p.rod((x, 0, 0.0), (x, 0.55, 0.0), 0.008, bar, 4)
    for k in range(8):
        p.ring(-1.085 + k * 0.31, 0.275, 0.004, 0.075, 0.009, bar, 8, sides=3)
    p.box(-1.3, 1.3, 0.0, 0.03, -0.02, 0.02, bar, "f")
    p.box(-1.3, 1.3, 0.52, 0.55, -0.02, 0.02, bar, "f")
    return p


@part("vent_b")
def vent_b():
    p = Part()
    p.pane(-1.3, 1.3, 0, 0.55, -0.1, dark)
    for k in range(13):
        x = -1.2 + k * 0.2
        p.path([(x - 0.1, 0, 0), (x + 0.1, 0.55, 0)], 0.008, bar, 4)
        p.path([(x + 0.1, 0, 0.012), (x - 0.1, 0.55, 0.012)], 0.008, bar, 4)
    p.box(-1.3, 1.3, 0.0, 0.03, -0.02, 0.02, bar, "f")
    p.box(-1.3, 1.3, 0.52, 0.55, -0.02, 0.02, bar, "f")
    return p


# ---- windows 1.3 x 1.2 set 12 cm into the wall
WW, WH = 1.3, 1.2


def window_base(p, w=WW, h=WH, leaves=2, frame=trim, back=-0.1):
    p.pane(-w / 2, w / 2, 0, h, back, glass)
    t = 0.045
    for a, b, c, d in ((-w / 2, w / 2, 0, t), (-w / 2, w / 2, h - t, h), (-w / 2, -w / 2 + t, t, h - t), (w / 2 - t, w / 2, t, h - t)):
        p.box(a, b, c, d, back, back + 0.04, frame, "f")
    for k in range(1, leaves):
        x = -w / 2 + w * k / leaves
        p.box(x - 0.03, x + 0.03, t, h - t, back, back + 0.035, frame, "f")


def bars(p, w=WW, h=WH, n=9, z=0.02):
    for y in (0.0, h / 2, h):
        p.box(-w / 2 - 0.03, w / 2 + 0.03, y - 0.012, y + 0.012, z - 0.006, z + 0.006, bar, "f")
    for k in range(n):
        x = -w / 2 + w * (k + 0.5) / n
        p.rod((x, 0, z), (x, h, z), 0.008, bar, 3)


@part("window_a")
def window_a():
    p = Part()
    window_base(p)
    bars(p)
    p.box(-WW / 2 - 0.1, WW / 2 + 0.1, -0.08, 0, -0.1, 0.09, trim, "f")
    p.box(-WW / 2 - 0.18, WW / 2 + 0.18, WH + 0.06, WH + 0.13, -0.02, 0.42, cement, "f")
    return p


@part("window_b")
def window_b():
    """Raised plaster band around, bars bent into rounds"""
    p = Part()
    window_base(p, leaves=3)
    bars(p, n=7)
    for k in range(3):
        p.ring(-0.43 + k * 0.43, 0.6, 0.03, 0.15, 0.008, bar, 10, sides=3)
    b = 0.11
    for a, c, d, e in ((-WW / 2 - b, WW / 2 + b, -b, 0), (-WW / 2 - b, WW / 2 + b, WH, WH + b), (-WW / 2 - b, -WW / 2, 0, WH), (WW / 2, WW / 2 + b, 0, WH)):
        p.box(a, c, d, e, -0.1, 0.035, trim, "f")
    return p


@part("window_c")
def window_c():
    """Cage standing out, as over many upper windows"""
    p = Part()
    window_base(p)
    z = 0.32
    for y in (0.02, 0.6, 1.18):
        p.path([(-0.68, y, 0), (-0.68, y, z), (0.68, y, z), (0.68, y, 0)], 0.01, bar, 4)
    for k in range(10):
        x = -0.68 + k * 0.151
        p.rod((x, 0.02, z), (x, 1.18, z), 0.007, bar, 4)
        if k % 2 == 0:
            p.path([(x, 0.6, z + 0.004), (x + 0.0755, 0.75, z + 0.004), (x + 0.151, 0.6, z + 0.004)] if k < 9 else [(x, 0.6, z), (x, 0.7, z)], 0.006, bar, 4)
    p.box(-0.72, 0.72, -0.06, 0.0, -0.1, 0.36, cement, "f")
    return p


@part("window_d")
def window_d():
    """Round arch above"""
    p = Part()
    window_base(p, h=0.9)
    n, r = 10, WW / 2
    pt = lambda k, q, z: (math.cos(math.pi * k / n) * q, 0.9 + math.sin(math.pi * k / n) * q * 0.62, z)
    p.quad([pt(k, r, -0.1) for k in range(n + 1)], glass)
    for k in range(n):
        p.quad([pt(k, r, 0.03), pt(k, r + 0.12, 0.03), pt(k + 1, r + 0.12, 0.03), pt(k + 1, r, 0.03)], trim)
        p.quad([pt(k, r + 0.12, 0.03), pt(k, r + 0.12, -0.02), pt(k + 1, r + 0.12, -0.02), pt(k + 1, r + 0.12, 0.03)], trim)
        p.quad([pt(k, r, -0.1), pt(k, r, 0.03), pt(k + 1, r, 0.03), pt(k + 1, r, -0.1)], trim)
        if k % 2:
            p.rod((0, 0.9, 0.0), pt(k, r, 0.0), 0.007, bar, 4)
    for s in (-1, 1):
        p.box(*sorted((s * r, s * (r + 0.12))), -0.04, 0.9, -0.1, 0.03, trim, "fb")
    p.box(-r - 0.16, r + 0.16, -0.1, 0, -0.1, 0.1, trim, "f")
    bars(p, h=0.9, n=9, z=0.0)
    return p


@part("window_hole")
def window_hole():
    """Not finished yet: rough lintel, a dim room behind, a few bars and half a board"""
    p = Part()
    p.pane(-WW / 2, WW / 2, 0, WH, -0.16, Look("3a342c", PLASTER))
    p.box(-WW / 2 - 0.15, WW / 2 + 0.15, WH, WH + 0.16, -0.05, 0.015, raw, "f")
    for k in range(6):
        x = -WW / 2 + WW * (k + 0.5) / 6
        p.rod((x, 0, -0.07), (x, WH, -0.07), 0.009, Look("5a4638"), 3)
    for y in (0.4, 0.8):
        p.box(-WW / 2, WW / 2, y - 0.012, y + 0.012, -0.076, -0.062, Look("5a4638"), "f")
    p.box(-WW / 2, -WW / 2 + 0.5, 0, WH, -0.15, -0.13, Look("8a7356", PLAIN), "f")
    return p


# ---- railings, one metre each, 0.95 high
@part("rail_a")
def rail_a():
    p = Part()
    p.box(-0.5, 0.5, 0.9, 0.95, -0.03, 0.03, bar, "")
    p.box(-0.5, 0.5, 0.06, 0.09, -0.02, 0.02, bar, "")
    for k in range(8):
        x = -0.4375 + k * 0.125
        p.rod((x, 0.09, 0), (x, 0.9, 0), 0.009, bar, 4)
        if k % 2 == 0:
            p.ring(x + 0.0625, 0.5, 0, 0.06, 0.007, bar, 8)
    return p


@part("rail_b")
def rail_b():
    """Plaster balusters, white with maroon"""
    p = Part()
    p.box(-0.5, 0.5, 0.82, 0.95, -0.09, 0.09, trim, "")
    p.box(-0.5, 0.5, 0.0, 0.12, -0.08, 0.08, wall, "b")
    prof = [(0.05, 0.12), (0.06, 0.2), (0.03, 0.28), (0.065, 0.45), (0.035, 0.66), (0.055, 0.74), (0.05, 0.82)]
    for k in range(5):
        p.lathe(-0.4 + k * 0.2, 0, prof, wall, 6)
    if LITE[0]:
        p.pane(-0.5, 0.5, 0.12, 0.82, 0, wall)
    return p


@part("rail_c")
def rail_c():
    """Wall of pierced blocks (jaali)"""
    p = Part()
    p.box(-0.5, 0.5, 0.85, 0.95, -0.08, 0.08, trim, "")
    p.box(-0.5, 0.5, 0.0, 0.1, -0.06, 0.06, wall, "b")
    for i in range(4):
        for j in range(3):
            x, y = -0.375 + i * 0.25, 0.225 + j * 0.25
            for a, b, c, d in ((-0.125, 0.125, -0.125, -0.09), (-0.125, 0.125, 0.09, 0.125), (-0.125, -0.09, -0.09, 0.09), (0.09, 0.125, -0.09, 0.09)):
                p.box(x + a, x + b, y + c, y + d, -0.05, 0.05, wall, "")
            p.rod((x - 0.09, y - 0.09, 0), (x + 0.09, y + 0.09, 0), 0.02, wall, 3)
            p.rod((x - 0.09, y + 0.09, 0), (x + 0.09, y - 0.09, 0), 0.02, wall, 3)
    if LITE[0]:
        p.pane(-0.5, 0.5, 0.1, 0.85, 0, wall)
    return p


@part("rail_d")
def rail_d():
    """Bellied balcony: upright ribs that swing out, as on the houses with round corners"""
    p = Part()
    prof = [(0.0, 0.0), (0.1, 0.16), (0.14, 0.38), (0.12, 0.6), (0.02, 0.86)]
    for (z0, y0), (z1, y1) in zip(prof, prof[1:]):
        p.quad([(-0.5, y0, z0 - 0.03), (0.5, y0, z0 - 0.03), (0.5, y1, z1 - 0.03), (-0.5, y1, z1 - 0.03)], wall)
    p.box(-0.5, 0.5, 0.86, 0.95, -0.12, 0.07, trim, "")
    if not LITE[0]:
        for k in range(6):
            x = -0.4167 + k * 0.1667
            for (z0, y0), (z1, y1) in zip(prof, prof[1:]):
                p.quad([(x - 0.035, y0, z0 + 0.02), (x + 0.035, y0, z0 + 0.02), (x + 0.035, y1, z1 + 0.02), (x - 0.035, y1, z1 + 0.02)], trim)
                for s, q in ((-1, -0.035), (1, 0.035)):
                    f = [(x + q, y0, z0 - 0.03), (x + q, y0, z0 + 0.02), (x + q, y1, z1 + 0.02), (x + q, y1, z1 - 0.03)]
                    p.quad(f if s < 0 else f[::-1], trim)
    p.pane(-0.5, 0.5, 0.0, 0.86, -0.08, wall)
    return p


# ---- things on walls
@part("bracket")
def bracket():
    p = Part()
    q = [(0, 0), (0.14, 0.0), (0.85, 0.34), (0.85, 0.46), (0, 0.46)]
    for x, flip in ((-0.09, True), (0.09, False)):
        f = [(x, y, z) for z, y in q]
        p.quad(f if flip else f[::-1], raw)
    for (z0, y0), (z1, y1) in zip(q, q[1:]):
        p.quad([(-0.09, y0, z0), (-0.09, y1, z1), (0.09, y1, z1), (0.09, y0, z0)][::-1], raw)
    return p


@part("aircon")
def aircon():
    p = Part()
    body = Look("d8d6cc", PLAIN)
    p.box(-0.4, 0.4, 0, 0.56, 0.08, 0.36, body, "", 0.02)
    p.pane(-0.3, 0.12, 0.07, 0.49, 0.362, Look("4a4c4e"))
    for r in (0.07, 0.13, 0.19):
        p.ring(-0.09, 0.28, 0.37, r, 0.005, body, 12)
    for s in (-1, 1):
        p.box(s * 0.3 - 0.02, s * 0.3 + 0.02, -0.05, 0.0, 0, 0.38, iron, "")
    return p


@part("meter")
def meter():
    p = Part()
    p.box(-0.1, 0.1, 0, 0.27, 0, 0.1, Look("c9c7bd"), "f", 0.01)
    p.pane(-0.06, 0.06, 0.13, 0.23, 0.102, dark)
    p.rod((0, 0.27, 0.05), (0, 1.5, 0.03), 0.012, black, 4)
    p.path([(0.03, 0, 0.04), (0.05, -0.2, 0.03), (0.02, -0.7, 0.03)], 0.012, black, 4)
    return p


@part("pipe")
def pipe():
    """Outside drain, one floor high"""
    p = Part()
    g = Look("8d9292", PLAIN)
    p.rod((0, 0, 0.08), (0, 3.15, 0.08), 0.05, g, 7, keep=True)
    for y in (0.35, 1.9, 3.0):
        p.rod((0, y, 0.08), (0, y + 0.09, 0.08), 0.062, g, 7, caps=True)
        p.box(-0.09, 0.09, y + 0.03, y + 0.06, 0, 0.05, iron, "f")
    return p


# ---- on the roof
@part("tank_blue", True)
def tank_blue():
    p = Part()
    c = Look("1f6fb5")
    prof = [(0.52, 0), (0.55, 0.05)]
    for k in range(4):
        y = 0.1 + k * 0.28
        prof += [(0.55, y), (0.578, y + 0.07), (0.55, y + 0.14)]
    prof += [(0.55, 1.2), (0.42, 1.36), (0.2, 1.43), (0.2, 1.5), (0.0, 1.52)]
    p.lathe(0, 0, prof if not LITE[0] else [(0.56, 0), (0.56, 1.2), (0.2, 1.45), (0, 1.5)], c, 12)
    p.rod((0.5, 0.12, 0.2), (0.75, 0.12, 0.3), 0.02, Look("c8c8c0"), 5)
    return p


@part("tank_cement", True)
def tank_cement():
    p = Part()
    for x in (-0.8, 0.8):
        p.box(x - 0.12, x + 0.12, 0, 0.7, -0.6, 0.6, raw, "b")
    p.box(-1.05, 1.05, 0.7, 1.9, -0.75, 0.75, raw, "", 0.02)
    p.box(-0.3, 0.3, 1.9, 1.96, -0.3, 0.3, cement, "b")
    p.rod((1.05, 0.85, 0.3), (1.25, 0.85, 0.3), 0.02, iron)
    p.rod((1.25, 0.9, 0.3), (1.25, -0.0, 0.3), 0.02, iron)
    return p


@part("solar", True)
def solar():
    """Two panels on a tilted frame"""
    p = Part()
    cell, rim = Look("142444", PAINT), Look("b9bdc0", PLAIN)
    a = math.radians(24)
    c, s = math.cos(a), math.sin(a)
    at = lambda x, v, h=0.0: (x, 0.35 + (1.0 - v) * s + h * c, (v - 0.5) * 2 * c * 0.5 + 0.0 + h * s)
    for x0 in (-1.08, 0.04):
        x1 = x0 + 1.04
        p.quad([at(x0, 2, 0.03), at(x1, 2, 0.03), at(x1, 0, 0.03), at(x0, 0, 0.03)], cell)
        p.quad([at(x0, 0, 0.0), at(x1, 0, 0.0), at(x1, 2, 0.0), at(x0, 2, 0.0)], rim)
        if not LITE[0]:
            for k in range(7):
                x = x0 + 1.04 * k / 6
                p.quad([at(x - 0.008, 2, 0.034), at(x + 0.008, 2, 0.034), at(x + 0.008, 0, 0.034), at(x - 0.008, 0, 0.034)], rim)
            for k in range(11):
                v = k / 5
                p.quad([at(x0, v + 0.008, 0.034), at(x1, v + 0.008, 0.034), at(x1, v - 0.008, 0.034), at(x0, v - 0.008, 0.034)], rim)
    for x in (-0.95, 0.95):
        for v in (0.15, 1.85):
            t = at(x, v)
            p.rod((t[0], 0, t[2]), t, 0.022, iron, 4)
        p.rod(at(x, 0), at(x, 2), 0.022, iron, 4)
    return p


@part("rods", True)
def rods():
    """Column stub of an unfinished floor with its steel standing out"""
    p = Part()
    p.box(-0.13, 0.13, 0, 0.55, -0.13, 0.13, raw, "b")
    rust = Look("6b4a35")
    for i, (x, z) in enumerate(((-0.08, -0.08), (0.08, -0.08), (0.08, 0.08), (-0.08, 0.08))):
        lean = 0.12 * math.sin(i * 2.1)
        p.path([(x, 0.5, z), (x + lean * 0.3, 1.1, z), (x + lean, 1.55 + 0.1 * i, z + lean * 0.5)], 0.009, rust, 4)
    return p


@part("washing", True)
def washing():
    p = Part()
    for x in (-1.6, 1.6):
        p.rod((x, 0, 0), (x, 1.75, 0), 0.02, iron, 5)
    y = lambda x: 1.7 - 0.1 * (1 - (x / 1.6) ** 2)
    p.path([(x, y(x), 0) for x in (-1.6, -0.8, 0, 0.8, 1.6)], 0.004, black, 3)
    for x, w, h, c in ((-1.25, 0.5, 0.95, "d8d4c8"), (-0.62, 0.55, 0.8, "3f6fa3"), (0.05, 0.6, 1.0, "c4574f"), (0.62, 0.4, 0.62, "e4c65a"), (1.15, 0.5, 0.9, "5f8f73")):
        n = 4
        for k in range(n):
            a, b = x - w / 2 + w * k / n, x - w / 2 + w * (k + 1) / n
            za, zb = 0.05 * math.sin(a * 9), 0.05 * math.sin(b * 9)
            q = [(a, y(a) - h, za * 2), (b, y(b) - h, zb * 2), (b, y(b), 0.0), (a, y(a), 0.0)]
            p.quad(q, Look(c, PLASTER))
            p.quad([(u, v, t - 0.01) for u, v, t in q[::-1]], Look(c, PLASTER))
    return p


@part("dish", True)
def dish():
    p = Part()
    w = Look("cfcfc8")
    p.rod((0, 0, 0), (0, 0.8, 0), 0.025, iron, 5)
    n = 14
    for q0, q1 in ((0, 0.25), (0.25, 0.48)):
        for k in range(n):
            a, b = k / n * math.tau, (k + 1) / n * math.tau
            f = lambda t, q: (math.cos(t) * q, 1.0 + math.sin(t) * q * 0.85 - 0.1 * q, 0.1 + q * q * 0.5 + math.sin(t) * q * 0.45 * -1)
            pts = [f(a, q0), f(a, q1), f(b, q1), f(b, q0)] if q0 else [f(a, 0), f(a, q1), f(b, q1)]
            p.quad(pts, w)
            p.quad(pts[::-1], w)
    return p
