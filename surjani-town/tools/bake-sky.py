"""A photographed sky (Poly Haven, CC0) made ready for the game: python3 tools/bake-sky.py <4k .hdr> -> public/packs/sky/day.webp (what one sees) and day.hdr (small, what it lights with)
The sun is taken out: the game has a sun of its own that throws shadows. The lower half becomes sunlit sand, so that light comes up from the ground as it does there."""
import os, sys
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../public/packs/sky")
# Where the sun of src/world/sky.ts stands in the sample: over the lane, a little west of south
SUN = (-0.12, -0.993)
SAND = np.array([0.50, 0.40, 0.285])


def read(f):
    b = open(f, "rb").read(); i = b.index(b"\n\n") + 2; j = b.index(b"\n", i); w = b[i:j].split(); H, W = int(w[1]), int(w[3]); p = j + 1; out = np.zeros((H, W, 4), np.uint8)
    for y in range(H):
        p += 4
        for c in range(4):
            x = 0
            while x < W:
                n = b[p]; p += 1
                if n > 128: out[y, x:x + n - 128, c] = b[p]; p += 1; x += n - 128
                else: out[y, x:x + n, c] = np.frombuffer(b[p:p + n], np.uint8); p += n; x += n
    return out[..., :3].astype(np.float32) * np.exp2(out[..., 3:].astype(np.float32) - 136)


def write(f, a):
    m = np.maximum(a.max(-1), 1e-9); e = np.ceil(np.log2(m)); k = 256 / np.exp2(e)
    out = np.concatenate([np.clip(a * k[..., None], 0, 255), (e + 128)[..., None]], -1).astype(np.uint8)
    open(f, "wb").write(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y %d +X %d\n" % a.shape[:2] + out.tobytes())


a = read(sys.argv[1]); H, W = a.shape[:2]; lum = a.mean(-1)
sy, sx = np.unravel_index(lum.argmax(), lum.shape); print("sun stands", 90 - 180 * sy / H, "degrees high")
a = np.roll(a, int(round((np.arctan2(SUN[1], SUN[0]) / (2 * np.pi) + 0.5) * W)) - sx, 1); lum = a.mean(-1)
el = (0.5 - (np.arange(H) + 0.5) / H) * np.pi; up = el > 0
mid = np.median(lum[up]); top = 14 * mid
a *= (np.minimum(lum, top) / np.maximum(lum, 1e-9))[..., None]
w = np.cos(el) * (np.pi / H) * (2 * np.pi / W); E = (a * (np.maximum(np.sin(el), 0) * w)[:, None, None]).sum((0, 1)); print("light from the sky", E)
a /= E.mean() / np.pi  # a white floor under the open sky is 1
E = E / (E.mean() / np.pi); print("sky", E / np.pi)
# On clear winter days the sky over Surjani is plainly blue, paler towards the horizon
g = a.mean(-1, keepdims=True); up2 = np.clip(el / 0.9, 0, 1)[:, None, None]; a = a * np.array([0.92, 1.0, 1.07]) ** (0.4 + up2); a = np.maximum(g + (a - g) * (1.0 + 0.55 * up2), 0) * (1 - 0.22 * up2)
seen = a.copy()
lit = SAND * (E / np.pi + np.array([1, 0.93, 0.80]) * 1.5) * 0.62  # half of the ground lies in shade
t = np.clip(-el / 0.06, 0, 1)[:, None, None]; a = a * (1 - t) + lit * t
os.makedirs(OUT, exist_ok=True)
small = a.reshape(128, H // 128, 256, W // 256, 3).mean((1, 3)); write(f"{OUT}/day.hdr", small.astype(np.float32))
v = seen[: H // 2 + H // 64]; v = v / (v + 1.6)  # opened again in the shader
Image.fromarray((np.clip(v, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)).save(f"{OUT}/day.webp", quality=84, method=6)
for f in ("day.webp", "day.hdr"): print(f, os.path.getsize(f"{OUT}/{f}") // 1024, "KB")
