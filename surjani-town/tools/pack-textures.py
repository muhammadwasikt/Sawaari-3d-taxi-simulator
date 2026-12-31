#!/usr/bin/env python3
"""Make the layers of the town's texture array from Poly Haven pictures and own drawings.

Usage: python3 tools/pack-textures.py <cache of fetch-textures.py> <signs.png> [--sheet out.jpg]
Writes public/textures/<n>.webp (colour) and <n>n.webp (slope in r and g, roughness in b), 0 to LAYERS-1.
Every layer repeats without a seam. Surfaces that get their colour from the house are kept near white.
"""
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
N = 1024
SRC = Path(sys.argv[1])


def noise(seed, low, high, n=N, stretch=(1, 1)):
    """Seamless cloud between two wave counts, 0 to 1"""
    rng = np.random.default_rng(seed)
    f = np.fft.fft2(rng.standard_normal((n, n)))
    y, x = np.meshgrid(np.fft.fftfreq(n) * n * stretch[1], np.fft.fftfreq(n) * n * stretch[0], indexing="ij")
    r = np.hypot(x, y)
    f *= np.where((r >= low) & (r <= high), 1 / np.maximum(r, 1) ** 1.1, 0)
    a = np.real(np.fft.ifft2(f))
    lo, hi = np.percentile(a, [1, 99])
    return np.clip((a - lo) / (hi - lo), 0, 1)


def load(name, kind="diff"):
    return np.asarray(Image.open(SRC / f"{name}_{kind}.jpg").convert("RGB").resize((N, N), Image.LANCZOS), float) / 255


def luma(a):
    return a @ np.array([0.3, 0.59, 0.11])


def flat(l, seed_low=5):
    """Take out the large clouds of a photo, so that its repeat does not show"""
    f = np.fft.fft2(l)
    k = np.hypot(*np.meshgrid(np.fft.fftfreq(N) * N, np.fft.fftfreq(N) * N))
    f[(k < seed_low) & (k > 0)] *= 0.35
    return np.real(np.fft.ifft2(f))


def neutral(l, mean, gain=1.0):
    """Grey picture around a mean, for surfaces dyed by the house"""
    return np.clip(mean + (l - l.mean()) * gain, 0, 1)[..., None] * np.ones(3)


