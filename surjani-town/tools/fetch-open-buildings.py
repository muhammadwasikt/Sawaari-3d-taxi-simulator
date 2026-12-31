#!/usr/bin/env python3
"""Footprints and heights of the real buildings of Surjani Town, from Google's open datasets.

Usage: python3 tools/fetch-open-buildings.py <cache-dir>
Needs: numpy rasterio pyproj. Downloads 315 MB of footprints as a stream and keeps only the town.

- Open Buildings v3 (2023): outline, area, confidence.
- Open Buildings 2.5D Temporal v1, year 2023: building height in metres, 0.5 m grid, about 4 m effective.
Both are offered under CC BY 4.0 or ODbL 1.0. Writes buildings.json: rows of
[lon/lat ring, area m2, confidence, height m (0: no height)].
"""
import csv
import gzip
import json
import re
import sys
import urllib.request
from pathlib import Path

import numpy as np
import pyproj
import rasterio
from rasterio.features import rasterize
from rasterio.windows import from_bounds

BOX = (67.02, 24.99, 67.112, 25.082)  # west, south, east, north
SHAPES = "https://storage.googleapis.com/open-buildings-data/v3/polygons_s2_level_4_gzip/3eb_buildings.csv.gz"
HEIGHTS = ["https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/3eb34_2023_06_30/" + t
           for t in ("tile_JZREirN-Rzk.tif", "tile_tT_poZZJjwU.tif")]

csv.field_size_limit(10**8)
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
rows = []
with urllib.request.urlopen(SHAPES, timeout=60) as r:
    for line in csv.DictReader(l.decode() for l in gzip.GzipFile(fileobj=r)):
        lat, lon = float(line["latitude"]), float(line["longitude"])
        if BOX[0] < lon < BOX[2] and BOX[1] < lat < BOX[3]:
            ring = [[float(v) for v in p.split()] for p in re.search(r"\(\(+([^)]+)", line["geometry"])[1].split(",")]
            rows.append([ring, float(line["area_in_meters"]), float(line["confidence"]), 0.0])
print(len(rows), "footprints", flush=True)

to_utm = pyproj.Transformer.from_crs(4326, 32642, always_xy=True)
rings = [[to_utm.transform(*p) for p in row[0]] for row in rows]
x = [p[0] for r in rings for p in r]
y = [p[1] for r in rings for p in r]
with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR"):
    for url in HEIGHTS:
        with rasterio.open(url) as f:
            b = f.bounds
            box = max(min(x), b.left), max(min(y), b.bottom), min(max(x), b.right), min(max(y), b.top)
            if box[0] >= box[2] or box[1] >= box[3]:
                continue
            w = from_bounds(*box, f.transform).round_offsets().round_lengths()
            grid, t = f.read(2, window=w), f.window_transform(w)
        ids = rasterize([({"type": "Polygon", "coordinates": [r]}, i + 1) for i, r in enumerate(rings)],
                        out_shape=grid.shape, transform=t, fill=0, dtype="int32").ravel()
        order = np.argsort(ids, kind="stable")
        ids, h = ids[order], grid.ravel()[order]
        at = np.searchsorted(ids, np.arange(1, len(rows) + 2))
        for i, row in enumerate(rows):
            if at[i + 1] > at[i]:
                row[3] = max(row[3], round(float(np.percentile(h[at[i]:at[i + 1]], 75)), 1))
(out / "buildings.json").write_text(json.dumps(rows, separators=(",", ":")))
print("with a height:", sum(r[3] >= 1.5 for r in rows))
