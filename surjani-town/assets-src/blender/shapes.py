"""Shared shapes of the Surjani kit. Axes: x to the right along the wall, y up, z out of the wall. Metres."""
import math

# Layers of the texture array and the metres one repeat covers; the same list as src/world/layers.ts
PLAIN, PLASTER, BLOCK, GROOVE, STONE, TILE, CEMENT, SHUTTER, METAL, IRON, SAND, DUST, ASPHALT, GRASS, LITTER, SIGNS, GOODS, BARK, CLOUDS, MARBLE, PAVER, STRIP = range(22)
# Not pictures but ways to shine: window glass, lamps that burn at night, car paint
GLASS, GLOW, PAINT = 22, 23, 24
REPEAT = [2, 2, 1.6, 1, 1.2, 1.2, 2.7, 2, 1, 0.76, 2.5, 2.5, 4, 2, 3, 1, 1, 1, 1, 2, 1.2, 1.2, 2, 2, 2]
# Colour slots, filled by the house: wall, trim, gate, second metal
FIXED, WALL, TRIM, GATE, BAR = range(5)

LITE = [False]  # the light twin: no rods, nothing smaller than a hand


def srgb(h):
    if not isinstance(h, str):
        return h
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


class Look:
    def __init__(self, colour="ffffff", layer=PLAIN, slot=FIXED):
        self.colour, self.layer, self.slot = srgb(colour), layer, slot


gate = Look(layer=METAL, slot=GATE)
bar = Look(layer=PLAIN, slot=BAR)
trim = Look(layer=PLASTER, slot=TRIM)
wall = Look(layer=PLASTER, slot=WALL)
cement = Look("d9d2c4", CEMENT)
raw = Look("b9b2a4", CEMENT)
dark = Look("16181b")
glass = Look("2b3a42", GLASS)
iron = Look("6d7072", METAL)
black = Look("1d1d1f", METAL)


