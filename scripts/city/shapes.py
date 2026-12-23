"""Small modelling helpers for the city kit. Axes as in the game: x right, y up, z out of the wall."""
import math

# What a surface is made of; the game's shader draws each kind in its own way
WALL, STONE, PAINT, WINDOW, SHOP, SIGN, LAMP, CLOTH = range(8)

# The light twin of a part, for some way off: no rods, no chamfers, nothing smaller than a hand
LITE = [False]


def srgb(hex_colour):
    out = []
    for i in (0, 2, 4):
        c = int(hex_colour[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


class Part:
    """Quads with a colour, a kind and picture coordinates."""

    def __init__(self):
        self.verts, self.faces, self.colours, self.kinds, self.uvs = [], [], [], [], []

    def quad(self, points, colour, kind, uv=None):
        n = len(self.verts)
        self.verts += [tuple(p) for p in points]
        self.faces.append(tuple(range(n, n + len(points))))
        self.colours.append(srgb(colour) if isinstance(colour, str) else colour)
        self.kinds.append(kind)
        self.uvs.append(uv or [(0, 0)] * len(points))

    def box(self, x0, x1, y0, y1, z0, z1, colour='ffffff', kind=PAINT, bevel=0.0, skip=''):
        """`skip` names faces that nobody can see: l r b t (bottom, top) n (near) f (far)."""
        w, h, d = sorted((x1 - x0, y1 - y0, z1 - z0))
        if LITE[0]:
            bevel = 0
            if h * d < 0.05 or h < 0.09:
                return
        b = bevel
        f = z1
        if b > 0 and 'n' not in skip:
            # Chamfer round the front face only: that is the edge that catches the light
            i = [(x0 + b, y0 + b, f), (x1 - b, y0 + b, f), (x1 - b, y1 - b, f), (x0 + b, y1 - b, f)]
            o = [(x0, y0, f - b), (x1, y0, f - b), (x1, y1, f - b), (x0, y1, f - b)]
            self.quad(i, colour, kind)
            for k in range(4):
                m = (k + 1) % 4
                self.quad([o[k], o[m], i[m], i[k]], colour, kind)
            z1 = f - b
        elif 'n' not in skip:
            self.quad([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], colour, kind)
        if 'f' not in skip:
            self.quad([(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)], colour, kind)
        if 'l' not in skip:
            self.quad([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], colour, kind)
        if 'r' not in skip:
            self.quad([(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)], colour, kind)
        if 't' not in skip:
            self.quad([(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], colour, kind)
        if 'b' not in skip:
            self.quad([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], colour, kind)

    def pane(self, x0, x1, y0, y1, z, kind, uv=(0, 0, 1, 1), colour='ffffff'):
        u0, v0, u1, v1 = uv
        self.quad([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], colour, kind, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])

    def wall(self, w, h, holes, z, back, colour='ffffff', kind=WALL, margin=0.14, y0=0.0):
        """A wall face with openings and the sides of each opening. Extra cuts keep the shade in the corners."""
        margin = 0 if LITE[0] else margin
        xs, ys = {0.0, w}, {y0, h}
        for a, b, c, d in holes:
            xs |= {a, b, max(0.0, a - margin), min(w, b + margin)}
            ys |= {c, d, max(y0, c - margin), min(h, d + margin)}
        xs, ys = [sorted(round(v, 4) for v in s) for s in (xs, ys)]
        xs, ys = [[v for i, v in enumerate(s) if i == 0 or v - s[i - 1] > 1e-3] for s in (xs, ys)]
        for i in range(len(xs) - 1):
            for j in range(len(ys) - 1):
                mx, my = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
                if any(a < mx < b and c < my < d for a, b, c, d in holes):
                    continue
                self.quad([(xs[i], ys[j], z), (xs[i + 1], ys[j], z), (xs[i + 1], ys[j + 1], z), (xs[i], ys[j + 1], z)], colour, kind)
        for a, b, c, d in holes:
            self.quad([(a, c, back), (a, c, z), (a, d, z), (a, d, back)][::-1], colour, kind)
            self.quad([(b, c, back), (b, c, z), (b, d, z), (b, d, back)], colour, kind)
            self.quad([(a, d, z), (b, d, z), (b, d, back), (a, d, back)][::-1], colour, kind)
            if c > y0 + 0.01:
                self.quad([(a, c, z), (b, c, z), (b, c, back), (a, c, back)], colour, kind)

    def rod(self, a, b, r, colour='2a2d30', kind=PAINT, sides=6, r2=None, caps=False):
        if LITE[0]:
            return
        ax, ay, az = [b[i] - a[i] for i in range(3)]
        n = math.sqrt(ax * ax + ay * ay + az * az) or 1
        d = (ax / n, ay / n, az / n)
        side = (0, 0, 1) if abs(d[1]) > 0.9 else (0, 1, 0)
        u = (d[1] * side[2] - d[2] * side[1], d[2] * side[0] - d[0] * side[2], d[0] * side[1] - d[1] * side[0])
        m = math.sqrt(sum(c * c for c in u))
        u = tuple(c / m for c in u)
        v = (d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0])
        r2 = r if r2 is None else r2
        ring = lambda p, q: [tuple(p[i] + q * (math.cos(t) * u[i] + math.sin(t) * v[i]) for i in range(3)) for t in [k / sides * math.tau for k in range(sides)]]
        lo, hi = ring(a, r), ring(b, r2)
        for k in range(sides):
            m = (k + 1) % sides
            self.quad([lo[k], lo[m], hi[m], hi[k]], colour, kind)
        if caps:
            self.quad(hi, colour, kind)
            self.quad(lo[::-1], colour, kind)

    def lathe(self, x, z, profile, colour, kind=PAINT, sides=14):
        """Turns (radius, height) pairs, listed from the bottom up, round an upright line."""
        if LITE[0]:
            if max(r for r, _ in profile) < 0.3:
                return
            sides = 8
        for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
            for k in range(sides):
                a, b = k / sides * math.tau, (k + 1) / sides * math.tau
                pts = [(x + math.sin(a) * r0, y0, z + math.cos(a) * r0), (x + math.sin(b) * r0, y0, z + math.cos(b) * r0),
                       (x + math.sin(b) * r1, y1, z + math.cos(b) * r1), (x + math.sin(a) * r1, y1, z + math.cos(a) * r1)]
                if r0 < 1e-5:
                    pts.pop(1)
                elif r1 < 1e-5:
                    pts.pop(2)
                self.quad(pts, colour, kind)

    def profile(self, x0, x1, points, colour, kind=STONE, ends=True):
        """A moulding: (z, y) points from bottom to top, drawn along the wall."""
        if LITE[0]:
            if x1 - x0 < 0.5:
                return
            points = [points[0], max(points, key=lambda p: p[0]), points[-1]] if len(points) > 3 else points
            ends = False
        for (z0, y0), (z1, y1) in zip(points, points[1:]):
            self.quad([(x0, y0, z0), (x1, y0, z0), (x1, y1, z1), (x0, y1, z1)], colour, kind)
        if ends:
            side = [(x0, y, z) for z, y in points]
            self.quad(side[::-1], colour, kind)
            self.quad([(x1, y, z) for _, y, z in side], colour, kind)

    def mirrored(self, w):
        out = Part()
        out.verts = [(w - x, y, z) for x, y, z in self.verts]
        out.faces = [tuple(reversed(f)) for f in self.faces]
        out.colours, out.kinds = list(self.colours), list(self.kinds)
        # Words and pictures keep their direction
        out.uvs = [[(1 - u, v) if k in (SIGN,) else (u, v) for u, v in reversed(uv)] for uv, k in zip(self.uvs, self.kinds)]
        return out

    def add(self, other, dx=0.0, dy=0.0, dz=0.0):
        n = len(self.verts)
        self.verts += [(x + dx, y + dy, z + dz) for x, y, z in other.verts]
        self.faces += [tuple(i + n for i in f) for f in other.faces]
        self.colours += other.colours
        self.kinds += other.kinds
        self.uvs += other.uvs
        return self
