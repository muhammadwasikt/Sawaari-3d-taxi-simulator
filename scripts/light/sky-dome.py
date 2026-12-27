"""The sky one sees: the upper half of a Poly Haven sky as an ordinary picture, its sun turned to the middle.

Usage: python3 -I sky-dome.py <file.hdr> <out.webp> <brightness> [width]
"""
import importlib.util, os, sys
import numpy as np
from PIL import Image

src, out, gain = sys.argv[1], sys.argv[2], float(sys.argv[3])
width = int(sys.argv[4]) if len(sys.argv) > 4 else 2048
code = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bake-skies.py')).read()
space = {'np': np}
exec(code[code.index('def read_hdr'):code.index('src, dst =')], space)
a = space['read_hdr'](src)
H, W = a.shape[:2]
lum = a @ [0.2126, 0.7152, 0.0722]
y, x = np.unravel_index(np.argmax(lum[: H // 2]), (H // 2, W))
a = np.roll(a, W // 2 - x, axis=1)[: H // 2 + 6]
a = a / np.median(lum[: H // 2]) * gain
# Film: bright cloud and sun roll off softly
a = np.maximum(a, 0)
a = a * (1 + a / 9) / (1 + a)
a = np.where(a <= 0.0031308, a * 12.92, 1.055 * np.maximum(a, 1e-9) ** (1 / 2.4) - 0.055)
im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((width, width // 4), Image.LANCZOS)
im.save(out, quality=82, method=6)
print(out, os.path.getsize(out), 'sun', round(90 - y / H * 180, 1))
