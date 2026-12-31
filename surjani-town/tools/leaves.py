#!/usr/bin/env python3
"""Draws the leaf picture: four bunches (neem, keekar, almond, conocarpus) with a clear ground. leaves.py <out.webp>"""
import math
import random
import sys

from PIL import Image, ImageDraw

N, UP = 512, 2
S = N * UP
im = Image.new("RGBA", (2 * S, 2 * S), (120, 140, 80, 0))


def blade(d, x, y, a, l, w, g):
    c = (int(214 * g), int(226 * g), int(196 * g), 255)
    px, py = math.cos(a), math.sin(a)
    pts = []
    for t, q in ((0, 0), (0.25, 0.8), (0.5, 1), (0.8, 0.55), (1, 0)):
        pts.append((x + px * l * t - py * w * q / 2, y + py * l * t + px * w * q / 2))
    for t, q in ((0.8, 0.55), (0.5, 1), (0.25, 0.8)):
        pts.append((x + px * l * t + py * w * q / 2, y + py * l * t - px * w * q / 2))
    d.polygon(pts, fill=c)
    d.line([(x, y), (x + px * l * 0.9, y + py * l * 0.9)], fill=tuple(int(v * 0.8) for v in c[:3]) + (255,), width=max(1, UP))


def bunch(cell, kind):
    layer = Image.new("RGBA", (S, S), (120, 140, 80, 0))
    d = ImageDraw.Draw(layer)
    r = random.Random(cell + 5)
    stems = {"neem": 34, "keekar": 40, "almond": 17, "cono": 46}[kind]
    for k in range(stems):
        a = r.uniform(0, math.tau)
        q = S * 0.2 * math.sqrt(r.random())
        x, y = S / 2 + math.cos(a) * q, S / 2 + math.sin(a) * q
        a += r.uniform(-0.6, 0.6)
        g = 0.5 + 0.5 * k / stems
        if kind == "almond":
            for j in range(5):
                blade(d, x, y, a + (j - 2) * 0.55, S * r.uniform(0.2, 0.27), S * 0.1, g * r.uniform(0.85, 1.1))
            continue
        long = S * r.uniform(0.2, 0.29)
        n = {"neem": 9, "keekar": 13, "cono": 8}[kind]
        d.line([(x, y), (x + math.cos(a) * long, y + math.sin(a) * long)], fill=(130, 125, 95, 255), width=2 * UP)
        for j in range(n):
            t = (j + 1) / n
            bend = a + 0.25 * t
            px, py = x + math.cos(a) * long * t, y + math.sin(a) * long * t
            for s in (-1, 1):
                if kind == "neem":
                    blade(d, px, py, bend + s * 0.95, S * 0.085, S * 0.022, g * r.uniform(0.8, 1.1))
                elif kind == "keekar":
                    blade(d, px, py, bend + s * 1.2, S * 0.05, S * 0.0135, g * r.uniform(0.8, 1.1))
                else:
                    blade(d, px, py, bend + s * 0.75, S * 0.1, S * 0.034, g * r.uniform(0.8, 1.1))
    im.paste(layer, ((cell % 2) * S, (cell // 2) * S))


for i, k in enumerate(("neem", "keekar", "almond", "cono")):
    bunch(i, k)
im.resize((2 * N, 2 * N), Image.LANCZOS).save(sys.argv[1], quality=85, method=6, exact=True)
