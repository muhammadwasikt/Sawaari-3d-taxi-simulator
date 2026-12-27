"""Shrinks Poly Haven sky photographs (.hdr) to 512 x 256 RGBE pictures for light and reflection.

The sun is taken down to the surrounding sky: the game has a sun of its own, with shadows. The picture is
turned so that its sun stands in the middle (+Z), and scaled so that the upper half is 1 on average.

Usage: python3 -I bake-skies.py <folder with <name>/1k.hdr> <out folder> <key=name>...
"""
import json, sys
import numpy as np
from PIL import Image

W, H = 512, 256

def read_hdr(path):
    d = open(path, 'rb').read()
    i = d.index(b'\n\n') + 2
    j = d.index(b'\n', i)
    _, h, _, w = d[i:j].split()
    h, w = int(h), int(w)
    p = j + 1
    out = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        assert d[p] == 2 and d[p + 1] == 2
        p += 4
        for c in range(4):
            x = 0
            while x < w:
                n = d[p]; p += 1
                if n > 128:
                    out[y, x:x + n - 128, c] = d[p]; p += 1; x += n - 128
                else:
                    out[y, x:x + n, c] = np.frombuffer(d, np.uint8, n, p); p += n; x += n
    e = np.ldexp(1.0, out[..., 3].astype(int) - 136)
    return out[..., :3] * e[..., None]

src, dst = sys.argv[1:3]
meta = {}
for pair in sys.argv[3:]:
    key, name = pair.split('=')
    a = read_hdr(f'{src}/{name}/1k.hdr')
    k = a.shape[1] // W
    small = a.reshape(H, k, W, k, 3).mean((1, 3))
    lum = small @ [0.2126, 0.7152, 0.0722]
    y, x = np.unravel_index(np.argmax(lum[: H // 2]), (H // 2, W))
    small = np.roll(small, W // 2 - x, axis=1)
    lum = np.roll(lum, W // 2 - x, axis=1)
    area = np.sin((np.arange(H) + 0.5) / H * np.pi)[:, None] * np.ones(W)
    top = np.s_[: H // 2]
    cap = np.percentile(lum[top], 97) * 1.6
    small *= np.minimum(1, cap / np.maximum(lum, 1e-9))[..., None]
    lum = small @ [0.2126, 0.7152, 0.0722]
    small /= (lum[top] * area[top]).sum() / area[top].sum()
    # A street between houses gets less of the blue than an open square
    small = small * 0.55 + (small @ [0.2126, 0.7152, 0.0722])[..., None] * 0.45
    # Red paving or a brown square below would colour every car from underneath
    low = small[H // 2 + 8:]
    small[H // 2 + 8:] = low * 0.25 + (low @ [0.2126, 0.7152, 0.0722])[..., None] * 0.75
    small = np.minimum(small, 3 if key != 'night' else 12)
    m = small.max(-1)
    e = np.ceil(np.log2(np.maximum(m, 1e-6)))
    e = np.clip(e, -20, 20)
    rgbe = np.zeros((H, W, 4), np.uint8)
    rgbe[..., :3] = np.clip(small / np.exp2(e)[..., None] * 255 + 0.5, 0, 255)
    # Beside each other, not as transparency: browsers change colours under alpha
    flat = np.concatenate([rgbe[..., :3], np.repeat((e + 128).astype(np.uint8)[..., None], 3, -1)], 0)
    Image.fromarray(flat).save(f'{dst}/{key}.webp', lossless=True, quality=100, method=6)
    ground = small[H // 2 + 12:].mean((0, 1))
    meta[key] = dict(source=name, sunHeight=round(90 - (y + 0.5) / H * 180, 1), ground=[round(float(v), 3) for v in ground], brightest=round(float(m.max()), 2))
print(json.dumps(meta, indent=1))
