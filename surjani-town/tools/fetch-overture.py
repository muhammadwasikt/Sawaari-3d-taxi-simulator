#!/usr/bin/env python3
"""Download Overture Maps features around Surjani Town into a local cache.

Usage: python3 tools/fetch-overture.py <cache-dir> [layer ...]
Needs: pip install pyarrow

Only the row groups whose bounding box touches a city are read. The output is
raw GeoJSON-like JSON; tools/pack-sector.py turns it into game data.
"""
import io
import json
import re
import struct
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.parquet as pq

BUCKET = "https://overturemaps-us-west-2.s3.amazonaws.com/"
RELEASE = "2026-12-16.0"
HALF_SIZE_M = 4600
CITIES = {"surjani": (25.036, 67.066)}
LAYERS = {
    "building": ("buildings", ["id", "height", "num_floors", "min_height", "is_underground", "subtype", "class", "names", "has_parts", "roof_shape", "sources", "geometry", "bbox"]),
    "building_part": ("buildings", ["id", "building_id", "height", "num_floors", "min_height", "is_underground", "sources", "geometry", "bbox"]),
    "segment": ("transportation", ["id", "subtype", "class", "subclass", "names", "connectors", "access_restrictions", "level_rules", "width_rules", "speed_limits", "road_flags", "sources", "geometry", "bbox"]),
    "water": ("base", ["id", "subtype", "class", "is_intermittent", "sources", "geometry", "bbox"]),
    "land_use": ("base", ["id", "subtype", "class", "names", "sources", "geometry", "bbox"]),
    "land": ("base", ["id", "subtype", "class", "names", "sources", "geometry", "bbox"]),
    "infrastructure": ("base", ["id", "subtype", "class", "names", "sources", "geometry", "bbox"]),
    "place": ("places", ["id", "names", "categories", "confidence", "sources", "geometry", "bbox"]),
}


class HttpFile(io.RawIOBase):
    def __init__(self, key):
        self.url = BUCKET + key
        self.pos = 0
        with urllib.request.urlopen(urllib.request.Request(self.url, method="HEAD"), timeout=30) as r:
            self.size_bytes = int(r.headers["content-length"])

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = offset + (0 if whence == 0 else self.pos if whence == 1 else self.size_bytes)
        return self.pos

    def read(self, n=-1):
        if n < 0:
            n = self.size_bytes - self.pos
        if n == 0:
            return b""
        for attempt in range(4):
            try:
                req = urllib.request.Request(self.url, headers={"Range": f"bytes={self.pos}-{self.pos + n - 1}"})
                with urllib.request.urlopen(req, timeout=60) as r:
                    data = r.read()
                break
            except OSError:
                if attempt == 3:
                    raise
        self.pos += len(data)
        return data


def list_keys(theme, kind):
    prefix = f"release/{RELEASE}/theme={theme}/type={kind}/"
    with urllib.request.urlopen(f"{BUCKET}?list-type=2&prefix={prefix}", timeout=30) as r:
        return re.findall(r"<Key>([^<]+\.parquet)", r.read().decode())


def bounds(city):
    lat, lon = CITIES[city]
    dlat = HALF_SIZE_M / 111_320
    dlon = dlat / __import__("math").cos(__import__("math").radians(lat))
    return lon - dlon, lat - dlat, lon + dlon, lat + dlat


def row_group_index(key):
    meta = pq.ParquetFile(HttpFile(key)).metadata
    out = []
    for g in range(meta.num_row_groups):
        rg = meta.row_group(g)
        box = {}
        for i in range(rg.num_columns):
            col = rg.column(i)
            if col.path_in_schema.startswith("bbox."):
                s = col.statistics
                box[col.path_in_schema[5:]] = (s.min, s.max)
        out.append([box["xmin"][0], box["ymin"][0], box["xmax"][1], box["ymax"][1]])
    return key, out


def parse_wkb(buf):
    """Minimal WKB reader: LineString, Polygon and MultiPolygon, 2D."""
    def geom(off):
        end = "<" if buf[off] == 1 else ">"
        kind = struct.unpack_from(end + "I", buf, off + 1)[0] % 1000
        off += 5

        def points(o):
            n = struct.unpack_from(end + "I", buf, o)[0]
            vals = struct.unpack_from(f"{end}{n * 2}d", buf, o + 4)
            return [[vals[i], vals[i + 1]] for i in range(0, n * 2, 2)], o + 4 + n * 16

        if kind == 1:
            return {"type": "Point", "coordinates": list(struct.unpack_from(end + "2d", buf, off))}, off + 16
        if kind == 2:
            pts, off = points(off)
            return {"type": "LineString", "coordinates": pts}, off
        n = struct.unpack_from(end + "I", buf, off)[0]
        off += 4
        parts = []
        for _ in range(n):
            part, off = points(off) if kind == 3 else geom(off)
            parts.append(part)
        if kind == 3:
            return {"type": "Polygon", "coordinates": parts}, off
        name = {4: "MultiPoint", 5: "MultiLineString", 6: "MultiPolygon"}[kind]
        return {"type": name, "coordinates": [p["coordinates"] for p in parts]}, off

    return geom(0)[0]


def main():
    cache = Path(sys.argv[1])
    cities = list(CITIES)
    only = sys.argv[2:]  # names of layers; empty for all
    cache.mkdir(parents=True, exist_ok=True)
    for kind, (theme, columns) in LAYERS.items():
        if only and kind not in only:
            continue
        index_file = cache / f"index-{RELEASE}-{kind}.json"
        if index_file.exists():
            index = json.loads(index_file.read_text())
        else:
            with ThreadPoolExecutor(24) as pool:
                index = dict(pool.map(row_group_index, list_keys(theme, kind)))
            index_file.write_text(json.dumps(index))

        jobs = []
        for city in cities:
            x0, y0, x1, y1 = bounds(city)
            for key, groups in index.items():
                hit = [g for g, b in enumerate(groups) if b[0] <= x1 and b[2] >= x0 and b[1] <= y1 and b[3] >= y0]
                jobs += [(city, key, g) for g in hit]

        def read(job):
            city, key, group = job
            x0, y0, x1, y1 = bounds(city)
            f = pq.ParquetFile(HttpFile(key), pre_buffer=True)
            have = {f.schema_arrow.names[i] for i in range(len(f.schema_arrow.names))}
            t = f.read_row_group(group, columns=[c for c in columns if c in have])
            b = t["bbox"].combine_chunks()
            mask = pc.and_(
                pc.and_(pc.less_equal(b.field("xmin"), x1), pc.greater_equal(b.field("xmax"), x0)),
                pc.and_(pc.less_equal(b.field("ymin"), y1), pc.greater_equal(b.field("ymax"), y0)),
            )
            return city, t.filter(mask).to_pylist()

        rows = {c: [] for c in cities}
        with ThreadPoolExecutor(6) as pool:
            for city, part in pool.map(read, jobs):
                rows[city] += part
        for city in cities:
            for row in rows[city]:
                row.pop("bbox", None)
                row["geometry"] = parse_wkb(row["geometry"])
            rows[city].sort(key=lambda r: r["id"])
            out = cache / f"{city}-{kind}.json"
            out.write_text(json.dumps(rows[city], default=str, ensure_ascii=False))
            print(f"{city} {kind}: {len(rows[city])} features, {len([j for j in jobs if j[0] == city])} row groups", flush=True)


if __name__ == "__main__":
    main()