class Part:
    def __init__(self):
        self.verts, self.faces, self.looks, self.uvs = [], [], [], []

    def quad(self, pts, look, uv=None):
        n = len(self.verts)
        self.verts += [tuple(p) for p in pts]
        self.faces.append(tuple(range(n, n + len(pts))))
        self.looks.append(look)
        if uv is None:
            a, b, c = pts[0], pts[1], pts[2]
            u, v = [b[i] - a[i] for i in range(3)], [c[i] - a[i] for i in range(3)]
            nrm = [abs(u[1] * v[2] - u[2] * v[1]), abs(u[2] * v[0] - u[0] * v[2]), abs(u[0] * v[1] - u[1] * v[0])]
            k = nrm.index(max(nrm))
            r = REPEAT[look.layer]
            uv = [((p[2] if k == 0 else p[0]) / r, (p[2] if k == 1 else p[1]) / r) for p in pts]
        self.uvs.append(uv)

    def box(self, x0, x1, y0, y1, z0, z1, look, skip="", bevel=0.0):
        """skip: l r b t n(ear) f(ar)"""
        if LITE[0]:
            w, h, d = sorted((x1 - x0, y1 - y0, z1 - z0))
            if h < 0.07 or h * d < 0.04 or (w < 0.035 and h < 0.3):
                return
            bevel = 0
        if bevel:
            b = bevel
            i = [(x0 + b, y0 + b, z1), (x1 - b, y0 + b, z1), (x1 - b, y1 - b, z1), (x0 + b, y1 - b, z1)]
            o = [(x0, y0, z1 - b), (x1, y0, z1 - b), (x1, y1, z1 - b), (x0, y1, z1 - b)]
            self.quad(i, look)
            for k in range(4):
                m = (k + 1) % 4
                self.quad([o[k], o[m], i[m], i[k]], look)
            z1, skip = z1 - b, skip + "n"
        for name, q in (("n", [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]), ("f", [(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)]),
                        ("l", [(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)]), ("r", [(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)]),
                        ("t", [(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)]), ("b", [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)])):
            if name not in skip:
                self.quad(q, look)

    def pane(self, x0, x1, y0, y1, z, look, uv=None):
        self.quad([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], look, uv and [(uv[0], uv[1]), (uv[2], uv[1]), (uv[2], uv[3]), (uv[0], uv[3])])

    def rod(self, a, b, r, look=bar, sides=5, r2=None, caps=False, keep=False):
        if LITE[0] and not keep:
            return
        if LITE[0]:
            sides = min(sides, 4)
        d = [b[i] - a[i] for i in range(3)]
        n = math.sqrt(sum(c * c for c in d)) or 1
        d = [c / n for c in d]
        s = (0, 0, 1) if abs(d[1]) > 0.9 else (0, 1, 0)
        u = [d[1] * s[2] - d[2] * s[1], d[2] * s[0] - d[0] * s[2], d[0] * s[1] - d[1] * s[0]]
        m = math.sqrt(sum(c * c for c in u))
        u = [c / m for c in u]
        v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]]
        r2 = r if r2 is None else r2
        ring = lambda p, q: [tuple(p[i] + q * (math.cos(t) * u[i] + math.sin(t) * v[i]) for i in range(3)) for t in [(k + 0.5) / sides * math.tau for k in range(sides)]]
        lo, hi = ring(a, r), ring(b, r2)
        rep = REPEAT[look.layer]
        for k in range(sides):
            m = (k + 1) % sides
            w0, w1 = k / sides * math.tau * r / rep, (k + 1) / sides * math.tau * r / rep
            self.quad([lo[k], lo[m], hi[m], hi[k]], look, [(w0, 0), (w1, 0), (w1, n / rep), (w0, n / rep)])
        if caps:
            self.quad(hi, look)
            self.quad(lo[::-1], look)

    def path(self, pts, r, look=bar, sides=5, keep=False):
        for a, b in zip(pts, pts[1:]):
            self.rod(a, b, r, look, sides, keep=keep)

    def ring(self, x, y, z, radius, r=0.008, look=bar, n=16, a0=0.0, a1=math.tau, sides=4):
        """A bent bar in the plane of the wall"""
        self.path([(x + math.cos(a0 + (a1 - a0) * k / n) * radius, y + math.sin(a0 + (a1 - a0) * k / n) * radius, z) for k in range(n + 1)], r, look, sides)

    def lathe(self, x, z, profile, look, sides=16):
        if LITE[0]:
            if max(r for r, _ in profile) < 0.2:
                return
            sides = 8
        rep = REPEAT[look.layer]
        for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
            for k in range(sides):
                a, b = k / sides * math.tau, (k + 1) / sides * math.tau
                pts = [(x + math.sin(a) * r0, y0, z + math.cos(a) * r0), (x + math.sin(b) * r0, y0, z + math.cos(b) * r0),
                       (x + math.sin(b) * r1, y1, z + math.cos(b) * r1), (x + math.sin(a) * r1, y1, z + math.cos(a) * r1)]
                rr = max(r0, r1)
                uv = [(a * rr / rep, y0 / rep), (b * rr / rep, y0 / rep), (b * rr / rep, y1 / rep), (a * rr / rep, y1 / rep)]
                if r0 < 1e-5:
                    pts.pop(1), uv.pop(1)
                elif r1 < 1e-5:
                    pts.pop(2), uv.pop(2)
                self.quad(pts, look, uv)

    def add(self, o, dx=0.0, dy=0.0, dz=0.0, turn=0.0, scale=1.0):
        n, c, s = len(self.verts), math.cos(turn), math.sin(turn)
        self.verts += [(dx + scale * (c * x + s * z), dy + scale * y, dz + scale * (c * z - s * x)) for x, y, z in o.verts]
        self.faces += [tuple(i + n for i in f) for f in o.faces]
        self.looks += o.looks
        self.uvs += o.uvs
        return self
