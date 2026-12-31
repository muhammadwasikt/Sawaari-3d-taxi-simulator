#!/usr/bin/env python3
"""Fetch the CC0 textures of the game from Poly Haven. Usage: python3 tools/fetch-textures.py <cache-dir>"""
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

NAMES = """asphalt_04 gravelly_sand dirt_floor sandy_gravel_02 concrete_block_wall concrete_block_wall_02 damaged_plaster
painted_plaster_wall plastered_wall_04 painted_metal_shutter corrugated_iron green_metal_rust marble_tiles concrete_wall_008
beige_wall_001 grass_path_2 bark_willow""".split()
HEAD = {"User-Agent": "texture-fetch/1.0"}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEAD), timeout=60) as r:
        return r.read()


def one(name):
    out = Path(sys.argv[1])
    files = json.loads(get(f"https://api.polyhaven.com/files/{name}"))
    for kind, key in (("diff", "Diffuse"), ("nor", "nor_gl"), ("ao", "AO")):
        f = out / f"{name}_{kind}.jpg"
        if not f.exists():
            f.write_bytes(get(files[key]["1k"]["jpg"]["url"]))
    return name


if __name__ == "__main__":
    Path(sys.argv[1]).mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        print(*pool.map(one, NAMES))
