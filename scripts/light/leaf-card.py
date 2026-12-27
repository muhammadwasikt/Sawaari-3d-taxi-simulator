"""A twig full of photographed leaves for the crowns of street trees, from single leaves of Poly Haven's tree_small_02 (CC0).

Usage: python3 -I leaf-card.py <leaves_diff.png> <leaves_alpha.png> <out.webp>
"""
import math, random, sys
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

diff, alpha, out = sys.argv[1:4]
colour = Image.open(diff).convert('RGB')
mask = Image.open(alpha).convert('L')
K = colour.width / 700
# Middle, half length, half width, turn in degrees: leaves that lie whole and clean in the picture
LEAVES = [(72, 164, 54, 33, 15), (92, 255, 54, 33, 12), (235, 320, 57, 34, 0), (235, 407, 54, 35, 8), (82, 450, 54, 34, 18), (240, 563, 57, 34, -10), (101, 541, 52, 33, 10), (250, 649, 54, 34, 5), (437, 229, 42, 29, -15), (547, 276, 50, 30, 12), (541, 364, 44, 27, 12), (427, 138, 42, 30, -10)]
cuts = []
for x, y, a, b, turn in LEAVES:
    box = [round(v * K) for v in (x - 70, y - 70, x + 70, y + 70)]
    size = (box[2] - box[0], box[3] - box[1])
    ell = Image.new('L', size, 0)
    m = size[0] / 2
    ImageDraw.Draw(ell).ellipse((m - a * K, m - b * K, m + a * K, m + b * K), fill=255)
    ell = ell.rotate(turn, resample=Image.BICUBIC)
    c, o = colour.crop(box), mask.crop(box)
    dark = c.convert('L').point(lambda v: 255 if v < 165 else 0)
    hole = Image.new('L', size, 0)
    keep = Image.composite(Image.composite(o, hole, dark), hole, ell).filter(ImageFilter.MinFilter(3))
    leaf = c.convert('RGBA')
    leaf.putalpha(keep)
    cuts.append(leaf.rotate(-turn, resample=Image.BICUBIC))

random.seed(7)
S = 1024
art = Image.new('RGBA', (S, S), (62, 84, 48, 0))
pen = ImageDraw.Draw(art)
places = []
for t in range(15):
    a = t * 2.39996
    reach = S * (0.24 + 0.23 * random.random())
    x0, y0 = S / 2, S / 2
    x1, y1 = S / 2 + math.cos(a) * reach, S / 2 + math.sin(a) * reach
    pen.line((x0, y0, x1, y1), fill=(74, 66, 46, 255), width=6)
    for i in range(12):
        k = (i + 1) / 12
        side = 1 if i % 2 else -1
        places.append((k, x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, a + side * (0.7 + random.random() * 0.5) * (1 if i < 11 else 0)))
random.shuffle(places)
places.sort(key=lambda p: random.random() * 0.6 + p[0] * 0.4)
for n, (k, x, y, a) in enumerate(places):
    leaf = random.choice(cuts)
    long = S * (0.12 + random.random() * 0.05)
    s = long / (leaf.width * 0.76)
    leaf = leaf.resize((round(leaf.width * s), round(leaf.height * s * (0.75 + random.random() * 0.25))), Image.LANCZOS)
    # Those drawn first lie deeper and get less light
    rgb = ImageEnhance.Brightness(leaf.convert('RGB')).enhance(0.75 + 0.75 * n / len(places) + random.random() * 0.15)
    rgb.putalpha(leaf.getchannel('A'))
    leaf = rgb.rotate(-math.degrees(a), resample=Image.BICUBIC, expand=True)
    art.alpha_composite(leaf, (max(0, min(S - leaf.width, round(x + math.cos(a) * long * 0.45 - leaf.width / 2))), max(0, min(S - leaf.height, round(y + math.sin(a) * long * 0.45 - leaf.height / 2)))))
art = art.resize((512, 512), Image.LANCZOS)
# Colour runs on under the clear parts, so that no dark rim shows from far away
r = art.convert('RGB')
a = art.getchannel('A')
for _ in range(5):
    grown = r.filter(ImageFilter.MaxFilter(5))
    r = Image.composite(r, grown, a.point(lambda v: 255 if v > 40 else 0))
r.putalpha(a)
r.save(out, quality=84, alpha_quality=80, method=6)
share = sum(1 for v in a.getdata() if v > 115) / 512 / 512
print('covered', round(share, 2))
