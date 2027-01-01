"""Gates, doors, windows and vents of the kit, photographed straight from the front into one picture, so that houses some way off keep them without a triangle.
python3 tools/pack-fronts.py -> public/textures/22.webp (colour as square root of light; alpha: 1 takes the house's colour, 0.75 keeps its own, 0.5 is glass or a dark room), 22n.webp (slope, roughness), src/world/fronts.ts (where each one lies)
Run it after assets-src/blender/build_kit.py."""
import json, os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
N, K = 1024, 3                                                           # size of the sheet, and how much finer it is drawn
CELLS = {"gate_a": (0, 0, 340, 299), "gate_b": (341, 0, 340, 299), "gate_c": (682, 0, 340, 299), "gate_d": (0, 301, 340, 299), "gate_e": (341, 301, 340, 299),
         "door_a": (682, 301, 160, 299), "door_b": (844, 301, 160, 299), "window_a": (0, 602, 203, 182), "window_b": (205, 602, 203, 182), "window_c": (410, 602, 203, 182),
         "window_d": (615, 602, 203, 182), "window_hole": (820, 602, 203, 182), "vent_a": (0, 786, 400, 86), "vent_b": (402, 786, 400, 86)}
GLASS = 22
# where a part does not fill its box: only the hole in the wall, x0, x1, y0, y1
CROP = {"window_a": (-0.65, 0.65, 0, 1.2), "window_c": (-0.65, 0.65, 0, 1.2), "window_hole": (-0.65, 0.65, 0, 1.2)}
table, blob = json.load(open(f"{ROOT}/public/packs/kit.json")), open(f"{ROOT}/public/packs/kit.bin", "rb").read()
pic = {i: np.asarray(Image.open(f"{ROOT}/public/textures/{i}.webp").convert("RGB")).astype(float)[::-1] / 255 for i in range(22)}
sheet, slope, rects = np.zeros((N, N, 4)), np.zeros((N, N, 3)), {}
sheet[..., 3] = 0.75; slope[:] = (0.5, 0.5, 0.95)

