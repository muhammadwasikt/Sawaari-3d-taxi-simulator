"""Photographed surfaces (Poly Haven, CC0) for the fine picture. python3 tools/pack-fine.py <folder with the 2k files> -> public/textures/fine/<layer>.webp and <layer>n.webp
Same meaning as tools/pack-textures.py: colour as the square root of light; slope in red and green, roughness in blue."""
import os, sys
import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], os.path.join(os.path.dirname(os.path.abspath(__file__)), "../public/textures/fine")
os.makedirs(OUT, exist_ok=True)
lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def read(name, kind, n): return np.asarray(Image.open(f"{SRC}/{name}__{kind}.jpg").convert("RGB").resize((n, n), Image.LANCZOS)).astype(np.float32) / 255


# layer: picture, mean colour wanted (light, not paint), how much of its own colour stays, contrast
for layer, name, mean, own, k in ((20, "concrete_pavers_03", (0.40, 0.35, 0.285), 0.45, 0.75), (6, "plaster_grey_04", (0.40, 0.385, 0.36), 0.55, 0.9)):
    c = lin(read(name, "diff", 1024)) * (0.35 + 0.65 * read(name, "ao", 1024)); g = c.mean(-1, keepdims=True); c = c / c.mean((0, 1)) * own + g / g.mean() * (1 - own)
    c = np.array(mean) * np.maximum(c, 0) ** k
    Image.fromarray((np.clip(np.sqrt(c), 0, 1) * 255 + 0.5).astype(np.uint8)).save(f"{OUT}/{layer}.webp", quality=84, method=6)
    n = read(name, "nor_gl", 512); r = read(name, "rough", 512)[..., 0]
    Image.fromarray((np.stack([n[..., 0], n[..., 1], r], -1) * 255 + 0.5).astype(np.uint8)).save(f"{OUT}/{layer}n.webp", quality=88, method=6)
    print(layer, name, [os.path.getsize(f"{OUT}/{layer}{e}.webp") // 1024 for e in ("", "n")], "KB")
