#!/usr/bin/env python3
"""Download CC0 texture maps from Poly Haven into a cache folder.

Usage: python3 scripts/fetch-polyhaven.py <cache-dir> <asset_id> [...]
Saves <id>_diff.jpg, <id>_nor.jpg and <id>_arm.jpg at 1K, checking the MD5 the API gives.
"""
import hashlib
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

# The API asks for a descriptive client name
AGENT = {"User-Agent": "game-texture-build-script/1.0"}
MAPS = {"diff": "Diffuse", "nor": "nor_gl", "arm": "arm"}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60) as r:
        return r.read()


def fetch(cache, asset):
    files = json.loads(get(f"https://api.polyhaven.com/files/{asset}"))
    for short, key in MAPS.items():
        entry = files.get(key, {}).get("1k", {}).get("jpg")
        if not entry:
            print(f"{asset}: no {key} map")
            continue
        data = get(entry["url"])
        if hashlib.md5(data).hexdigest() != entry["md5"]:
            raise SystemExit(f"{asset} {key}: checksum mismatch")
        (cache / f"{asset}_{short}.jpg").write_bytes(data)
    print(f"{asset}: ok")


cache = Path(sys.argv[1])
cache.mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor(4) as pool:
    list(pool.map(lambda a: fetch(cache, a), sys.argv[2:]))