for name, (cx, cy, cw, ch) in CELLS.items():
    k = table[name]; n, p = k["v"], k["at"]
    pos = np.frombuffer(blob, "<f4", n * 3, p).reshape(-1, 3); p += n * 12
    uv = np.frombuffer(blob, "<f4", n * 2, p).reshape(-1, 2); p += n * 8
    nor = np.frombuffer(blob, "i1", n * 3, p).reshape(-1, 3) / 127; p += n * 3
    col = np.frombuffer(blob, "u1", n * 4, p).reshape(-1, 4) / 255; p += n * 4
    kind = np.frombuffer(blob, "u1", n * 2, p).reshape(-1, 2)
    idx = np.frombuffer(blob, "<u2", k["solid"], k["i"]).reshape(-1, 3)
    x0, y0, _, x1, y1, _ = k["box"]
    if name in CROP: x0, x1, y0, y1 = CROP[name]
    W, H = cw * K, ch * K
    z = np.full((H, W), -0.3); rgb = np.full((H, W, 3), 0.012); a = np.full((H, W), 0.5); nn = np.zeros((H, W, 2)); room = np.ones((H, W), bool)
    sx, sy = (pos[:, 0] - x0) / (x1 - x0) * W, (y1 - pos[:, 1]) / (y1 - y0) * H
    for t in idx:
        X, Y = sx[t], sy[t]; area = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0])
        if abs(area) < 1e-6 or nor[t, 2].mean() < -0.05: continue
        i0, i1, j0, j1 = max(0, int(X.min())), min(W - 1, int(X.max()) + 1), max(0, int(Y.min())), min(H - 1, int(Y.max()) + 1)
        if i1 < i0 or j1 < j0: continue
        gx, gy = np.meshgrid(np.arange(i0, i1 + 1) + 0.5, np.arange(j0, j1 + 1) + 0.5)
        w0 = ((X[1] - gx) * (Y[2] - gy) - (X[2] - gx) * (Y[1] - gy)) / area; w1 = ((X[2] - gx) * (Y[0] - gy) - (X[0] - gx) * (Y[2] - gy)) / area; w2 = 1 - w0 - w1
        d = w0 * pos[t[0], 2] + w1 * pos[t[1], 2] + w2 * pos[t[2], 2]; sub = (slice(j0, j1 + 1), slice(i0, i1 + 1))
        hit = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4) & (d > z[sub])
        if not hit.any(): continue
        mix = lambda q: w0[..., None] * q[t[0]] + w1[..., None] * q[t[1]] + w2[..., None] * q[t[2]]
        layer, slot = kind[t[0]]; c = mix(col); u = mix(uv); m = mix(nor)
        im = pic[min(layer, 21) if layer < 22 else 0]; S = len(im); tex = im[(u[..., 1] % 1 * S).astype(int) % S, (u[..., 0] % 1 * S).astype(int) % S]
        light = (tex * c[..., :3] * c[..., 3:]) ** 2
        if slot == 4: light = light * (0.03, 0.03, 0.032)                  # bars are dark on most houses
        glass = layer == GLASS
        z[sub][hit] = d[hit]; rgb[sub][hit] = light[hit]; a[sub][hit] = 0.5 if glass else 1.0 if slot in (2, 3) else 0.75; nn[sub][hit] = m[hit][:, :2]; room[sub][hit] = glass
    if name == "window_d":                                                # beside the arch: plaster in the colour of the trim
        X, Y = np.meshgrid(np.linspace(x0, x1, W), np.linspace(y1, y0, H)); out = room & (z <= -0.29) & (((np.abs(X) > 0.6) | (Y > 0.75)) & (np.hypot(X, np.maximum(Y - 0.72, 0)) > 0.62) | (Y < 0))
        room &= ~out; rgb[out] = 0.7; a[out] = 1; z[out] = 0.0
    # behind the grille it is dark, a little lighter below; a curtain hangs at one side
    v, h = np.mgrid[0:H, 0:W] / np.array([H, W]).reshape(2, 1, 1)
    inside = 0.010 + 0.022 * v ** 2
    if name.startswith("window_") and name != "window_hole": inside = inside + np.where(h < 0.36, 0.075 * (0.75 + 0.25 * np.sin(h * 190)), 0) + 0.035 * np.clip(1 - np.abs(h * 1.1 + v - 1.15) * 9, 0, 1)
    rgb[room] = (inside[..., None] * (0.86, 0.95, 1.08))[room]
    # what lies deeper is darker, most under whatever stands out above it
    zz = np.maximum(z, -0.12); wide = gaussian_filter(zz, 5 * K / 2); above = np.stack([np.roll(zz, q * K, 0) - q * 0.0035 for q in (2, 4, 8, 14)]).max(0)
    shade = 1 - np.clip((wide - zz) * 9, 0, 0.6) - np.clip((above - zz) * 4, 0, 0.45) * ~room
    rgb *= np.clip(shade, 0.18, 1)[..., None]
    edge = np.stack([-np.gradient(gaussian_filter(zz, K / 2), axis=1), np.gradient(gaussian_filter(zz, K / 2), axis=0)], -1) * W / (x1 - x0) * 0.35
    nn = np.clip(nn + edge, -0.8, 0.8); nn[room] = 0
    small = lambda q: np.asarray(Image.fromarray(q.astype(np.float32)).resize((cw, ch), Image.BOX))
    at = (slice(cy, cy + ch), slice(cx, cx + cw))
    for i in range(3): sheet[at + (i,)] = np.sqrt(np.clip(small(rgb[..., i]), 0, 1))
    sheet[at + (3,)] = small(a)
    for i in range(2): slope[at + (i,)] = small(nn[..., i]) * 0.5 / 1.15 + 0.5
    slope[at + (2,)] = np.where(small(room.astype(float)) > 0.5, 0.2, 0.8)
    e = 1.5                                                               # neighbours must not shine in from the edge
    rects[name] = [round((cx + e) / N, 5), round(1 - (cy + ch - e) / N, 5), round((cx + cw - e) / N, 5), round(1 - (cy + e) / N, 5), *(round(q, 3) for q in (x0, x1, y0, y1))]

Image.fromarray((np.clip(sheet, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA").save(f"{ROOT}/public/textures/22.webp", quality=88, method=6, exact=True)
Image.fromarray((np.clip(slope, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((512, 512), Image.LANCZOS).save(f"{ROOT}/public/textures/22n.webp", quality=86, method=6)
with open(f"{ROOT}/src/world/fronts.ts", "w") as f:
    f.write("/** Written by tools/pack-fronts.py: u0, v0, u1, v1 in picture 22, and the metres the picture covers: x0, x1, y0, y1 */\nexport const FRONTS: Record<string, readonly [number, number, number, number, number, number, number, number]> = {\n")
    f.write("".join(f"  {n}: [{', '.join(map(str, r))}],\n" for n, r in rects.items()) + "};\n")
print({e: os.path.getsize(f"{ROOT}/public/textures/22{e}.webp") // 1024 for e in ("", "n")}, "KB")