def slope(h, strength):
    """Height to normal x, y in 0..1"""
    dx = (np.roll(h, 1, 1) - np.roll(h, -1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    s = 1 / np.sqrt(dx * dx + dy * dy + 1)
    return np.dstack([dx * s * 0.5 + 0.5, dy * s * 0.5 + 0.5])


def photo_normal(name, k=1.0):
    n = load(name, "nor")[..., :2]
    return np.clip(0.5 + (n - 0.5) * k, 0, 1)


def pack(colour, nor, rough):
    r = rough if isinstance(rough, np.ndarray) else np.full((N, N), rough)
    return np.clip(colour, 0, 1), np.clip(np.dstack([nor, r]), 0, 1)


LEVEL = np.full((N, N, 2), 0.5)


def plain():
    return pack(neutral(noise(1, 2, 200), 0.93, 0.08), LEVEL, 0.8)


def plaster():
    l = flat(luma(load("painted_plaster_wall")))
    return pack(neutral(l, 0.86, 1.5), photo_normal("painted_plaster_wall", 1.3), 0.9)


def block():
    """Bare blocks of 40 by 20 cm, 1.6 m a repeat: pale grey-beige with darker joints and mortar smears"""
    h = np.zeros((N, N))
    tone = np.zeros((N, N))
    rng = np.random.default_rng(7)
    bh, bw, j = N // 8, N // 4, 7
    grain = noise(3, 60, 400)
    wob = (noise(4, 3, 30) - 0.5) * 7
    yy, xx = np.mgrid[0:N, 0:N]
    y = yy + wob
    row = np.floor(y / bh).astype(int) % 8
    x = (xx + (row % 2) * bw / 2 + (noise(5, 3, 30) - 0.5) * 6) % N
    col = np.floor(x / bw).astype(int) % 4
    fy, fx = y % bh, x % bw
    edge = np.minimum(np.minimum(fy, bh - fy), np.minimum(fx, bw - fx))
    body = np.clip((edge - j / 2) / 4, 0, 1)
    tones = rng.uniform(-0.075, 0.075, (8, 4))
    tone = tones[row, col]
    smear = np.clip(noise(6, 4, 60) - 0.62, 0, 1) * 1.6
    h = body * 0.6 + grain * 0.35 * body + smear * 0.4
    base = np.array([0.67, 0.635, 0.565])
    c = base * (1 + tone + (grain - 0.5) * 0.24)[..., None]
    joint = np.array([0.52, 0.49, 0.435])
    c = joint + (c - joint) * body[..., None]
    c = c + (np.array([0.74, 0.70, 0.62]) - c) * np.clip(smear, 0, 0.7)[..., None]
    return pack(c, slope(h, 5), 0.95)


def groove():
    """Horizontal grooves every 20 cm, 1 m a repeat"""
    y = np.mgrid[0:N, 0:N][0]
    f = (y % (N / 5)) / (N / 5)
    g = np.clip(1 - np.abs(f - 0.5) / 0.055, 0, 1)
    p = flat(luma(load("painted_plaster_wall")))
    c = neutral(p, 0.9, 1.0) * (1 - 0.62 * g[..., None] ** 0.7)
    c *= (1 - 0.1 * np.clip((f - 0.55) / 0.2, 0, 1) * np.clip((0.85 - f) / 0.2, 0, 1))[..., None]
    return pack(c, slope(-g * 3 + p, 3), 0.85)


def cells(rows, cols, shift, gap, seed, vary=0.35):
    """Rows of stones with uneven lengths: gives number, edge distance"""
    rng = np.random.default_rng(seed)
    ident, edge = np.zeros((N, N), int), np.zeros((N, N))
    hs = np.cumsum(np.r_[0, rng.uniform(1 - vary, 1 + vary, rows)])
    ys = np.round(hs / hs[-1] * N).astype(int)
    k = 0
    for r in range(rows):
        ws = np.cumsum(np.r_[0, rng.uniform(1 - vary, 1 + vary, cols)])
        xs = np.round(ws / ws[-1] * N).astype(int)
        off = int(rng.uniform(0, N)) if shift else 0
        yy = np.arange(ys[r], ys[r + 1])
        for c in range(cols):
            xx = np.arange(xs[c], xs[c + 1])
            e = np.minimum.outer(np.minimum(yy - ys[r], ys[r + 1] - 1 - yy), np.minimum(xx - xs[c], xs[c + 1] - 1 - xx))
            ident[np.ix_(yy, (xx + off) % N)] = k
            edge[np.ix_(yy, (xx + off) % N)] = e
            k += 1
    return ident, np.clip(edge / gap, 0, 1), k


def splitstone():
    """Black and white split-stone strips, 1.2 m a repeat"""
    ident, edge, k = cells(24, 6, True, 3, 11)
    rng = np.random.default_rng(12)
    dark = rng.random(k) < 0.42
    tone = np.where(dark, rng.uniform(0.13, 0.27, k), rng.uniform(0.7, 0.9, k))[ident]
    g = noise(13, 12, 220, stretch=(0.5, 1))
    h = rng.uniform(0, 1, k)[ident] * 0.8 + g * 0.6
    c = (tone * (0.78 + 0.4 * g))[..., None] * np.array([1, 0.98, 0.94]) * (0.35 + 0.65 * edge)[..., None]
    return pack(c, slope(h * edge, 4), 0.6)


def tile():
    """Glazed 30 by 60 cm tiles with a diamond, 1.2 m a repeat; the house gives the colour"""
    y, x = np.mgrid[0:N, 0:N] / (N / 4)
    fy, fx = y % 1, (x % 2) / 2
    ident = (np.floor(y) * 2 + np.floor(x / 2)).astype(int)
    e = np.minimum(np.minimum(fy, 1 - fy), np.minimum(fx, 1 - fx) * 2)
    body = np.clip((e - 0.012) / 0.015, 0, 1)
    d = np.abs(fy - 0.5) * 2 + np.abs(fx - 0.5) * 2
    ring = np.clip(1 - np.abs(d - 0.72) / 0.05, 0, 1)
    v = noise(21, 3, 40, stretch=(1, 2.5))
    tone = 0.74 + np.random.default_rng(5).uniform(-0.05, 0.05, 8)[ident] + (v - 0.5) * 0.2
    tone = np.where(d < 0.68, tone * 0.88, tone) * (1 - 0.28 * ring)
    c = (tone * (0.5 + 0.5 * body))[..., None] * np.ones(3)
    return pack(c, slope(body * 1.5 - ring * 0.6, 3), 0.25)


def cement():
    l = flat(luma(load("concrete_wall_008")))
    c = neutral(l, 0.66, 1.5) * np.array([1.0, 0.965, 0.9]) * (0.86 + 0.28 * noise(31, 2, 30))[..., None]
    return pack(c, photo_normal("concrete_wall_008", 1.2), 0.95)


def shutter():
    l = luma(load("painted_metal_shutter"))
    return pack(neutral(l, 0.78, 1.25), photo_normal("painted_metal_shutter"), 0.55)


def metal():
    a = load("green_metal_rust")
    l = luma(a)
    c = neutral(l, 0.85, 1.3)
    rust = np.clip((a[..., 0] - a[..., 1]) * 4, 0, 1)
    c = c * (1 - rust[..., None]) + np.array([0.75, 0.5, 0.3]) * rust[..., None]
    return pack(c, photo_normal("green_metal_rust", 0.8), 0.45)


def corrugated():
    """Ribs 7.6 cm apart, 0.76 m a repeat, streaks of rust"""
    x = np.mgrid[0:N, 0:N][1] / N * 10
    w = np.sin(x * 2 * np.pi)
    r = np.clip(noise(41, 1, 40, stretch=(1, 0.25)) - 0.5, 0, 1) * 1.7
    c = (0.72 + 0.12 * w)[..., None] * np.array([0.95, 0.97, 1]) * (1 - r)[..., None] + np.array([0.5, 0.31, 0.19]) * r[..., None]
    return pack(c, slope(w * 9, 1.5), 0.5)


def dyed_ground(name, colour, gain, seed):
    l = flat(luma(load(name)), 7)
    l = (l - l.mean()) * gain
    v = (noise(seed, 2, 12) - 0.5) * 0.05
    return np.array(colour) * (1 + l * 1.6 + v)[..., None]


def sand():
    return pack(dyed_ground("gravelly_sand", (0.70, 0.612, 0.505), 1.15, 51), photo_normal("gravelly_sand"), 0.97)


def dust():
    return pack(dyed_ground("sandy_gravel_02", (0.745, 0.665, 0.565), 0.9, 52), photo_normal("sandy_gravel_02", 0.8), 0.97)


def asphalt():
    c = dyed_ground("asphalt_04", (0.46, 0.44, 0.415), 1.3, 53)
    return pack(c, photo_normal("asphalt_04"), 0.9)


def grass():
    """Blades drawn thickly over wet soil, 2 m a repeat"""
    im = Image.new("RGB", (N, N), (74, 66, 44))
    d = ImageDraw.Draw(im)
    rng = np.random.default_rng(61)
    for i in range(26000):
        x, y = rng.uniform(0, N, 2)
        a, l = rng.normal(-np.pi / 2, 0.75), rng.uniform(12, 38)
        t = i / 26000
        g = rng.uniform(0.75, 1.15) * (0.45 + 0.6 * t)
        c = (100, 126, 46) if rng.random() < 0.8 else (150, 140, 74)
        c = tuple(int(min(255, v * g)) for v in c)
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                if -40 < x + ox < N + 40 and -40 < y + oy < N + 40:
                    d.line([(x + ox, y + oy), (x + ox + np.cos(a) * l, y + oy + np.sin(a) * l)], fill=c, width=2)
    a = np.asarray(im.filter(ImageFilter.GaussianBlur(0.6)), float) / 255
    return pack(a, slope(luma(a) * 2, 2), 0.9)


def litter():
    """Sand strewn with stones, bits of block, paper and plastic bags, 3 m a repeat"""
    base = np.clip(sand()[0] * 0.97, 0, 1)
    im = Image.fromarray((base * 255).astype(np.uint8))
    shade = Image.new("L", (N, N), 0)
    h = Image.new("L", (N, N), 0)
    d, s, hd = ImageDraw.Draw(im), ImageDraw.Draw(shade), ImageDraw.Draw(h)
    rng = np.random.default_rng(71)
    kinds = [((156, 143, 122), 6, 0.6), ((178, 164, 138), 5, 0.24), ((214, 208, 194), 13, 0.075), ((104, 128, 150), 11, 0.012), ((146, 84, 70), 9, 0.01),
             ((104, 124, 96), 9, 0.008), ((188, 168, 116), 9, 0.01), ((74, 69, 62), 10, 0.045)]
    pick = rng.choice(len(kinds), 1300, p=np.array([k[2] for k in kinds]) / sum(k[2] for k in kinds))
    for k in sorted(pick, key=lambda k: kinds[k][1]):
        c, size, _ = kinds[k]
        r = size * rng.lognormal(-0.25, 0.55)
        x, y = rng.uniform(0, N, 2)
        n = int(rng.integers(5, 9))
        t = np.sort(rng.uniform(0, 2 * np.pi, n))
        q = r * rng.uniform(0.6, 1.25, n)
        g = rng.uniform(0.75, 1.1)
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                p = [(x + ox + np.cos(a) * b, y + oy + np.sin(a) * b * 0.8) for a, b in zip(t, q)]
                s.polygon([(a + r * 0.25, b + r * 0.35) for a, b in p], fill=150)
                d.polygon(p, fill=tuple(int(min(255, v * g)) for v in c))
                hd.polygon(p, fill=int(min(255, 90 + r * 8)))
    sh = np.asarray(shade.filter(ImageFilter.GaussianBlur(2)), float) / 255
    ht = np.asarray(h.filter(ImageFilter.GaussianBlur(1.2)), float) / 255
    a = np.asarray(im.filter(ImageFilter.GaussianBlur(0.5)), float) / 255
    a = a * (1 - 0.55 * sh * (ht < 0.15))[..., None]
    return pack(a, np.clip(slope(ht * 3, 1.6), 0, 1), 0.95)


def signs():
    a = np.asarray(Image.open(sys.argv[2]).convert("RGB"), float) / 255
    dirt = noise(81, 2, 120)
    return pack(a * (0.8 + 0.2 * dirt)[..., None] + 0.05 * (1 - dirt)[..., None], LEVEL, 0.5)


def goods():
    """Four pictures of 512: shelves of a store, hanging snack packets, tyres and tools, cloth bales"""
    im = Image.new("RGB", (N, N), (38, 32, 28))
    d = ImageDraw.Draw(im)
    rng = np.random.default_rng(91)
    bright = [(200, 40, 36), (236, 180, 40), (40, 110, 190), (36, 140, 80), (232, 226, 210), (232, 110, 36), (110, 50, 130), (30, 160, 170), (240, 140, 170)]
    pickc = lambda g=1.0: tuple(int(v * g * rng.uniform(0.7, 1)) for v in bright[rng.integers(len(bright))])
    for row in range(6):                                            # shelves
        y = 8 + row * 84
        x = 4
        while x < 500:
            w, hh = int(rng.integers(14, 40)), int(rng.integers(38, 68))
            c = pickc(0.85)
            for k in range(int(rng.integers(1, 4))):
                if x + w > 508:
                    break
                d.rectangle([x, y + 70 - hh, x + w - 2, y + 70], fill=c)
                d.rectangle([x + 3, y + 70 - hh * 0.65, x + w - 5, y + 70 - hh * 0.35], fill=tuple(min(255, v + 70) for v in c))
                x += w
            x += 2
        d.rectangle([0, y + 70, 511, y + 78], fill=(120, 92, 62))
    for col in range(16):                                           # hanging strips of packets
        c = pickc()
        for row in range(9):
            x, y = 514 + col * 32, row * 56 + int(rng.integers(0, 6))
            d.rounded_rectangle([x, y + 3, x + 28, y + 52], 4, fill=c)
            d.ellipse([x + 6, y + 14, x + 22, y + 36], fill=tuple(min(255, v + 80) for v in c))
            d.line([x + 1, y + 5, x + 27, y + 5], fill=(230, 230, 230), width=2)
    for i in range(14):                                             # tyres
        x, y, r = 40 + (i % 5) * 104, 560 + (i // 5) * 130 + (i % 2) * 18, 52
        for q, g in ((r, 20), (r - 6, 34), (r - 18, 22), (r - 24, 12)):
            d.ellipse([x - q, y - q + 20, x + q, y + q + 20], fill=(g, g, g))
    for i in range(18):
        x = 10 + i * 28
        d.line([x, 960, x + 6, 1012], fill=(150, 150, 155), width=6)
    for row in range(9):                                            # bales
        x = 514
        while x < 1020:
            w = int(rng.integers(50, 110))
            c = pickc(0.95)
            y = 516 + row * 56
            d.rounded_rectangle([x, y, min(1022, x + w - 3), y + 52], 10, fill=c)
            for k in range(3):
                d.line([x + 6, y + 12 + k * 13, min(1016, x + w - 9), y + 12 + k * 13], fill=tuple(int(v * 0.7) for v in c), width=2)
            x += w
    a = np.asarray(im.filter(ImageFilter.GaussianBlur(0.7)), float) / 255
    return pack(a * 0.9, LEVEL, 0.6)


def bark():
    a = load("bark_willow")
    return pack(np.array([0.5, 0.42, 0.33]) * (1 + (luma(a) - luma(a).mean()) * 3)[..., None], photo_normal("bark_willow"), 0.95)


def clouds():
    """Not a surface: four dusts for the shader. r large patches, g streaks running down, b fine"""
    streak = noise(101, 6, 90, stretch=(1, 0.0)) * 0.0
    x = noise(102, 4, 80)[0][None, :].repeat(N, 0)
    streak = np.clip(x * 0.65 + noise(103, 3, 40, stretch=(1, 0.18 * 5)) * 0.35, 0, 1)
    return np.dstack([noise(104, 1, 9), streak, noise(105, 8, 160)]), np.dstack([LEVEL, np.ones((N, N))])


def marble():
    a = load("marble_tiles")
    l = luma(a)
    return pack(np.array([0.72, 0.69, 0.63]) * (1 + (l - l.mean()) * 0.9)[..., None], photo_normal("marble_tiles", 0.5), 0.4)


def paver():
    """Grey zigzag interlocking pavers, 20 by 10 cm, sand in the joints, 1.2 m a repeat"""
    y, x = np.mgrid[0:N, 0:N] / N
    u, v = x * 12, y * 6
    # every second half of a stone is pushed sideways: that makes the teeth
    zig = 0.17 * (np.abs(((v * 2) % 2) - 1) * 2 - 1)
    col = np.floor(u + zig)
    vv = v + 0.5 * (col % 2)
    fx, fy = (u + zig) % 1, vv % 1
    e = np.minimum(np.minimum(fx, 1 - fx), np.minimum(fy, 1 - fy) * 2)
    body = np.clip((e - 0.045) / 0.06, 0, 1)
    ident = (np.floor(vv).astype(int) % 6) * 12 + col.astype(int) % 12
    tone = np.random.default_rng(31).uniform(-0.09, 0.09, 72)[ident] + (noise(32, 30, 300) - 0.5) * 0.18
    c = np.array([0.56, 0.545, 0.52]) * (1 + tone)[..., None]
    c = np.array([0.6, 0.52, 0.41]) * (0.85 + 0.2 * noise(33, 40, 300))[..., None] * (1 - body)[..., None] + c * body[..., None]
    dust = np.clip(noise(34, 2, 24) - 0.5, 0, 1)[..., None] * 0.9
    c = c * (1 - dust) + np.array([0.66, 0.58, 0.47]) * dust
    return pack(c, slope(body * 1.2, 3), 0.9)


def strip():
    """Narrow split tiles in browns, 1.2 m a repeat; the house gives the tone"""
    ident, edge, k = cells(30, 5, True, 3, 41)
    rng = np.random.default_rng(42)
    g = noise(43, 12, 220, stretch=(0.5, 1))
    c = rng.uniform(0.62, 1.0, k)[ident] * (0.8 + 0.3 * g) * (0.3 + 0.7 * edge)
    return pack(c[..., None] * np.ones(3), slope((rng.uniform(0, 1, k)[ident] * 0.7 + g * 0.5) * edge, 4), 0.7)


# Order is the layer number; src/world/layers.ts names them
LAYERS = [plain, plaster, block, groove, splitstone, tile, cement, shutter, metal, corrugated, sand, dust, asphalt, grass, litter, signs, goods, bark, clouds, marble, paver, strip]


def write(n):
    c, s = LAYERS[n]()
    out = ROOT / "public/textures"
    im = Image.fromarray((c * 255 + 0.5).astype(np.uint8))
    im.save(out / f"{n}.webp", quality=92 if LAYERS[n] in (signs,) else 80, method=6)
    Image.fromarray((s * 255 + 0.5).astype(np.uint8)).resize((512, 512), Image.LANCZOS).save(out / f"{n}n.webp", quality=82, method=6)
    return im.resize((300, 300), Image.LANCZOS)


if __name__ == "__main__":
    (ROOT / "public/textures").mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(4) as pool:
        small = list(pool.map(write, range(len(LAYERS))))
    if "--sheet" in sys.argv:
        s = Image.new("RGB", (1500, 1500))
        for i, im in enumerate(small):
            s.paste(im, (i % 5 * 300, i // 5 * 300))
        s.save(sys.argv[sys.argv.index("--sheet") + 1])
